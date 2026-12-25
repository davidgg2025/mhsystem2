"""演示模式预置数据。

演示数据写入独立的 `data/demo/` 数据作用域，覆盖目标、拨测策略/计划/记录、
压测任务与报告、监测样本/事件、异常闭环、体验会话、审计与运营报告。
所有时间基于写入时刻相对生成，避免把演示数据误认为真实生产数据；
演示计划默认暂停、监测不自动启动，避免离线环境主动发起真实请求。
"""

from __future__ import annotations

import asyncio
import json
import math
import random
from datetime import datetime, timedelta
from pathlib import Path

from ..core.config import MODE_DEMO, AppConfig
from ..core.timeutil import time_slot_for
from ..db.database import Database
from ..repositories.chat import ChatRepository
from ..repositories.dials import DialRepository
from ..repositories.incidents import IncidentRepository
from ..repositories.monitor import MonitorRepository
from ..repositories.plans import PlanRepository, StrategyRepository
from ..repositories.stress import StressRepository
from ..repositories.targets import TargetRepository
from .monitor import compute_health_score, decide_status
from .operations import OperationsService
from .operations_report import render_operations_html
from .recommendations import RULE_VERSION, build_recommendations
from .report import write_stress_report
from .settings_service import SettingsService, validate_slo

DEMO_TARGET_VLLM = "demo-tg-vllm"
DEMO_TARGET_SGLANG = "demo-tg-sglang"
DEMO_TARGET_OLLAMA = "demo-tg-ollama"
DEMO_STRATEGY_TARGET = "demo-strategy-target"
DEMO_STRATEGY_COLD = "demo-strategy-cold"
DEMO_PLAN_DAILY = "demo-plan-daily"
DEMO_PLAN_INTERVAL = "demo-plan-interval"


def _iso(dt: datetime) -> str:
    return dt.replace(microsecond=0).isoformat(timespec="seconds")


def _slot(dt: datetime) -> str:
    return time_slot_for(dt)


def _write_text(path: Path, text: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text, encoding="utf-8")


async def demo_has_data(db: Database) -> bool:
    """演示作用域是否已有数据（任一主要表非空即视为已初始化，避免用户清空目标后被误判为空库）。"""
    row = await db.fetchone(
        """SELECT (
            (SELECT COUNT(*) FROM targets) + (SELECT COUNT(*) FROM dial_records) +
            (SELECT COUNT(*) FROM stress_tasks) + (SELECT COUNT(*) FROM monitor_samples) +
            (SELECT COUNT(*) FROM incidents)
        ) AS c"""
    )
    return bool(row and int(row["c"] or 0) > 0)


# ---------------- 目标 ----------------
def _target_payloads(now: datetime) -> list[dict]:
    probed = _iso(now - timedelta(hours=2))
    return [
        {
            "id": DEMO_TARGET_VLLM,
            "name": "演示 · Qwen2.5-72B（vLLM 集群）",
            "base_url": "http://127.0.0.1:8001/v1",
            "model": "Qwen2.5-72B-Instruct",
            "gpu_count": 8,
            "gpu_count_confirmed": True,
            "gpu_model": "H800 80GB",
            "vram_per_gpu_gb": 80,
            "tensor_parallel": 8,
            "quantization": "FP8",
            "max_model_len": 32768,
            "max_model_len_source": "probe",
            "timeout_sec": 60,
            "metrics_url": "http://127.0.0.1:8001/metrics",
            "metrics_enabled": True,
            "vision_supported": False,
            "capabilities": {
                "provider": "vllm",
                "provider_effective": "vllm",
                "probed_at": probed,
                "models": ["Qwen2.5-72B-Instruct"],
                "supports_metrics": True,
                "supports_health": True,
                "supports_inference": True,
            },
            "notes": "演示数据：默认指向本地 mock-vLLM（127.0.0.1:8001），仅用于页面展示；演示模式下不会主动发起真实请求。",
            "last_probe_at": probed,
        },
        {
            "id": DEMO_TARGET_SGLANG,
            "name": "演示 · DeepSeek-V3（SGLang）",
            "base_url": "http://127.0.0.1:8002/v1",
            "model": "DeepSeek-V3",
            "gpu_count": 8,
            "gpu_count_confirmed": True,
            "gpu_model": "H800 80GB",
            "vram_per_gpu_gb": 80,
            "tensor_parallel": 8,
            "quantization": "FP8",
            "max_model_len": 65536,
            "max_model_len_source": "probe",
            "timeout_sec": 60,
            "metrics_url": "http://127.0.0.1:8002/metrics",
            "metrics_enabled": True,
            "vision_supported": False,
            "capabilities": {
                "provider": "sglang",
                "provider_effective": "sglang",
                "probed_at": probed,
                "models": ["DeepSeek-V3"],
                "supports_metrics": True,
                "supports_health": True,
                "supports_inference": True,
            },
            "notes": "演示数据：SGLang 推理节点，当前演示为亚健康（KV Cache 偏高），仅用于展示。",
            "last_probe_at": probed,
        },
        {
            "id": DEMO_TARGET_OLLAMA,
            "name": "演示 · Llama-3.1-8B（Ollama 边缘节点）",
            "base_url": "http://127.0.0.1:11434/v1",
            "model": "llama3.1:8b",
            "gpu_count": 1,
            "gpu_count_confirmed": True,
            "gpu_model": "RTX 4090 24GB",
            "vram_per_gpu_gb": 24,
            "tensor_parallel": 1,
            "quantization": "Q4_K_M",
            "max_model_len": 8192,
            "max_model_len_source": "probe",
            "timeout_sec": 30,
            "metrics_url": "",
            "metrics_enabled": False,
            "vision_supported": False,
            "capabilities": {
                "provider": "ollama",
                "provider_effective": "ollama",
                "probed_at": probed,
                "models": ["llama3.1:8b"],
                "supports_metrics": False,
                "supports_health": False,
                "supports_inference": True,
            },
            "notes": "演示数据：边缘节点，演示当前处于离线状态，用于展示异常闭环与 MTTR。",
            "last_probe_at": probed,
        },
    ]


# ---------------- 拨测 ----------------
def _dial_specs(now: datetime) -> list[dict]:
    refs = [
        (DEMO_TARGET_VLLM, 4, "Qwen2.5-72B-Instruct", 8, "Qwen2.5-72B-Instruct / FP8"),
        (DEMO_TARGET_SGLANG, 4, "DeepSeek-V3", 8, "DeepSeek-V3 / FP8"),
        (DEMO_TARGET_OLLAMA, 2, "llama3.1:8b", 1, "llama3.1:8b / Q4_K_M"),
    ]
    specs: list[dict] = []

    def add(target_ref, minutes: float, *, status="success", scenario="target", trigger="manual"):
        tid, conc, model, gpu, version = target_ref
        specs.append(
            {
                "target_id": tid,
                "model_name": model,
                "gpu_count": gpu,
                "gpu_count_confirmed": True,
                "concurrency": conc,
                "status": status,
                "scenario": scenario,
                "trigger": trigger,
                "when": now - timedelta(minutes=minutes),
                "target_version": version,
            }
        )

    vllm, sglang, ollama = refs
    for minutes, scenario, trigger in (
        (30, "target", "manual"),
        (180, "target", "plan"),
        (330, "cold", "manual"),
        (480, "target", "plan"),
        (660, "target", "manual"),
        (900, "cold", "manual"),
        (1140, "target", "plan"),
        (1320, "target", "manual"),
    ):
        add(vllm, minutes, scenario=scenario, trigger=trigger)
    for day in range(2, 8):
        add(vllm, day * 1440 + 120, scenario="target", trigger="plan")
        if day % 2 == 0:
            add(vllm, day * 1440 + 480, scenario="cold", trigger="manual")

    for minutes, status in (
        (90, "success"),
        (270, "success"),
        (450, "success"),
        (630, "success"),
        (840, "partial"),
        (1080, "success"),
        (1260, "success"),
    ):
        add(sglang, minutes, status=status, scenario="target", trigger="plan" if minutes % 360 == 90 else "manual")
    for day in range(2, 8):
        add(sglang, day * 1440 + 300, status="success", scenario="target", trigger="plan")

    add(ollama, 22, status="failed", scenario="cold", trigger="manual")
    for minutes, scenario in ((150, "target"), (360, "cold"), (720, "target"), (1200, "cold")):
        add(ollama, minutes, scenario=scenario, trigger="manual")
    for day in range(2, 8):
        add(ollama, day * 1440 + 240, scenario="cold", trigger="plan")

    specs.sort(key=lambda item: item["when"])
    return specs


