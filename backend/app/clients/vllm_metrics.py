from __future__ import annotations

import math
import re
from typing import Any

from ..core.timeutil import now_iso

_SAMPLE_RE = re.compile(
    r"^([a-zA-Z_:][a-zA-Z0-9_:]*)(?:\{(.*)\})?\s+([^\s]+)(?:\s+([0-9.eE+-]+))?$"
)
_LABEL_RE = re.compile(r'([a-zA-Z_][a-zA-Z0-9_]*)="((?:[^"\\]|\\.)*)"')
_HEADER_RE = re.compile(r"^#\s*(HELP|TYPE)\s+([a-zA-Z_:][a-zA-Z0-9_:]*)\s*(.*)$")

# vLLM 直方图 / summary 指标（按基础名匹配，兼容 vllm: / vllm_ / 旧 gpu_ 命名）
VLLM_HISTOGRAMS: tuple[str, ...] = (
    "e2e_request_latency_seconds",
    "request_queue_time_seconds",
    "request_prefill_time_seconds",
    "request_decode_time_seconds",
    "request_inference_time_seconds",
    "time_to_first_token_seconds",
    "inter_token_latency_seconds",
    "time_per_output_token_seconds",
    "request_time_per_output_token_seconds",
    "request_generation_tokens",
    "request_prompt_tokens",
    "request_max_num_generation_tokens",
    "request_params_max_tokens",
    "request_params_n",
    "iteration_tokens_total",
)
EXTRA_HISTOGRAMS: tuple[str, ...] = (
    "http_request_duration_seconds",
    "http_request_duration_highr_seconds",
    "http_request_size_bytes",
    "http_response_size_bytes",
)

# 监测 compact 快照只保留核心直方图（其余均值仍在 metrics 中标量化）
CORE_HISTOGRAMS: tuple[str, ...] = (
    "time_to_first_token_seconds",
    "inter_token_latency_seconds",
    "time_per_output_token_seconds",
    "request_time_per_output_token_seconds",
    "e2e_request_latency_seconds",
    "request_queue_time_seconds",
    "request_prefill_time_seconds",
    "request_decode_time_seconds",
    "request_inference_time_seconds",
)

# 已结构化进入 metrics / process / http / cache_config / info 的族；
# 其余族（未知或未映射指标）统一保留在 families / families_other，不丢弃。
KNOWN_FAMILY_BASES: tuple[str, ...] = (
    "num_requests_running",
    "num_requests_waiting",
    "kv_cache_usage_perc",
    "gpu_cache_usage_perc",
    "prefix_cache_hits_total",
    "prefix_cache_queries_total",
    "gpu_prefix_cache_hits_total",
    "gpu_prefix_cache_queries_total",
    "prefix_cache_hit_rate",
    "gpu_prefix_cache_hit_rate",
    "prompt_tokens_total",
    "generation_tokens_total",
    "request_success_total",
    "num_preemptions_total",
    "preemptions_total",
    "external_prefix_cache_hits_total",
    "external_prefix_cache_queries_total",
    "mm_cache_hits_total",
    "mm_cache_queries_total",
    "engine_sleep_state",
    "avg_generation_throughput_toks_per_s",
    "cache_config_info",
    "http_requests_total",
    "process_cpu_seconds_total",
    "process_resident_memory_bytes",
    "process_virtual_memory_bytes",
    "process_open_fds",
    "process_max_fds",
    "process_start_time_seconds",
    "python_gc_collections_total",
    "python_gc_objects_collected_total",
    "python_gc_objects_uncollectable_total",
    "python_info",
)


def _load_meta(text: str) -> tuple[dict[str, str], dict[str, str]]:
    types: dict[str, str] = {}
    helps: dict[str, str] = {}
    for raw in (text or "").splitlines():
        line = raw.strip()
        if not line.startswith("#"):
            continue
        m = _HEADER_RE.match(line)
        if not m:
            continue
        kind, name, rest = m.group(1), m.group(2), m.group(3)
        if kind == "TYPE":
            types[name] = rest.strip().lower()
        else:
            helps[name] = rest.strip()
    return types, helps


