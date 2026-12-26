from __future__ import annotations

import asyncio
import logging
import random
import time
import uuid
from typing import Any

from ..clients.openai_client import LLMClient
from ..clients.providers import supports_metrics
from ..clients.vllm_metrics import compute_prometheus_hit_rate, extract_vllm_snapshot
from ..core.errors import AppError, bad_request, conflict, not_found
from ..core.timeutil import now_iso
from ..repositories.stress import StressRepository
from ..repositories.targets import TargetRepository
from .calendar_service import CalendarService
from .diagnostics import build_stress_diagnostics
from .image_service import ImageService
from .metrics import aggregate_round, enrich_request_result, percentile_summary
from .planner import build_group_summary, expand_matrix
from .prompts import PromptPlan, build_messages, build_prompt_plan, make_request_text, random_marker, recompute_theoretical
from .settings_service import SettingsService
from .ws import WsHub

log = logging.getLogger(__name__)

SCENARIO_COLD = "cold"
SCENARIO_HOT = "hot"
SCENARIO_TARGET = "target"

TERMINAL_STATUSES = {"success", "partial", "failed", "cancelled", "circuit_open", "interrupted", "skipped"}


def _num(value, default, *, minimum=None, maximum=None, name: str, code: str = "INVALID_STRESS_CONFIG"):
    if value is None or value == "":
        value = default
    try:
        out = float(value)
    except Exception as exc:
        raise bad_request(f"{name} 应为数值", code) from exc
    if minimum is not None and out < minimum:
        raise bad_request(f"{name} 不能小于 {minimum}", code)
    if maximum is not None and out > maximum:
        raise bad_request(f"{name} 不能大于 {maximum}", code)
    return out


def _int(value, default, *, minimum=None, maximum=None, name: str, code: str = "INVALID_STRESS_CONFIG"):
    out = _num(value, default, minimum=minimum, maximum=maximum, name=name, code=code)
    if int(out) != out:
        raise bad_request(f"{name} 应为整数", code)
    return int(out)


