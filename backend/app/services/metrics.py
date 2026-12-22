from __future__ import annotations

import math
from typing import Any


def nearest_rank(values: list[float], percentile: float) -> float | None:
    """nearest-rank 分位数：仅对非空样本计算。"""
    vals = sorted(float(v) for v in values if v is not None)
    if not vals:
        return None
    n = len(vals)
    p = max(0.0, min(100.0, float(percentile)))
    rank = max(1, math.ceil(p / 100.0 * n))
    rank = min(rank, n)
    return vals[rank - 1]


def percentile_summary(values: list[float]) -> dict[str, float | None]:
    """一次排序同时给出 P50/P95/P99；逐项调用 nearest_rank 会重复排序同一批样本 6 次。"""
    vals = sorted(float(v) for v in values if v is not None)
    n = len(vals)
    if not n:
        return {"p50": None, "p95": None, "p99": None}

    def pick(percentile: float) -> float:
        rank = min(n, max(1, math.ceil(percentile / 100.0 * n)))
        return round(vals[rank - 1], 3)

    return {"p50": pick(50), "p95": pick(95), "p99": pick(99)}


SLO_RULES = (
    ("success_rate_min", "成功率", "min"),
    ("ttft_p95_ms", "TTFT P95", "max"),
    ("tpot_p95_ms", "TPOT P95", "max"),
    ("e2e_p95_ms", "E2E P95", "max"),
)


def effective_slo(default: dict | None, target: dict | None = None) -> dict:
    """目标级 SLO 覆盖全局默认值：空值视为未设置，避免 None 参与阈值比较。"""
    merged = {key: value for key, value in (default or {}).items() if value is not None}
    merged.update({key: value for key, value in (target or {}).items() if value is not None})
    return merged


def slo_verdict(values: dict, slo: dict | None) -> dict:
    """按有效 SLO 判定一次测量的达标情况；缺失的指标不计入，避免臆断。"""
    checks: list[dict] = []
    for key, label, direction in SLO_RULES:
        actual, limit = values.get(key), (slo or {}).get(key)
        if actual is None or limit is None:
            continue
        try:
            actual_num, limit_num = float(actual), float(limit)
        except (TypeError, ValueError):
            continue
        ok = actual_num >= limit_num if direction == "min" else actual_num <= limit_num
        checks.append(
            {
                "key": key,
                "label": label,
                "direction": direction,
                "actual": actual_num,
                "limit": limit_num,
                "ok": ok,
            }
        )
    if not checks:
        return {"status": "unknown", "checks": [], "violations": [], "text": ""}
    violations = [check for check in checks if not check["ok"]]
    if not violations:
        return {"status": "pass", "checks": checks, "violations": [], "text": "SLO 达标"}

    def fmt(value: float) -> str:
        if abs(value - round(value)) < 1e-9:
            return str(int(round(value)))
        return f"{value:.2f}".rstrip("0").rstrip(".")

    text = "；".join(
        f"{check['label']} {fmt(check['actual'])}（{'不低于' if check['direction'] == 'min' else '不超过'} {fmt(check['limit'])}）"
        for check in violations
    )
    return {"status": "fail", "checks": checks, "violations": violations, "text": text}


def enrich_request_result(raw: dict, index: int, *, image_count: int = 0) -> dict:
    success = bool(raw.get("success"))
    stream = bool(raw.get("stream"))
    ttft = raw.get("ttft_ms") if success else None
    e2e = raw.get("e2e_ms") if success else raw.get("e2e_ms")
    completion = raw.get("completion_tokens") if success else None
    prompt = raw.get("prompt_tokens") if success else None
    cached = raw.get("cached_tokens") if success else None
    tpot = None
    tps = None
    output_tps = None
    if success and stream and ttft is not None and completion is not None:
        tpot = (e2e - ttft) / max(1, int(completion) - 1) if e2e is not None else None
        if tpot is not None and tpot > 0:
            tps = 1000.0 / tpot
    if success and e2e and e2e > 0 and completion:
        output_tps = float(completion) / (float(e2e) / 1000.0)
    return {
        "index": index,
        "success": success,
        "stream": stream,
        "error_type": raw.get("error_type"),
        "error_message": raw.get("error_message"),
        "http_status": raw.get("http_status"),
        "finish_reason": raw.get("finish_reason"),
        "ttft_ms": round(ttft, 3) if ttft is not None else None,
        "e2e_ms": round(e2e, 3) if e2e is not None else None,
        "tpot_ms": round(tpot, 3) if tpot is not None else None,
        "tps": round(tps, 3) if tps is not None else None,
        "output_tps": round(output_tps, 3) if output_tps is not None else None,
        "prompt_tokens": prompt,
        "completion_tokens": completion,
        "cached_tokens": cached,
        "cached_tokens_present": raw.get("cached_tokens") is not None,
        "cache_usage_supported": bool(raw.get("cache_usage_supported")),
        "usage_present": bool(raw.get("usage_present")),
        "token_source": raw.get("token_source"),
        "output_preview": (raw.get("output_preview") or "")[:200],
        "image_count": image_count,
        "success_flag": success,
    }