def _parse_samples(text: str) -> tuple[list[dict[str, Any]], int]:
    samples: list[dict[str, Any]] = []
    unparsed = 0
    for raw in (text or "").splitlines():
        line = raw.strip()
        if not line or line.startswith("#"):
            continue
        m = _SAMPLE_RE.match(line)
        if not m:
            unparsed += 1
            continue
        name, labels_raw, value_raw = m.group(1), m.group(2) or "", m.group(3)
        try:
            value = float(value_raw)
        except ValueError:
            unparsed += 1
            continue
        labels = {k: v.replace('\\"', '"').replace("\\\\", "\\") for k, v in _LABEL_RE.findall(labels_raw)}
        samples.append({"name": name, "labels": labels, "value": value})
    return samples, unparsed


def parse_prometheus(text: str) -> list[dict[str, Any]]:
    samples, _ = _parse_samples(text)
    return samples


def _is_vllm_name(name: str, base: str) -> bool:
    return name in (f"vllm:{base}", f"vllm_{base}", base) or name.endswith(f":{base}") or name.endswith(f"_{base}")


def _filter_model(samples: list[dict], model_name: str | None) -> tuple[list[dict], bool, int]:
    """按 model_name 过滤带模型标签的样本；无 model_name 的全局指标（process/http 等）始终保留。"""
    if not model_name:
        return samples, True, 0
    with_model = [s for s in samples if s["labels"].get("model_name")]
    matched = [s for s in with_model if s["labels"].get("model_name") == model_name]
    if matched:
        excluded = len([s for s in with_model if s["labels"].get("model_name") != model_name])
        kept = [
            s
            for s in samples
            if not s["labels"].get("model_name") or s["labels"].get("model_name") == model_name
        ]
        return kept, True, excluded
    # 目标模型名未匹配：若所有样本都带 model_name，则汇总并标注未匹配
    if with_model:
        return samples, False, 0
    return samples, True, 0


def _by_base(samples: list[dict], base_names: list[str]) -> list[dict]:
    out = []
    for s in samples:
        for base in base_names:
            if _is_vllm_name(s["name"], base):
                out.append(s)
                break
    return out


def _finite(vals: list[float]) -> list[float]:
    return [v for v in vals if isinstance(v, (int, float)) and math.isfinite(v)]


def _sum(samples: list[dict], base_names: list[str]) -> float | None:
    vals = _finite([s["value"] for s in _by_base(samples, base_names)])
    return sum(vals) if vals else None


def _max(samples: list[dict], base_names: list[str]) -> float | None:
    vals = _finite([s["value"] for s in _by_base(samples, base_names)])
    return max(vals) if vals else None


def _last(samples: list[dict], base_names: list[str]) -> float | None:
    vals = _finite([s["value"] for s in _by_base(samples, base_names)])
    return vals[-1] if vals else None


def _avg_hist(samples: list[dict], base: str) -> float | None:
    sums = _finite([s["value"] for s in _by_base(samples, [f"{base}_sum"])])
    counts = _finite([s["value"] for s in _by_base(samples, [f"{base}_count"])])
    if not sums or not counts:
        return None
    total = sum(sums)
    count = sum(counts)
    return (total / count) if count > 0 else None


def _quantile_from_buckets(items: list[tuple[float, float]], total: float, q: float) -> float | None:
    if total <= 0 or not items:
        return None
    rank = q * total
    prev_bound = 0.0
    prev_count = 0.0
    for bound, count in items:
        if count >= rank:
            if math.isinf(bound):
                return prev_bound if prev_bound > 0 else None
            if count == prev_count:
                return bound
            return prev_bound + (bound - prev_bound) * (rank - prev_count) / (count - prev_count)
        prev_bound, prev_count = bound, count
    finite = [b for b, _ in items if math.isfinite(b)]
    return finite[-1] if finite else None