class StressRuntime:
    """单个压测任务运行期状态：请求采样、1 秒桶聚合、熔断与实时推送。"""

    def __init__(
        self,
        *,
        task: dict,
        config: dict,
        target: dict,
        manager: "StressManager",
    ):
        self.task = task
        self.id = task["id"]
        self.parent_id = task.get("parent_id")
        self.config = config
        self.target = target
        self.manager = manager
        self.name = task.get("name") or ""
        self.status = "running"
        self.degraded = False
        self.cancel_event = asyncio.Event()
        self.cancel_reason = ""
        self.plan: PromptPlan | None = None
        self.images: list[dict] = []
        self.samples: list[dict] = []
        self.pending: list[dict] = []
        self.buckets: list[dict] = []
        self.bucket_index = 0
        self.attempts = 0
        self.success_count = 0
        self.prompt_total = 0
        self.completion_total = 0
        self.cached_total = 0
        self.cached_samples = 0
        self.error_summary: dict[str, int] = {}
        self.measured_start: float | None = None
        self.measured_end: float | None = None
        self.started_at = now_iso()
        self.finished_at: str | None = None
        self.server_before: dict = {}
        self.server_after: dict = {}
        self.prometheus_hit_rate: float | None = None
        self.circuit: dict = {"enabled": bool(config.get("circuit_breaker", {}).get("enabled", True)), "triggered": False}
        self.sample_sufficient = False
        self.summary: dict = {}
        self.diagnostics: list[dict] = []
        self.time_slot = ""
        self._workers: list[asyncio.Task] = []
        self._next_allowed = 0.0
        self._rate_lock = asyncio.Lock()
        self._recent: list[tuple[float, bool, str | None]] = []
        self._consecutive_connection_failures = 0
        self._dataset_index = 0
        self._image_index = 0
        self._finalized = False

    # ---------------- 对外快照 ----------------
    def public(self, *, live: bool = False) -> dict:
        elapsed = 0.0
        if self.measured_start is not None:
            end = self.measured_end if self.measured_end is not None else time.monotonic()
            elapsed = max(0.0, end - self.measured_start)
        duration_target = self.config.get("duration_sec")
        progress = None
        total_target = self.config.get("total_requests")
        if total_target:
            progress = min(100.0, self.attempts / total_target * 100.0)
        elif duration_target:
            progress = min(100.0, elapsed / duration_target * 100.0)
        payload = {
            "id": self.id,
            "parent_id": self.parent_id,
            "kind": self.task.get("kind", "single"),
            "name": self.name,
            "target_id": self.target.get("id"),
            "target_name": self.target.get("name"),
            "model_name": self.target.get("model"),
            "gpu_count": int(self.target.get("gpu_count") or 1),
            "gpu_count_confirmed": bool(self.target.get("gpu_count_confirmed")),
            "status": self.status,
            "config": self.config,
            "attempts": self.attempts,
            "success_count": self.success_count,
            "success_rate": round(self.success_count / self.attempts * 100.0, 2) if self.attempts else None,
            "elapsed_sec": round(elapsed, 1),
            "progress_pct": round(progress, 1) if progress is not None else None,
            "started_at": self.started_at,
            "finished_at": self.finished_at,
            "server_metrics": {"before": self.server_before, "after": self.server_after},
            "circuit_breaker": self.circuit,
            "degraded": self.degraded,
            "sample_count": self.attempts,
            "sample_sufficient": self.sample_sufficient,
            "time_slot": self.time_slot,
        }
        if live:
            payload["latest_bucket"] = self.buckets[-1] if self.buckets else None
            payload["buckets"] = self.buckets[-180:]
            payload["diagnostics"] = self.diagnostics[-8:]
            payload["summary"] = self.summary if self._finalized else {}
            payload["finished_at"] = self.finished_at
        else:
            payload["summary"] = self.summary
            payload["diagnostics"] = self.diagnostics
            payload["timeseries"] = self.buckets
        return payload

    # ---------------- 执行 ----------------
    async def execute(self) -> None:
        cfg = self.config
        client = LLMClient(self.target, timeout_override=cfg.get("timeout_sec"))
        try:
            plan = await build_prompt_plan(
                input_tokens=int(cfg["input_tokens"]),
                hit_rate=cfg["hit_rate"] / 100.0,
                block_size=int(cfg["block_size"]),
                tokenize_prompt=lambda text: self._tokenize(client, prompt=text),
                tokenize_messages=lambda msgs: self._tokenize(client, messages=msgs),
                has_image=bool(cfg.get("image_ids")),
                scenario=cfg.get("cache_scenario", SCENARIO_TARGET),
            )
            self.plan = plan
            for image_id in cfg.get("image_ids") or []:
                try:
                    self.images.append(await self.manager.images.data_url(image_id))
                except AppError:
                    continue
            self.server_before = await self._snapshot(client)
            warmup_total = int(cfg.get("warmup_count") or 0) if plan.warmup_needed else 0
            for _ in range(warmup_total):
                if self.cancel_event.is_set():
                    break
                await self._warmup(client)

            self.measured_start = time.monotonic()
            ticker = asyncio.create_task(self._ticker())
            self._workers = [
                asyncio.create_task(self._worker(index, client)) for index in range(int(cfg["concurrency"]))
            ]
            await asyncio.gather(*self._workers, return_exceptions=True)
            ticker.cancel()
            try:
                await ticker
            except (asyncio.CancelledError, Exception):
                pass
            self.measured_end = time.monotonic()
            self._flush_bucket()
            if not self.cancel_event.is_set() and not self.circuit.get("triggered"):
                self.server_after = await self._snapshot(client)
        except asyncio.CancelledError:
            if not self.cancel_event.is_set():
                self.status = "cancelled"
                self.cancel_reason = "任务被取消"
            raise
        except AppError as exc:
            self.status = "failed"
            self.cancel_reason = exc.message
        except Exception as exc:  # 运行期异常记录为失败，不向上抛
            self.status = "failed"
            self.cancel_reason = str(exc)[:300]
        finally:
            if self.measured_start is not None and self.measured_end is None:
                self.measured_end = time.monotonic()
            self._finalize()
            await client.close()

    async def _tokenize(self, client: LLMClient, prompt: str | None = None, messages: list | None = None) -> int | None:
        res = await client.tokenize(messages=messages, prompt=prompt)
        return res.get("count") if res.get("ok") else None

    async def _snapshot(self, client: LLMClient) -> dict:
        if not self.target.get("metrics_enabled", True):
            return {"available": False, "reason": "未启用服务端指标采集", "captured_at": now_iso(), "metrics": {}}
        if not supports_metrics(self.target):
            return {"available": False, "reason": "当前接入类型不提供 /metrics", "captured_at": now_iso(), "metrics": {}}
        probe = await client.probe_metrics(timeout=2.0)
        if not probe.get("ok"):
            return {
                "available": False,
                "reason": f"/metrics 不可用：{probe.get('error') or '未知错误'}",
                "captured_at": now_iso(),
                "metrics": {},
            }
        snap = await asyncio.to_thread(extract_vllm_snapshot, probe.get("text") or "", self.target.get("model"))
        snap["latency_ms"] = probe.get("latency_ms")
        return snap

    def _messages(self, *, warmup: bool = False) -> list[dict]:
        assert self.plan is not None
        image_data: list[dict] = []
        if self.images:
            mode = self.config.get("image_mode") or "cycle"
            if mode == "random":
                image_data = [random.choice(self.images)]
            else:
                image_data = [self.images[self._image_index % len(self.images)]]
                if not warmup:
                    self._image_index += 1
        dataset = self.config.get("dataset") or []
        if dataset:
            if (self.config.get("dataset_mode") or "cycle") == "random":
                line = random.choice(dataset)
            else:
                line = dataset[self._dataset_index % len(dataset)]
                if not warmup:
                    self._dataset_index += 1
            text = f"{self.plan.prefix_text}\n{line}" if self.plan.prefix_text else line
        else:
            text = make_request_text(self.plan, random_marker())
        return build_messages(text, image_data)

    async def _warmup(self, client: LLMClient) -> None:
        messages = self._messages(warmup=True)
        await client.chat(
            messages,
            stream=bool(self.config.get("stream", True)),
            max_tokens=min(8, int(self.config["max_tokens"])),
            temperature=0.0,
            ignore_eos=True,
        )

    def _allowed_workers(self, elapsed: float) -> int:
        concurrency = int(self.config["concurrency"])
        ramp = float(self.config.get("ramp_up_sec") or 0)
        if ramp <= 0:
            return concurrency
        return max(1, min(concurrency, int(concurrency * min(1.0, elapsed / ramp)) + 1))

    def _deadline(self) -> float | None:
        duration = self.config.get("duration_sec")
        if not duration or self.measured_start is None:
            return None
        return self.measured_start + float(duration)

    def _limit_reached(self) -> bool:
        limit = self.config.get("total_requests")
        return bool(limit) and self.attempts >= int(limit)

    def _should_stop(self) -> bool:
        if self.cancel_event.is_set():
            return True
        if self._limit_reached():
            return True
        deadline = self._deadline()
        return bool(deadline and time.monotonic() >= deadline)

    async def _wait_turn(self, index: int) -> bool:
        while True:
            if self._should_stop():
                return False
            elapsed = time.monotonic() - (self.measured_start or time.monotonic())
            if index < self._allowed_workers(elapsed):
                return True
            await asyncio.sleep(0.1)

    async def _rate_limit(self) -> None:
        qps = float(self.config.get("qps_limit") or 0)
        if qps <= 0:
            return
        async with self._rate_lock:
            now = time.monotonic()
            wait = max(0.0, self._next_allowed - now)
            self._next_allowed = max(now, self._next_allowed) + 1.0 / qps
        if wait > 0:
            await asyncio.sleep(wait)

    async def _worker(self, index: int, client: LLMClient) -> None:
        cfg = self.config
        while True:
            if not await self._wait_turn(index):
                return
            await self._rate_limit()
            if self._should_stop():
                return
            self.attempts += 1
            try:
                raw = await client.chat(
                    self._messages(),
                    stream=bool(cfg.get("stream", True)),
                    max_tokens=int(cfg["max_tokens"]),
                    temperature=float(cfg.get("temperature", 0.0)),
                    ignore_eos=bool(cfg.get("ignore_eos", True)),
                )
            except asyncio.CancelledError:
                return
            except Exception as exc:
                raw = {
                    "success": False,
                    "error_type": "unknown",
                    "error_message": str(exc)[:300],
                    "stream": bool(cfg.get("stream", True)),
                }
            self._record(raw, len(self.images))
            if self.circuit.get("triggered"):
                return

    def _record(self, raw: dict, image_count: int) -> None:
        result = enrich_request_result(raw, self.attempts, image_count=image_count)
        success = bool(result.get("success"))
        error_type = result.get("error_type")
        if success:
            self.success_count += 1
            self._consecutive_connection_failures = 0
        else:
            key = error_type or "unknown"
            self.error_summary[key] = self.error_summary.get(key, 0) + 1
            if key == "connection":
                self._consecutive_connection_failures += 1
            else:
                self._consecutive_connection_failures = 0
        prompt = result.get("prompt_tokens")
        cached = result.get("cached_tokens")
        cache_supported = self._cache_supported()
        if success:
            if cached is None and cache_supported and result.get("usage_present") and prompt is not None:
                cached = 0
                result["cached_tokens"] = 0
            if prompt is not None:
                self.prompt_total += int(prompt)
                if cached is not None:
                    self.cached_total += int(cached)
                    self.cached_samples += 1
            if result.get("completion_tokens") is not None:
                self.completion_total += int(result["completion_tokens"])
        now = time.monotonic()
        result["_t"] = now
        self._recent.append((now, success, error_type))
        if not self.degraded:
            self.samples.append(result)
            if len(self.samples) >= int(self.manager.max_inmemory_samples):
                self.degraded = True
        self.pending.append(result)

    def _cache_supported(self) -> bool:
        return bool((self.target.get("capabilities") or {}).get("cache_usage_supported")) or any(
            s.get("cached_tokens_present") for s in self.pending[-20:]
        ) or any(s.get("cached_tokens_present") for s in self.samples[-50:])

    # ---------------- 1 秒桶与熔断 ----------------
    def _flush_bucket(self) -> None:
        if self.measured_start is None:
            return
        samples = self.pending
        self.pending = []
        elapsed = time.monotonic() - self.measured_start
        index = int(elapsed)
        if index < self.bucket_index:
            index = self.bucket_index
        bucket = self._build_bucket(index, samples)
        self.buckets.append(bucket)
        self.bucket_index = index + 1
        if len(self.buckets) > 3600:
            self.buckets = self.buckets[-3600:]

    def _build_bucket(self, index: int, samples: list[dict]) -> dict:
        success = [s for s in samples if s.get("success")]
        total = len(samples)
        ttft = percentile_summary([s["ttft_ms"] for s in success if s.get("ttft_ms") is not None])
        tpot = percentile_summary([s["tpot_ms"] for s in success if s.get("tpot_ms") is not None])
        e2e = percentile_summary([s["e2e_ms"] for s in success if s.get("e2e_ms") is not None])
        prompt = sum(int(s.get("prompt_tokens") or 0) for s in success)
        completion = sum(int(s.get("completion_tokens") or 0) for s in success)
        cached_pairs = [
            (int(s.get("cached_tokens") or 0), int(s.get("prompt_tokens") or 0))
            for s in success
            if s.get("cached_tokens") is not None and s.get("prompt_tokens")
        ]
        denom = sum(p for _, p in cached_pairs)
        hit_rate = round(sum(c for c, _ in cached_pairs) / denom * 100.0, 2) if denom else None
        errors: dict[str, int] = {}
        for s in samples:
            if not s.get("success"):
                key = s.get("error_type") or "unknown"
                errors[key] = errors.get(key, 0) + 1
        return {
            "t": index,
            "count": total,
            "success_count": len(success),
            "qps": round(len(success), 3),
            "success_rate": round(len(success) / total * 100.0, 2) if total else None,
            "ttft_p50_ms": ttft["p50"],
            "ttft_p95_ms": ttft["p95"],
            "tpot_p50_ms": tpot["p50"],
            "tpot_p95_ms": tpot["p95"],
            "e2e_p50_ms": e2e["p50"],
            "e2e_p95_ms": e2e["p95"],
            "prompt_tokens": prompt,
            "completion_tokens": completion,
            "generation_tps": round(completion, 3),
            "actual_hit_rate": hit_rate,
            "errors": errors,
        }

    async def _ticker(self) -> None:
        try:
            while True:
                await asyncio.sleep(1.0)
                if self.measured_start is None:
                    continue
                self._flush_bucket()
                self._check_circuit()
                await self.manager.hub.broadcast(
                    {"type": "stress", "task_id": self.id, "target_id": self.target.get("id"), "data": self.public(live=True)},
                    channels=[f"task:{self.id}", f"target:{self.target.get('id')}"],
                )
                if self.cancel_event.is_set() or self._limit_reached() or (
                    self._deadline() is not None and time.monotonic() >= self._deadline()
                ):
                    return
        except asyncio.CancelledError:
            raise

    def _check_circuit(self) -> None:
        cfg = self.config.get("circuit_breaker") or {}
        if not cfg.get("enabled", True) or self.circuit.get("triggered"):
            return
        window = float(cfg.get("window_sec") or 5)
        now = time.monotonic()
        self._recent = [item for item in self._recent if now - item[0] <= window]
        if len(self._recent) < max(5, int(cfg.get("min_samples") or 10)):
            return
        total = len(self._recent)
        success = sum(1 for _, ok, _ in self._recent if ok)
        success_rate = success / total * 100.0
        risky = sum(1 for _, ok, et in self._recent if not ok and et in ("http_429", "http_5xx", "timeout"))
        risky_ratio = risky / total * 100.0
        reason = None
        if success_rate < float(cfg.get("success_rate_threshold") or 90.0):
            reason = f"最近 {window:g} 秒成功率 {success_rate:.1f}%，低于阈值 {float(cfg.get('success_rate_threshold') or 90.0):g}%"
        elif risky_ratio > float(cfg.get("error_ratio_threshold") or 20.0):
            reason = f"最近 {window:g} 秒 429/5xx/超时占比 {risky_ratio:.1f}%，超过阈值 {float(cfg.get('error_ratio_threshold') or 20.0):g}%"
        elif self._consecutive_connection_failures >= int(cfg.get("consecutive_connection_failures") or 5):
            reason = f"连续 {self._consecutive_connection_failures} 次连接失败，目标可能离线"
        if reason:
            full_reason = "自动熔断：" + reason
            self.circuit = {
                "enabled": True,
                "triggered": True,
                "reason": full_reason,
                "at": now_iso(),
                "window_sec": window,
                "success_rate": round(success_rate, 2),
                "risky_ratio": round(risky_ratio, 2),
            }
            self.stop(full_reason, status="circuit_open")

    def stop(self, reason: str = "手动取消", *, status: str = "cancelled") -> None:
        if self.status in TERMINAL_STATUSES:
            return
        self.cancel_reason = reason
        self.status = status
        self.cancel_event.set()
        for worker in self._workers:
            if not worker.done():
                worker.cancel()
        if self._finalized:
            return

    # ---------------- 收尾 ----------------
    def _finalize(self) -> None:
        if self._finalized:
            return
        self._finalized = True
        cfg = self.config
        duration_ms = 0.0
        if self.measured_start is not None:
            end = self.measured_end or time.monotonic()
            duration_ms = max(1.0, (end - self.measured_start) * 1000.0)
        cache_supported = self._cache_supported()
        plan = self.plan
        theoretical = 0.0
        estimated = bool(plan.estimated) if plan else True
        if plan is not None and plan.aligned_prefix_tokens > 0:
            avg_prompt = self.prompt_total / max(1, self.cached_samples or self.success_count) if self.prompt_total else None
            theoretical = recompute_theoretical(plan, avg_prompt)
        if self.degraded:
            summary = self._summary_from_buckets(duration_ms)
            summary["theoretical_hit_rate"] = round(theoretical, 2)
            summary["theoretical_hit_rate_estimated"] = estimated
        else:
            summary = aggregate_round(
                self.samples,
                duration_ms=duration_ms,
                gpu_count=int(self.target.get("gpu_count") or 1),
                gpu_count_confirmed=bool(self.target.get("gpu_count_confirmed")),
                theoretical_hit_rate=theoretical,
                theoretical_estimated=estimated,
                prometheus_hit_rate=None,
                cache_usage_supported=cache_supported,
                concurrency=int(cfg.get("concurrency") or 1),
                stream=bool(cfg.get("stream", True)),
            )
            summary["prometheus_hit_rate"] = None
            summary["actual_hit_rate_source"] = summary.get("actual_hit_rate_source")
        if self.status == "running":
            total = summary.get("total_count") or 0
            success = summary.get("success_count") or 0
            if total == 0:
                self.status = "failed"
                if not self.cancel_reason:
                    self.cancel_reason = "没有产生有效请求，请检查目标可用性与参数配置。"
            elif success == 0:
                self.status = "failed"
            elif success < total:
                self.status = "partial"
            else:
                self.status = "success"
        if self.cancel_event.is_set() and self.status == "running":
            self.status = "cancelled"
        self.summary = summary
        self.summary["status"] = self.status
        self.summary["circuit_breaker"] = self.circuit
        self.summary["error_summary"] = self.error_summary
        minimum = int(self.manager.min_sample)
        self.sample_sufficient = int(summary.get("total_count") or 0) >= minimum
        if not self.sample_sufficient and summary.get("total_count"):
            self.summary.setdefault("diagnostics", []).append(
                f"样本量 {summary.get('total_count')} 低于最小样本量 {minimum}，分位数仅供参考，不参与任务组推荐。"
            )
        self.finished_at = now_iso()
        self.time_slot = self.time_slot or ""
        self.diagnostics = build_stress_diagnostics(
            summary,
            self.server_before,
            self.server_after,
            concurrency=int(cfg.get("concurrency") or 1),
            stream=bool(cfg.get("stream", True)),
            kv_cache_max=float(self.manager.kv_cache_max),
            queue_max=int(self.manager.queue_max),
            block_size=int(cfg.get("block_size") or 0) or None,
        )
        if self.cancel_reason:
            self.diagnostics.append(
                {"severity": "warning", "title": "任务提前结束", "detail": self.cancel_reason, "evidence": {}}
            )
        if self.degraded:
            self.diagnostics.append(
                {
                    "severity": "info",
                    "title": "样本降级聚合",
                    "detail": f"全量样本超过内存上限 {self.manager.max_inmemory_samples} 条，已降级为 1 秒桶近似分位数。",
                    "evidence": {"max_inmemory_samples": self.manager.max_inmemory_samples},
                }
            )

    def _summary_from_buckets(self, duration_ms: float) -> dict:
        buckets = [b for b in self.buckets if b.get("count")]
        total = sum(b["count"] for b in buckets)
        success = sum(b["success_count"] for b in buckets)
        duration_sec = max(duration_ms / 1000.0, 1e-6)

        def approx(key: str) -> float | None:
            vals = []
            for b in buckets:
                value = b.get(key)
                if value is not None:
                    vals.extend([float(value)] * max(1, int(b.get("count") or 1)))
            summary = percentile_summary(vals)
            return summary

        ttft = approx("ttft_p50_ms")
        tpot = approx("tpot_p50_ms")
        e2e = approx("e2e_p50_ms")
        prompt_total = sum(b.get("prompt_tokens") or 0 for b in buckets)
        completion_total = sum(b.get("completion_tokens") or 0 for b in buckets)
        hit_vals = [b["actual_hit_rate"] for b in buckets if b.get("actual_hit_rate") is not None]
        actual_hit = sum(hit_vals) / len(hit_vals) if hit_vals else None
        gpu = int(self.target.get("gpu_count") or 1)
        generation_tps = completion_total / duration_sec if completion_total else None
        return {
            "status": self.status,
            "total_count": total,
            "success_count": success,
            "success_rate": round(success / total * 100.0, 2) if total else None,
            "qps": round(success / duration_sec, 3),
            "duration_ms": round(duration_ms, 2),
            "ttft_p50_ms": ttft["p50"],
            "ttft_p95_ms": ttft["p95"],
            "ttft_p99_ms": ttft["p99"],
            "tpot_p50_ms": tpot["p50"],
            "tpot_p95_ms": tpot["p95"],
            "tpot_p99_ms": tpot["p99"],
            "e2e_p50_ms": e2e["p50"],
            "e2e_p95_ms": e2e["p95"],
            "e2e_p99_ms": e2e["p99"],
            "prompt_tokens_total": prompt_total,
            "completion_tokens_total": completion_total,
            "cached_tokens_total": self.cached_total,
            "cached_tokens_samples": self.cached_samples,
            "generation_tps": round(generation_tps, 3) if generation_tps is not None else None,
            "token_rate_tok_s": round(generation_tps or 0.0, 3),
            "input_rate_tok_s": round(prompt_total / duration_sec, 3) if prompt_total else 0.0,
            "per_gpu_gen_tps": round(generation_tps / gpu, 3) if generation_tps is not None else None,
            "per_gpu_prompt_tps": round(prompt_total / duration_sec / gpu, 3) if prompt_total else None,
            "per_gpu_rps": round(success / duration_sec / gpu, 3),
            "theoretical_hit_rate": None,
            "theoretical_hit_rate_estimated": True,
            "actual_hit_rate": round(actual_hit, 2) if actual_hit is not None else None,
            "actual_hit_rate_source": "response_usage" if actual_hit is not None else None,
            "prometheus_hit_rate": None,
            "deviation_pp": None,
            "token_source": None,
            "error_summary": self.error_summary,
            "diagnostics": ["样本已降级为 1 秒桶近似分位数，分位数与命中率为桶级近似值。"],
        }


