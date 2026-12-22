from __future__ import annotations

import pytest

from app.core.errors import AppError
from app.repositories.audit import AuditRepository
from app.repositories.incidents import IncidentRepository
from app.repositories.monitor import MonitorRepository
from app.services.audit import AuditService
from app.services.incidents import IncidentService
from app.services.recommendations import RULE_IDS, RULE_VERSION, build_recommendations

from conftest import base_target_payload


async def _service(db) -> IncidentService:
    return IncidentService(IncidentRepository(db), audit=AuditService(AuditRepository(db)))


async def _new_incident(service: IncidentService, **overrides) -> dict:
    payload = {
        "target_id": "t-1",
        "target_name": "测试目标",
        "kind": "offline",
        "title": "目标离线",
        "severity": "critical",
        "summary": "连续探活失败",
        "evidence": {"health_ok": False, "consecutive_failures": 3},
    }
    payload.update(overrides)
    return await service.create(**payload)


# ---------------- 状态机 ----------------
async def test_incident_state_machine(db):
    service = await _service(db)
    incident = await _new_incident(service)
    assert incident["status"] == "open"
    assert incident["occurrence_count"] == 1
    assert incident["rule_version"] == RULE_VERSION

    acked = await service.ack(incident["id"], owner="张三", note="我来处理")
    assert acked["status"] == "acknowledged"
    assert acked["owner"] == "张三"
    assert acked["acknowledged_at"]

    started = await service.set_status(incident["id"], status="in_progress", note="排查中")
    assert started["status"] == "in_progress"

    resolved = await service.set_status(
        incident["id"], status="resolved", note="已恢复", close_reason="服务重启后恢复"
    )
    assert resolved["status"] == "resolved"
    assert resolved["close_reason"] == "服务重启后恢复"
    assert resolved["resolved_at"]

    # 已关闭后只能重新打开
    with pytest.raises(AppError) as exc:
        await service.set_status(incident["id"], status="acknowledged")
    assert exc.value.code == "INVALID_TRANSITION"

    reopened = await service.set_status(incident["id"], status="open", note="复现")
    assert reopened["status"] == "open"

    events, total = await service.repo.list_events(incident["id"])
    assert total >= 5
    actions = {e["action"] for e in events}
    assert {"created", "ack", "status"}.issubset(actions)


async def test_incident_invalid_status_rejected(db):
    service = await _service(db)
    incident = await _new_incident(service)
    with pytest.raises(AppError) as exc:
        await service.set_status(incident["id"], status="closed")
    assert exc.value.code == "INVALID_STATUS"
    assert exc.value.status_code == 400


async def test_close_reason_required(db):
    service = await _service(db)
    for status in ("resolved", "ignored", "false_positive"):
        incident = await _new_incident(service, kind=f"kind-{status}")
        with pytest.raises(AppError) as exc:
            await service.set_status(incident["id"], status=status)
        assert exc.value.code == "CLOSE_REASON_REQUIRED"
        closed = await service.set_status(incident["id"], status=status, close_reason="已知原因")
        assert closed["status"] == status
        assert closed["close_reason"] == "已知原因"


async def test_ack_requires_owner(db):
    service = await _service(db)
    incident = await _new_incident(service)
    with pytest.raises(AppError) as exc:
        await service.ack(incident["id"], owner="  ")
    assert exc.value.code == "OWNER_REQUIRED"


async def test_open_or_merge_accumulates(db):
    service = await _service(db)
    first = await _new_incident(service)
    second = await service.open_or_merge(
        target_id="t-1",
        target_name="测试目标",
        kind="offline",
        title="目标离线",
        severity="warning",
        evidence={"consecutive_failures": 5},
    )
    assert second is not None
    assert second["id"] == first["id"]
    assert second["occurrence_count"] == 2
    assert second["evidence"]["consecutive_failures"] == 5
    # 严重级别只升不降
    assert second["severity"] == "critical"

    items, total = await service.repo.list(status="open")
    assert total == 1


