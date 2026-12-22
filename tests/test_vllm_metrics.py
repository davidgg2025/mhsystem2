from __future__ import annotations

from app.clients.vllm_metrics import (
    compute_prometheus_hit_rate,
    extract_vllm_snapshot,
    parse_prometheus,
)

SAMPLE_METRICS = """
# HELP vllm:num_requests_running Number of running requests.
# TYPE vllm:num_requests_running gauge
vllm:num_requests_running{model_name="qwen2-vl-2b-awq"} 2.0
vllm:num_requests_waiting{model_name="qwen2-vl-2b-awq"} 1.0
vllm:kv_cache_usage_perc{model_name="qwen2-vl-2b-awq"} 0.35
vllm:prefix_cache_hits_total{model_name="qwen2-vl-2b-awq"} 100
vllm:prefix_cache_queries_total{model_name="qwen2-vl-2b-awq"} 400
vllm:prompt_tokens_total{model_name="qwen2-vl-2b-awq"} 1000
vllm:generation_tokens_total{model_name="qwen2-vl-2b-awq"} 200
vllm:request_success_total{finished_reason="stop",model_name="qwen2-vl-2b-awq"} 5
vllm:request_success_total{finished_reason="length",model_name="qwen2-vl-2b-awq"} 2
vllm:request_queue_time_seconds_sum{model_name="qwen2-vl-2b-awq"} 1.5
vllm:request_queue_time_seconds_count{model_name="qwen2-vl-2b-awq"} 3
vllm:time_to_first_token_seconds_sum{model_name="qwen2-vl-2b-awq"} 0.4
vllm:time_to_first_token_seconds_count{model_name="qwen2-vl-2b-awq"} 2
vllm:num_preemptions_total{model_name="qwen2-vl-2b-awq"} 0
vllm:avg_generation_throughput_toks_per_s{model_name="qwen2-vl-2b-awq"} 25.5
"""


def test_parse_prometheus_basic():
    samples = parse_prometheus(SAMPLE_METRICS)
    names = [s["name"] for s in samples]
    assert "vllm:num_requests_running" in names
    stop = [s for s in samples if s["labels"].get("finished_reason") == "stop"]
    assert len(stop) == 1 and stop[0]["value"] == 5.0
    # 空文本与非法行被忽略
    assert parse_prometheus("") == []
    assert parse_prometheus("not a metric line\nvllm:x 3.0")[0]["value"] == 3.0


def test_extract_vllm_snapshot():
    snap = extract_vllm_snapshot(SAMPLE_METRICS, "qwen2-vl-2b-awq")
    m = snap["metrics"]
    assert snap["available"] is True
    assert snap["label_matched"] is True
    assert m["num_requests_running"] == 2.0
    assert m["num_requests_waiting"] == 1.0
    assert m["kv_cache_usage_perc"] == 0.35
    assert m["prefix_cache_hits_total"] == 100.0
    assert m["prefix_cache_queries_total"] == 400.0
    assert m["prompt_tokens_total"] == 1000.0
    assert m["generation_tokens_total"] == 200.0
    assert m["request_success_total"] == 7.0
    assert m["request_success_by_reason"] == {"stop": 5.0, "length": 2.0}
    assert m["request_queue_time_avg_s"] == 0.5
    assert m["ttft_avg_s"] == 0.2
    assert m["num_preemptions_total"] == 0.0
    assert m["avg_generation_throughput_toks_per_s"] == 25.5


def test_extract_vllm_snapshot_model_label_mismatch():
    snap = extract_vllm_snapshot(SAMPLE_METRICS, "other-model")
    assert snap["available"] is True
    assert snap["label_matched"] is False


def test_extract_vllm_snapshot_unavailable():
    snap = extract_vllm_snapshot("", "m")
    assert snap["available"] is False
    assert snap["metrics"] == {}
    snap2 = extract_vllm_snapshot("# only comments\nfoo 1\n", "m")
    assert snap2["available"] is False


def test_compute_prometheus_hit_rate_counter_delta():
    before = extract_vllm_snapshot(SAMPLE_METRICS, "qwen2-vl-2b-awq")
    after_text = SAMPLE_METRICS.replace("vllm:prefix_cache_hits_total{model_name=\"qwen2-vl-2b-awq\"} 100",
                                        "vllm:prefix_cache_hits_total{model_name=\"qwen2-vl-2b-awq\"} 130")
    after_text = after_text.replace("vllm:prefix_cache_queries_total{model_name=\"qwen2-vl-2b-awq\"} 400",
                                    "vllm:prefix_cache_queries_total{model_name=\"qwen2-vl-2b-awq\"} 500")
    after = extract_vllm_snapshot(after_text, "qwen2-vl-2b-awq")
    res = compute_prometheus_hit_rate(before, after)
    assert res is not None
    assert res["kind"] == "counter_delta"
    assert res["rate"] == 30.0
    assert res["delta_hits"] == 30.0
    assert res["delta_queries"] == 100.0


def test_compute_prometheus_hit_rate_gauge_fallback_and_none():
    before = {"metrics": {}}
    after = {"metrics": {"prefix_cache_hit_rate_gauge": 0.42}}
    res = compute_prometheus_hit_rate(before, after)
    assert res is not None and res["kind"] == "gauge" and res["rate"] == 42.0
    after2 = {"metrics": {"prefix_cache_hit_rate_gauge": 42.0}}
    res2 = compute_prometheus_hit_rate(before, after2)
    assert res2 is not None and res2["rate"] == 42.0
    assert compute_prometheus_hit_rate(before, {"metrics": {}}) is None
    # counter 增量查询数为 0 时回退到 gauge
    b3 = {"metrics": {"prefix_cache_hits_total": 10, "prefix_cache_queries_total": 20}}
    a3 = {"metrics": {"prefix_cache_hits_total": 10, "prefix_cache_queries_total": 20, "prefix_cache_hit_rate_gauge": 0.5}}
    res3 = compute_prometheus_hit_rate(b3, a3)
    assert res3 is not None and res3["kind"] == "gauge"