def aggregate_round(
    results: list[dict],
    *,
    duration_ms: float,
    gpu_count: int = 1,
    gpu_count_confirmed: bool = True,
    theoretical_hit_rate: float | None = None,
    theoretical_estimated: bool = False,
    prometheus_hit_rate: float | None = None,
    cache_usage_supported: bool = False,
    concurrency: int = 1,
    stream: bool = True,
) -> dict[str, Any]:
    total = len(results)
    success_results = [r for r in results if r.get("success")]
    success_count = len(success_results)
    success_rate = (success_count / total * 100.0) if total else None
    duration_sec = max(duration_ms / 1000.0, 1e-6)

    def vals(key: str) -> list[float]:
        return [float(r[key]) for r in success_results if r.get(key) is not None]

    ttft = percentile_summary(vals("ttft_ms"))
    tpot = percentile_summary(vals("tpot_ms"))
    e2e = percentile_summary(vals("e2e_ms"))

    # 命中率：cache_usage_supported=True 且响应有 usage 但缺字段时按 0 缓存处理（vLLM 省略 0 值）
    cached_samples: list[tuple[float, float]] = []  # (cached, prompt)
    for r in success_results:
        prompt = r.get("prompt_tokens")
        cached = r.get("cached_tokens")
        if cached is None and cache_usage_supported and r.get("usage_present") and prompt is not None:
            cached = 0
            r["cached_tokens"] = 0
        if cached is not None and prompt is not None:
            cached_samples.append((float(cached), float(prompt)))

    response_hit_rate = None
    response_source_available = bool(cached_samples)
    if cached_samples:
        denom = sum(p for _, p in cached_samples)
        if denom > 0:
            response_hit_rate = sum(c for c, _ in cached_samples) / denom * 100.0

    if response_source_available:
        actual_hit_rate = response_hit_rate
        source = "both" if prometheus_hit_rate is not None else "response_usage"
    elif prometheus_hit_rate is not None:
        actual_hit_rate = prometheus_hit_rate
        source = "prometheus"
    else:
        actual_hit_rate = None
        source = None

    deviation_pp = None
    if actual_hit_rate is not None and theoretical_hit_rate is not None:
        deviation_pp = actual_hit_rate - theoretical_hit_rate

    prompt_total = sum(int(r.get("prompt_tokens") or 0) for r in success_results)
    completion_total = sum(int(r.get("completion_tokens") or 0) for r in success_results)
    cached_total = sum(int(c) for c, _ in cached_samples)
    generation_tps = completion_total / duration_sec if completion_total else None
    qps = success_count / duration_sec
    per_gpu_gen = (generation_tps / gpu_count) if generation_tps is not None else None
    per_gpu_prompt = (prompt_total / duration_sec / gpu_count) if prompt_total else None
    per_gpu_rps = qps / gpu_count

    error_summary: dict[str, int] = {}
    error_messages: dict[str, str] = {}
    for r in results:
        if not r.get("success"):
            et = r.get("error_type") or "unknown"
            error_summary[et] = error_summary.get(et, 0) + 1
            if et not in error_messages and r.get("error_message"):
                error_messages[et] = str(r["error_message"])[:200]

    if success_count == total and total > 0:
        status = "success"
    elif success_count == 0:
        status = "failed"
    else:
        status = "partial"

    token_sources = {r.get("token_source") for r in success_results if r.get("token_source")}
    token_source = None
    if token_sources:
        token_source = "estimated" if "estimated" in token_sources else "usage"

    token_rate = (completion_total / duration_sec) if completion_total else 0.0
    input_rate = (prompt_total / duration_sec) if prompt_total else 0.0

    summary: dict[str, Any] = {
        "status": status,
        "total_count": total,
        "success_count": success_count,
        "success_rate": round(success_rate, 2) if success_rate is not None else None,
        "qps": round(qps, 3),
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
        "cached_tokens_total": cached_total,
        "cached_tokens_samples": len(cached_samples),
        "generation_tps": round(generation_tps, 3) if generation_tps is not None else None,
        "token_rate_tok_s": round(token_rate, 3),
        "input_rate_tok_s": round(input_rate, 3),
        "per_gpu_gen_tps": round(per_gpu_gen, 3) if per_gpu_gen is not None else None,
        "per_gpu_prompt_tps": round(per_gpu_prompt, 3) if per_gpu_prompt is not None else None,
        "per_gpu_rps": round(per_gpu_rps, 3),
        "theoretical_hit_rate": round(theoretical_hit_rate, 2) if theoretical_hit_rate is not None else None,
        "theoretical_hit_rate_estimated": bool(theoretical_estimated),
        "actual_hit_rate": round(actual_hit_rate, 2) if actual_hit_rate is not None else None,
        "actual_hit_rate_source": source,
        "prometheus_hit_rate": round(prometheus_hit_rate, 2) if prometheus_hit_rate is not None else None,
        "deviation_pp": round(deviation_pp, 2) if deviation_pp is not None else None,
        "token_source": token_source,
        "error_summary": error_summary,
        "error_messages": error_messages,
    }
    summary["diagnostics"] = build_diagnostics(summary, concurrency=concurrency, stream=stream, gpu_count_confirmed=gpu_count_confirmed)
    return summary


