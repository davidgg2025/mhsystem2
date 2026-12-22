from __future__ import annotations

from datetime import timedelta

from app.core.errors import AppError
from app.core.timeutil import now_local
from app.repositories.monitor import MonitorRepository
from app.repositories.targets import TargetRepository
from app.services.baseline import MIN_SAMPLES, BaselineService
from app.services.recommendations import build_recommendations

from conftest import base_target_payload

REQUIRED_KEYS = {"health_score", "latency", "kv", "queue", "throughput"}


async def _target(repo: TargetRepository) -> dict:
    return await repo.create(
        {
            "id": "t-1",
            "name": "基线目标",
            "base_url": "http://127.0.0.1:8000/v1",
            "model": "m1",
        }
    )


async def _add_samples(repo: MonitorRepository, count: int, *, with_kv: bool = True) -> None:
    base = now_local()
    for i in range(count):
        ts = (base - timedelta(minutes=count - i)).isoformat(timespec="seconds")
        await repo.add_sample(
            {
                "target_id": "t-1",
                "ts": ts,
                "health_ok": True,
                "health_latency_ms": 100.0 + i,
                "score": 90.0,
                "status": "healthy",
                "metrics": {
                    "kv_cache_usage_perc": 0.5 if with_kv else None,
                    "num_requests_waiting": 2,
                    "avg_generation_throughput_toks_per_s": 100.0,
                    "ttft_avg_s": 0.2,
                },
                "derived": {"generation_tps": 100.0, "load_state": "active"},
            }
        )


async def test_baseline_building_when_samples_insufficient(db):
    targets = TargetRepository(db)
    monitor = MonitorRepository(db)
    await _target(targets)
    await _add_samples(monitor, 3)

    data = await BaselineService(monitor, targets).build("t-1", days=7)
    assert data["building"] is True
    assert data["reason"]
    assert data["sample_count"] == 3
    assert data["min_samples"] == MIN_SAMPLES
    assert REQUIRED_KEYS.issubset(set(data["metrics"]))
    for key in REQUIRED_KEYS:
        item = data["metrics"][key]
        assert item["baseline"] is None
        assert item["deviation"] is None
        assert item["state"] == "building"


async def test_baseline_no_samples(db):
    targets = TargetRepository(db)
    monitor = MonitorRepository(db)
    await _target(targets)
    data = await BaselineService(monitor, targets).build("t-1", days=7)
    assert data["building"] is True
    assert data["sample_count"] == 0
    assert data["metrics"]["health_score"]["current"] is None
    assert data["metrics"]["health_score"]["state"] == "building"


async def test_baseline_ready_with_deviation(db):
    targets = TargetRepository(db)
    monitor = MonitorRepository(db)
    await _target(targets)
    await _add_samples(monitor, MIN_SAMPLES + 5)
    # 最新样本明显劣化
    await monitor.add_sample(
        {
            "target_id": "t-1",
            "ts": now_local().isoformat(timespec="seconds"),
            "health_ok": True,
            "health_latency_ms": 900.0,
            "score": 40.0,
            "status": "abnormal",
            "metrics": {
                "kv_cache_usage_perc": 0.9,
                "num_requests_waiting": 20,
                "avg_generation_throughput_toks_per_s": 20.0,
                "ttft_avg_s": 0.9,
            },
            "derived": {"generation_tps": 20.0, "load_state": "active"},
        }
    )

    data = await BaselineService(monitor, targets).build("t-1", days=7)
    assert data["building"] is False
    assert data["reason"] == ""
    health = data["metrics"]["health_score"]
    assert health["current"] == 40.0
    assert health["baseline"] == 90.0
    assert health["deviation"] == -50.0
    assert health["state"] == "low"
    assert data["metrics"]["throughput"]["state"] == "low"
    assert data["metrics"]["kv"]["state"] == "high"
    assert data["metrics"]["latency"]["current"] == 900.0
    assert data["metrics"]["ttft"]["current"] == 900.0


async def test_baseline_missing_metric_not_zero(db):
    targets = TargetRepository(db)
    monitor = MonitorRepository(db)
    await _target(targets)
    await _add_samples(monitor, MIN_SAMPLES + 5, with_kv=False)

    data = await BaselineService(monitor, targets).build("t-1", days=7)
    kv = data["metrics"]["kv"]
    assert kv["current"] is None
    assert kv["baseline"] is None
    assert kv["state"] == "missing"
    assert data["metrics"]["health_score"]["baseline"] is not None