def _build_dial_record(idx: int, spec: dict, target: dict, targets_by_id: dict, rnd: random.Random) -> dict:
    when: datetime = spec["when"]
    status = spec["status"]
    concurrency = int(spec["concurrency"])
    gpu = max(1, int(spec["gpu_count"] or 1))
    scenario = spec["scenario"]
    input_tokens = 2048 if spec["target_id"] != DEMO_TARGET_OLLAMA else 1024
    max_tokens = 64 if spec["target_id"] != DEMO_TARGET_OLLAMA else 32
    total = concurrency
    failed = status == "failed"
    success = 0 if failed else (max(1, total - 1) if status == "partial" else total)
    success_rate = round(success / total * 100.0, 2) if total else 0.0
    duration_ms = round(rnd.uniform(2500, 6200) if failed else rnd.uniform(900, 2100), 1)
    duration_sec = duration_ms / 1000.0
    qps = round(success / duration_sec, 3) if success and duration_sec > 0 else 0.0
    base_ttft = 420.0 if spec["target_id"] == DEMO_TARGET_VLLM else (
        560.0 if spec["target_id"] == DEMO_TARGET_SGLANG else 240.0
    )
    theory = 60.0 if scenario == "target" else 0.0
    target_hit = 60.0 if scenario == "target" else None

    if failed:
        ttft_p50 = ttft_p95 = ttft_p99 = None
        tpot_p50 = tpot_p95 = tpot_p99 = None
        e2e_p50 = e2e_p95 = e2e_p99 = None
        prompt_total = completion_total = cached_total = 0
        generation_tps = per_gpu_gen = per_gpu_prompt = per_gpu_rps = None
        actual = prometheus = deviation = None
        actual_source = None
        diagnostics = [
            f"本轮 {total} 个请求全部失败（timeout×{total}），请检查目标服务是否存活、端口是否可达以及超时配置。",
        ]
        requests = [
            {
                "index": i + 1,
                "success": False,
                "latency_ms": duration_ms,
                "error_type": "timeout",
                "error_message": "请求超时（演示数据）",
                "token_source": None,
            }
            for i in range(total)
        ]
        error_summary = {"timeout": total}
        error_messages = {"timeout": "请求超时（演示数据）"}
    else:
        jitter = rnd.uniform(-0.08, 0.12)
        ttft_p50 = round(base_ttft * (1 + jitter), 1)
        ttft_p95 = round(ttft_p50 * 1.32, 1)
        ttft_p99 = round(ttft_p95 * 1.14, 1)
        tpot_p50 = round(rnd.uniform(17.0, 24.0), 2)
        tpot_p95 = round(tpot_p50 * 1.3, 2)
        tpot_p99 = round(tpot_p95 * 1.15, 2)
        e2e_p50 = round(ttft_p50 + tpot_p50 * 42.0, 1)
        e2e_p95 = round(e2e_p50 * 1.28, 1)
        e2e_p99 = round(e2e_p95 * 1.15, 1)
        if theory:
            actual = round(max(0.0, theory + rnd.uniform(-2.8, 1.4)), 2)
            prometheus = round(max(0.0, actual + rnd.uniform(-0.8, 0.8)), 2)
            actual_source = "both"
        else:
            actual = round(rnd.uniform(0.0, 3.0), 2)
            prometheus = None
            actual_source = "response_usage"
        deviation = round(actual - theory, 2) if actual is not None else None
        prompt_total = success * input_tokens
        completion_total = success * (48 if max_tokens >= 64 else 24)
        cached_total = int(prompt_total * (actual / 100.0)) if actual is not None else 0
        generation_tps = round(completion_total / duration_sec, 3) if completion_total else 0.0
        per_gpu_gen = round(generation_tps / gpu, 3)
        per_gpu_prompt = round(prompt_total / duration_sec / gpu, 3)
        per_gpu_rps = round(qps / gpu, 3)
        error_summary = {"timeout": total - success} if status == "partial" else {}
        error_messages = {"timeout": "请求超时（演示数据）"} if status == "partial" else {}
        diagnostics = ["预热 1 次已完成，缓存前缀已就绪。"]
        if status == "partial":
            diagnostics.append("本轮存在失败请求（timeout×1），请检查错误分类与目标服务状态。")
        if actual is not None and theory and abs(actual - theory) > 3:
            diagnostics.append(f"实际命中率与理论值偏差 {round(actual - theory, 2)} 个百分点，请确认缓存前缀是否一致。")
        requests = []
        for i in range(total):
            ok = i < success
            item = {
                "index": i + 1,
                "success": ok,
                "latency_ms": round(duration_ms / max(1, total), 1),
                "token_source": "usage" if ok else None,
            }
            if ok:
                item.update(
                    {
                        "ttft_ms": ttft_p50,
                        "tpot_ms": tpot_p50,
                        "prompt_tokens": input_tokens,
                        "completion_tokens": 48 if max_tokens >= 64 else 24,
                        "cached_tokens": int(input_tokens * (actual / 100.0)) if actual is not None else 0,
                        "output_preview": "演示数据：这是模型回复的示例片段，用于展示输出预览。",
                    }
                )
            else:
                item.update({"error_type": "timeout", "error_message": "请求超时（演示数据）"})
            requests.append(item)

    snapshot = {
        "available": True,
        "metrics": {
            "kv_cache_usage_perc": 0.42 if spec["target_id"] != DEMO_TARGET_OLLAMA else None,
            "num_requests_waiting": 2 if spec["target_id"] != DEMO_TARGET_OLLAMA else 0,
            "request_queue_time_avg_s": 0.08,
            "avg_generation_throughput_toks_per_s": generation_tps or 0.0,
            "ttft_avg_s": round((ttft_p50 or 0) / 1000.0, 3),
            "itl_avg_s": round((tpot_p50 or 0) / 1000.0, 4),
            "e2e_latency_avg_s": round((e2e_p50 or 0) / 1000.0, 3),
        },
        "histograms": {},
        "groups": {},
        "cache_config": {"block_size": 16, "enable_prefix_caching": True},
    }
    return {
        "id": f"demo-dial-{idx:03d}",
        "target_id": spec["target_id"],
        "target_name": target["name"],
        "model_name": spec["model_name"],
        "gpu_count": gpu,
        "gpu_count_confirmed": True,
        "concurrency": concurrency,
        "stream": True,
        "cache_scenario": scenario,
        "target_hit_rate": target_hit,
        "theoretical_hit_rate": theory,
        "actual_hit_rate": actual,
        "actual_hit_rate_source": actual_source,
        "theoretical_hit_rate_estimated": False,
        "prometheus_hit_rate": prometheus,
        "deviation_pp": deviation,
        "status": status,
        "success_count": success,
        "total_count": total,
        "success_rate": success_rate,
        "qps": qps,
        "duration_ms": duration_ms,
        "ttft_p50_ms": ttft_p50,
        "ttft_p95_ms": ttft_p95,
        "ttft_p99_ms": ttft_p99,
        "tpot_p50_ms": tpot_p50,
        "tpot_p95_ms": tpot_p95,
        "tpot_p99_ms": tpot_p99,
        "e2e_p50_ms": e2e_p50,
        "e2e_p95_ms": e2e_p95,
        "e2e_p99_ms": e2e_p99,
        "prompt_tokens_total": prompt_total,
        "completion_tokens_total": completion_total,
        "cached_tokens_total": cached_total,
        "cached_tokens_samples": success,
        "generation_tps": generation_tps,
        "per_gpu_gen_tps": per_gpu_gen,
        "per_gpu_prompt_tps": per_gpu_prompt,
        "per_gpu_rps": per_gpu_rps,
        "time_slot": _slot(when),
        "trigger_source": spec["trigger"],
        "image_count": 0,
        "image_bytes": 0,
        "image_ids": [],
        "input_tokens_target": input_tokens,
        "max_tokens": max_tokens,
        "temperature": 0.0,
        "ignore_eos": True,
        "warmup_count": 1,
        "block_size": 16,
        "token_source": "usage" if success else None,
        "error_summary": error_summary,
        "error_messages": error_messages,
        "server_metrics_before": snapshot,
        "server_metrics_after": snapshot,
        "requests": requests,
        "diagnostics": diagnostics,
        "created_at": _iso(when),
    }