def build_diagnostics(summary: dict, *, concurrency: int, stream: bool, gpu_count_confirmed: bool) -> list[str]:
    notes: list[str] = []
    status = summary.get("status")
    if status in ("partial", "failed"):
        errs = summary.get("error_summary") or {}
        if errs:
            brief = "、".join(f"{k}×{v}" for k, v in errs.items())
            notes.append(f"本轮存在失败请求（{brief}），请检查错误分类与目标服务状态。")
    source = summary.get("actual_hit_rate_source")
    actual = summary.get("actual_hit_rate")
    theory = summary.get("theoretical_hit_rate")
    dev = summary.get("deviation_pp")
    if actual is None:
        notes.append("未获取到实际缓存命中数据：目标未返回 prompt_tokens_details.cached_tokens，且 /metrics 指标不可用。")
    elif theory is not None and dev is not None:
        if source in ("response_usage", "both"):
            if abs(dev) > 5:
                direction = "低于" if dev < 0 else "高于"
                notes.append(
                    f"实际命中率{direction}理论值 {abs(dev):.1f} 个百分点：可能原因包括共享前缀未按 block 对齐、"
                    "并发下缓存淘汰、请求提前结束、其他流量干扰或 vLLM 版本口径差异。"
                )
        elif source == "prometheus":
            notes.append(
                "实际命中率来自 Prometheus 指标口径（不同版本可能为 block 级），与理论值差异仅展示，不作异常判定。"
            )
    if summary.get("theoretical_hit_rate_estimated"):
        notes.append("含图片或 /tokenize 不可用，理论命中率按估算/实际 prompt_tokens 计算，仅供参考。")
    if summary.get("token_source") == "estimated":
        notes.append("目标响应未返回 usage，输出 Token 数为估算值。")
    if not stream:
        notes.append("非流式模式不测 TTFT 与 TPOT，仅统计 E2E 与输出吞吐。")
    if concurrency > 1:
        notes.append(f"本轮并发数 {concurrency}，延迟分位数基于并发请求样本（nearest-rank）。")
    if not gpu_count_confirmed:
        notes.append("目标 GPU 卡数未确认，每卡归一化指标按 1 卡计算。")
    return notes