def _hist_summary(samples: list[dict], base: str) -> dict[str, Any] | None:
    bucket_samples = _by_base(samples, [f"{base}_bucket"])
    sum_vals = _finite([s["value"] for s in _by_base(samples, [f"{base}_sum"])])
    count_vals = _finite([s["value"] for s in _by_base(samples, [f"{base}_count"])])
    if not bucket_samples and not sum_vals and not count_vals:
        return None
    total = sum(count_vals) if count_vals else None
    total_sum = sum(sum_vals) if sum_vals else None
    out: dict[str, Any] = {}
    if total is not None:
        out["count"] = round(total, 6)
    if total_sum is not None:
        out["sum"] = round(total_sum, 6)
    if total is not None and total > 0 and total_sum is not None:
        out["avg"] = round(total_sum / total, 6)
    if bucket_samples:
        by_le: dict[float, float] = {}
        for s in bucket_samples:
            le = s["labels"].get("le")
            if le is None:
                continue
            try:
                le_val = float("inf") if le in ("+Inf", "Inf", "inf") else float(le)
            except ValueError:
                continue
            if not math.isfinite(s["value"]):
                continue
            by_le[le_val] = by_le.get(le_val, 0.0) + s["value"]
        if by_le:
            items = sorted(by_le.items())
            total_c = total if total is not None and total > 0 else max(v for _, v in items)
            out["buckets"] = len(items)
            for q, key in ((0.5, "p50"), (0.95, "p95"), (0.99, "p99")):
                val = _quantile_from_buckets(items, total_c, q)
                if val is not None:
                    out[key] = round(val, 6)
    return out or None


def _ratio_pct(num: float | None, den: float | None) -> float | None:
    if num is None or den is None or den <= 0 or not (math.isfinite(num) and math.isfinite(den)):
        return None
    return max(0.0, min(100.0, num / den * 100.0))


def _group_by(samples: list[dict], base: str, label_keys: tuple[str, ...]) -> dict[str, float]:
    out: dict[str, float] = {}
    for s in _by_base(samples, [base]):
        if not math.isfinite(s["value"]):
            continue
        key = ""
        for lk in label_keys:
            if lk in s["labels"]:
                key = s["labels"][lk]
                break
        if not key:
            continue
        out[key] = out.get(key, 0.0) + s["value"]
    return out


def _family_summary(vals: list[float], mtype: str) -> dict[str, Any]:
    good = _finite(vals)
    out: dict[str, Any] = {"type": mtype or "", "samples": len(vals)}
    if good:
        total = sum(good)
        out.update(
            {
                "sum": round(total, 6),
                "avg": round(total / len(good), 6),
                "min": round(min(good), 6),
                "max": round(max(good), 6),
            }
        )
    return out


def _is_hist_component(name: str, bases: tuple[str, ...]) -> bool:
    for base in bases:
        for suffix in ("bucket", "sum", "count"):
            if _is_vllm_name(name, f"{base}_{suffix}"):
                return True
    return False


def _is_known_family(name: str, bases: tuple[str, ...]) -> bool:
    if name.endswith("_created"):
        return True
    if _is_hist_component(name, bases):
        return True
    return any(_is_vllm_name(name, base) for base in KNOWN_FAMILY_BASES)


def _to_int_if_possible(value: float | None) -> int | float | None:
    if value is None:
        return None
    if math.isfinite(value) and float(value).is_integer():
        return int(value)
    return value