# ---------------- 压测 ----------------
def _stress_timeseries(seed: int, duration: int, base_ttft: float, base_qps: float, base_hit: float, success_rate: float) -> list[dict]:
    rnd = random.Random(seed)
    rows: list[dict] = []
    for t in range(duration + 1):
        rows.append(
            {
                "t": t,
                "ttft_p50_ms": round(base_ttft * 0.62 * (1 + rnd.uniform(-0.05, 0.05)), 1),
                "ttft_p95_ms": round(base_ttft * (1 + rnd.uniform(-0.06, 0.08)), 1),
                "tpot_p95_ms": round(rnd.uniform(22.0, 34.0), 2),
                "qps": round(base_qps * (1 + rnd.uniform(-0.04, 0.04)), 3),
                "actual_hit_rate": round(max(0.0, base_hit + rnd.uniform(-1.5, 1.5)), 2),
                "success_rate": round(max(0.0, success_rate - abs(rnd.uniform(0.0, 0.5))), 2),
            }
        )
    return rows


def _stress_profiles(now: datetime) -> list[dict]:
    base = {
        "stream": True,
        "input_tokens": 2048,
        "max_tokens": 128,
        "hit_rate": 60.0,
        "warmup_count": 1,
        "block_size": 16,
        "ramp_up_sec": 0,
        "qps_limit": None,
    }
    return [
        {
            "id": "demo-stress-001",
            "name": "演示 · 并发 4 基线压测",
            "status": "success",
            "concurrency": 4,
            "duration_sec": 62.0,
            "total_count": 480,
            "success_count": 480,
            "started_at": now - timedelta(days=2, hours=1),
            "ttft": (420.0, 680.0, 780.0),
            "tpot": (19.8, 25.6, 29.1),
            "e2e": (3150.0, 4020.0, 4780.0),
            "generation_tps": 612.4,
            "theoretical": 60.0,
            "actual": 58.7,
            "prometheus": 58.9,
            "token_source": "usage",
            "error_summary": {},
            "sample_count": 480,
            "degraded": False,
            "config": {**base, "concurrency": 4},
            "diagnostics": [
                {"severity": "info", "title": "样本量充足", "detail": "480 个请求达到最小样本量要求，结论可作为基线。"}
            ],
            "recommendation": {},
        },
        {
            "id": "demo-stress-002",
            "name": "演示 · 并发 8 扩容评估",
            "status": "success",
            "concurrency": 8,
            "duration_sec": 69.0,
            "total_count": 960,
            "success_count": 956,
            "started_at": now - timedelta(days=1, hours=2),
            "ttft": (610.0, 980.0, 1180.0),
            "tpot": (21.4, 28.8, 33.2),
            "e2e": (4300.0, 5600.0, 6500.0),
            "generation_tps": 1074.2,
            "theoretical": 60.0,
            "actual": 57.1,
            "prometheus": 57.4,
            "token_source": "usage",
            "error_summary": {"timeout": 4},
            "sample_count": 960,
            "degraded": False,
            "config": {**base, "concurrency": 8},
            "diagnostics": [
                {"severity": "info", "title": "样本量充足", "detail": "960 个请求达到最小样本量要求。"},
                {"severity": "warning", "title": "少量超时失败", "detail": "4 个请求超时，成功率 99.6%，仍高于默认 SLO 95%。"},
            ],
            "recommendation": {},
        },
        {
            "id": "demo-stress-003",
            "name": "演示 · 并发 16 峰值探测",
            "status": "partial",
            "concurrency": 16,
            "duration_sec": 64.0,
            "total_count": 1000,
            "success_count": 942,
            "started_at": now - timedelta(hours=6),
            "ttft": (1080.0, 1850.0, 2350.0),
            "tpot": (26.0, 39.5, 48.0),
            "e2e": (7200.0, 9800.0, 12000.0),
            "generation_tps": 1020.5,
            "theoretical": 60.0,
            "actual": 55.4,
            "prometheus": 55.9,
            "token_source": "usage",
            "error_summary": {"timeout": 58},
            "sample_count": 1000,
            "degraded": True,
            "config": {**base, "concurrency": 16, "max_tokens": 192},
            "diagnostics": [
                {"severity": "warning", "title": "成功率低于 SLO", "detail": "成功率 94.2%，低于默认 SLO 95%，已出现 58 次超时。"},
                {"severity": "warning", "title": "延迟显著上升", "detail": "TTFT P95 升至 1850ms，较并发 8 上升约 89%，接近排队拐点。"},
            ],
            "recommendation": {
                "best_concurrency": 8,
                "max_safe_concurrency": 8,
                "knee": {"concurrency": 8},
                "per_gpu": {"best_concurrency_per_gpu": 1.0},
                "reasons": [
                    "并发从 8 提升到 16 后，每卡输出吞吐仅提升约 6%，TTFT P95 上升约 89%，判断 8 并发附近为吞吐拐点。",
                    "并发 16 时成功率 94.2%，低于默认 SLO 95%。",
                ],
                "suggestions": [
                    "生产建议以并发 8 作为常态上限，峰值流量先经排队削峰或水平扩容。",
                    "若必须使用并发 16，请先排查超时错误并评估 KV Cache 容量。",
                ],
            },
        },
    ]