# 判定「同配置」时比较的字段（与 report.build_comparison 的 config_keys 一致）
COMPARE_CONFIG_KEYS = (
    "concurrency", "input_tokens", "max_tokens", "hit_rate", "stream",
    "qps_limit", "ramp_up_sec", "warmup_count", "block_size",
)


def _same_config_value(a: Any, b: Any) -> bool:
    # Python 里 True == 1，布尔与其他类型分开判断，避免 stream 与数字配置误判相同
    if isinstance(a, bool) != isinstance(b, bool):
        return False
    return a == b


def pick_compare_peer(task: dict, candidates: list[dict]) -> dict | None:
    """在候选任务中挑选最适合与 task 对比的「同配置」任务。

    规则：同目标、同类型、非运行中、非自身、非任务组子任务；
    按配置差异项数升序（0 即完全同配置），同分优先有汇总数据的，再取创建时间更新的
    （候选列表本身按 created_at 倒序，稳定排序保留该顺序）。没有候选返回 None。
    """
    cur_cfg = task.get("config") or {}
    cur_target = task.get("target_id") or None
    cur_kind = task.get("kind")
    pool = []
    for cand in candidates:
        if cand.get("id") == task.get("id"):
            continue
        if (cand.get("target_id") or None) != cur_target:
            continue
        if cur_kind and cand.get("kind") != cur_kind:
            continue
        if cand.get("parent_id") and cur_kind == "single":
            continue
        if cand.get("status") in ("running", "queued"):
            continue
        cfg = cand.get("config") or {}
        diff_keys = [k for k in COMPARE_CONFIG_KEYS if not _same_config_value(cur_cfg.get(k), cfg.get(k))]
        pool.append((len(diff_keys), 0 if cand.get("summary") else 1, diff_keys, cand))
    if not pool:
        return None
    pool.sort(key=lambda item: (item[0], item[1]))
    diff_count, _, diff_keys, cand = pool[0]
    return {
        "peer": {
            "id": cand.get("id"),
            "name": cand.get("name"),
            "status": cand.get("status"),
            "target_name": cand.get("target_name"),
            "model_name": cand.get("model_name"),
            "created_at": cand.get("created_at"),
            "finished_at": cand.get("finished_at"),
        },
        "config_diffs": diff_keys,
        "exact": diff_count == 0,
    }