async def test_backfill_open_monitor_events_is_idempotent(db):
    monitor_repo = MonitorRepository(db)
    event = await monitor_repo.create_event(
        {
            "target_id": "t-1",
            "target_name": "测试目标",
            "kind": "offline",
            "severity": "critical",
            "status": "open",
            "title": "目标离线",
            "detail": {"consecutive_failures": 3},
            "started_at": "2026-12-20T10:00:00",
        }
    )
    service = await _service(db)
    targets = {"t-1": {"id": "t-1", "name": "测试目标"}}

    assert await service.backfill_open_monitor_events([event], targets) == 1
    incidents, total = await service.repo.list(status="open")
    assert total == 1
    assert incidents[0]["source_event_id"] == event["id"]

    linked = await monitor_repo.get_event(event["id"])
    assert linked["incident_id"] == incidents[0]["id"]
    assert await service.backfill_open_monitor_events([linked], targets) == 0
    incidents_after, total_after = await service.repo.list(status="open")
    assert total_after == 1
    assert incidents_after[0]["occurrence_count"] == 1


async def test_silence_blocks_merge(db):
    service = await _service(db)
    incident = await _new_incident(service)
    silenced = await service.silence(incident["id"], until="2999-01-01T00:00:00", note="计划内维护")
    assert silenced["silenced_until"] == "2999-01-01T00:00:00"

    merged = await service.open_or_merge(
        target_id="t-1", kind="offline", title="目标离线", evidence={}
    )
    assert merged is None

    with pytest.raises(AppError) as exc:
        await service.silence(incident["id"], until="not-a-time")
    assert exc.value.code == "INVALID_UNTIL"


async def test_silence_rejects_closed_incident(db):
    service = await _service(db)
    incident = await _new_incident(service)
    closed = await service.set_status(incident["id"], status="resolved", close_reason="已修复")
    assert closed["status"] == "resolved"
    with pytest.raises(AppError) as exc:
        await service.silence(incident["id"], until="2999-01-01T00:00:00")
    assert exc.value.code == "INCIDENT_CLOSED" and exc.value.status_code == 400


async def test_incident_detail_and_events(db):
    service = await _service(db)
    incident = await _new_incident(service)
    detail = await service.detail(incident["id"])
    assert detail["incident"]["id"] == incident["id"]
    assert isinstance(detail["events"], list) and detail["events"]
    assert detail["evidence"]["consecutive_failures"] == 3
    assert isinstance(detail["recommendations"], list)
    assert any(r["rule_id"] == "offline" for r in detail["recommendations"])

    with pytest.raises(AppError) as exc:
        await service.detail("nope")
    assert exc.value.code == "INCIDENT_NOT_FOUND"


# ---------------- 建议 ----------------
def test_recommendations_structure_and_coverage():
    evidence = {
        "health_ok": False,
        "consecutive_failures": 4,
        "ttft_ms": 900.0,
        "ttft_baseline_ms": 300.0,
        "hit_rate": 40.0,
        "hit_rate_baseline": 80.0,
        "success_rate": 70.0,
        "success_rate_baseline": 99.0,
        "throughput_tps": 20.0,
        "throughput_baseline_tps": 100.0,
        "health_score": 50.0,
        "health_score_baseline": 90.0,
    }
    recs = build_recommendations(status="offline", evidence=evidence)
    assert {r["rule_id"] for r in recs} == set(RULE_IDS)
    for rec in recs:
        assert rec["rule_version"] == RULE_VERSION
        for key in ("action", "evidence", "confidence", "expected", "verify"):
            assert key in rec
            assert rec[key] is not None
        assert 0.0 <= rec["confidence"] <= 1.0
        assert isinstance(rec["evidence"], dict)