async def test_baseline_zero_value_not_flagged_high(db):
    """基线为 0 时不得把任何非 0 当前值判为 high。

    空载期吞吐基线为 0，早上第一个真实请求进来会被误判为"高于基线"。
    正确行为：基线为 0 时返回 unknown，表示无法计算相对偏离。
    """
    targets = TargetRepository(db)
    monitor = MonitorRepository(db)
    await _target(targets)
    base = now_local()
    for i in range(MIN_SAMPLES + 2):
        ts = (base - timedelta(minutes=MIN_SAMPLES + 2 - i)).isoformat(timespec="seconds")
        await monitor.add_sample(
            {
                "target_id": "t-1",
                "ts": ts,
                "health_ok": True,
                "health_latency_ms": 100.0,
                "score": 90.0,
                "status": "healthy",
                "metrics": {
                    "kv_cache_usage_perc": 0.0,
                    "num_requests_waiting": 0,
                    "avg_generation_throughput_toks_per_s": 0.0,
                    "ttft_avg_s": 0.2,
                },
                "derived": {"generation_tps": 0.0, "load_state": "idle"},
            }
        )

    data = await BaselineService(monitor, targets).build("t-1", days=7)
    assert data["idle_only"] is True
    throughput = data["metrics"]["throughput"]
    # 空载样本被排除后基线为 None（比原来的 0/high 更合理）
    assert throughput["baseline"] is None
    assert throughput["state"] == "missing"
    # 纯函数级保护：即使基数为 0，也不得判为 high
    from app.services.baseline import _state

    assert _state(current=50.0, baseline=0.0, building=False) == "unknown"
    assert _state(current=0.0, baseline=0.0, building=False) == "unknown"


async def test_baseline_hit_rate_feeds_recommendation(db):
    """基线必须产出 hit_rate，否则命中率下降规则永远不触发。

    这是端到端回归：基线服务 → 建议规则，而不是在 evidence 里手写基线值。
    """
    targets = TargetRepository(db)
    monitor = MonitorRepository(db)
    await _target(targets)
    base = now_local()
    for i in range(MIN_SAMPLES + 2):
        ts = (base - timedelta(minutes=MIN_SAMPLES + 2 - i)).isoformat(timespec="seconds")
        await monitor.add_sample(
            {
                "target_id": "t-1",
                "ts": ts,
                "health_ok": True,
                "health_latency_ms": 100.0,
                "score": 90.0,
                "status": "healthy",
                "metrics": {
                    "kv_cache_usage_perc": 0.5,
                    "num_requests_waiting": 2,
                    "avg_generation_throughput_toks_per_s": 100.0,
                    "ttft_avg_s": 0.2,
                    "prefix_cache_hit_rate_pct": 80.0,
                },
                "derived": {"generation_tps": 100.0, "load_state": "active"},
            }
        )
    # 最新样本命中率骤降
    await monitor.add_sample(
        {
            "target_id": "t-1",
            "ts": now_local().isoformat(timespec="seconds"),
            "health_ok": True,
            "health_latency_ms": 100.0,
            "score": 90.0,
            "status": "healthy",
            "metrics": {
                "kv_cache_usage_perc": 0.5,
                "num_requests_waiting": 2,
                "avg_generation_throughput_toks_per_s": 100.0,
                "ttft_avg_s": 0.2,
                "prefix_cache_hit_rate_pct": 40.0,
            },
            "derived": {"generation_tps": 100.0, "load_state": "active"},
        }
    )

    data = await BaselineService(monitor, targets).build("t-1", days=7)
    assert "hit_rate" in data["metrics"]
    hr = data["metrics"]["hit_rate"]
    assert hr["baseline"] == 80.0
    assert hr["current"] == 40.0

    recs = build_recommendations(status="degraded", evidence={}, baseline=data["metrics"])
    assert any(r["rule_id"] == "hit_rate_drop" for r in recs), recs


async def test_baseline_requires_time_coverage(db):
    """样本够但覆盖天数不足时不得宣布建立。

    原逻辑只要 30 条样本即成立，配合 15 秒采样 = 7.5 分钟，
    可能全在凌晨空载时段，给用户错误的可信感。
    """
    targets = TargetRepository(db)
    monitor = MonitorRepository(db)
    await _target(targets)
    base = now_local()
    # 40 条样本全部集中在最近 2 小时
    for i in range(40):
        ts = (base - timedelta(minutes=40 - i)).isoformat(timespec="seconds")
        await monitor.add_sample(
            {
                "target_id": "t-1",
                "ts": ts,
                "health_ok": True,
                "health_latency_ms": 100.0,
                "score": 90.0,
                "status": "healthy",
                "time_slot": "工作时段",
                "metrics": {
                    "kv_cache_usage_perc": 0.5,
                    "num_requests_waiting": 2,
                    "avg_generation_throughput_toks_per_s": 100.0,
                    "ttft_avg_s": 0.2,
                },
                "derived": {"generation_tps": 100.0, "load_state": "active"},
            }
        )

    data = await BaselineService(monitor, targets, min_samples=30, min_days=3).build("t-1", days=7)
    assert data["building"] is True
    assert data["covered_days"] < 3
    assert "覆盖" in data["reason"]
    assert data["metrics"]["health_score"]["state"] == "building"