def extract_vllm_snapshot(text: str, model_name: str | None = None, *, compact: bool = False) -> dict[str, Any]:
    """解析 /metrics 全量快照。

    - 不轻易丢弃：所有指标名进入 metric_names_found，未结构化族进入 families / families_other；
      直方图统一输出 avg / p50 / p95 / p99；无 model_name 的进程/HTTP/运行时指标始终保留。
    - compact=True 用于高频监测样本：省略全量 families 与直方图以外的明细，保留标量 metrics、
      核心直方图、分组、缓存配置、进程与 HTTP 摘要及未识别族（families_other）。
    """
    types, _helps = _load_meta(text)
    all_samples, unparsed = _parse_samples(text)
    if not all_samples:
        return {
            "available": False,
            "reason": "未返回可解析的 Prometheus 指标",
            "captured_at": now_iso(),
            "model_name": model_name or "",
            "label_matched": False,
            "excluded_other_model_series": 0,
            "unparsed_lines": unparsed,
            "metrics": {},
            "histograms": {},
            "groups": {},
            "cache_config": {},
            "engine": {},
            "process": {},
            "http": {},
            "info": {},
            "families": {},
            "families_count": 0,
            "metric_names_found": [],
        }
    samples, label_matched, excluded = _filter_model(all_samples, model_name)
    all_names = sorted({s["name"] for s in all_samples})
    hist_bases = VLLM_HISTOGRAMS + EXTRA_HISTOGRAMS

    running = _sum(samples, ["num_requests_running"])
    waiting = _sum(samples, ["num_requests_waiting"])
    kv_usage = _max(samples, ["kv_cache_usage_perc", "gpu_cache_usage_perc"])
    hits = _sum(samples, ["prefix_cache_hits_total", "gpu_prefix_cache_hits_total"])
    queries = _sum(samples, ["prefix_cache_queries_total", "gpu_prefix_cache_queries_total"])
    gauge_rate = _last(samples, ["prefix_cache_hit_rate", "gpu_prefix_cache_hit_rate"])
    ext_hits = _sum(samples, ["external_prefix_cache_hits_total"])
    ext_queries = _sum(samples, ["external_prefix_cache_queries_total"])
    mm_hits = _sum(samples, ["mm_cache_hits_total"])
    mm_queries = _sum(samples, ["mm_cache_queries_total"])

    success_by_reason: dict[str, float] = {}
    for s in _by_base(samples, ["request_success_total"]):
        if not math.isfinite(s["value"]):
            continue
        reason = s["labels"].get("finished_reason", "unknown")
        success_by_reason[reason] = success_by_reason.get(reason, 0.0) + s["value"]

    histograms: dict[str, dict[str, Any]] = {}
    for base in hist_bases:
        hs = _hist_summary(samples, base)
        if hs:
            histograms[base] = hs

    def h(base: str, field: str = "avg") -> float | None:
        return (histograms.get(base) or {}).get(field)

    cache_config: dict[str, Any] = {}
    for s in samples:
        if _is_vllm_name(s["name"], "cache_config_info"):
            cache_config.update(s["labels"])
    cache_block = cache_config.get("block_size")
    cache_block_value: int | float | None = None
    if cache_block is not None:
        try:
            cache_block_value = _to_int_if_possible(float(str(cache_block)))
        except ValueError:
            cache_block_value = None

    metrics: dict[str, Any] = {
        # 兼容旧快照字段
        "num_requests_running": running,
        "num_requests_waiting": waiting,
        "kv_cache_usage_perc": kv_usage,
        "prefix_cache_hits_total": hits,
        "prefix_cache_queries_total": queries,
        "prefix_cache_hit_rate_gauge": gauge_rate,
        "prompt_tokens_total": _sum(samples, ["prompt_tokens_total"]),
        "generation_tokens_total": _sum(samples, ["generation_tokens_total"]),
        "request_success_total": sum(success_by_reason.values()) if success_by_reason else None,
        "request_success_by_reason": success_by_reason,
        "num_preemptions_total": _sum(samples, ["num_preemptions_total", "preemptions_total"]),
        "request_queue_time_avg_s": h("request_queue_time_seconds"),
        "request_prefill_time_avg_s": h("request_prefill_time_seconds"),
        "request_decode_time_avg_s": h("request_decode_time_seconds"),
        "request_inference_time_avg_s": h("request_inference_time_seconds"),
        "e2e_latency_avg_s": h("e2e_request_latency_seconds"),
        "request_generation_tokens_avg": h("request_generation_tokens"),
        "request_prompt_tokens_avg": h("request_prompt_tokens"),
        "ttft_avg_s": h("time_to_first_token_seconds"),
        "itl_avg_s": h("inter_token_latency_seconds"),
        "avg_generation_throughput_toks_per_s": _last(samples, ["avg_generation_throughput_toks_per_s"]),
        # 新增：缓存与引擎
        "prefix_cache_hit_rate_pct": _ratio_pct(hits, queries),
        "external_prefix_cache_hits_total": ext_hits,
        "external_prefix_cache_queries_total": ext_queries,
        "external_prefix_cache_hit_rate_pct": _ratio_pct(ext_hits, ext_queries),
        "mm_cache_hits_total": mm_hits,
        "mm_cache_queries_total": mm_queries,
        "mm_cache_hit_rate_pct": _ratio_pct(mm_hits, mm_queries),
        "engine_sleep_state": _last(samples, ["engine_sleep_state"]),
        "cache_block_size": cache_block_value,
        # 新增：直方图均值（完整分位数见 histograms）
        "time_per_output_token_avg_s": h("time_per_output_token_seconds"),
        "request_time_per_output_token_avg_s": h("request_time_per_output_token_seconds"),
        "request_max_num_generation_tokens_avg": h("request_max_num_generation_tokens"),
        "request_params_max_tokens_avg": h("request_params_max_tokens"),
        "request_params_n_avg": h("request_params_n"),
        "iteration_tokens_avg": h("iteration_tokens_total"),
        # 新增：HTTP 与进程运行时
        "http_requests_total": _sum(samples, ["http_requests_total"]),
        "http_request_duration_avg_s": h("http_request_duration_seconds"),
        "http_request_duration_highr_avg_s": h("http_request_duration_highr_seconds"),
        "http_request_size_avg_bytes": h("http_request_size_bytes"),
        "http_response_size_avg_bytes": h("http_response_size_bytes"),
        "process_cpu_seconds_total": _sum(samples, ["process_cpu_seconds_total"]),
        "process_resident_memory_bytes": _last(samples, ["process_resident_memory_bytes"]),
        "process_virtual_memory_bytes": _last(samples, ["process_virtual_memory_bytes"]),
        "process_open_fds": _last(samples, ["process_open_fds"]),
        "process_max_fds": _last(samples, ["process_max_fds"]),
        "process_start_time_seconds": _last(samples, ["process_start_time_seconds"]),
        "python_gc_collections_total": _sum(samples, ["python_gc_collections_total"]),
    }

    labels_by_name: dict[str, dict[str, str]] = {}
    for s in samples:
        if s["labels"] and s["name"] not in labels_by_name:
            labels_by_name[s["name"]] = s["labels"]
    info_labels = {
        name: labels
        for name, labels in labels_by_name.items()
        if name.endswith("_info") or types.get(name) == "info"
    }

    http_status = _group_by(samples, "http_requests_total", ("status", "status_code", "code"))
    http_handler = _group_by(samples, "http_requests_total", ("handler", "endpoint", "path"))
    engines = sorted({s["labels"].get("engine") for s in samples if s["labels"].get("engine")})
    groups: dict[str, Any] = {
        "request_success_by_reason": success_by_reason,
        "http_requests_by_status": http_status,
        "http_requests_by_handler": http_handler,
        "engines": engines,
    }

    process = {
        "cpu_seconds_total": metrics["process_cpu_seconds_total"],
        "resident_memory_bytes": metrics["process_resident_memory_bytes"],
        "virtual_memory_bytes": metrics["process_virtual_memory_bytes"],
        "open_fds": metrics["process_open_fds"],
        "max_fds": metrics["process_max_fds"],
        "start_time_seconds": metrics["process_start_time_seconds"],
    }
    http = {
        "requests_total": metrics["http_requests_total"],
        "request_duration_avg_s": metrics["http_request_duration_avg_s"],
        "request_duration_p50_s": h("http_request_duration_seconds", "p50"),
        "request_duration_p95_s": h("http_request_duration_seconds", "p95"),
        "request_duration_p99_s": h("http_request_duration_seconds", "p99"),
        "request_duration_highr_avg_s": metrics["http_request_duration_highr_avg_s"],
        "request_size_avg_bytes": metrics["http_request_size_avg_bytes"],
        "response_size_avg_bytes": metrics["http_response_size_avg_bytes"],
        "by_status": http_status,
        "by_handler": http_handler,
    }

    # 其余全部指标族（不丢弃未知指标）：按名聚合，跳过直方图分量与 _created 时间戳
    grouped: dict[str, list[float]] = {}
    for s in samples:
        if s["name"].endswith("_created"):
            continue
        if _is_hist_component(s["name"], hist_bases):
            continue
        grouped.setdefault(s["name"], []).append(s["value"])
    families = {name: _family_summary(vals, types.get(name, "")) for name, vals in sorted(grouped.items())}

    known_families_present = any(_is_known_family(name, hist_bases) for name in families)
    found_any = any(v is not None and v != {} for v in metrics.values()) or bool(histograms) or known_families_present
    snapshot: dict[str, Any] = {
        "available": found_any,
        "reason": "" if found_any else "未发现 vLLM 关键指标（可能版本命名不同或指标未启用）",
        "captured_at": now_iso(),
        "model_name": model_name or "",
        "label_matched": label_matched,
        "excluded_other_model_series": excluded,
        "unparsed_lines": unparsed,
        "metrics": metrics,
        "histograms": histograms,
        "groups": groups,
        "cache_config": cache_config,
        "engine": {"sleep_state": metrics["engine_sleep_state"], "engines": engines},
        "process": process,
        "http": http,
        "info": info_labels,
        "families_count": len(families),
    }
    if compact:
        snapshot["metric_names_count"] = len(all_names)
        snapshot["histograms"] = {
            k: v for k, v in histograms.items() if k in CORE_HISTOGRAMS or k in EXTRA_HISTOGRAMS
        }
        snapshot["families_other"] = {k: v for k, v in families.items() if not _is_known_family(k, hist_bases)}
    else:
        snapshot["metric_names_found"] = all_names
        snapshot["families"] = families
    return snapshot


