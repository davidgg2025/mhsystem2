from __future__ import annotations

from app.repositories.dials import DialRepository
from app.repositories.targets import TargetRepository

from conftest import full_dial_record


async def test_target_repository_roundtrip_and_identity(db):
    repo = TargetRepository(db)
    a = await repo.create(
        {
            "id": "t-a",
            "name": "目标 A",
            "base_url": "http://127.0.0.1:8000/v1",
            "api_key": "sk-a",
            "model": "m1",
            "gpu_count": 2,
            "gpu_count_confirmed": True,
            "extra_headers": {"X-Test": "1"},
            "slo": {"success_rate_min": 99.0},
            "vision_supported": True,
        }
    )
    b = await repo.create(
        {
            "id": "t-b",
            "name": "目标 B",
            "base_url": "http://127.0.0.1:8000/v1",
            "model": "m1",
        }
    )
    assert a["extra_headers"] == {"X-Test": "1"}
    assert a["slo"] == {"success_rate_min": 99.0}
    assert a["gpu_count_confirmed"] is True
    assert a["vision_supported"] is True
    assert b["gpu_count"] == 1 and b["gpu_count_confirmed"] is False
    assert b["vision_supported"] is None

    # 完全同名优先，其次才是 Base URL + 模型名
    assert (await repo.find_by_identity("目标 B", "http://127.0.0.1:8000/v1", "m1"))["id"] == "t-b"
    assert (await repo.find_by_identity("目标 A", "http://127.0.0.1:8000/v1", "m1"))["id"] == "t-a"
    assert (await repo.find_by_identity("不存在", "http://127.0.0.1:8000/v1", "m1"))["id"] == "t-a"
    assert await repo.find_by_identity("不存在", "http://127.0.0.1:8000/v1", "other") is None

    updated = await repo.update("t-b", {"notes": "新备注", "extra_headers": {"X-New": "2"}})
    assert updated["notes"] == "新备注"
    assert updated["extra_headers"] == {"X-New": "2"}
    assert updated["name"] == "目标 B"

    assert await repo.delete("t-b") is True
    assert await repo.get("t-b") is None
    assert await repo.delete("t-b") is False
    assert len(await repo.list()) == 1


async def test_dial_repository_json_roundtrip(db):
    repo = DialRepository(db)
    record = full_dial_record(
        requests=[{"index": 0, "success": True, "ttft_ms": 100.0}],
        diagnostics=["提示一", "提示二"],
        server_metrics_before={"available": True, "metrics": {"num_requests_running": 0}},
        server_metrics_after={"available": True, "metrics": {"num_requests_running": 1}},
        error_summary={"timeout": 1},
        image_ids=["img-1"],
    )
    created = await repo.create(record)
    assert created["requests"] == [{"index": 0, "success": True, "ttft_ms": 100.0}]
    assert created["diagnostics"] == ["提示一", "提示二"]
    assert created["server_metrics_before"]["metrics"]["num_requests_running"] == 0
    assert created["server_metrics_after"]["available"] is True
    assert created["error_summary"] == {"timeout": 1}
    assert created["image_ids"] == ["img-1"]
    assert created["stream"] is True and created["ignore_eos"] is True
    assert created["gpu_count_confirmed"] is True
    assert created["theoretical_hit_rate_estimated"] is False

    items, total = await repo.list(target_id="t-1", limit=10)
    assert total == 1 and len(items) == 1
    assert "requests" not in items[0]
    assert items[0]["diagnostics"] == ["提示一", "提示二"]

    items_all, _ = await repo.list(include_requests=True)
    assert items_all[0]["requests"][0]["index"] == 0

    summary_items, summary_total = await repo.list(summary=True)
    assert summary_total == 1
    summary = summary_items[0]
    assert summary["id"] == "dial-0001" and summary["target_name"] == "测试目标"
    assert summary["status"] == "success" and summary["ttft_p95_ms"] == 200.0
    for heavy in ("requests", "diagnostics", "server_metrics_before", "server_metrics_after", "error_summary", "image_ids"):
        assert heavy not in summary

    latest = await repo.latest_for_target("t-1")
    assert latest is not None and latest["id"] == "dial-0001"
    assert "requests" not in latest and "diagnostics" not in latest and "server_metrics_before" not in latest

    trend = await repo.trend("t-1", None)
    assert len(trend) == 1 and trend[0]["actual_hit_rate"] == 79.5

    assert await repo.delete("dial-0001") is True
    assert await repo.get("dial-0001") is None
    assert await repo.delete("dial-0001") is False


async def test_dial_list_keyword_matches_target_and_model(db):
    """拨测历史的关键词检索在服务端完成：匹配目标名/模型名，total 为筛选后全量。"""
    repo = DialRepository(db)
    rows = [
        ("d1", "本机模型-01", "qwen2-vl-2b-awq"),
        ("d2", "本机模型-02", "llama-3-8b"),
        ("d3", "本机模型-01", "qwen2-vl-2b-awq"),
    ]
    for record_id, target_name, model_name in rows:
        await repo.create(
            full_dial_record(id=record_id, target_name=target_name, model_name=model_name)
        )

    by_model, total = await repo.list(keyword="llama")
    assert total == 1 and [i["id"] for i in by_model] == ["d2"]

    by_target, total = await repo.list(keyword="本机模型-01")
    assert total == 2 and {i["id"] for i in by_target} == {"d1", "d3"}

    paged, total = await repo.list(keyword="本机模型-01", limit=1)
    assert total == 2 and len(paged) == 1

    # 通配符按字面量处理
    wildcard, total = await repo.list(keyword="%")
    assert total == 0 and wildcard == []

    # 趋势与明细共用同一套筛选，避免图表达不到「同一批样本」
    trend = await repo.trend(None, None, 100, keyword="llama")
    assert [r["id"] for r in trend] == ["d2"]
    trend = await repo.trend(None, None, 100, keyword="本机模型-01")
    assert {r["id"] for r in trend} == {"d1", "d3"}
    assert await repo.trend(None, None, 100, keyword="%") == []


async def test_dial_repository_mark_running_interrupted(db):
    repo = DialRepository(db)
    for i, status in enumerate(["running", "queued", "success"]):
        await repo.create(full_dial_record(id=f"d-{i}", status=status, created_at=f"2026-01-05T10:0{i}:00"))
    count = await repo.mark_running_interrupted()
    assert count == 2
    for i in range(2):
        rec = await repo.get(f"d-{i}")
        assert rec["status"] == "interrupted"
        assert rec["diagnostics"] == ["服务进程重启，该拨测任务已中断"]
    assert (await repo.get("d-2"))["status"] == "success"
    assert await repo.mark_running_interrupted() == 0
