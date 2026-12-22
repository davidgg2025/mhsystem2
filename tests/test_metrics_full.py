from app.clients.vllm_metrics import extract_vllm_snapshot
from app.services.diagnostics import build_stress_diagnostics
from app.services.monitor import compute_health_score, derive_load_metrics

FULL_METRICS = """
# HELP vllm:num_requests_running Number of running requests.
# TYPE vllm:num_requests_running gauge
vllm:num_requests_running{engine="0",model_name="m"} 2.0
vllm:num_requests_waiting{engine="0",model_name="m"} 1.0
vllm:kv_cache_usage_perc{engine="0",model_name="m"} 0.35
vllm:prefix_cache_hits_total{engine="0",model_name="m"} 100
vllm:prefix_cache_queries_total{engine="0",model_name="m"} 400
vllm:external_prefix_cache_hits_total{engine="0",model_name="m"} 5
vllm:external_prefix_cache_queries_total{engine="0",model_name="m"} 20
vllm:mm_cache_hits_total{engine="0",model_name="m"} 3
vllm:mm_cache_queries_total{engine="0",model_name="m"} 6
vllm:prompt_tokens_total{engine="0",model_name="m"} 1000
vllm:generation_tokens_total{engine="0",model_name="m"} 200
vllm:request_success_total{finished_reason="stop",model_name="m"} 5
vllm:request_success_total{finished_reason="length",model_name="m"} 2
vllm:num_preemptions_total{engine="0",model_name="m"} 1
vllm:engine_sleep_state{engine="0",model_name="m"} 0
vllm:cache_config_info{block_size="16",cache_dtype="auto",enable_prefix_caching="True",gpu_memory_utilization="0.8",model_name="m"} 1.0
# TYPE vllm:time_to_first_token_seconds histogram
vllm:time_to_first_token_seconds_bucket{le="0.1",model_name="m"} 1
vllm:time_to_first_token_seconds_bucket{le="0.5",model_name="m"} 2
vllm:time_to_first_token_seconds_bucket{le="1.0",model_name="m"} 3
vllm:time_to_first_token_seconds_bucket{le="+Inf",model_name="m"} 4
vllm:time_to_first_token_seconds_count{model_name="m"} 4
vllm:time_to_first_token_seconds_sum{model_name="m"} 1.2
# TYPE vllm:request_generation_tokens histogram
vllm:request_generation_tokens_bucket{le="50",model_name="m"} 3
vllm:request_generation_tokens_bucket{le="+Inf",model_name="m"} 4
vllm:request_generation_tokens_count{model_name="m"} 4
vllm:request_generation_tokens_sum{model_name="m"} 120
# TYPE vllm:iteration_tokens_total histogram
vllm:iteration_tokens_total_bucket{le="32",model_name="m"} 2
vllm:iteration_tokens_total_bucket{le="+Inf",model_name="m"} 4
vllm:iteration_tokens_total_count{model_name="m"} 4
vllm:iteration_tokens_total_sum{model_name="m"} 100
# TYPE vllm:request_params_max_tokens histogram
vllm:request_params_max_tokens_count{model_name="m"} 4
vllm:request_params_max_tokens_sum{model_name="m"} 400
# TYPE http_requests_total counter
http_requests_total{handler="/v1/chat/completions",method="POST",status="2xx"} 10
http_requests_total{handler="/tokenize",method="POST",status="2xx"} 7
http_requests_total{handler="/v1/chat/completions",method="POST",status="5xx"} 2
# TYPE process_cpu_seconds_total counter
process_cpu_seconds_total 12.5
process_resident_memory_bytes 104857600
process_open_fds 20
process_max_fds 1000
process_start_time_seconds 1000
# TYPE python_gc_collections_total counter
python_gc_collections_total{generation="0"} 5
python_info{version="3.12.0"} 1.0
# 未知指标也不丢弃
custom_unknown_metric{foo="bar"} 42
vllm:future_metric_total{model_name="m"} 7
# 另一个模型的指标应被过滤并计数
vllm:num_requests_running{engine="1",model_name="other"} 9
vllm:prompt_tokens_total{engine="1",model_name="other"} 99
"""