def _stress_task_record(profile: dict, target: dict, now: datetime) -> dict:
    started: datetime = profile["started_at"]
    duration = float(profile["duration_sec"])
    finished = started + timedelta(seconds=duration)
    concurrency = int(profile["concurrency"])
    total = int(profile["total_count"])
    success = int(profile["success_count"])
    gpu = max(1, int(target["gpu_count"] or 1))
    input_tokens = int(profile["config"]["input_tokens"])
    max_tokens = int(profile["config"]["max_tokens"])
    prompt_total = total * input_tokens
    completion_total = round(float(profile["generation_tps"]) * duration)
    cached_total = int(prompt_total * (float(profile["actual"]) / 100.0))
    qps = round(success / duration, 3)
    generation_tps = round(completion_total / duration, 3)
    actual = float(profile["actual"])
    theoretical = float(profile["theoretical"])
    summary = {
        "status": profile["status"],
        "total_count": total,
        "success_count": success,
        "success_rate": round(success / total * 100.0, 2),
        "qps": qps,
        "duration_ms": round(duration * 1000, 1),
        "generation_tps": generation_tps,
        "per_gpu_gen_tps": round(generation_tps / gpu, 3),
        "per_gpu_prompt_tps": round(prompt_total / duration / gpu, 3),
        "per_gpu_rps": round(qps / gpu, 3),
        "ttft_p50_ms": profile["ttft"][0],
        "ttft_p95_ms": profile["ttft"][1],
        "ttft_p99_ms": profile["ttft"][2],
        "tpot_p50_ms": profile["tpot"][0],
        "tpot_p95_ms": profile["tpot"][1],
        "tpot_p99_ms": profile["tpot"][2],
        "e2e_p50_ms": profile["e2e"][0],
        "e2e_p95_ms": profile["e2e"][1],
        "e2e_p99_ms": profile["e2e"][2],
        "prompt_tokens_total": prompt_total,
        "completion_tokens_total": completion_total,
        "cached_tokens_total": cached_total,
        "theoretical_hit_rate": theoretical,
        "theoretical_hit_rate_estimated": False,
        "actual_hit_rate": actual,
        "actual_hit_rate_source": "both",
        "prometheus_hit_rate": profile["prometheus"],
        "deviation_pp": round(actual - theoretical, 2),
        "token_source": profile["token_source"],
        "error_summary": profile["error_summary"],
        "circuit_breaker": {"enabled": False, "triggered": False},
        "sample_count": total,
        "recommendation": profile["recommendation"],
    }
    metrics_after = {
        "kv_cache_usage_perc": 0.42 if concurrency <= 4 else (0.61 if concurrency <= 8 else 0.88),
        "num_requests_waiting": 1 if concurrency <= 4 else (4 if concurrency <= 8 else 18),
        "request_queue_time_avg_s": 0.08 if concurrency <= 4 else (0.21 if concurrency <= 8 else 1.35),
        "avg_generation_throughput_toks_per_s": generation_tps,
        "ttft_avg_s": round(profile["ttft"][0] / 1000.0, 3),
        "itl_avg_s": round(profile["tpot"][0] / 1000.0, 4),
        "e2e_latency_avg_s": round(profile["e2e"][0] / 1000.0, 3),
        "request_prompt_tokens_avg": input_tokens,
        "request_generation_tokens_avg": round(completion_total / max(1, success), 1),
        "iteration_tokens_avg": 3.2,
        "num_preemptions_total": 0 if concurrency <= 8 else 2,
        "cache_block_size": 16,
        "process_resident_memory_bytes": 1.2e11,
    }
    server_metrics = {
        "before": {"available": True, "metrics": {**metrics_after, "kv_cache_usage_perc": 0.18}},
        "after": {
            "available": True,
            "metrics": metrics_after,
            "histograms": {},
            "groups": {"request_success_by_reason": {"stop": success, "length": 0}},
            "cache_config": {"block_size": 16, "enable_prefix_caching": True},
        },
    }
    return {
        "id": profile["id"],
        "kind": "single",
        "parent_id": None,
        "queue_index": 0,
        "name": profile["name"],
        "target_id": target["id"],
        "target_name": target["name"],
        "model_name": target["model"],
        "gpu_count": gpu,
        "gpu_count_confirmed": True,
        "status": profile["status"],
        "config": {**profile["config"], "target_version": f"{target['model']} / {target.get('quantization') or 'FP16'}"},
        "summary": summary,
        "timeseries": _stress_timeseries(
            profile["id"],
            int(duration),
            profile["ttft"][1],
            qps,
            actual,
            summary["success_rate"],
        ),
        "server_metrics": server_metrics,
        "diagnostics": profile["diagnostics"],
        "recommendation": profile["recommendation"],
        "children": [],
        "sample_count": profile["sample_count"],
        "sample_sufficient": True,
        "degraded": profile["degraded"],
        "circuit_breaker": {"enabled": False},
        "error_message": "",
        "concurrency": concurrency,
        "input_tokens": input_tokens,
        "max_tokens": max_tokens,
        "hit_rate": float(profile["config"]["hit_rate"]),
        "duration_sec": duration,
        "started_at": _iso(started),
        "finished_at": _iso(finished),
        "created_at": _iso(started),
        "time_slot": _slot(started),
        "report_html_path": "",
        "report_csv_path": "",
    }


# ---------------- 监测样本与事件 ----------------
def _monitor_profile(target_id: str, minutes_ago: float) -> str:
    if target_id == DEMO_TARGET_OLLAMA:
        if minutes_ago <= 25 or 1450 <= minutes_ago <= 1495:
            return "offline"
        return "healthy"
    if target_id == DEMO_TARGET_SGLANG:
        if minutes_ago <= 18 or 1560 <= minutes_ago <= 1620:
            return "degraded"
        return "healthy"
    if 2830 <= minutes_ago <= 2880:
        return "abnormal"
    return "healthy"


def _monitor_metrics(profile: str, target_id: str, step: int, rnd: random.Random) -> tuple[dict, dict, bool, float | None, bool, float | None, float | None]:
    """返回 metrics / derived / health_ok / health_latency_ms / inference_ok / throughput / tps。"""
    wave = math.sin(step / 7.0)
    if profile == "offline":
        return (
            {},
            {"load_state": "unknown", "server": {}},
            False,
            None,
            False,
            None,
            None,
        )
    if profile == "abnormal":
        kv = round(0.95 + 0.01 * wave, 4)
        waiting = 16
        throughput = round(620.0 + 80.0 * rnd.uniform(-0.2, 0.2), 2)
        latency = round(2500.0 + rnd.uniform(-80, 120), 2)
        inference_ok = False
        health_ok = True
    elif profile == "degraded":
        kv = round(0.92 + 0.01 * wave, 4)
        waiting = 9
        throughput = round(780.0 + 60.0 * rnd.uniform(-0.2, 0.2), 2)
        latency = round(430.0 + rnd.uniform(-30, 40), 2)
        inference_ok = True
        health_ok = True
    else:
        if target_id == DEMO_TARGET_VLLM:
            kv = round(0.42 + 0.06 * wave, 4)
            waiting = 2
            throughput = round(1600.0 + 180.0 * wave + rnd.uniform(-60, 60), 2)
            latency = round(150.0 + rnd.uniform(-25, 30), 2)
        elif target_id == DEMO_TARGET_SGLANG:
            kv = round(0.55 + 0.07 * wave, 4)
            waiting = 4
            throughput = round(1100.0 + 120.0 * wave + rnd.uniform(-40, 40), 2)
            latency = round(190.0 + rnd.uniform(-30, 35), 2)
        else:
            kv = round(0.35 + 0.05 * wave, 4)
            waiting = 1 if wave > 0 else 0
            throughput = round(170.0 + 20.0 * wave + rnd.uniform(-8, 8), 2)
            latency = round(220.0 + rnd.uniform(-35, 45), 2)
        inference_ok = True
        health_ok = True
    ttft_ms = latency + 260.0
    e2e_ms = ttft_ms + 3200.0
    metrics = {
        "kv_cache_usage_perc": kv,
        "num_requests_waiting": waiting,
        "num_requests_running": max(1, waiting),
        "avg_generation_throughput_toks_per_s": throughput,
        "ttft_avg_s": round(ttft_ms / 1000.0, 3),
        "ttft_p95_s": round(ttft_ms * 1.35 / 1000.0, 3),
        "e2e_latency_avg_s": round(e2e_ms / 1000.0, 3),
        "request_queue_time_avg_s": round(waiting * 0.02, 3),
        "itl_avg_s": round(0.021, 4),
    }
    load_state = "active" if (step == 0 or step % 12) else "idle"
    request_qps = round(max(0.0, throughput / 220.0), 4)
    derived = {
        "kv_cache_usage_perc": kv,
        "num_requests_waiting": waiting,
        "num_requests_running": max(1, waiting),
        "avg_generation_throughput_toks_per_s": throughput,
        "load_state": load_state,
        "generation_tps": round(throughput * 0.48, 3),
        "request_qps": request_qps,
        "prompt_tps": round(request_qps * 2048, 2),
        "http_qps": round(request_qps, 4),
        "window_sec": 15.0,
        "load_note": "" if load_state == "active" else "窗口内无新增调用",
        "server": {},
    }
    return metrics, derived, health_ok, latency, inference_ok, throughput, request_qps