def test_recommendations_missing_metrics_are_not_zero():
    # 指标未提供时不得按 0 参与比较，对应规则不应产出结论
    assert build_recommendations(status="healthy", evidence={"ttft_ms": 900.0}) == []
    assert build_recommendations(status="healthy", evidence={"success_rate": 1.0, "hit_rate": 1.0}) == []
    assert build_recommendations(status="healthy", evidence={}) == []
    # 基线为 0 或缺失同样不出结论
    assert build_recommendations(status="healthy", evidence={"throughput_tps": 5.0, "throughput_baseline_tps": 0}) == []


def test_recommendations_from_baseline_metrics():
    baseline = {
        "health_score": {"current": 50.0, "baseline": 90.0},
        "throughput": {"current": 20.0, "baseline": 100.0},
        "latency": {"current": 100.0, "baseline": 100.0},
    }
    recs = build_recommendations(status="degraded", evidence={}, baseline=baseline)
    assert {r["rule_id"] for r in recs} == {"health_score_drop", "throughput_drop"}


async def test_manual_close_closes_monitor_event_and_marks_recurrence(db):
    """人工关闭异常后：关联监测事件同步关闭，问题仍在时下一轮作为「复发」新建。"""
    monitor_repo = MonitorRepository(db)
    service = await _service(db)
    targets = {"t-1": {"id": "t-1", "name": "测试目标"}}

    event = await monitor_repo.create_event(
        {
            "target_id": "t-1",
            "target_name": "测试目标",
            "kind": "offline",
            "severity": "critical",
            "status": "open",
            "title": "目标离线",
            "detail": {"consecutive_failures": 3},
            "started_at": "2026-12-20T10:00:00",
        }
    )
    await service.backfill_open_monitor_events([event], targets)
    open_items, _ = await service.repo.list(status="open")
    incident = open_items[0]

    closed = await service.set_status(incident["id"], status="resolved", close_reason="已重启服务")
    assert closed["status"] == "resolved"

    # 监测事件不再保持 open，避免下一轮采样命中旧事件后立刻重新上报
    stored = await monitor_repo.get_event(event["id"])
    assert stored["status"] == "closed"
    assert stored["ended_at"]
    assert "已重启服务" in (stored["detail"] or {}).get("close_reason", "")

    # 问题仍在：新一轮事件应生成一条「复发」异常，而不是把已关闭的异常改回 open
    again = await monitor_repo.create_event(
        {
            "target_id": "t-1",
            "target_name": "测试目标",
            "kind": "offline",
            "severity": "critical",
            "status": "open",
            "title": "目标离线",
            "detail": {"consecutive_failures": 5},
            "started_at": "2026-12-20T10:05:00",
        }
    )
    recurrence = await service.ingest_monitor_event(event=again, target=targets["t-1"])
    assert recurrence is not None
    assert recurrence["id"] != incident["id"]
    assert recurrence["status"] == "open"
    assert recurrence["evidence"]["previous_incident_id"] == incident["id"]
    assert recurrence["evidence"]["recurrence_count"] == 1
    assert (await service.get(incident["id"]))["status"] == "resolved"


# ---------------- API ----------------
def _configure_monitor(client, auth):
    res = client.put(
        "/api/settings",
        json={
            "monitor_learning_samples": 1,
            "monitor_inference_probe_sec": 0,
            "monitoring_interval_sec": 5,
            "monitor_active_start": "00:00",
            "monitor_active_end": "23:59",
        },
        headers=auth,
    )
    assert res.status_code == 200, res.text


def _offline_target(client, auth, base_url: str, name: str = "异常目标") -> dict:
    payload = base_target_payload()
    payload.update(
        {
            "name": name,
            "base_url": base_url,
            "model": "mock-vllm-model",
            "timeout_sec": 1,
        }
    )
    res = client.post("/api/targets", json=payload, headers=auth)
    assert res.status_code == 200, res.text
    return res.json()


def _dead_url(dead_server) -> str:
    return dead_server()["url"] + "/v1"