def test_extract_keeps_all_metrics_and_global_series():
    snap = extract_vllm_snapshot(FULL_METRICS, "m")
    m = snap["metrics"]
    assert snap["available"] is True
    assert snap["label_matched"] is True
    assert snap["excluded_other_model_series"] == 2
    # 无 model_name 的进程/HTTP/未知指标不会被模型过滤丢弃
    assert m["process_cpu_seconds_total"] == 12.5
    assert m["process_resident_memory_bytes"] == 104857600.0
    assert m["python_gc_collections_total"] == 5.0
    assert m["http_requests_total"] == 19.0
    # 新增标量
    assert m["external_prefix_cache_hits_total"] == 5.0
    assert m["mm_cache_hits_total"] == 3.0
    assert m["mm_cache_hit_rate_pct"] == 50.0
    assert m["prefix_cache_hit_rate_pct"] == 25.0
    assert m["engine_sleep_state"] == 0.0
    assert m["cache_block_size"] == 16
    assert m["iteration_tokens_avg"] == 25.0
    assert m["request_params_max_tokens_avg"] == 100.0
    assert m["request_generation_tokens_avg"] == 30.0
    assert m["ttft_avg_s"] == 0.3
    # 不出现在分组与快照中的其他模型计数（2.0 + 1.0 = 3.0）
    assert m["num_requests_running"] == 2.0
    # 全量指标名不截断，未知指标进入 families
    names = snap["metric_names_found"]
    assert "custom_unknown_metric" in names
    assert "vllm:future_metric_total" in names
    fam = snap["families"]
    assert fam["custom_unknown_metric"]["sum"] == 42.0
    assert fam["vllm:future_metric_total"]["sum"] == 7.0
    assert fam["python_gc_collections_total"]["samples"] == 1
    assert "vllm:kv_cache_usage_perc" in fam
    # 分组与配置
    assert snap["cache_config"]["block_size"] == "16"
    assert snap["cache_config"]["enable_prefix_caching"] == "True"
    assert snap["groups"]["request_success_by_reason"] == {"stop": 5.0, "length": 2.0}
    g = snap["groups"]
    assert g["http_requests_by_status"]["2xx"] == 17.0
    assert g["http_requests_by_status"]["5xx"] == 2.0
    assert g["http_requests_by_handler"]["/v1/chat/completions"] == 12.0
    assert g["engines"] == ["0"]


def test_extract_histogram_quantiles():
    snap = extract_vllm_snapshot(FULL_METRICS, "m")
    hist = snap["histograms"]
    ttft = hist["time_to_first_token_seconds"]
    assert ttft["count"] == 4.0
    assert ttft["sum"] == 1.2
    assert ttft["avg"] == 0.3
    assert ttft["p50"] == 0.5
    assert ttft["p95"] == 1.0
    assert ttft["p99"] == 1.0
    gen = hist["request_generation_tokens"]
    assert gen["count"] == 4.0 and gen["avg"] == 30.0
    assert abs(gen["p50"] - 100.0 / 3.0) < 0.01  # rank=2 在 le=50 桶内（prev bound=0 count=0）线性插值
    assert "request_params_max_tokens" in hist
    assert hist["request_params_max_tokens"]["avg"] == 100.0
    # 无 bucket 的 summary 只给 avg/count/sum
    assert "p50" not in hist["request_params_max_tokens"]


def test_extract_compact_snapshot_shape():
    compact = extract_vllm_snapshot(FULL_METRICS, "m", compact=True)
    assert "families" not in compact
    assert compact["metric_names_count"] >= 20
    # 未知族不丢弃
    other = compact["families_other"]
    assert "custom_unknown_metric" in other
    assert "vllm:future_metric_total" in other
    # 已知族不重复进入 families_other
    assert "python_gc_collections_total" not in other
    # 直方图保留核心，其他通过 metrics 标量保留
    assert "time_to_first_token_seconds" in compact["histograms"]
    assert "request_params_max_tokens" not in compact["histograms"]
    assert compact["metrics"]["request_params_max_tokens_avg"] == 100.0
    # 进程/HTTP/配置仍在 compact 快照中
    assert compact["process"]["resident_memory_bytes"] == 104857600.0
    assert compact["http"]["by_status"]["5xx"] == 2.0
    assert compact["cache_config"]["block_size"] == "16"