async def _seed_monitor(
    db: Database,
    targets: list[dict],
    now: datetime,
) -> dict:
    monitor_repo = MonitorRepository(db)
    slo = validate_slo({})
    result: dict = {"samples": 0, "latest": {}, "first_offline": {}}
    rnd = random.Random(20261227)
    steps = 288  # 3 天，每 15 分钟一个样本
    for target in targets:
        history: list[float] = []
        failures = 0
        latest_payload: dict = {}
        first_offline_ts: str | None = None
        for step in range(steps, -1, -1):
            minutes_ago = step * 15 + 3
            when = now - timedelta(minutes=minutes_ago)
            profile = _monitor_profile(target["id"], minutes_ago)
            metrics, derived, health_ok, latency, inference_ok, throughput, _qps = _monitor_metrics(
                profile, target["id"], step, rnd
            )
            if throughput is not None:
                history.append(float(throughput))
                history = history[-10:]
            if health_ok:
                failures = 0
            else:
                failures += 1
            score_info = compute_health_score(
                health_ok=health_ok,
                health_latency_ms=latency,
                metrics=metrics,
                slo=slo,
                inference_ok=inference_ok,
                throughput_history=list(history),
                learning=False,
                load={"load_state": derived.get("load_state")},
            )
            status = decide_status(
                score=score_info["score"],
                health_ok=health_ok,
                consecutive_failures=failures,
                learning=False,
            )
            sample = {
                "target_id": target["id"],
                "ts": _iso(when),
                "time_slot": _slot(when),
                "health_ok": health_ok,
                "health_latency_ms": latency,
                "inference_ok": inference_ok,
                "inference_latency_ms": None if inference_ok is None else round(latency or 0, 2),
                "metrics": metrics,
                "derived": derived,
                "score": score_info["score"],
                "status": status,
                "score_detail": score_info,
                "during_stress": False,
            }
            await monitor_repo.add_sample(sample)
            result["samples"] += 1
            if minutes_ago <= 18:
                latest_payload = sample
            if target["id"] == DEMO_TARGET_OLLAMA and minutes_ago <= 25 and first_offline_ts is None:
                first_offline_ts = sample["ts"]
        result["latest"][target["id"]] = latest_payload
        if target["id"] == DEMO_TARGET_OLLAMA:
            result["first_offline"][target["id"]] = first_offline_ts or _iso(now - timedelta(minutes=25))
    return result