def test_incident_close_verify_records_result_and_recurrence(client, auth, dead_server):
    """关闭后验证：采样结果写回事件流；问题仍在时按「复发」新建异常。"""
    _configure_monitor(client, auth)
    target = _offline_target(client, auth, _dead_url(dead_server))
    for _ in range(3):
        assert client.post(f"/api/monitor/sample/{target['id']}", headers=auth).status_code == 200
    incident = client.get(f"/api/incidents?target_id={target['id']}").json()["items"][0]

    closed = client.post(
        f"/api/incidents/{incident['id']}/status",
        json={"status": "resolved", "close_reason": "已重启服务"},
        headers=auth,
    )
    assert closed.status_code == 200, closed.text

    verified = client.post(f"/api/incidents/{incident['id']}/verify", headers=auth)
    assert verified.status_code == 200, verified.text
    body = verified.json()
    assert body["sample"]["status"] == "offline"
    assert body["sample"]["health_ok"] is False
    assert body["incident"]["evidence"]["verification"]["status"] == "offline"
    assert body["incident"]["evidence"]["verification"]["recovered"] is False

    trail = client.get(f"/api/incidents/{incident['id']}/events").json()["items"]
    assert any(e.get("action") == "verified" for e in trail), [e.get("action") for e in trail]

    # 验证采样发现仍然异常：应新建一条复发异常，旧异常保持已关闭
    open_after = client.get(f"/api/incidents?target_id={target['id']}&status=open").json()["items"]
    assert len(open_after) == 1, open_after
    assert open_after[0]["id"] != incident["id"]
    assert open_after[0]["evidence"]["previous_incident_id"] == incident["id"]
    assert client.get(f"/api/incidents/{incident['id']}").json()["status"] == "resolved"


def test_incident_api_flow_and_auth(client, auth, dead_server):
    _configure_monitor(client, auth)
    target = _offline_target(client, auth, _dead_url(dead_server))
    for _ in range(3):
        res = client.post(f"/api/monitor/sample/{target['id']}", headers=auth)
        assert res.status_code == 200, res.text

    listing = client.get(f"/api/incidents?target_id={target['id']}").json()
    assert listing["total"] >= 1
    assert listing["limit"] == 50 and listing["offset"] == 0
    incident = listing["items"][0]
    assert incident["status"] == "open"
    assert incident["occurrence_count"] >= 1

    detail = client.get(f"/api/incidents/{incident['id']}").json()
    assert detail["incident"]["id"] == incident["id"]
    assert detail["events"]
    assert isinstance(detail["recommendations"], list)
    assert any(r["rule_id"] == "offline" for r in detail["recommendations"])

    # 写操作缺少令牌被拒绝
    denied = client.post(f"/api/incidents/{incident['id']}/ack", json={"owner": "李四"})
    assert denied.status_code == 403
    assert denied.json()["error"]["code"] == "FORBIDDEN_TOKEN"

    acked = client.post(
        f"/api/incidents/{incident['id']}/ack", json={"owner": "李四", "note": "跟进"}, headers=auth
    )
    assert acked.status_code == 200, acked.text
    assert acked.json()["status"] == "acknowledged"

    missing_reason = client.post(
        f"/api/incidents/{incident['id']}/status", json={"status": "resolved"}, headers=auth
    )
    assert missing_reason.status_code == 400
    assert missing_reason.json()["error"]["code"] == "CLOSE_REASON_REQUIRED"

    bad_status = client.post(
        f"/api/incidents/{incident['id']}/status", json={"status": "closed"}, headers=auth
    )
    assert bad_status.status_code == 400
    assert bad_status.json()["error"]["code"] == "INVALID_STATUS"

    silenced = client.post(
        f"/api/incidents/{incident['id']}/silence",
        json={"until": "2999-01-01T00:00:00", "note": "计划内维护"},
        headers=auth,
    )
    assert silenced.status_code == 200
    assert silenced.json()["silenced_until"] == "2999-01-01T00:00:00"

    closed = client.post(
        f"/api/incidents/{incident['id']}/status",
        json={"status": "resolved", "close_reason": "服务恢复", "note": "已确认"},
        headers=auth,
    )
    assert closed.status_code == 200, closed.text
    assert closed.json()["close_reason"] == "服务恢复"

    events = client.get(f"/api/incidents/{incident['id']}/events").json()
    assert events["total"] >= 3
    assert client.get("/api/incidents/nope").status_code == 404
    assert client.get("/api/incidents?status=bogus").status_code == 400

    audit = client.get(f"/api/audit?object_type=incident&object_id={incident['id']}").json()
    assert audit["total"] >= 1