def test_derive_load_metrics_states():
    prev = {"prompt_tokens_total": 1000.0, "generation_tokens_total": 200.0, "request_success_total": 7.0, "http_requests_total": 19.0}
    cur = {"prompt_tokens_total": 1600.0, "generation_tokens_total": 500.0, "request_success_total": 10.0, "http_requests_total": 25.0}
    load = derive_load_metrics(prev, "2026-01-01T10:00:00", cur, "2026-01-01T10:00:15")
    assert load["window_sec"] == 15.0
    assert load["load_state"] == "active"
    assert load["prompt_tps"] == 40.0
    assert load["generation_tps"] == 20.0
    assert load["request_qps"] == 0.2
    assert load["http_qps"] == 0.4
    # 无新增 → idle
    idle = derive_load_metrics(cur, "2026-01-01T10:00:15", cur, "2026-01-01T10:00:30")
    assert idle["load_state"] == "idle"
    assert idle["generation_tps"] == 0.0
    # 计数器回退（vLLM 重启）→ 不判负载
    reset = derive_load_metrics(cur, "2026-01-01T10:00:15", prev, "2026-01-01T10:00:30")
    assert reset["load_state"] == "unknown"
    assert reset["generation_tps"] is None
    # 首次采样
    first = derive_load_metrics(None, None, cur, "2026-01-01T10:00:00")
    assert first["load_state"] == "unknown"
    # idle 标注进入健康分备注
    info = compute_health_score(health_ok=True, health_latency_ms=100.0, metrics=cur, slo={}, load=idle)
    assert info["load"]["load_state"] == "idle"
    assert any("实例空闲" in n for n in info["notes"])


def _snap(before: bool, overrides: dict | None = None) -> dict:
    base = {
        "available": True,
        "captured_at": "2026-01-01T10:00:00" if before else "2026-01-01T10:00:30",
        "model_name": "m",
        "label_matched": True,
        "metrics": {
            "num_requests_running": 1.0,
            "num_requests_waiting": 0.0,
            "kv_cache_usage_perc": 0.2,
            "prefix_cache_hits_total": 100.0,
            "prefix_cache_queries_total": 400.0,
            "request_success_total": 7.0 if before else 17.0,
            "request_success_by_reason": {"stop": 5.0, "length": 2.0} if before else {"stop": 12.0, "length": 5.0},
            "prompt_tokens_total": 1000.0 if before else 2000.0,
            "generation_tokens_total": 200.0 if before else 400.0,
            "request_queue_time_avg_s": 0.02,
            "request_prefill_time_avg_s": 0.1,
            "request_decode_time_avg_s": 0.3,
            "e2e_latency_avg_s": 0.45,
            "ttft_avg_s": 0.2,
            "itl_avg_s": 0.01,
            "time_per_output_token_avg_s": 0.01,
            "request_prompt_tokens_avg": 100.0,
            "request_generation_tokens_avg": 20.0,
            "request_params_max_tokens_avg": 32.0,
            "iteration_tokens_avg": 30.0,
            "http_requests_total": 19.0 if before else 31.0,
            "process_cpu_seconds_total": 12.0 if before else 15.0,
            "process_resident_memory_bytes": 104857600.0,
            "prefix_cache_hit_rate_pct": 25.0,
            "cache_block_size": 16,
            "engine_sleep_state": 0.0,
        },
        "histograms": {
            "time_to_first_token_seconds": {"avg": 0.2, "p50": 0.15, "p95": 0.4, "count": 10.0},
            "e2e_request_latency_seconds": {"avg": 0.45, "p50": 0.4, "p95": 0.9, "count": 10.0},
        },
        "groups": {
            "request_success_by_reason": {"stop": 5.0},
            "http_requests_by_status": {"2xx": 19.0} if before else {"2xx": 30.0, "5xx": 1.0},
            "http_requests_by_handler": {"/v1/chat/completions": 12.0},
            "engines": ["0"],
        },
        "cache_config": {"block_size": "16", "enable_prefix_caching": "True"},
        "process": {
            "cpu_seconds_total": 12.0 if before else 15.0,
            "resident_memory_bytes": 104857600.0,
            "start_time_seconds": 1000.0,
            "open_fds": 20.0,
            "max_fds": 1000.0,
        },
        "http": {
            "requests_total": 19.0 if before else 31.0,
            "request_duration_avg_s": 0.05,
            "by_status": {"2xx": 19.0} if before else {"2xx": 30.0, "5xx": 1.0},
            "by_handler": {"/v1/chat/completions": 12.0},
        },
        "families": {"custom_unknown_metric": {"type": "gauge", "samples": 1, "sum": 42.0}},
        "metric_names_found": ["vllm:kv_cache_usage_perc", "custom_unknown_metric"],
        "excluded_other_model_series": 0,
        "unparsed_lines": 0,
    }
    if overrides:
        for key, value in overrides.items():
            if isinstance(value, dict) and isinstance(base.get(key), dict):
                base[key] = {**base[key], **value}
            else:
                base[key] = value
    return base