async def _seed_monitor_events_and_incidents(
    db: Database,
    targets_by_id: dict[str, dict],
    monitor_info: dict,
    dial_records: list[dict],
    now: datetime,
) -> None:
    monitor_repo = MonitorRepository(db)
    incidents_repo = IncidentRepository(db)

    def at(minutes_ago: float) -> datetime:
        return now - timedelta(minutes=minutes_ago)

    def latest_score(tid: str) -> float | None:
        payload = monitor_info["latest"].get(tid) or {}
        return payload.get("score")

    # 监测事件
    events: dict[str, dict] = {}
    offline_started = monitor_info["first_offline"].get(DEMO_TARGET_OLLAMA) or _iso(at(25))
    events["ollama_offline_open"] = await monitor_repo.create_event(
        {
            "id": "demo-evt-ollama-offline-open",
            "target_id": DEMO_TARGET_OLLAMA,
            "target_name": targets_by_id[DEMO_TARGET_OLLAMA]["name"],
            "kind": "offline",
            "severity": "critical",
            "status": "open",
            "title": "目标离线",
            "detail": {
                "status": "offline",
                "score": latest_score(DEMO_TARGET_OLLAMA),
                "health_ok": False,
                "consecutive_failures": 3,
            },
            "started_at": offline_started,
            "during_stress": False,
            "time_slot": _slot(at(25)),
        }
    )
    events["ollama_offline_closed"] = await monitor_repo.create_event(
        {
            "id": "demo-evt-ollama-offline-closed",
            "target_id": DEMO_TARGET_OLLAMA,
            "target_name": targets_by_id[DEMO_TARGET_OLLAMA]["name"],
            "kind": "offline",
            "severity": "critical",
            "status": "closed",
            "title": "目标离线（已恢复）",
            "detail": {
                "status": "offline",
                "health_ok": False,
                "close_reason": "探活恢复，当前状态：健康",
            },
            "started_at": _iso(at(1495)),
            "ended_at": _iso(at(1450)),
            "duration_sec": 45 * 60,
            "during_stress": False,
            "time_slot": _slot(at(1495)),
        }
    )
    events["sglang_kv_open"] = await monitor_repo.create_event(
        {
            "id": "demo-evt-sglang-kv-open",
            "target_id": DEMO_TARGET_SGLANG,
            "target_name": targets_by_id[DEMO_TARGET_SGLANG]["name"],
            "kind": "threshold_kv",
            "severity": "warning",
            "status": "open",
            "title": "KV Cache 使用率超过阈值",
            "detail": {"kv_cache_usage_perc": 0.92, "threshold": 0.9},
            "started_at": _iso(at(18)),
            "during_stress": False,
            "time_slot": _slot(at(18)),
        }
    )
    events["sglang_kv_closed"] = await monitor_repo.create_event(
        {
            "id": "demo-evt-sglang-kv-closed",
            "target_id": DEMO_TARGET_SGLANG,
            "target_name": targets_by_id[DEMO_TARGET_SGLANG]["name"],
            "kind": "threshold_kv",
            "severity": "warning",
            "status": "closed",
            "title": "KV Cache 使用率超过阈值（已恢复）",
            "detail": {
                "kv_cache_usage_perc": 0.93,
                "threshold": 0.9,
                "close_reason": "KV Cache 使用率回落到阈值以下",
            },
            "started_at": _iso(at(1620)),
            "ended_at": _iso(at(1560)),
            "duration_sec": 60 * 60,
            "during_stress": False,
            "time_slot": _slot(at(1620)),
        }
    )
    events["vllm_status_closed"] = await monitor_repo.create_event(
        {
            "id": "demo-evt-vllm-status-closed",
            "target_id": DEMO_TARGET_VLLM,
            "target_name": targets_by_id[DEMO_TARGET_VLLM]["name"],
            "kind": "status",
            "severity": "warning",
            "status": "closed",
            "title": "健康状态异常（已恢复）",
            "detail": {
                "status": "abnormal",
                "previous_status": "healthy",
                "close_reason": "健康分恢复到正常范围",
            },
            "started_at": _iso(at(2880)),
            "ended_at": _iso(at(2830)),
            "duration_sec": 50 * 60,
            "during_stress": False,
            "time_slot": _slot(at(2880)),
        }
    )
    events["vllm_kv_closed"] = await monitor_repo.create_event(
        {
            "id": "demo-evt-vllm-kv-closed",
            "target_id": DEMO_TARGET_VLLM,
            "target_name": targets_by_id[DEMO_TARGET_VLLM]["name"],
            "kind": "threshold_kv",
            "severity": "warning",
            "status": "closed",
            "title": "KV Cache 使用率超过阈值（已恢复）",
            "detail": {"kv_cache_usage_perc": 0.95, "threshold": 0.9, "close_reason": "KV Cache 使用率回落到阈值以下"},
            "started_at": _iso(at(2880)),
            "ended_at": _iso(at(2830)),
            "duration_sec": 50 * 60,
            "during_stress": False,
            "time_slot": _slot(at(2880)),
        }
    )
    events["vllm_queue_closed"] = await monitor_repo.create_event(
        {
            "id": "demo-evt-vllm-queue-closed",
            "target_id": DEMO_TARGET_VLLM,
            "target_name": targets_by_id[DEMO_TARGET_VLLM]["name"],
            "kind": "threshold_queue",
            "severity": "warning",
            "status": "closed",
            "title": "排队请求数超过阈值（已恢复）",
            "detail": {"num_requests_waiting": 16, "threshold": 10, "close_reason": "排队请求数回落到阈值以下"},
            "started_at": _iso(at(2880)),
            "ended_at": _iso(at(2830)),
            "duration_sec": 50 * 60,
            "during_stress": False,
            "time_slot": _slot(at(2880)),
        }
    )

    # 异常记录
    failed_dial = next((r for r in reversed(dial_records) if r["status"] == "failed"), None)
    partial_dial = next((r for r in reversed(dial_records) if r["status"] == "partial"), None)

    offline_ev = {
        "health_ok": False,
        "consecutive_failures": 3,
        "status": "offline",
        "score": latest_score(DEMO_TARGET_OLLAMA),
    }
    kv_ev = {
        "kv_cache_usage_perc": 0.92,
        "threshold": 0.9,
        "health_score": latest_score(DEMO_TARGET_SGLANG),
        "health_score_baseline": 90.0,
    }
    slo_ev = {
        "success_rate": 0.0,
        "success_rate_baseline": 99.0,
        "record_id": failed_dial["id"] if failed_dial else "",
        "slo": {"success_rate_min": 95.0},
    }
    partial_ev = {
        "success_rate": 75.0,
        "success_rate_baseline": 99.0,
        "record_id": partial_dial["id"] if partial_dial else "",
        "slo": {"success_rate_min": 95.0},
    }

    incidents_spec = [
        {
            "id": "demo-inc-offline-open",
            "target_id": DEMO_TARGET_OLLAMA,
            "kind": "offline",
            "severity": "critical",
            "status": "open",
            "title": "目标离线：演示 · Llama-3.1-8B（Ollama 边缘节点）",
            "summary": "连续探活失败，目标当前处于离线状态；演示数据用于展示异常闭环与处置流程。",
            "evidence": {**offline_ev, "source_event_id": events["ollama_offline_open"]["id"]},
            "recommendations": build_recommendations(status="offline", evidence=offline_ev),
            "first_seen_at": offline_started,
            "last_seen_at": _iso(at(3)),
            "source_event_id": events["ollama_offline_open"]["id"],
            "occurrence_count": 2,
        },
        {
            "id": "demo-inc-kv-open",
            "target_id": DEMO_TARGET_SGLANG,
            "kind": "threshold_kv",
            "severity": "warning",
            "status": "acknowledged",
            "owner": "演示值班员",
            "note": "已确认，正在观察 KV Cache 回落情况。",
            "title": "KV Cache 使用率超过阈值（92%）",
            "summary": "KV Cache 使用率达到 92%，超过默认阈值 90%，健康分下降为亚健康。",
            "evidence": {**kv_ev, "source_event_id": events["sglang_kv_open"]["id"]},
            "recommendations": build_recommendations(status="degraded", evidence=kv_ev),
            "first_seen_at": _iso(at(18)),
            "last_seen_at": _iso(at(3)),
            "acknowledged_at": _iso(at(12)),
            "source_event_id": events["sglang_kv_open"]["id"],
            "occurrence_count": 3,
        },
        {
            "id": "demo-inc-dial-slo-open",
            "target_id": DEMO_TARGET_OLLAMA,
            "kind": "slo",
            "severity": "warning",
            "status": "open",
            "title": "拨测 SLO 告警：成功率跌破 95%",
            "summary": "最近一轮拨测成功率为 0%（0/2），低于默认 SLO 95%。",
            "evidence": slo_ev,
            "recommendations": build_recommendations(status="failed", evidence=slo_ev),
            "first_seen_at": failed_dial["created_at"] if failed_dial else _iso(at(22)),
            "last_seen_at": failed_dial["created_at"] if failed_dial else _iso(at(22)),
        },
        {
            "id": "demo-inc-offline-old",
            "target_id": DEMO_TARGET_OLLAMA,
            "kind": "offline",
            "severity": "critical",
            "status": "resolved",
            "title": "目标离线：演示 · Llama-3.1-8B（Ollama 边缘节点）",
            "summary": "边缘节点短暂离线约 45 分钟后恢复，已自动关闭。",
            "evidence": {**offline_ev, "source_event_id": events["ollama_offline_closed"]["id"]},
            "recommendations": build_recommendations(status="offline", evidence=offline_ev),
            "first_seen_at": _iso(at(1495)),
            "last_seen_at": _iso(at(1450)),
            "acknowledged_at": _iso(at(1488)),
            "resolved_at": _iso(at(1450)),
            "closed_by": "monitor",
            "close_reason": "监测恢复：探活成功",
            "source_event_id": events["ollama_offline_closed"]["id"],
        },
        {
            "id": "demo-inc-kv-old",
            "target_id": DEMO_TARGET_SGLANG,
            "kind": "threshold_kv",
            "severity": "warning",
            "status": "resolved",
            "title": "KV Cache 使用率超过阈值（93%）",
            "summary": "KV Cache 使用率持续约 1 小时后回落，异常自动关闭。",
            "evidence": {**kv_ev, "source_event_id": events["sglang_kv_closed"]["id"]},
            "recommendations": build_recommendations(status="degraded", evidence=kv_ev),
            "first_seen_at": _iso(at(1620)),
            "last_seen_at": _iso(at(1560)),
            "acknowledged_at": _iso(at(1608)),
            "resolved_at": _iso(at(1560)),
            "closed_by": "monitor",
            "close_reason": "监测恢复：KV Cache 使用率回落到阈值以下",
            "source_event_id": events["sglang_kv_closed"]["id"],
        },
        {
            "id": "demo-inc-vllm-status-old",
            "target_id": DEMO_TARGET_VLLM,
            "kind": "status",
            "severity": "warning",
            "status": "resolved",
            "title": "健康状态异常（健康分 39）",
            "summary": "推理探活失败且延迟升高，健康分降至 39；约 50 分钟后恢复。",
            "evidence": {"health_score": 39.3, "health_score_baseline": 90.0, "status": "abnormal"},
            "recommendations": build_recommendations(
                status="abnormal", evidence={"health_score": 39.3, "health_score_baseline": 90.0}
            ),
            "first_seen_at": _iso(at(2880)),
            "last_seen_at": _iso(at(2830)),
            "acknowledged_at": _iso(at(2872)),
            "resolved_at": _iso(at(2830)),
            "closed_by": "monitor",
            "close_reason": "监测恢复：健康分恢复正常",
            "source_event_id": events["vllm_status_closed"]["id"],
        },
        {
            "id": "demo-inc-dial-partial-old",
            "target_id": DEMO_TARGET_SGLANG,
            "kind": "slo",
            "severity": "warning",
            "status": "resolved",
            "title": "拨测 SLO 告警：成功率 75% 低于 95%",
            "summary": "单轮并发请求中 1 个请求超时，下一次拨测恢复正常后自动关闭。",
            "evidence": partial_ev,
            "recommendations": build_recommendations(status="partial", evidence=partial_ev),
            "first_seen_at": partial_dial["created_at"] if partial_dial else _iso(at(840)),
            "last_seen_at": partial_dial["created_at"] if partial_dial else _iso(at(840)),
            "resolved_at": _iso(at(600)),
            "closed_by": "system",
            "close_reason": "后续拨测成功，自动关闭",
        },
    ]

    created_incidents: dict[str, dict] = {}
    for spec in incidents_spec:
        incident = await incidents_repo.create(
            {
                **spec,
                "rule_version": RULE_VERSION,
            }
        )
        created_incidents[spec["id"]] = incident
        first_seen = spec.get("first_seen_at") or _iso(now)
        # 让创建时间与异常发生时间一致，便于时间线与列表排序
        await db.execute(
            "UPDATE incidents SET created_at=?, updated_at=? WHERE id=?",
            (first_seen, spec.get("last_seen_at") or spec.get("resolved_at") or first_seen, spec["id"]),
        )
        # 事件流时间线
        timeline: list[tuple[str, str, str, str, str, str, dict]] = []
        if spec["status"] == "resolved":
            timeline.append((first_seen, "open", "system", "", "open", "监测/SLO 规则触发异常", {}))
            if spec.get("acknowledged_at"):
                timeline.append(
                    (spec["acknowledged_at"], "ack", "local", "open", "acknowledged", "值班人员已认领", {"owner": "演示值班员"})
                )
            timeline.append(
                (
                    spec.get("resolved_at") or first_seen,
                    "resolved",
                    "system",
                    "acknowledged" if spec.get("acknowledged_at") else "open",
                    "resolved",
                    spec.get("close_reason") or "已恢复",
                    {"close_reason": spec.get("close_reason") or ""},
                )
            )
        else:
            timeline.append((first_seen, "open", "system", "", "open", "规则触发异常", {}))
            if spec.get("acknowledged_at"):
                timeline.append(
                    (spec["acknowledged_at"], "ack", "local", "open", "acknowledged", spec.get("note") or "已认领", {"owner": spec.get("owner")})
                )
        for idx, (created_at, action, actor, from_status, to_status, note, detail) in enumerate(timeline):
            await db.execute(
                """INSERT INTO incident_events (
                    id, incident_id, action, actor, from_status, to_status, note, detail_json, created_at
                ) VALUES (?,?,?,?,?,?,?,?,?)""",
                (
                    f"{spec['id']}-ev-{idx}",
                    spec["id"],
                    action,
                    actor,
                    from_status,
                    to_status,
                    note,
                    json.dumps(detail, ensure_ascii=False),
                    created_at,
                ),
            )

    # 监测事件 ↔ 异常关联
    links = [
        ("ollama_offline_open", "demo-inc-offline-open", offline_started, 2),
        ("ollama_offline_closed", "demo-inc-offline-old", _iso(at(1450)), 1),
        ("sglang_kv_open", "demo-inc-kv-open", _iso(at(3)), 3),
        ("sglang_kv_closed", "demo-inc-kv-old", _iso(at(1560)), 1),
        ("vllm_status_closed", "demo-inc-vllm-status-old", _iso(at(2830)), 1),
    ]
    for event_key, incident_id, last_seen, occurrence in links:
        event_id = events[event_key]["id"]
        await incidents_repo.link_monitor_event(
            event_id, incident_id, last_seen_at=last_seen, occurrence_count=occurrence
        )