def compute_prometheus_hit_rate(before: dict, after: dict) -> dict[str, Any] | None:
    """计算窗口内 Prometheus 口径前缀缓存命中率（counter 增量优先，gauge 兜底）。"""
    mb = (before or {}).get("metrics") or {}
    ma = (after or {}).get("metrics") or {}
    hb, ha = mb.get("prefix_cache_hits_total"), ma.get("prefix_cache_hits_total")
    qb, qa = mb.get("prefix_cache_queries_total"), ma.get("prefix_cache_queries_total")
    if None not in (hb, ha, qb, qa):
        dh = ha - hb
        dq = qa - qb
        if dq > 0 and dh >= 0:
            return {
                "rate": max(0.0, min(100.0, dh / dq * 100.0)),
                "kind": "counter_delta",
                "delta_hits": dh,
                "delta_queries": dq,
                "note": "指标口径（vLLM prefix_cache_hits/queries 增量）",
            }
    gauge = ma.get("prefix_cache_hit_rate_gauge")
    if gauge is None:
        gauge = mb.get("prefix_cache_hit_rate_gauge")
    if gauge is not None:
        rate = gauge * 100.0 if gauge <= 1.0 else gauge
        return {
            "rate": max(0.0, min(100.0, rate)),
            "kind": "gauge",
            "note": "指标口径（vLLM 前缀缓存命中率 gauge）",
        }
    return None
