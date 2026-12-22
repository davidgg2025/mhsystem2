from __future__ import annotations

import random

from app.services.metrics import aggregate_round, enrich_request_result, nearest_rank, percentile_summary


def test_nearest_rank_basic():
    values = [10, 20, 30, 40, 50, 60, 70, 80, 90, 100]
    assert nearest_rank(values, 50) == 50
    assert nearest_rank(values, 95) == 100
    assert nearest_rank(values, 99) == 100
    assert nearest_rank([], 50) is None
    assert nearest_rank([42], 95) == 42
    assert nearest_rank(values, 0) == 10
    assert nearest_rank(values, 100) == 100
    # 乱序输入
    assert nearest_rank([100, 10, 50], 50) == 50


def test_percentile_summary():
    summary = percentile_summary([100, 200, 300, 400])
    assert summary == {"p50": 200.0, "p95": 400.0, "p99": 400.0}
    assert percentile_summary([]) == {"p50": None, "p95": None, "p99": None}


def test_percentile_summary_matches_nearest_rank_on_varied_samples():
    """单次排序实现必须与逐项 nearest_rank 口径一致（含乱序、None、小数与不修改入参）。"""
    rng = random.Random(20261222)
    for size in (1, 2, 3, 10, 37, 100):
        values = [round(rng.uniform(0.5, 5000), 4) for _ in range(size)]
        shuffled = values[:]
        rng.shuffle(shuffled)
        before = list(shuffled)
        summary = percentile_summary(shuffled)
        assert summary["p50"] == round(nearest_rank(values, 50), 3)
        assert summary["p95"] == round(nearest_rank(values, 95), 3)
        assert summary["p99"] == round(nearest_rank(values, 99), 3)
        assert shuffled == before
    mixed = [None, 1.23456, 3.45678]
    snapshot = list(mixed)
    assert percentile_summary(mixed) == {"p50": 1.235, "p95": 3.457, "p99": 3.457}
    assert mixed == snapshot


def test_enrich_stream_metrics():
    raw = {
        "success": True,
        "stream": True,
        "ttft_ms": 200.0,
        "e2e_ms": 1000.0,
        "completion_tokens": 51,
        "prompt_tokens": 100,
        "cached_tokens": 80,
        "usage_present": True,
        "token_source": "usage",
    }
    out = enrich_request_result(raw, 0)
    # TPOT = (e2e - ttft) / (completion - 1) = 800 / 50 = 16ms
    assert out["tpot_ms"] == 16.0
    assert out["tps"] == 62.5
    assert out["output_tps"] == 51.0
    assert out["cached_tokens_present"] is True
    assert out["cached_tokens"] == 80


def test_enrich_non_stream_has_no_ttft_tpot():
    raw = {
        "success": True,
        "stream": False,
        "e2e_ms": 500.0,
        "completion_tokens": 25,
        "prompt_tokens": 50,
        "cached_tokens": None,
        "usage_present": True,
    }
    out = enrich_request_result(raw, 1)
    assert out["ttft_ms"] is None
    assert out["tpot_ms"] is None
    assert out["tps"] is None
    assert out["cached_tokens_present"] is False
    assert out["cached_tokens"] is None


def test_enrich_failed_request_clears_metrics():
    raw = {"success": False, "stream": True, "e2e_ms": 300.0, "error_type": "timeout", "error_message": "超时"}
    out = enrich_request_result(raw, 2)
    assert out["success"] is False
    assert out["ttft_ms"] is None
    assert out["tpot_ms"] is None
    assert out["prompt_tokens"] is None
    assert out["error_type"] == "timeout"


def test_aggregate_success_and_hit_rate_from_usage():
    results = [
        {
            "success": True,
            "ttft_ms": 100.0,
            "tpot_ms": 10.0,
            "e2e_ms": 500.0,
            "prompt_tokens": 100,
            "completion_tokens": 20,
            "cached_tokens": 80,
            "usage_present": True,
            "token_source": "usage",
        },
        {
            "success": True,
            "ttft_ms": 200.0,
            "tpot_ms": 30.0,
            "e2e_ms": 900.0,
            "prompt_tokens": 100,
            "completion_tokens": 30,
            "cached_tokens": 80,
            "usage_present": True,
            "token_source": "usage",
        },
    ]
    agg = aggregate_round(
        results,
        duration_ms=2000.0,
        gpu_count=2,
        theoretical_hit_rate=80.0,
        cache_usage_supported=True,
        concurrency=2,
    )
    assert agg["status"] == "success"
    assert agg["success_rate"] == 100.0
    assert agg["ttft_p50_ms"] == 100.0
    assert agg["ttft_p95_ms"] == 200.0
    assert agg["actual_hit_rate"] == 80.0
    assert agg["actual_hit_rate_source"] == "response_usage"
    assert agg["deviation_pp"] == 0.0
    assert agg["cached_tokens_total"] == 160
    assert agg["cached_tokens_samples"] == 2
    assert agg["per_gpu_gen_tps"] == round((50 / 2.0) / 2, 3)
    assert agg["per_gpu_rps"] == round((2 / 2.0) / 2, 3)