async def test_incident_severity_filter_uses_buckets(db):
    """级别筛选在服务端按档位归一化：critical/high/medium(warning…)/low(info…)/unknown。"""
    service = await _service(db)
    await _new_incident(service, title="严重A", severity="critical")
    await _new_incident(service, title="高级B", severity="high")
    await _new_incident(service, title="警告C", severity="warning")
    await _new_incident(service, title="提示D", severity="info")
    await _new_incident(service, title="未分级E", severity="weird")

    critical = await service.list(severity="critical")
    assert [i["title"] for i in critical["items"]] == ["严重A"]
    high = await service.list(severity="high")
    assert [i["title"] for i in high["items"]] == ["高级B"]
    medium = await service.list(severity="medium")
    assert [i["title"] for i in medium["items"]] == ["警告C"]
    low = await service.list(severity="low")
    assert [i["title"] for i in low["items"]] == ["提示D"]
    unknown = await service.list(severity="unknown")
    assert [i["title"] for i in unknown["items"]] == ["未分级E"]

    with pytest.raises(AppError) as exc:
        await service.list(severity="夜班")
    assert exc.value.code == "INVALID_SEVERITY"


def test_incidents_severity_filter_api(client, auth, dead_server):
    _configure_monitor(client, auth)
    target = _offline_target(client, auth, _dead_url(dead_server), "级别目标")
    for _ in range(3):
        assert client.post(f"/api/monitor/sample/{target['id']}", headers=auth).status_code == 200

    incident = client.get(f"/api/incidents?target_id={target['id']}").json()["items"][0]
    bucket = "medium" if str(incident["severity"]).lower() in ("warning", "warn", "medium") else "critical"

    hit = client.get(f"/api/incidents?severity={bucket}&target_id={target['id']}").json()
    assert hit["total"] == 1 and hit["items"][0]["id"] == incident["id"]

    miss_bucket = "low" if bucket != "low" else "high"
    miss = client.get(f"/api/incidents?severity={miss_bucket}&target_id={target['id']}").json()
    assert miss["total"] == 0 and miss["items"] == []

    bad = client.get("/api/incidents?severity=nope")
    assert bad.status_code == 400
    assert bad.json()["error"]["code"] == "INVALID_SEVERITY"


async def test_incident_list_filters_by_source(db):
    """告警按来源分开：monitor=监测事件类，dial=拨测 SLO 类；非法来源报 400。"""
    service = await _service(db)
    monitor_inc = await _new_incident(service, kind="offline", title="监测离线")
    dial_inc = await _new_incident(service, kind="slo", title="拨测 SLO 未达标")
    both = await service.list()
    assert both["total"] == 2
    monitor_only = await service.list(source="monitor")
    assert [i["id"] for i in monitor_only["items"]] == [monitor_inc["id"]]
    dial_only = await service.list(source="dial")
    assert [i["id"] for i in dial_only["items"]] == [dial_inc["id"]]
    with pytest.raises(AppError) as exc:
        await service.list(source="stress")
    assert exc.value.code == "INVALID_SOURCE"


def test_incident_api_source_filter_rejects_unknown(client, auth):
    bad = client.get("/api/incidents?source=unknown", headers=auth)
    assert bad.status_code == 400
    assert bad.json()["error"]["code"] == "INVALID_SOURCE"