class StressManager:
    """压测任务与任务组的统一调度：全局互斥、限速并发、实时推送与持久化。"""

    def __init__(
        self,
        *,
        repo: StressRepository,
        targets: TargetRepository,
        settings: SettingsService,
        calendar: CalendarService,
        images: ImageService,
        hub: WsHub,
        notify=None,
    ):
        self.repo = repo
        self.targets = targets
        self.settings = settings
        self.calendar = calendar
        self.images = images
        self.hub = hub
        self.notify = notify
        self._runtimes: dict[str, StressRuntime] = {}
        self._active: dict | None = None
        self._lock = asyncio.Lock()
        # 统一跟踪所有运行中的任务（单任务 + 任务组），shutdown 时取消并等待收尾落库
        self._tasks: dict[str, asyncio.Task] = {}
        self._group_tasks = self._tasks
        self._group_state: dict[str, dict] = {}
        self._circuit_notified: set[str] = set()

    def _track_task(self, key: str, task: asyncio.Task) -> None:
        self._tasks[key] = task

        def _on_done(done: asyncio.Task) -> None:
            if self._tasks.get(key) is done:
                self._tasks.pop(key, None)
            if done.cancelled():
                return
            exc = done.exception()
            if exc is not None:
                log.warning(
                    "压测任务运行异常（%s）：%s",
                    key[:8],
                    exc,
                    exc_info=(type(exc), exc, exc.__traceback__),
                )

        task.add_done_callback(_on_done)

    async def _persist_runtime_safe(
        self,
        runtime: StressRuntime,
        *,
        parent_id: str | None = None,
        status: str | None = None,
    ) -> None:
        """收尾落库：用 shield 防止被二次取消打断，失败只记日志不影响关停。"""
        task = asyncio.ensure_future(self._persist_runtime(runtime, parent_id=parent_id, status=status))
        try:
            await asyncio.shield(task)
        except asyncio.CancelledError:
            # 外层再次被取消时也等待已提交的落库任务完成，保证关库前状态已写入
            if not task.done():
                try:
                    await task
                except (asyncio.CancelledError, Exception):
                    pass
            raise
        except Exception as exc:
            log.warning("压测任务收尾落库失败（%s）：%s", runtime.id[:8], exc, exc_info=True)

    # ---------------- 配置 ----------------
    @property
    def max_inmemory_samples(self) -> int:
        return int(getattr(self, "_max_samples", 200000))

    @property
    def min_sample(self) -> int:
        return int(getattr(self, "_min_sample", 30))

    @property
    def kv_cache_max(self) -> float:
        return float(getattr(self, "_kv_cache_max", 0.9))

    @property
    def queue_max(self) -> int:
        return int(getattr(self, "_queue_max", 10))

    async def _refresh_limits(self) -> dict:
        s = await self.settings.all()
        self._max_samples = int(s.get("max_inmemory_samples", 200000))
        self._min_sample = int(s.get("stress_min_sample", 30))
        slo = s.get("default_slo") or {}
        self._kv_cache_max = float(slo.get("kv_cache_usage_max", 0.9))
        self._queue_max = int(slo.get("queue_max", 10))
        return s

    def _normalize_config(self, payload: dict, settings: dict) -> dict:
        if not isinstance(payload, dict):
            raise bad_request("压测配置应为对象", "INVALID_STRESS_CONFIG")
        max_concurrency = int(settings.get("max_stress_concurrency", 200))
        max_requests = int(settings.get("max_stress_requests", 100000))
        concurrency = _int(payload.get("concurrency"), 1, minimum=1, maximum=max_concurrency, name="并发数")
        duration_sec = _num(payload.get("duration_sec"), settings.get("stress_default_duration_sec", 30), minimum=1, maximum=86400, name="时长（秒）")
        total_requests = _int(payload.get("total_requests"), 0, minimum=0, maximum=max_requests, name="请求数上限")
        if not total_requests and not duration_sec:
            raise bad_request("时长与请求数上限至少填写一项", "INVALID_STRESS_CONFIG")
        stream = bool(payload.get("stream", True))
        input_tokens = _int(payload.get("input_tokens"), 512, minimum=1, maximum=1_000_000, name="输入长度")
        max_tokens = _int(payload.get("max_tokens"), settings.get("default_dial_max_tokens", 32), minimum=1, maximum=8192, name="max_tokens")
        temperature = _num(payload.get("temperature"), 0.0, minimum=0.0, maximum=2.0, name="temperature")
        qps_limit = _num(payload.get("qps_limit"), 0.0, minimum=0.0, maximum=100000.0, name="QPS 上限")
        ramp_up_sec = _num(payload.get("ramp_up_sec"), 0.0, minimum=0.0, maximum=3600.0, name="斜坡升温（秒）")
        block_size = _int(payload.get("block_size"), settings.get("default_block_size", 16), minimum=1, maximum=256, name="block 大小")
        warmup_count = _int(payload.get("warmup_count"), settings.get("default_warmup_requests", 1), minimum=0, maximum=20, name="预热请求数")
        scenario = str(payload.get("cache_scenario") or SCENARIO_COLD)
        if scenario not in (SCENARIO_COLD, SCENARIO_HOT, SCENARIO_TARGET):
            raise bad_request("缓存场景应为 cold / hot / target", "INVALID_CACHE_SCENARIO")
        raw_hit = payload.get("hit_rate", payload.get("target_hit_rate"))
        if scenario == SCENARIO_COLD:
            hit_rate = 0.0
        elif scenario == SCENARIO_HOT:
            hit_rate = 100.0
        else:
            hit_rate = _num(raw_hit, 0.0, minimum=0.0, maximum=100.0, name="理论命中率")
        image_ids = payload.get("image_ids") or []
        if not isinstance(image_ids, list):
            raise bad_request("image_ids 应为数组", "INVALID_IMAGE")
        max_images = int(settings.get("max_images_per_request", 4))
        if len(image_ids) > max_images:
            raise bad_request(f"单请求最多支持 {max_images} 张图片", "TOO_MANY_IMAGES")
        dataset = payload.get("dataset") or []
        if isinstance(dataset, str):
            dataset = [line.strip() for line in dataset.splitlines() if line.strip()]
        if not isinstance(dataset, list) or not all(isinstance(x, str) for x in dataset):
            raise bad_request("dataset 应为文本行列表", "INVALID_DATASET")
        if len(dataset) > 20000:
            raise bad_request("数据集行数超过 20000 上限", "INVALID_DATASET")
        breaker_in = payload.get("circuit_breaker") or {}
        if not isinstance(breaker_in, dict):
            raise bad_request("circuit_breaker 应为对象", "INVALID_STRESS_CONFIG")
        circuit_breaker = {
            "enabled": bool(breaker_in.get("enabled", True)),
            "window_sec": float(breaker_in.get("window_sec") or 5),
            "success_rate_threshold": float(breaker_in.get("success_rate_threshold") or 90.0),
            "error_ratio_threshold": float(breaker_in.get("error_ratio_threshold") or 20.0),
            "consecutive_connection_failures": int(breaker_in.get("consecutive_connection_failures") or 5),
            "min_samples": int(breaker_in.get("min_samples") or 10),
        }
        if not (0 < circuit_breaker["success_rate_threshold"] <= 100):
            raise bad_request("熔断成功率阈值应在 0–100 之间", "INVALID_STRESS_CONFIG")
        if not (0 <= circuit_breaker["error_ratio_threshold"] <= 100):
            raise bad_request("熔断错误占比阈值应在 0–100 之间", "INVALID_STRESS_CONFIG")
        return {
            "concurrency": concurrency,
            "duration_sec": duration_sec,
            "total_requests": total_requests,
            "stream": stream,
            "input_tokens": input_tokens,
            "max_tokens": max_tokens,
            "temperature": temperature,
            "qps_limit": qps_limit,
            "ramp_up_sec": ramp_up_sec,
            "timeout_sec": _num(payload.get("timeout_sec"), 0.0, minimum=0.0, maximum=3600.0, name="请求超时（秒）") or None,
            "ignore_eos": bool(payload.get("ignore_eos", True)),
            "cache_scenario": scenario,
            "hit_rate": hit_rate,
            "block_size": block_size,
            "warmup_count": warmup_count,
            "image_ids": [str(x) for x in image_ids],
            "image_mode": str(payload.get("image_mode") or "cycle"),
            "dataset": dataset,
            "dataset_mode": str(payload.get("dataset_mode") or "cycle"),
            "circuit_breaker": circuit_breaker,
        }

    def _validate_context(self, config: dict, target: dict) -> None:
        max_model_len = target.get("max_model_len")
        if max_model_len and config["input_tokens"] + config["max_tokens"] > int(max_model_len):
            allowed = int(max_model_len) - config["max_tokens"]
            raise AppError(
                "CONTEXT_LENGTH_EXCEEDED",
                f"输入长度 {config['input_tokens']} + max_tokens {config['max_tokens']} 超过目标最大上下文 "
                f"{max_model_len}；请将输入长度降至 ≤ {allowed} 或减小 max_tokens。",
            )

    def _group_matrix(self, payload: dict, settings: dict) -> dict:
        """归一任务组矩阵：兼容 limit_mode / total_requests 放在顶层或 matrix 内。"""
        matrix = dict(payload.get("matrix") or payload)
        matrix.setdefault("duration_sec", payload.get("duration_sec") or settings.get("stress_default_duration_sec", 30))
        if payload.get("limit_mode") and not matrix.get("limit_mode"):
            matrix["limit_mode"] = payload.get("limit_mode")
        if payload.get("total_requests") and not matrix.get("total_requests"):
            matrix["total_requests"] = payload.get("total_requests")
        return matrix

    def _scalar_base_payload(self, payload: dict, matrix: dict) -> dict:
        """任务组基础参数归一：矩阵中的列表字段不参与基础配置校验。"""
        base = dict(payload)
        base["concurrency"] = 1
        base["duration_sec"] = matrix.get("duration_sec") or payload.get("duration_sec")
        if isinstance(base.get("input_tokens"), list):
            base["input_tokens"] = 1
        if isinstance(base.get("max_tokens"), list):
            base["max_tokens"] = 1
        if isinstance(base.get("hit_rate"), list) or isinstance(base.get("target_hit_rate"), list):
            base["hit_rate"] = 0
        base.setdefault("cache_scenario", "cold")
        return base

    async def _resolve_target(self, target_id: str) -> dict:
        target = await self.targets.get(target_id)
        if target is None:
            raise not_found("目标不存在")
        return target

    # ---------------- 启动 ----------------
    async def start_single(self, payload: dict) -> dict:
        async with self._lock:
            if self._active is not None:
                raise conflict(
                    f"已有{'任务组' if self._active.get('kind') == 'group' else '压测任务'}正在运行，请先等待完成或取消。",
                    "STRESS_BUSY",
                )
            settings = await self._refresh_limits()
            target = await self._resolve_target(str(payload.get("target_id") or ""))
            config = self._normalize_config(payload, settings)
            self._validate_context(config, target)
            task_id = uuid.uuid4().hex
            time_slot = await self.calendar.now_slot()
            record = {
                "id": task_id,
                "kind": "single",
                "name": str(payload.get("name") or f"压测 · {target['name']}"),
                "target_id": target["id"],
                "target_name": target["name"],
                "model_name": target["model"],
                "gpu_count": int(target.get("gpu_count") or 1),
                "gpu_count_confirmed": bool(target.get("gpu_count_confirmed")),
                "status": "running",
                "config": config,
                "concurrency": config["concurrency"],
                "input_tokens": config["input_tokens"],
                "max_tokens": config["max_tokens"],
                "hit_rate": config["hit_rate"],
                "started_at": now_iso(),
                "created_at": now_iso(),
                "time_slot": time_slot,
            }
            task = await self.repo.create(record)
            runtime = StressRuntime(task=task, config=config, target=target, manager=self)
            runtime.time_slot = time_slot
            self._runtimes[task_id] = runtime
            self._active = {"kind": "single", "id": task_id}
            self._track_task(task_id, asyncio.create_task(self._run_single(task_id)))
            return runtime.public()

    async def _run_single(self, task_id: str) -> None:
        runtime = self._runtimes.get(task_id)
        if runtime is None:
            return
        try:
            await runtime.execute()
        except asyncio.CancelledError:
            # 关闭流程会先把状态置为 interrupted，这里不得覆盖该终态
            if runtime.status == "running":
                runtime.status = "cancelled"
                runtime.cancel_reason = runtime.cancel_reason or "任务被取消"
        finally:
            try:
                await self._persist_runtime_safe(runtime)
                if runtime.status == "circuit_open":
                    await self._notify_circuit(
                        task_id,
                        title="压测任务已自动熔断",
                        name=str(runtime.task.get("name") or task_id),
                        target_name=str(runtime.target.get("name") or ""),
                        reason=str(runtime.cancel_reason or (runtime.circuit or {}).get("reason") or ""),
                    )
            finally:
                self._runtimes.pop(task_id, None)
                if self._active and self._active.get("id") == task_id:
                    self._active = None
                self._tasks.pop(task_id, None)
            await self.hub.broadcast(
                {"type": "stress_done", "task_id": task_id, "data": runtime.public(live=False)},
                channels=[f"task:{task_id}", f"target:{runtime.target.get('id')}"],
            )

    async def _notify_circuit(self, key: str, *, title: str, name: str, target_name: str, reason: str) -> None:
        """压测熔断主动通知（Webhook），同一任务/任务组只推一次，失败不影响收尾。"""
        if self.notify is None or key in self._circuit_notified:
            return
        self._circuit_notified.add(key)
        if len(self._circuit_notified) > 500:
            self._circuit_notified = set(list(self._circuit_notified)[-200:])
        body = (
            f"任务：{name}\n"
            f"目标：{target_name or '—'}\n"
            f"原因：{reason or '—'}\n"
            f"任务编号：{key[:8]}\n"
            f"时间：{now_iso()}"
        )
        try:
            await self.notify.notify_event("stress", title, body)
        except Exception as exc:
            log.warning("压测熔断通知失败：%s", exc)

    async def _persist_runtime(self, runtime: StressRuntime, *, parent_id: str | None = None, status: str | None = None) -> None:
        summary = dict(runtime.summary or {})
        await self.repo.update(
            runtime.id,
            {
                "status": status or runtime.status,
                "summary": summary,
                "timeseries": runtime.buckets,
                "server_metrics": {
                    "before": runtime.server_before,
                    "after": runtime.server_after,
                },
                "diagnostics": runtime.diagnostics,
                "circuit_breaker": runtime.circuit,
                "error_message": runtime.cancel_reason,
                "sample_count": int(summary.get("total_count") or runtime.attempts or 0),
                "sample_sufficient": runtime.sample_sufficient,
                "degraded": runtime.degraded,
                "duration_sec": round((summary.get("duration_ms") or 0) / 1000.0, 2),
                "started_at": runtime.started_at,
                "finished_at": runtime.finished_at or now_iso(),
                "time_slot": runtime.time_slot,
            },
        )

    # ---------------- 任务组 ----------------
    async def preview_group(self, payload: dict) -> dict:
        settings = await self._refresh_limits()
        matrix = self._group_matrix(payload, settings)
        expanded = expand_matrix(
            matrix,
            max_children=int(settings.get("stress_group_max_children", 50)),
            max_concurrency=int(settings.get("max_stress_concurrency", 200)),
        )
        base = self._normalize_config(self._scalar_base_payload(payload, matrix), settings)
        expanded["base_config"] = {
            key: base[key]
            for key in (
                "duration_sec",
                "total_requests",
                "stream",
                "temperature",
                "qps_limit",
                "ramp_up_sec",
                "timeout_sec",
                "ignore_eos",
                "block_size",
                "warmup_count",
                "image_ids",
            )
        }
        expanded["cooldown_sec"] = float(payload.get("cooldown_sec") or 0)
        expanded["fail_strategy"] = str(payload.get("fail_strategy") or "continue")
        expanded["repeats"] = expanded.get("repeats", 1)
        return expanded

    async def start_group(self, payload: dict) -> dict:
        async with self._lock:
            if self._active is not None:
                raise conflict("已有压测执行单元正在运行，请先等待完成或取消。", "STRESS_BUSY")
            settings = await self._refresh_limits()
            target = await self._resolve_target(str(payload.get("target_id") or ""))
            matrix = self._group_matrix(payload, settings)
            expanded = expand_matrix(
                matrix,
                max_children=int(settings.get("stress_group_max_children", 50)),
                max_concurrency=int(settings.get("max_stress_concurrency", 200)),
            )
            base_payload = self._scalar_base_payload(payload, matrix)
            base_config = self._normalize_config(base_payload, settings)
            time_slot = await self.calendar.now_slot()
            group_id = uuid.uuid4().hex
            requests_mode = expanded.get("limit_mode") == "requests"
            children_specs = []
            for spec in expanded["specs"]:
                child_config = {
                    **base_config,
                    "concurrency": spec["concurrency"],
                    "input_tokens": spec["input_tokens"],
                    "max_tokens": spec["max_tokens"],
                    "hit_rate": spec["hit_rate"],
                    "cache_scenario": SCENARIO_TARGET if spec["hit_rate"] > 0 else SCENARIO_COLD,
                    "duration_sec": 86400 if requests_mode else expanded["estimate"]["duration_sec"] / max(1, expanded["count"]),
                }
                if requests_mode:
                    child_config["total_requests"] = int(expanded.get("total_requests") or 0)
                self._validate_context(child_config, target)
                children_specs.append({**spec, "config": child_config})
            config = {
                **base_config,
                "matrix": matrix,
                "limit_mode": expanded.get("limit_mode") or "duration",
                "repeats": expanded["repeats"],
                "cooldown_sec": float(payload.get("cooldown_sec") or 0),
                "fail_strategy": str(payload.get("fail_strategy") or "continue"),
                "children": [
                    {
                        "concurrency": c["concurrency"],
                        "input_tokens": c["input_tokens"],
                        "max_tokens": c["max_tokens"],
                        "hit_rate": c["hit_rate"],
                        "label": c["label"],
                    }
                    for c in children_specs
                ],
            }
            group = await self.repo.create(
                {
                    "id": group_id,
                    "kind": "group",
                    "name": str(payload.get("name") or f"参数矩阵 · {target['name']}"),
                    "target_id": target["id"],
                    "target_name": target["name"],
                    "model_name": target["model"],
                    "gpu_count": int(target.get("gpu_count") or 1),
                    "gpu_count_confirmed": bool(target.get("gpu_count_confirmed")),
                    "status": "running",
                    "config": config,
                    "concurrency": max(c["concurrency"] for c in children_specs),
                    "input_tokens": None,
                    "max_tokens": None,
                    "hit_rate": None,
                    "started_at": now_iso(),
                    "created_at": now_iso(),
                    "time_slot": time_slot,
                }
            )
            child_records = []
            for index, spec in enumerate(children_specs):
                child = await self.repo.create(
                    {
                        "id": uuid.uuid4().hex,
                        "kind": "group_child",
                        "parent_id": group_id,
                        "queue_index": index,
                        "name": spec["label"],
                        "target_id": target["id"],
                        "target_name": target["name"],
                        "model_name": target["model"],
                        "gpu_count": int(target.get("gpu_count") or 1),
                        "gpu_count_confirmed": bool(target.get("gpu_count_confirmed")),
                        "status": "queued",
                        "config": spec["config"],
                        "concurrency": spec["concurrency"],
                        "input_tokens": spec["input_tokens"],
                        "max_tokens": spec["max_tokens"],
                        "hit_rate": spec["hit_rate"],
                        "created_at": now_iso(),
                        "time_slot": time_slot,
                    }
                )
                child_records.append(child)
            self._active = {"kind": "group", "id": group_id}
            self._group_state[group_id] = {
                "group": group,
                "target": target,
                "children": child_records,
                "specs": children_specs,
                "cancel": False,
                "current_id": None,
                "cooldown_sec": config["cooldown_sec"],
                "fail_strategy": config["fail_strategy"],
            }
            self._group_tasks[group_id] = asyncio.create_task(self._run_group(group_id))
            self._track_task(group_id, self._group_tasks[group_id])
            return self._group_public(group_id, live=True)

    async def _run_group(self, group_id: str) -> None:
        state = self._group_state.get(group_id)
        if state is None:
            return
        target = state["target"]
        children = state["children"]
        group = state["group"]
        had_circuit = False
        try:
            for index, child in enumerate(children):
                if state["cancel"]:
                    await self.repo.update(
                        child["id"],
                        {"status": "skipped", "error_message": "任务组已取消，后续子任务跳过", "finished_at": now_iso()},
                    )
                    continue
                config = child["config"]
                state["current_id"] = child["id"]
                await self.repo.update(
                    child["id"], {"status": "running", "started_at": now_iso()}
                )
                runtime = StressRuntime(task=child, config=config, target=target, manager=self)
                runtime.time_slot = child.get("time_slot") or ""
                self._runtimes[child["id"]] = runtime
                await self.hub.broadcast(
                    {
                        "type": "group_progress",
                        "task_id": group_id,
                        "child_id": child["id"],
                        "index": index,
                        "total": len(children),
                        "data": self._group_public(group_id, live=True),
                    },
                    channels=[f"task:{group_id}", f"target:{target.get('id')}"],
                )
                try:
                    await runtime.execute()
                except asyncio.CancelledError:
                    if runtime.status == "running":
                        runtime.status = "cancelled"
                        runtime.cancel_reason = runtime.cancel_reason or "任务组取消"
                    raise
                finally:
                    try:
                        await self._persist_runtime_safe(runtime, parent_id=group_id)
                    finally:
                        self._runtimes.pop(child["id"], None)
                if runtime.status == "circuit_open":
                    had_circuit = True
                state["current_id"] = None
                if state["cancel"]:
                    continue
                child_status = runtime.status
                if runtime.cancel_reason:
                    await self.repo.update(child["id"], {"error_message": runtime.cancel_reason})
                if (
                    child_status in ("failed", "circuit_open")
                    and state["fail_strategy"] == "stop"
                ):
                    for rest in children[index + 1 :]:
                        await self.repo.update(
                            rest["id"],
                            {
                                "status": "skipped",
                                "error_message": "前一子任务失败，按失败即停策略跳过",
                                "finished_at": now_iso(),
                            },
                        )
                    break
                if index < len(children) - 1 and state["cooldown_sec"] > 0:
                    await asyncio.sleep(state["cooldown_sec"])
            await self._finalize_group(group_id)
            if had_circuit:
                await self._notify_circuit(
                    group_id,
                    title="压测任务组已自动熔断",
                    name=str(group.get("name") or group_id),
                    target_name=str(target.get("name") or ""),
                    reason="子任务触发自动熔断，任务组已按失败策略结束，请检查目标容量与限流参数。",
                )
        except asyncio.CancelledError:
            for child in children:
                current = await self.repo.get(child["id"])
                if current and current["status"] in ("queued", "running"):
                    await self.repo.update(
                        child["id"],
                        {"status": "cancelled", "error_message": "服务进程结束，任务组中断", "finished_at": now_iso()},
                    )
            await self._finalize_group(group_id, forced_status="cancelled")
            raise
        finally:
            self._tasks.pop(group_id, None)
            self._group_state.pop(group_id, None)
            if self._active and self._active.get("id") == group_id:
                self._active = None
            finished = await self.repo.get(group_id)
            await self.hub.broadcast(
                {"type": "group_done", "task_id": group_id, "data": finished or {}},
                channels=[f"task:{group_id}", f"target:{target.get('id')}"],
            )

    async def _finalize_group(self, group_id: str, forced_status: str | None = None) -> None:
        group = await self.repo.get(group_id)
        if group is None:
            return
        children, _ = await self.repo.list(parent_id=group_id, limit=500)
        children = sorted(children, key=lambda c: c.get("queue_index") or 0)
        statuses = [c["status"] for c in children]
        if forced_status:
            status = forced_status
        elif all(s == "skipped" for s in statuses) and statuses:
            status = "cancelled"
        elif any(s == "running" or s == "queued" for s in statuses):
            status = "interrupted"
        elif any(s in ("failed", "circuit_open") for s in statuses):
            status = "partial" if any(s in ("success", "partial") for s in statuses) else "failed"
        elif any(s == "cancelled" for s in statuses):
            status = "cancelled"
        else:
            status = "success"
        settings = await self.settings.all()
        slo = {**(settings.get("default_slo") or {})}
        gpu_count = int(group.get("gpu_count") or 1)
        min_requests = int(settings.get("stress_min_group_requests", 100))
        min_sec = float(settings.get("stress_min_group_sec", 30))
        enriched = []
        for child in children:
            summary = child.get("summary") or {}
            child = dict(child)
            child["sample_sufficient"] = bool(child.get("sample_sufficient")) and (
                int(summary.get("total_count") or 0) >= min_requests
                or float(summary.get("duration_ms") or 0) / 1000.0 >= min_sec
            )
            enriched.append(child)
        result = build_group_summary(enriched, slo=slo, gpu_count=gpu_count)
        recommendation = result["recommendation"]
        if recommendation.get("suggestions"):
            recommendation["suggestions"].append(
                f"任务组最小样本量要求：每档 ≥{min_requests} 请求或 ≥{min_sec:g} 秒，未达标档位不参与推荐。"
            )
        diagnostics = []
        if any(not c["sample_sufficient"] for c in enriched if c.get("summary")):
            diagnostics.append(
                {
                    "severity": "info",
                    "title": "存在样本不足档位",
                    "detail": "部分档位未达到任务组最小样本量，已标注并排除在推荐之外。",
                    "evidence": {"min_requests": min_requests, "min_sec": min_sec},
                }
            )
        visible = [
            {
                "id": c["id"],
                "label": c.get("name"),
                "concurrency": c.get("concurrency"),
                "input_tokens": c.get("input_tokens"),
                "max_tokens": c.get("max_tokens"),
                "hit_rate": c.get("hit_rate"),
                "status": c.get("status"),
                "summary": c.get("summary") or {},
                "sample_sufficient": c.get("sample_sufficient"),
                "circuit_breaker": c.get("circuit_breaker") or {},
                "server_metrics": c.get("server_metrics") or {},
                "duration_sec": c.get("duration_sec"),
            }
            for c in enriched
        ]
        await self.repo.update(
            group_id,
            {
                "status": status,
                "summary": {
                    "rows": result["rows"],
                    "curve": result["curve"],
                    "recommendation": recommendation,
                    "children": visible,
                },
                "recommendation": recommendation,
                "children": visible,
                "diagnostics": diagnostics,
                "sample_count": sum(int((c.get("summary") or {}).get("total_count") or 0) for c in enriched),
                "sample_sufficient": any(c.get("sample_sufficient") for c in enriched),
                "finished_at": now_iso(),
                "duration_sec": round(
                    sum(float((c.get("summary") or {}).get("duration_ms") or 0) for c in enriched) / 1000.0, 2
                ),
            },
        )

    def _group_public(self, group_id: str, *, live: bool) -> dict:
        state = self._group_state.get(group_id)
        if state is None:
            return {}
        children = state["children"]
        current_id = state["current_id"]
        total = len(children)
        finished = 0
        items = []
        for index, child in enumerate(children):
            runtime = self._runtimes.get(child["id"])
            if runtime is not None:
                item = runtime.public(live=live)
                item["queue_index"] = index
                item["status"] = runtime.status
            else:
                item = {
                    "id": child["id"],
                    "queue_index": index,
                    "name": child.get("name"),
                    "concurrency": child.get("concurrency"),
                    "input_tokens": child.get("input_tokens"),
                    "max_tokens": child.get("max_tokens"),
                    "hit_rate": child.get("hit_rate"),
                    "status": child.get("status"),
                    "progress_pct": 100.0 if child.get("status") in TERMINAL_STATUSES else 0.0,
                    "summary": child.get("summary") or {},
                }
            if item["status"] in TERMINAL_STATUSES:
                finished += 1
            items.append(item)
        return {
            "id": group_id,
            "kind": "group",
            "status": "running" if state["group"].get("status") == "running" else state["group"].get("status"),
            "target_id": state["target"].get("id"),
            "target_name": state["target"].get("name"),
            "config": state["group"].get("config") or {},
            "current_child_id": current_id,
            "current_index": next((i for i, c in enumerate(children) if c["id"] == current_id), None),
            "total": total,
            "finished": finished,
            "progress_pct": round(finished / total * 100.0, 1) if total else 0.0,
            "children": items,
            "cancel_requested": state["cancel"],
        }

    # ---------------- 查询与控制 ----------------
    async def list_tasks(
        self,
        *,
        kind: str | None = None,
        status: str | None = None,
        target_id: str | None = None,
        keyword: str | None = None,
        limit: int = 50,
        offset: int = 0,
    ) -> dict:
        items, total = await self.repo.list(
            kind=kind,
            status=status,
            target_id=target_id,
            keyword=(keyword or "")[:64] or None,
            limit=limit,
            offset=offset,
        )
        for item in items:
            item.pop("config_json", None)
        return {"items": items, "total": total, "limit": limit, "offset": offset}

    async def find_compare_peer(self, task_id: str) -> dict:
        """为指定任务找同目标、同类型、配置最接近的另一个已完成任务，供一键对比。"""
        task = await self.repo.get(task_id, include_timeseries=False)
        if task is None:
            raise not_found("压测任务不存在")
        candidates, _ = await self.repo.list(
            kind=task.get("kind") or None,
            target_id=task.get("target_id") or None,
            limit=200,
            offset=0,
        )
        picked = pick_compare_peer(task, candidates)
        if picked is None:
            return {
                "task_id": task_id,
                "peer": None,
                "config_diffs": [],
                "exact": False,
                "reason": "没有其他同目标、同类型的已完成任务可直接对比",
            }
        return {"task_id": task_id, **picked}

    async def get_task(self, task_id: str) -> dict:
        runtime = self._runtimes.get(task_id)
        if runtime is not None:
            # 已结束但尚未从运行表移除的短暂窗口：返回完整快照（含 summary / timeseries），避免终态缺字段
            final = bool(getattr(runtime, "_finalized", False)) or runtime.status in TERMINAL_STATUSES
            return runtime.public(live=not final)
        state = self._group_state.get(task_id)
        if state is not None:
            return self._group_public(task_id, live=True)
        task = await self.repo.get(task_id)
        if task is None:
            raise not_found("压测任务不存在")
        if task.get("kind") == "group":
            children, _ = await self.repo.list(parent_id=task_id, limit=500)
            children = sorted(children, key=lambda c: c.get("queue_index") or 0)
            task["children"] = children
        return task

    async def cancel(self, task_id: str) -> dict:
        runtime = self._runtimes.get(task_id)
        if runtime is not None:
            runtime.stop("用户手动取消")
            return {"ok": True, "task_id": task_id, "status": "cancelled"}
        state = self._group_state.get(task_id)
        if state is not None:
            state["cancel"] = True
            current = state.get("current_id")
            if current and current in self._runtimes:
                self._runtimes[current].stop("任务组取消，当前子任务终止")
            for child in state["children"]:
                if child["id"] not in self._runtimes:
                    current_task = await self.repo.get(child["id"])
                    if current_task and current_task["status"] == "queued":
                        await self.repo.update(
                            child["id"],
                            {"status": "skipped", "error_message": "任务组已取消", "finished_at": now_iso()},
                        )
            return {"ok": True, "task_id": task_id, "status": "cancelling"}
        task = await self.repo.get(task_id)
        if task is None:
            raise not_found("压测任务不存在")
        if task["status"] in TERMINAL_STATUSES:
            return {"ok": True, "task_id": task_id, "status": task["status"], "message": "任务已结束"}
        await self.repo.update(
            task_id, {"status": "interrupted", "error_message": "任务已不在运行（可能服务已重启）", "finished_at": now_iso()}
        )
        return {"ok": True, "task_id": task_id, "status": "interrupted"}

    def running_state(self) -> dict:
        active = dict(self._active) if self._active else None
        items = []
        for task_id, runtime in self._runtimes.items():
            if runtime.status == "running":
                item = runtime.public(live=True)
                items.append(item)
        group = None
        if active and active.get("kind") == "group":
            group = self._group_public(active["id"], live=True)
        return {"active": active, "stress": items, "group": group}

    async def shutdown(self) -> None:
        for runtime in list(self._runtimes.values()):
            runtime.stop("服务进程关闭，任务中断", status="interrupted")
        tasks = [task for task in list(self._tasks.values()) if not task.done()]
        for task in tasks:
            task.cancel()
        for task in tasks:
            try:
                await task
            except (asyncio.CancelledError, Exception):
                pass
        # 兜底：异常路径仍留在运行期表里的任务，关库前用 shield 补写中断状态
        for runtime in list(self._runtimes.values()):
            await self._persist_runtime_safe(runtime, status="interrupted")
        await asyncio.sleep(0)
