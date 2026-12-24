from __future__ import annotations

from datetime import timedelta

from app.core.timeutil import now_local
from app.repositories.incidents import IncidentRepository
from app.repositories.monitor import MonitorRepository
from app.services.operations import MIN_SAMPLES, OperationsService


async def _sample(
    repo: MonitorRepository,
    *,
    ts,
    status="healthy",
    stress=False,
    kv=0.5,
    load="active",
    target_id="t-1",
):
    await repo.add_sample(
        {
            "target_id": target_id,
            "ts": ts.isoformat(timespec="seconds"),
            "health_ok": status != "offline",
            "score": 90.0 if status == "healthy" else 40.0,
            "status": status,
            "during_stress": stress,
            "metrics": {},
            "derived": {
                "kv_cache_usage_perc": kv,
                "num_requests_waiting": 3,
                "load_state": load,
            },
        }
    )


async def _incident(
    repo: IncidentRepository,
    *,
    ident: str,
    first,
    resolved=None,
    status="resolved",
    severity="warning",
):
    await repo.create(
        {
            "id": ident,
            "target_id": "t-1",
            "target_name": "目标一",
            "kind": "test",
            "severity": severity,
            "status": status,
            "title": "测试异常",
            "first_seen_at": first.isoformat(timespec="seconds"),
            "last_seen_at": (resolved or first).isoformat(timespec="seconds"),
            "resolved_at": resolved.isoformat(timespec="seconds") if resolved else None,
        }
    )


async def test_operations_empty_returns_null_not_zero(db):
    data = await OperationsService(IncidentRepository(db), MonitorRepository(db)).overview()
    assert data["sla"]["availability_pct"] is None
    assert data["sla"]["counted_samples"] == 0
    assert data["incidents"]["mttr_hours"] is None
    assert data["capacity"]["kv_headroom_pct"] is None
    assert data["capacity"]["by_target"] == []
    assert "不按 0 处理" in data["data_quality"]["note"]


async def test_operations_availablity_excludes_stress_and_learning(db):
    monitor = MonitorRepository(db)
    base = now_local() - timedelta(hours=2)
    for i in range(35):
        ts = base + timedelta(minutes=i)
        if i < 3:
            status, stress = "healthy", True
        elif i < 5:
            status, stress = "learning", False
        elif i < 10:
            status, stress = "abnormal", False
        else:
            status, stress = "healthy", False
        await _sample(monitor, ts=ts, status=status, stress=stress)

    data = await OperationsService(IncidentRepository(db), monitor).overview()
    sla = data["sla"]
    assert sla["counted_samples"] == 30
    assert sla["excluded_stress_samples"] == 3
    assert sla["excluded_learning_samples"] == 2
    assert sla["available_samples"] == 25
    assert sla["availability_pct"] == 83.33
    assert "压测" in sla["note"]


async def test_operations_insufficient_samples_no_percentage(db):
    monitor = MonitorRepository(db)
    base = now_local() - timedelta(minutes=5)
    for i in range(MIN_SAMPLES - 1):
        await _sample(monitor, ts=base + timedelta(seconds=i))
    data = await OperationsService(IncidentRepository(db), monitor).overview()
    assert data["sla"]["availability_pct"] is None
    assert data["sla"]["sample_sufficient"] is False


async def test_operations_mttr_median_and_min_cases(db):
    incidents = IncidentRepository(db)
    base = now_local() - timedelta(days=2)
    for i, hours in enumerate((1, 2, 3)):
        first = base + timedelta(hours=i)
        await _incident(
            incidents,
            ident=f"i-{i}",
            first=first,
            resolved=first + timedelta(hours=hours),
        )
    await _incident(
        incidents,
        ident="i-open",
        first=base,
        status="open",
    )
    data = await OperationsService(incidents, MonitorRepository(db)).overview()
    assert data["incidents"]["total"] == 4
    assert data["incidents"]["open"] == 1
    assert data["incidents"]["resolved"] == 3
    assert data["incidents"]["mttr_hours"] == 2.0


async def test_operations_mttr_hidden_when_too_few_cases(db):
    incidents = IncidentRepository(db)
    base = now_local() - timedelta(days=1)
    await _incident(incidents, ident="i-1", first=base, resolved=base + timedelta(hours=4))
    data = await OperationsService(incidents, MonitorRepository(db)).overview()
    assert data["incidents"]["resolved"] == 1
    assert data["incidents"]["mttr_hours"] is None