def test_aggregate_missing_cached_treated_as_zero_when_supported():
    results = [
        {
            "success": True,
            "ttft_ms": 100.0,
            "tpot_ms": 10.0,
            "e2e_ms": 500.0,
            "prompt_tokens": 100,
            "completion_tokens": 20,
            "cached_tokens": None,
            "usage_present": True,
        }
    ]
    agg = aggregate_round(results, duration_ms=1000.0, cache_usage_supported=True)
    assert agg["actual_hit_rate"] == 0.0
    assert agg["actual_hit_rate_source"] == "response_usage"
    assert results[0]["cached_tokens"] == 0
    assert agg["cached_tokens_samples"] == 1


def test_aggregate_prometheus_fallback_and_both_source():
    results = [
        {
            "success": True,
            "ttft_ms": 100.0,
            "tpot_ms": 10.0,
            "e2e_ms": 500.0,
            "prompt_tokens": 100,
            "completion_tokens": 20,
            "cached_tokens": None,
            "usage_present": True,
        }
    ]
    # 不支持 cached_tokens 字段时，响应缺失字段不按 0 处理，退回 Prometheus 口径
    agg = aggregate_round(
        results,
        duration_ms=1000.0,
        cache_usage_supported=False,
        prometheus_hit_rate=75.0,
        theoretical_hit_rate=80.0,
    )
    assert agg["actual_hit_rate"] == 75.0
    assert agg["actual_hit_rate_source"] == "prometheus"
    assert agg["deviation_pp"] == -5.0

    results[0]["cached_tokens"] = 60
    agg2 = aggregate_round(
        results,
        duration_ms=1000.0,
        cache_usage_supported=True,
        prometheus_hit_rate=55.0,
        theoretical_hit_rate=80.0,
    )
    assert agg2["actual_hit_rate"] == 60.0
    assert agg2["actual_hit_rate_source"] == "both"
    assert agg2["prometheus_hit_rate"] == 55.0

    agg3 = aggregate_round(
        [{"success": True, "e2e_ms": 100.0, "prompt_tokens": 10, "completion_tokens": 2}],
        duration_ms=100.0,
    )
    assert agg3["actual_hit_rate"] is None
    assert agg3["actual_hit_rate_source"] is None


def test_aggregate_partial_failed_and_errors():
    results = [
        {"success": True, "ttft_ms": 100.0, "e2e_ms": 300.0, "prompt_tokens": 10, "completion_tokens": 5},
        {"success": False, "error_type": "timeout", "error_message": "读取超时"},
        {"success": False, "error_type": "timeout", "error_message": "读取超时2"},
        {"success": False, "error_type": "http_500", "error_message": "服务端错误"},
    ]
    agg = aggregate_round(results, duration_ms=1000.0, stream=False)
    assert agg["status"] == "partial"
    assert agg["success_rate"] == 25.0
    assert agg["error_summary"] == {"timeout": 2, "http_500": 1}
    assert agg["error_messages"]["timeout"] == "读取超时"
    notes = agg["diagnostics"]
    assert any("非流式模式不测 TTFT" in n for n in notes)
    assert any("失败请求" in n for n in notes)

    failed = aggregate_round([{"success": False, "error_type": "connect_error"}], duration_ms=10.0)
    assert failed["status"] == "failed"
    assert failed["success_rate"] == 0.0


def test_aggregate_diagnostics_deviation_and_estimated():
    results = [
        {
            "success": True,
            "ttft_ms": 100.0,
            "tpot_ms": 10.0,
            "e2e_ms": 500.0,
            "prompt_tokens": 100,
            "completion_tokens": 20,
            "cached_tokens": 40,
            "usage_present": True,
            "token_source": "estimated",
        }
    ]
    agg = aggregate_round(
        results,
        duration_ms=1000.0,
        theoretical_hit_rate=80.0,
        theoretical_estimated=True,
        gpu_count_confirmed=False,
        concurrency=1,
    )
    notes = agg["diagnostics"]
    assert agg["deviation_pp"] == -40.0
    assert any("低于理论值" in n and "40.0" in n for n in notes)
    assert any("理论命中率按估算" in n for n in notes)
    assert any("估算值" in n for n in notes)
    assert any("GPU 卡数未确认" in n for n in notes)
    # 偏差不超过 5 个百分点不提示
    agg_ok = aggregate_round(
        [dict(results[0], cached_tokens=78)],
        duration_ms=1000.0,
        theoretical_hit_rate=80.0,
    )
    assert not any("低于理论值" in n or "高于理论值" in n for n in agg_ok["diagnostics"])
