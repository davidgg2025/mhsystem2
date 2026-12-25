from __future__ import annotations

import asyncio
import logging
import time
import uuid
from datetime import datetime

from ..clients.openai_client import LLMClient
from ..clients.providers import supports_metrics
from ..clients.vllm_metrics import compute_prometheus_hit_rate, extract_vllm_snapshot
from ..core.errors import AppError, bad_request, not_found
from ..core.timeutil import now_iso
from ..repositories.dials import DialRepository
from ..repositories.targets import TargetRepository
from .calendar_service import CalendarService
from .image_service import ImageService
from .metrics import aggregate_round, enrich_request_result
from .prompts import build_messages, build_prompt_plan, make_request_text, random_marker, recompute_theoretical
from .settings_service import SettingsService

SCENARIO_COLD = "cold"
SCENARIO_HOT = "hot"
SCENARIO_TARGET = "target"

log = logging.getLogger(__name__)


def _parse_int(value, default, message: str, code: str) -> int:
    """解析整型参数；未提供（None/空串）时回退默认值，非法值转结构化 400。"""
    if value is None or value == "":
        return int(default)
    if isinstance(value, bool) or (isinstance(value, float) and not value.is_integer()):
        raise bad_request(message, code)
    try:
        return int(value)
    except (TypeError, ValueError) as exc:
        raise bad_request(message, code) from exc


def _parse_float(value, default, message: str, code: str) -> float:
    """解析浮点参数；未提供（None/空串）时回退默认值，非法值转结构化 400。"""
    if value is None or value == "":
        return float(default)
    if isinstance(value, bool):
        raise bad_request(message, code)
    try:
        return float(value)
    except (TypeError, ValueError) as exc:
        raise bad_request(message, code) from exc