# ---------------- 计划与运行记录 ----------------
async def _seed_plan_runs(db: Database, plans_repo: PlanRepository, dial_records: list[dict], now: datetime) -> None:
    vllm_dials = [r for r in dial_records if r["target_id"] == DEMO_TARGET_VLLM and r["trigger_source"] == "plan"]
    sglang_dials = [r for r in dial_records if r["target_id"] == DEMO_TARGET_SGLANG and r["trigger_source"] == "plan"]
    runs: list[tuple[str, dict]] = []
    for idx, rec in enumerate(vllm_dials[-4:]):
        when = datetime.fromisoformat(rec["created_at"])
        runs.append(
            (
                DEMO_PLAN_DAILY,
                {
                    "plan_id": DEMO_PLAN_DAILY,
                    "target_id": rec["target_id"],
                    "target_name": rec["target_name"],
                    "scheduled_at": _iso(when),
                    "started_at": _iso(when),
                    "finished_at": _iso(when + timedelta(milliseconds=int(rec["duration_ms"]))),
                    "status": rec["status"],
                    "reason": "",
                    "concurrency": rec["concurrency"],
                    "dial_record_id": rec["id"],
                    "time_slot": rec["time_slot"],
                    "attempt": 1,
                    "operator": "scheduler",
                },
            )
        )
    runs.append(
        (
            DEMO_PLAN_DAILY,
            {
                "plan_id": DEMO_PLAN_DAILY,
                "target_id": DEMO_TARGET_SGLANG,
                "target_name": next((r["target_name"] for r in dial_records if r["target_id"] == DEMO_TARGET_SGLANG), ""),
                "scheduled_at": _iso(now - timedelta(days=1, hours=3)),
                "started_at": _iso(now - timedelta(days=1, hours=3)),
                "finished_at": _iso(now - timedelta(days=1, hours=3) + timedelta(seconds=2)),
                "status": "cancelled",
                "reason": "手动停止本轮",
                "concurrency": 4,
                "dial_record_id": None,
                "time_slot": _slot(now - timedelta(days=1, hours=3)),
                "attempt": 1,
                "cancelled_by": "local",
                "cancel_reason": "演示：手动停止本轮",
                "operator": "local",
            },
        )
    )
    for idx, rec in enumerate(sglang_dials[-3:]):
        when = datetime.fromisoformat(rec["created_at"])
        runs.append(
            (
                DEMO_PLAN_INTERVAL,
                {
                    "plan_id": DEMO_PLAN_INTERVAL,
                    "target_id": rec["target_id"],
                    "target_name": rec["target_name"],
                    "scheduled_at": _iso(when),
                    "started_at": _iso(when),
                    "finished_at": _iso(when + timedelta(milliseconds=int(rec["duration_ms"]))),
                    "status": rec["status"],
                    "reason": "",
                    "concurrency": rec["concurrency"],
                    "dial_record_id": rec["id"],
                    "time_slot": rec["time_slot"],
                    "attempt": 1,
                    "operator": "scheduler",
                },
            )
        )
    for plan_id, run in runs:
        created = await plans_repo.add_run(run)
        await db.execute(
            "UPDATE plan_runs SET created_at=? WHERE id=?",
            (run.get("scheduled_at") or run.get("started_at") or _iso(now), created.get("id")),
        )


async def seed_demo_data(db: Database, settings: SettingsService, cfg: AppConfig) -> None:
    """写入一整套演示数据（单事务，失败整体回滚）；调用方需已完成迁移与 db.connect。"""
    async with db.transaction():
        await _seed_demo_rows(db, settings, cfg)


