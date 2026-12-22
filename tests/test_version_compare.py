from __future__ import annotations

from datetime import timedelta

from conftest import full_dial_record
from app.core.timeutil import now_local
from app.repositories.dials import DialRepository
from app.services.version_compare import ModelVersionService, aggregate_versions


def _row(**overrides) -> dict:
    base = {
        "target_id": "t-1",
        "target_name": "目标一",
        "model_name": "m-old",
        "status": "success",
        "success_count": 10,
        "total_count": 10,
        "ttft_p95_ms": 200.0,
        "tpot_p95_ms": 20.0,
        "e2e_p95_ms": 1000.0,
        "per_gpu_gen_tps": 100.0,
        "actual_hit_rate": 40.0,
        "cached_tokens_total": 400,
        "cached_tokens_samples": 1,
        "prompt_tokens_total": 1000,
        "created_at": "2026-12-01T10:00:00",
    }
    base.update(overrides)
    return base


def test_aggregate_versions_weighted_metrics_and_delta():
    rows = [
        _row(
            model_name="m-old", created_at="2026-12-01T10:00:00",
            success_count=9, total_count=10, ttft_p95_ms=200.0, per_gpu_gen_tps=100.0,
            cached_tokens_total=400, prompt_tokens_total=1000,
        ),
        _row(
            model_name="m-old", created_at="2026-12-02T10:00:00",
            success_count=10, total_count=10, ttft_p95_ms=100.0, per_gpu_gen_tps=120.0,
            cached_tokens_total=600, prompt_tokens_total=1000,
        ),
        _row(
            model_name="m-new", created_at="2026-12-05T10:00:00",
            success_count=20, total_count=20, ttft_p95_ms=120.0, per_gpu_gen_tps=150.0,
            cached_tokens_total=800, prompt_tokens_total=1000,
        ),
    ]
    items = aggregate_versions(rows)
    assert len(items) == 1
    item = items[0]
    assert item["changed"] is True
    assert item["target_name"] == "目标一"
    assert [v["model_name"] for v in item["versions"]] == ["m-new", "m-old"]
    newest, old = item["versions"]
    # 成功率按请求加权：(9+10)/(10+10) = 95%
    assert newest["success_rate"] == 100.0
    assert old["success_rate"] == 95.0
    # 延迟与吞吐取有值轮次的平均
    assert old["ttft_p95_ms"] == 150.0
    assert old["per_gpu_gen_tps"] == 110.0
    # 实际命中率按 Token 加权：(400+600)/(1000+1000) = 50%
    assert old["actual_hit_rate"] == 50.0
    assert newest["actual_hit_rate"] == 80.0
    cmp = item["comparison"]
    assert cmp["latest_model"] == "m-new" and cmp["previous_model"] == "m-old"
    assert cmp["success_rate_delta_pp"] == 5.0
    assert cmp["ttft_p95_ms_delta"] == -30.0
    assert cmp["per_gpu_gen_tps_delta_pct"] == 36.36
    assert cmp["actual_hit_rate_delta_pp"] == 30.0


def test_aggregate_versions_missing_metrics_stay_none():
    rows = [
        _row(
            model_name="m-old", ttft_p95_ms=None, tpot_p95_ms=None, e2e_p95_ms=None,
            per_gpu_gen_tps=None, total_count=None, success_count=None,
            cached_tokens_total=None, prompt_tokens_total=None, actual_hit_rate=None,
        )
    ]
    items = aggregate_versions(rows)
    assert len(items) == 1
    assert items[0]["changed"] is False
    assert "comparison" not in items[0]
    version = items[0]["versions"][0]
    assert version["success_rate"] is None
    assert version["ttft_p95_ms"] is None
    assert version["per_gpu_gen_tps"] is None
    assert version["actual_hit_rate"] is None
    assert version["requests"] is None
    assert version["rounds"] == 1


def test_aggregate_versions_missing_cached_samples_falls_back_to_reported_rate():
    """未采集到 cached_tokens（samples=0）时，落库的 0 不代表命中率 0，应退回各轮 actual_hit_rate 平均。"""
    rows = [
        _row(
            model_name="m-a", cached_tokens_total=0, cached_tokens_samples=0,
            prompt_tokens_total=1000, actual_hit_rate=55.0,
        ),
        _row(
            model_name="m-a", cached_tokens_total=0, cached_tokens_samples=0,
            prompt_tokens_total=1000, actual_hit_rate=65.0, created_at="2026-12-02T10:00:00",
        ),
    ]
    version = aggregate_versions(rows)[0]["versions"][0]
    assert version["actual_hit_rate"] == 60.0
    assert version["actual_hit_rate"] != 0.0


def test_aggregate_versions_changed_targets_first():
    rows = [
        _row(target_id="t-1", target_name="单版本", model_name="m-a", created_at="2026-12-03T10:00:00"),
        _row(target_id="t-2", target_name="双版本", model_name="m-old", created_at="2026-12-01T10:00:00"),
        _row(target_id="t-2", target_name="双版本", model_name="m-new", created_at="2026-12-02T10:00:00"),
    ]
    items = aggregate_versions(rows)
    assert [it["target_id"] for it in items] == ["t-2", "t-1"]
    assert items[0]["changed"] is True and items[1]["changed"] is False
    assert aggregate_versions([]) == []


async def test_version_service_window_and_target_filter(db):
    repo = DialRepository(db)
    base = now_local() - timedelta(days=2)
    seeds = [
        ("t-1", "m-old", base),
        ("t-1", "m-new", base + timedelta(hours=1)),
        ("t-2", "m-x", base),
        ("t-1", "m-expired", base - timedelta(days=60)),
    ]
    for idx, (tid, model, ts) in enumerate(seeds):
        await repo.create(
            full_dial_record(
                id=f"ver-{idx}",
                target_id=tid,
                target_name=f"目标 {tid}",
                model_name=model,
                created_at=ts.isoformat(timespec="seconds"),
            )
        )
    service = ModelVersionService(repo)
    data = await service.compare(days=30)
    assert data["days"] == 30
    assert data["truncated"] is False
    assert data["summary"] == {"targets": 2, "changed_targets": 1}
    only = await service.compare(days=30, target_id="t-1")
    assert only["summary"]["targets"] == 1
    assert [v["model_name"] for v in only["items"][0]["versions"]] == ["m-new", "m-old"]
    clamped = await service.compare(days=999)
    assert clamped["days"] == 90