class Dialer:
    def __init__(
        self,
        targets: TargetRepository,
        dials: DialRepository,
        settings: SettingsService,
        calendar: CalendarService,
        images: ImageService,
        slo_watch=None,
    ):
        self.targets = targets
        self.dials = dials
        self.settings = settings
        self.calendar = calendar
        self.images = images
        self.slo_watch = slo_watch

    async def _snapshot(self, client: LLMClient, target: dict) -> dict:
        if not target.get("metrics_enabled", True):
            return {"available": False, "reason": "未启用服务端指标采集", "captured_at": now_iso(), "metrics": {}}
        if not supports_metrics(target):
            return {"available": False, "reason": "当前接入类型不提供 /metrics", "captured_at": now_iso(), "metrics": {}}
        probe = await client.probe_metrics(timeout=2.0)
        if not probe.get("ok"):
            return {
                "available": False,
                "reason": f"/metrics 不可用：{probe.get('error') or '未知错误'}",
                "captured_at": now_iso(),
                "metrics": {},
            }
        snap = await asyncio.to_thread(extract_vllm_snapshot, probe.get("text") or "", target.get("model"))
        snap["latency_ms"] = probe.get("latency_ms")
        return snap

    async def run(self, target_id: str, params: dict, trigger_source: str = "manual") -> dict:
        target = await self.targets.get(target_id)
        if target is None:
            raise not_found("目标不存在")

        s = await self.settings.all()
        stream = bool(params.get("stream", True))
        need_tokenize = True
        max_tokens = _parse_int(
            params.get("max_tokens"), s["default_dial_max_tokens"], "max_tokens 应为整数", "INVALID_MAX_TOKENS"
        )
        temperature = _parse_float(
            params.get("temperature"), 0.0, "temperature 应为数字", "INVALID_TEMPERATURE"
        )
        concurrency = _parse_int(
            params.get("concurrency"), s["default_dial_concurrency"], "并发数应为整数", "INVALID_CONCURRENCY"
        )
        block_size = _parse_int(
            params.get("block_size"), s["default_block_size"], "block 大小应为整数", "INVALID_BLOCK_SIZE"
        )
        warmup_count = _parse_int(
            params.get("warmup_count"), s["default_warmup_requests"], "预热请求数应为整数", "INVALID_WARMUP"
        )
        ignore_eos = bool(params.get("ignore_eos") if params.get("ignore_eos") is not None else s["default_ignore_eos"])
        input_tokens = _parse_int(params.get("input_tokens"), 512, "输入长度应为整数", "INVALID_INPUT_TOKENS")
        scenario = str(params.get("cache_scenario") or SCENARIO_COLD)
        raw_hit = params.get("hit_rate")
        if raw_hit is None:
            raw_hit = params.get("target_hit_rate")
        if scenario == SCENARIO_COLD:
            hit_percent = 0.0
        elif scenario == SCENARIO_HOT:
            hit_percent = 100.0
        else:
            scenario = SCENARIO_TARGET
            hit_percent = _parse_float(raw_hit, 0.0, "理论命中率应为数字", "INVALID_HIT_RATE")

        max_concurrency = int(s.get("max_dial_concurrency", 50))
        if not (1 <= concurrency <= max_concurrency):
            raise bad_request(f"单轮并发数应在 1–{max_concurrency} 之间，当前为 {concurrency}", "INVALID_CONCURRENCY")
        if not (1 <= max_tokens <= 8192):
            raise bad_request("max_tokens 应在 1–8192 之间", "INVALID_MAX_TOKENS")
        if not (0.0 <= temperature <= 2.0):
            raise bad_request("temperature 应在 0–2 之间", "INVALID_TEMPERATURE")
        if not (0.0 <= hit_percent <= 100.0):
            raise bad_request("理论命中率应在 0–100 之间", "INVALID_HIT_RATE")
        if block_size < 1:
            raise bad_request("block 大小必须为正整数", "INVALID_BLOCK_SIZE")
        if warmup_count < 0 or warmup_count > 20:
            raise bad_request("预热请求数应在 0–20 之间", "INVALID_WARMUP")
        max_model_len = target.get("max_model_len")
        if max_model_len and input_tokens + max_tokens > int(max_model_len):
            allowed = int(max_model_len) - max_tokens
            raise AppError(
                "CONTEXT_LENGTH_EXCEEDED",
                f"输入长度 {input_tokens} + max_tokens {max_tokens} 超过目标最大上下文 {max_model_len}；"
                f"请将输入长度降至 ≤ {allowed} 或减小 max_tokens。",
            )
        if input_tokens < 1:
            raise bad_request("输入长度必须为正整数", "INVALID_INPUT_TOKENS")

        # 图片
        image_ids: list[str] = []
        if params.get("image_ids"):
            if not isinstance(params["image_ids"], list):
                raise bad_request("image_ids 应为数组", "INVALID_IMAGE")
            image_ids = [str(x) for x in params["image_ids"]]
        elif params.get("image_id"):
            image_ids = [str(params["image_id"])]
        max_images = int(s.get("max_images_per_request", 4))
        if len(image_ids) > max_images:
            raise bad_request(f"单请求最多支持 {max_images} 张图片", "TOO_MANY_IMAGES")
        image_data = []
        for iid in image_ids:
            image_data.append(await self.images.data_url(iid))
        image_bytes = sum(int(x.get("size_bytes") or 0) for x in image_data)

        client = LLMClient(target)
        try:
            async def tok_prompt(text: str):
                r = await client.tokenize(prompt=text)
                return r.get("count") if r.get("ok") else None

            async def tok_msgs(msgs):
                r = await client.tokenize(messages=msgs)
                return r.get("count") if r.get("ok") else None

            plan = await build_prompt_plan(
                input_tokens=input_tokens,
                hit_rate=hit_percent / 100.0,
                block_size=block_size,
                tokenize_prompt=tok_prompt if need_tokenize else None,
                tokenize_messages=tok_msgs if need_tokenize else None,
                has_image=bool(image_data),
                scenario=scenario,
            )
            snap_before = await self._snapshot(client, target)
            caps = target.get("capabilities") or {}

            warmup_failures = 0
            warmup_total = warmup_count if plan.warmup_needed else 0
            for _ in range(warmup_total):
                marker = "w" + random_marker()[:15]
                text = make_request_text(plan, marker)
                messages = build_messages(text, image_data)
                warm = await client.chat(
                    messages,
                    stream=stream,
                    max_tokens=min(max_tokens, 8),
                    temperature=0.0,
                    ignore_eos=True,
                )
                if not warm.get("success"):
                    warmup_failures += 1

            async def one(idx: int) -> dict:
                text = make_request_text(plan, random_marker())
                messages = build_messages(text, image_data)
                raw = await client.chat(
                    messages,
                    stream=stream,
                    max_tokens=max_tokens,
                    temperature=temperature,
                    ignore_eos=ignore_eos,
                )
                return raw

            t0 = time.monotonic()
            raw_results = await asyncio.gather(*(one(i) for i in range(concurrency)))
            duration_ms = (time.monotonic() - t0) * 1000.0

            snap_after = await self._snapshot(client, target)
            prom = compute_prometheus_hit_rate(snap_before, snap_after)
            prom_rate = prom["rate"] if prom else None
            prom_kind = prom["kind"] if prom else None

            results = [
                enrich_request_result(r, i + 1, image_count=len(image_data))
                for i, r in enumerate(raw_results)
            ]
            cache_supported = bool(caps.get("cache_usage_supported")) or any(
                r.get("cached_tokens_present") for r in results
            )
            if plan.aligned_prefix_tokens > 0:
                pts = [r["prompt_tokens"] for r in results if r.get("success") and r.get("prompt_tokens")]
                avg_prompt = sum(pts) / len(pts) if pts else None
                theoretical = recompute_theoretical(plan, avg_prompt)
            else:
                theoretical = 0.0

            summary = aggregate_round(
                results,
                duration_ms=duration_ms,
                gpu_count=int(target.get("gpu_count") or 1),
                gpu_count_confirmed=bool(target.get("gpu_count_confirmed")),
                theoretical_hit_rate=theoretical,
                theoretical_estimated=plan.estimated,
                prometheus_hit_rate=prom_rate,
                cache_usage_supported=cache_supported,
                concurrency=concurrency,
                stream=stream,
            )
            diagnostics = list(summary.get("diagnostics") or [])
            if plan.scenario == SCENARIO_COLD and summary.get("actual_hit_rate"):
                diagnostics.append(
                    "冷缓存场景未构造共享前缀；对话模板等固定开头仍可能命中小块缓存，导致实际命中率略高于 0%。"
                )
            if warmup_failures:
                diagnostics.append(f"预热请求有 {warmup_failures}/{warmup_total} 次失败，可能影响首次请求缓存命中。")
            if target.get("metrics_enabled", True) and not snap_before.get("available"):
                diagnostics.append(f"服务端指标不可用：{snap_before.get('reason') or '原因未知'}。")
            if prom_rate is not None:
                diagnostics.append(
                    f"Prometheus 指标口径命中率约 {prom_rate:.2f}%（{prom_kind or '指标'}，仅作交叉参考，可能包含其他流量或版本口径差异）。"
                )
            if plan.has_image:
                diagnostics.append("请求包含图片：输入 Token 以响应 prompt_tokens 为准，理论命中率含估算成分。")

            time_slot = await self.calendar.now_slot()
            record = {
                "id": uuid.uuid4().hex,
                "target_id": target["id"],
                "target_name": target["name"],
                "model_name": target["model"],
                "gpu_count": int(target.get("gpu_count") or 1),
                "gpu_count_confirmed": bool(target.get("gpu_count_confirmed")),
                "concurrency": concurrency,
                "stream": stream,
                "cache_scenario": plan.scenario,
                "target_hit_rate": round(hit_percent, 2),
                "theoretical_hit_rate": summary.get("theoretical_hit_rate"),
                "actual_hit_rate": summary.get("actual_hit_rate"),
                "actual_hit_rate_source": summary.get("actual_hit_rate_source"),
                "theoretical_hit_rate_estimated": summary.get("theoretical_hit_rate_estimated", False),
                "prometheus_hit_rate": summary.get("prometheus_hit_rate"),
                "deviation_pp": summary.get("deviation_pp"),
                "status": summary["status"],
                "success_count": summary["success_count"],
                "total_count": summary["total_count"],
                "success_rate": summary["success_rate"],
                "qps": summary["qps"],
                "duration_ms": summary["duration_ms"],
                "ttft_p50_ms": summary["ttft_p50_ms"],
                "ttft_p95_ms": summary["ttft_p95_ms"],
                "ttft_p99_ms": summary["ttft_p99_ms"],
                "tpot_p50_ms": summary["tpot_p50_ms"],
                "tpot_p95_ms": summary["tpot_p95_ms"],
                "tpot_p99_ms": summary["tpot_p99_ms"],
                "e2e_p50_ms": summary["e2e_p50_ms"],
                "e2e_p95_ms": summary["e2e_p95_ms"],
                "e2e_p99_ms": summary["e2e_p99_ms"],
                "prompt_tokens_total": summary["prompt_tokens_total"],
                "completion_tokens_total": summary["completion_tokens_total"],
                "cached_tokens_total": summary["cached_tokens_total"],
                "cached_tokens_samples": summary["cached_tokens_samples"],
                "generation_tps": summary["generation_tps"],
                "per_gpu_gen_tps": summary["per_gpu_gen_tps"],
                "per_gpu_prompt_tps": summary["per_gpu_prompt_tps"],
                "per_gpu_rps": summary["per_gpu_rps"],
                "time_slot": time_slot,
                "trigger_source": trigger_source,
                "image_count": len(image_data),
                "image_bytes": image_bytes,
                "image_ids": image_ids,
                "input_tokens_target": input_tokens,
                "max_tokens": max_tokens,
                "temperature": temperature,
                "ignore_eos": ignore_eos,
                "warmup_count": warmup_total,
                "block_size": block_size,
                "token_source": summary.get("token_source"),
                "error_summary": summary.get("error_summary") or {},
                "server_metrics_before": snap_before,
                "server_metrics_after": snap_after,
                "requests": results,
                "diagnostics": diagnostics,
                "created_at": now_iso(),
            }
            record = await self.dials.create(record)
            if self.slo_watch is not None:
                try:
                    await self.slo_watch.evaluate(target, record)
                except Exception as exc:  # 看守失败不影响拨测结果落库与返回
                    log.warning("SLO 看守评估失败：%s", exc)
            return record
        finally:
            await client.close()