async def _seed_demo_rows(db: Database, settings: SettingsService, cfg: AppConfig) -> None:
    now = datetime.now().replace(microsecond=0)
    rnd = random.Random(20261226)

    targets_repo = TargetRepository(db)
    strategies_repo = StrategyRepository(db)
    plans_repo = PlanRepository(db)
    dials_repo = DialRepository(db)
    monitor_repo = MonitorRepository(db)
    stress_repo = StressRepository(db)
    chat_repo = ChatRepository(db)

    targets = [await targets_repo.create(payload) for payload in _target_payloads(now)]
    targets_by_id = {item["id"]: item for item in targets}

    strategies = [
        await strategies_repo.create(
            {
                "id": DEMO_STRATEGY_TARGET,
                "name": "演示 · 目标命中率 60%（流式）",
                "description": "演示预置策略：流式、输入 2048、目标命中率 60%，用于日常基线拨测。",
                "params": {
                    "stream": True,
                    "cache_scenario": "target",
                    "input_tokens": 2048,
                    "block_size": 16,
                    "warmup_count": 1,
                    "max_tokens": 64,
                    "temperature": 0.0,
                    "concurrency": 4,
                    "ignore_eos": True,
                    "hit_rate": 60.0,
                },
            }
        ),
        await strategies_repo.create(
            {
                "id": DEMO_STRATEGY_COLD,
                "name": "演示 · 冷启动基线",
                "description": "演示预置策略：冷缓存、输入 1024，用于对比冷启动延迟。",
                "params": {
                    "stream": True,
                    "cache_scenario": "cold",
                    "input_tokens": 1024,
                    "block_size": 16,
                    "warmup_count": 0,
                    "max_tokens": 32,
                    "temperature": 0.0,
                    "concurrency": 2,
                    "ignore_eos": True,
                },
            }
        ),
    ]
    _ = strategies

    dial_specs = _dial_specs(now)
    dial_records: list[dict] = []
    for idx, spec in enumerate(dial_specs, start=1):
        target = targets_by_id[spec["target_id"]]
        rec = _build_dial_record(idx, spec, target, targets_by_id, rnd)
        await dials_repo.create(rec)
        dial_records.append(rec)

    last_vllm = [r for r in dial_records if r["target_id"] == DEMO_TARGET_VLLM][-1]
    last_sglang = [r for r in dial_records if r["target_id"] == DEMO_TARGET_SGLANG][-1]
    last_ollama = [r for r in dial_records if r["target_id"] == DEMO_TARGET_OLLAMA][-1]
    plan_a = await plans_repo.create(
        {
            "id": DEMO_PLAN_DAILY,
            "name": "演示 · 每日基线拨测（已暂停）",
            "mode": "daily",
            "daily_times": ["09:00", "15:00"],
            "target_id": DEMO_TARGET_VLLM,
            "target_name": targets_by_id[DEMO_TARGET_VLLM]["name"],
            "target_ids": [DEMO_TARGET_VLLM, DEMO_TARGET_SGLANG],
            "strategy_id": DEMO_STRATEGY_TARGET,
            "active_slots": ["工作时段", "非工作时段"],
            "weekly_days": [0, 1, 2, 3, 4],
            "maintenance_window": {},
            "concurrency": 4,
            "params": {},
            "enabled": False,
            "last_run_at": last_vllm["created_at"],
            "next_run_at": None,
            "last_status": "success",
            "run_count": 12,
            "missed_count": 0,
            "skipped_count": 0,
            "retry_max": 1,
            "retry_interval_sec": 60,
            "priority": 5,
        }
    )
    plan_b = await plans_repo.create(
        {
            "id": DEMO_PLAN_INTERVAL,
            "name": "演示 · 每小时冷启动巡检（已暂停）",
            "mode": "interval",
            "interval_sec": 3600,
            "target_id": DEMO_TARGET_SGLANG,
            "target_name": targets_by_id[DEMO_TARGET_SGLANG]["name"],
            "target_ids": [DEMO_TARGET_SGLANG, DEMO_TARGET_OLLAMA],
            "strategy_id": DEMO_STRATEGY_COLD,
            "active_slots": ["工作时段", "非工作时段"],
            "weekly_days": [],
            "maintenance_window": {},
            "concurrency": 2,
            "params": {},
            "enabled": False,
            "last_run_at": last_sglang["created_at"],
            "next_run_at": None,
            "last_status": "success",
            "run_count": 24,
            "missed_count": 0,
            "skipped_count": 0,
            "retry_max": 0,
            "retry_interval_sec": 60,
            "priority": 1,
        }
    )
    _ = (plan_a, plan_b, last_ollama)
    await _seed_plan_runs(db, plans_repo, dial_records, now)

    monitor_info = await _seed_monitor(db, targets, now)
    await _seed_monitor_events_and_incidents(db, targets_by_id, monitor_info, dial_records, now)

    stress_profiles = _stress_profiles(now)
    stress_tasks = []
    for profile, target in zip(
        stress_profiles, (targets_by_id[DEMO_TARGET_VLLM], targets_by_id[DEMO_TARGET_VLLM], targets_by_id[DEMO_TARGET_SGLANG])
    ):
        task = await stress_repo.create(_stress_task_record(profile, target, now))
        stress_tasks.append(task)

    await chat_repo.create(
        {
            "id": "demo-chat-1",
            "target_id": DEMO_TARGET_VLLM,
            "target_name": targets_by_id[DEMO_TARGET_VLLM]["name"],
            "model_name": "Qwen2.5-72B-Instruct",
            "title": "演示 · 客服回复润色对比",
            "messages": [
                {"role": "user", "content": "请把这句话润色得更专业：这个方案我觉得还行，但可能还要再看看。"},
                {
                    "role": "assistant",
                    "content": "建议改为：该方案整体可行，但建议在最终确定前进一步评估其细节与潜在风险。",
                },
                {"role": "user", "content": "再简洁一点，控制在 20 字以内。"},
                {"role": "assistant", "content": "方案可行，建议再评估细节后确定。"},
            ],
        }
    )
    await chat_repo.create(
        {
            "id": "demo-chat-2",
            "target_id": DEMO_TARGET_SGLANG,
            "target_name": targets_by_id[DEMO_TARGET_SGLANG]["name"],
            "model_name": "DeepSeek-V3",
            "title": "演示 · 推理延迟排查思路",
            "messages": [
                {"role": "user", "content": "vLLM 的 TTFT 突然升高，应该按什么顺序排查？"},
                {
                    "role": "assistant",
                    "content": "可按以下顺序排查：1）排队请求数与 KV Cache 使用率；2）输入长度与缓存命中率；3）实例日志中的抢占与超时；4）最近是否有模型或并行配置变更。",
                },
            ],
        }
    )

    # 设置：演示监测目标已配置但不自动启动，避免离线环境主动发请求
    await settings.update(
        {
            "monitor_targets": [DEMO_TARGET_VLLM, DEMO_TARGET_SGLANG, DEMO_TARGET_OLLAMA],
            "monitor_auto_start": False,
            "work_start": "09:00",
            "work_end": "18:00",
            "default_slo": validate_slo({}),
        }
    )

    # 审计留痕
    audit_rows = [
        (
            "demo-audit-1",
            "local",
            "settings.update",
            "settings",
            "",
            json.dumps({"default_slo": {"success_rate_min": 95.0}}, ensure_ascii=False),
            json.dumps({"default_slo": {"success_rate_min": 95.0, "ttft_p95_ms": 3000.0}}, ensure_ascii=False),
            _iso(now - timedelta(days=1, hours=3)),
        ),
        (
            "demo-audit-2",
            "local",
            "incident.ack",
            "incident",
            "demo-inc-kv-open",
            json.dumps({"status": "open"}, ensure_ascii=False),
            json.dumps({"status": "acknowledged", "owner": "演示值班员"}, ensure_ascii=False),
            _iso(now - timedelta(minutes=12)),
        ),
        (
            "demo-audit-3",
            "local",
            "system.export",
            "system",
            "demo-export.zip",
            "{}",
            json.dumps({"include_images": True}, ensure_ascii=False),
            _iso(now - timedelta(days=3, hours=2)),
        ),
        (
            "demo-audit-4",
            "local",
            "plan.update",
            "plan",
            DEMO_PLAN_DAILY,
            json.dumps({"enabled": True}, ensure_ascii=False),
            json.dumps({"enabled": False}, ensure_ascii=False),
            _iso(now - timedelta(hours=5)),
        ),
    ]
    for row in audit_rows:
        await db.execute(
            """INSERT INTO audit_logs (
                id, actor, action, object_type, object_id, before_json, after_json, created_at
            ) VALUES (?,?,?,?,?,?,?,?)""",
            row,
        )

    # 目标字段变更留痕
    change_rows = [
        (
            "demo-change-1",
            DEMO_TARGET_VLLM,
            targets_by_id[DEMO_TARGET_VLLM]["name"],
            "update",
            "gpu_count",
            "4",
            "8",
            "local",
            _iso(now - timedelta(days=2, hours=4)),
        ),
        (
            "demo-change-2",
            DEMO_TARGET_SGLANG,
            targets_by_id[DEMO_TARGET_SGLANG]["name"],
            "update",
            "quantization",
            '"BF16"',
            '"FP8"',
            "local",
            _iso(now - timedelta(days=1, hours=6)),
        ),
    ]
    for row in change_rows:
        await db.execute(
            """INSERT INTO target_changes (
                id, target_id, target_name, change_type, field, old_json, new_json, source, created_at
            ) VALUES (?,?,?,?,?,?,?,?,?)""",
            row,
        )

    # 数据写入事务结束后生成报告文件（失败不影响演示数据本身）
    try:
        ops = OperationsService(IncidentRepository(db), MonitorRepository(db))
        overview = await ops.overview(days=7)
        html = render_operations_html(overview)
        filename = f"mh-ops-weekly-{now.strftime('%Y%m%d')}.html"
        await asyncio.to_thread(_write_text, cfg.reports_dir / filename, html)
    except Exception:
        pass
    for task in stress_tasks:
        try:
            stored = await stress_repo.get(task["id"])
            if stored is None:
                continue
            info = await asyncio.to_thread(write_stress_report, cfg, stored)
            await stress_repo.update(
                task["id"],
                {"report_html_path": info.get("html_path") or "", "report_csv_path": info.get("csv_path") or ""},
            )
        except Exception:
            continue