async def test_baseline_excludes_idle_samples_for_performance(db):
    """空载样本不得进入性能类基线（ttft / throughput）。"""
    targets = TargetRepository(db)
    monitor = MonitorRepository(db)
    await _target(targets)
    base = now_local()
    for day in range(4):
        for i in range(10):
            ts = (base - timedelta(days=day, minutes=i)).isoformat(timespec="seconds")
            await monitor.add_sample(
                {
                    "target_id": "t-1",
                    "ts": ts,
                    "health_ok": True,
                    "health_latency_ms": 100.0,
                    "score": 90.0,
                    "status": "healthy",
                    "time_slot": "工作时段",
                    "metrics": {
                        "kv_cache_usage_perc": 0.5,
                        "num_requests_waiting": 2,
                        "avg_generation_throughput_toks_per_s": 100.0,
                        "ttft_avg_s": 0.2,
                    },
                    "derived": {"generation_tps": 100.0, "load_state": "active"},
                }
            )
    # 大量空载样本，吞吐与 TTFT 都是 0 / 极低
    for i in range(60):
        ts = (base - timedelta(minutes=200 - i)).isoformat(timespec="seconds")
        await monitor.add_sample(
            {
                "target_id": "t-1",
                "ts": ts,
                "health_ok": True,
                "health_latency_ms": 100.0,
                "score": 90.0,
                "status": "healthy",
                "time_slot": "非工作时段",
                "metrics": {
                    "kv_cache_usage_perc": 0.0,
                    "num_requests_waiting": 0,
                    "avg_generation_throughput_toks_per_s": 0.0,
                    "ttft_avg_s": 0.01,
                },
                "derived": {"generation_tps": 0.0, "load_state": "idle"},
            }
        )

    data = await BaselineService(monitor, targets, min_samples=30, min_days=3).build("t-1", days=7)
    assert data["building"] is False
    # 性能类基线应只取 active 样本，不能被 idle 的 0 拉低
    assert data["metrics"]["throughput"]["baseline"] == 100.0
    assert data["metrics"]["ttft"]["baseline"] == 200.0
    assert data["idle_only"] is False
    assert data["excluded_idle_samples"] == 60
    # 健康分不受空载排除影响
    assert data["metrics"]["health_score"]["baseline"] == 90.0


async def test_baseline_idle_only_marked(db):
    """目标全程无真实流量时，明确标注空载基线，不假装能代表业务体验。"""
    targets = TargetRepository(db)
    monitor = MonitorRepository(db)
    await _target(targets)
    base = now_local()
    for day in range(4):
        for i in range(10):
            ts = (base - timedelta(days=day, minutes=i)).isoformat(timespec="seconds")
            await monitor.add_sample(
                {
                    "target_id": "t-1",
                    "ts": ts,
                    "health_ok": True,
                    "health_latency_ms": 100.0,
                    "score": 90.0,
                    "status": "healthy",
                    "time_slot": "非工作时段",
                    "metrics": {
                        "kv_cache_usage_perc": 0.0,
                        "num_requests_waiting": 0,
                        "avg_generation_throughput_toks_per_s": 0.0,
                        "ttft_avg_s": 0.01,
                    },
                    "derived": {"generation_tps": 0.0, "load_state": "idle"},
                }
            )

    data = await BaselineService(monitor, targets, min_samples=30, min_days=3).build("t-1", days=7)
    assert data["idle_only"] is True
    assert data["metrics"]["throughput"]["state"] in ("missing", "unknown")
    assert data["metrics"]["health_score"]["baseline"] == 90.0


async def test_baseline_target_not_found(db):
    service = BaselineService(MonitorRepository(db), TargetRepository(db))
    try:
        await service.build("nope", days=7)
    except AppError as exc:
        assert exc.status_code == 404
    else:  # pragma: no cover
        raise AssertionError("应当抛出 404")


def test_baseline_api(client, auth):
    payload = base_target_payload()
    payload.update({"name": "基线接口目标", "base_url": "http://127.0.0.1:9/v1", "timeout_sec": 1})
    created = client.post("/api/targets", json=payload, headers=auth)
    assert created.status_code == 200, created.text
    target_id = created.json()["id"]

    res = client.get(f"/api/targets/{target_id}/baseline?days=7")
    assert res.status_code == 200, res.text
    data = res.json()
    assert data["days"] == 7
    assert data["building"] is True
    assert data["reason"]
    assert REQUIRED_KEYS.issubset(set(data["metrics"]))
    # min_days 参数生效：空库时严格模式同样 building，但原因应说明覆盖天数不足
    strict = client.get(f"/api/targets/{target_id}/baseline?days=7&min_days=3")
    assert strict.status_code == 200, strict.text
    assert strict.json()["min_days"] == 3
    assert strict.json()["building"] is True
    assert "覆盖" in strict.json()["reason"]
    assert client.get("/api/targets/nope/baseline").status_code == 404