async def test_operations_capacity_headroom_from_latest_sample(db):
    monitor = MonitorRepository(db)
    base = now_local() - timedelta(minutes=10)
    await _sample(monitor, ts=base, kv=0.2)
    await _sample(monitor, ts=base + timedelta(minutes=5), kv=0.75)
    data = await OperationsService(IncidentRepository(db), monitor).overview()
    capacity = data["capacity"]
    assert capacity["kv_usage_pct"] == 75.0
    assert capacity["kv_headroom_pct"] == 25.0
    assert capacity["idle_only"] is False
    assert len(capacity["by_target"]) == 1


async def test_operations_capacity_idle_only(db):
    monitor = MonitorRepository(db)
    await _sample(
        monitor,
        ts=now_local() - timedelta(minutes=5),
        kv=0.1,
        load="idle",
    )
    data = await OperationsService(IncidentRepository(db), monitor).overview()
    assert data["capacity"]["idle_only"] is True
    assert "空载" in data["capacity"]["note"]


async def test_operations_report_endpoint(client, auth):
    response = client.get("/api/reports/operations?days=30", headers=auth)
    assert response.status_code == 200
    body = response.json()
    assert body["days"] == 30
    assert set(("sla", "incidents", "capacity", "trend", "data_quality")).issubset(body)
    assert client.get("/api/reports/operations?days=999", headers=auth).json()["days"] == 90


async def test_operations_report_export_endpoint(client, auth):
    csv_res = client.get("/api/reports/operations/export?days=7&format=csv", headers=auth)
    assert csv_res.status_code == 200
    assert csv_res.content.startswith(b"\xef\xbb\xbf")  # UTF-8 BOM
    assert "mh-ops-weekly-" in csv_res.headers["content-disposition"]
    assert ".csv" in csv_res.headers["content-disposition"]

    html_res = client.get("/api/reports/operations/export?days=30&format=html", headers=auth)
    assert html_res.status_code == 200
    assert b"<!DOCTYPE html>" in html_res.content
    assert "mh-ops-monthly-" in html_res.headers["content-disposition"]

    bad = client.get("/api/reports/operations/export?format=pdf", headers=auth)
    assert bad.status_code == 400


async def test_operations_export_archives_report_and_lists_it(client, auth):
    """导出周报/月报要落盘归档，并出现在报告清单里；文件名不得被 target_id 注入路径。"""
    res = client.get("/api/reports/operations/export?days=7&format=csv", headers=auth)
    assert res.status_code == 200
    reports_dir = client.app.state.cfg.reports_dir
    files = [p.name for p in reports_dir.iterdir()]
    assert any(name.startswith("mh-ops-weekly-") and name.endswith(".csv") for name in files), files
    listing = client.get("/api/reports?limit=10", headers=auth).json()
    assert any(item["name"].startswith("mh-ops-weekly-") for item in listing["items"]), listing

    evil = client.get("/api/reports/operations/export?days=7&format=html&target_id=../../evil", headers=auth)
    assert evil.status_code == 200
    disposition = evil.headers["content-disposition"]
    assert ".." not in disposition and "/" not in disposition and "\\" not in disposition


def test_reports_list_endpoint(client, auth):
    """报告清单读取 data/reports 目录，供上手引导判定「已留存报告」。"""
    empty = client.get("/api/reports", headers=auth)
    assert empty.status_code == 200
    assert empty.json()["items"] == []

    reports_dir = client.app.state.cfg.reports_dir
    reports_dir.mkdir(parents=True, exist_ok=True)
    (reports_dir / "stress-demo.html").write_text("<html>demo</html>", encoding="utf-8")

    body = client.get("/api/reports?limit=10", headers=auth).json()
    assert body["total"] == 1
    item = body["items"][0]
    assert item["name"] == "stress-demo.html"
    assert item["format"] == "html"
    assert item["size_bytes"] > 0
    assert item["modified_at"]

    download = client.get("/api/reports/download?name=stress-demo.html", headers=auth)
    assert download.status_code == 200
    assert b"demo" in download.content
    assert "stress-demo.html" in download.headers["content-disposition"]
    assert client.get("/api/reports/download?name=../app.db", headers=auth).status_code == 400
    assert client.get("/api/reports/download?name=missing.html", headers=auth).status_code == 404