def test_diagnostics_uses_full_metrics():
    base = _snap(True)
    after = _snap(False)
    summary = {
        "success_rate": 100.0,
        "success_count": 10,
        "total_count": 10,
        "ttft_p50_ms": 150.0,
        "ttft_p95_ms": 380.0,
        "tpot_p50_ms": 10.0,
        "e2e_p50_ms": 400.0,
        "e2e_p95_ms": 900.0,
        "actual_hit_rate": 25.0,
        "theoretical_hit_rate": 25.0,
        "actual_hit_rate_source": "response_usage",
        "generation_tps": 20.0,
    }
    notes = build_stress_diagnostics(summary, base, after, concurrency=4, stream=True, block_size=16)
    titles = [n["title"] for n in notes]
    assert "Block 大小自动核对一致" in titles
    assert "服务端 TTFT 直方图交叉参考" in titles
    assert "服务端请求构成与调度规模" in titles
    assert "服务端请求完成增量" in titles
    assert "服务端进程资源" in titles
    assert "HTTP 接口层指标" in titles
    assert "HTTP 层出现 4xx/5xx 响应" in titles
    assert "服务端指标覆盖范围" in titles
    proc_note = next(n for n in notes if n["title"] == "服务端进程资源")
    # 30 秒窗口 CPU 增量 3s → 约 10%
    assert proc_note["evidence"]["cpu_pct"] == 10.0
    # block_size 不一致给出 warning
    notes_bad = build_stress_diagnostics(summary, base, _snap(False, {"cache_config": {"block_size": "32"}}), concurrency=4, stream=True, block_size=16)
    bad = [n for n in notes_bad if n["title"] == "Block 大小配置与服务端不一致"]
    assert bad and bad[0]["severity"] == "warning"
    # 进程重启 warning
    restarted = _snap(False)
    restarted["process"]["start_time_seconds"] = 2000.0
    notes_restart = build_stress_diagnostics(summary, base, restarted, concurrency=4, stream=True, block_size=16)
    assert any(n["title"] == "服务端进程在压测窗口内发生重启" for n in notes_restart)


def test_health_score_offline_ignores_fast_failure_latency():
    """探活失败时失败耗时只代表失败得快，不能给延迟维度打高分；离线目标健康分应为 0。"""
    fast_fail = compute_health_score(health_ok=False, health_latency_ms=0.4, metrics={}, slo={})
    assert fast_fail["score"] == 0.0
    latency = next(d for d in fast_fail["dimensions"] if d["key"] == "latency")
    assert latency["score"] is None and "探活失败" in latency["note"]
    assert any("延迟" in label for label in fast_fail["missing"])
    # 探活正常时延迟维度照常按耗时计分
    healthy = compute_health_score(health_ok=True, health_latency_ms=100.0, metrics={}, slo={})
    latency_ok = next(d for d in healthy["dimensions"] if d["key"] == "latency")
    assert latency_ok["score"] is not None and latency_ok["score"] > 22.0
    assert healthy["score"] > 0
