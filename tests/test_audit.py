from __future__ import annotations

import pytest

from app.repositories.audit import AuditRepository
from app.repositories.target_changes import TargetChangeRepository
from app.services.audit import AuditService, sanitize

from conftest import base_target_payload


# ---------------- 脱敏 ----------------
def test_sanitize_masks_sensitive_fields():
    raw = {
        "name": "目标",
        "api_key": "sk-test-secret-abcdef123456",
        "extra_headers": {"Authorization": "Bearer hdr-secret-998877", "X-Trace": "trace-value"},
        "nested": [{"token": "tok-abcdef-123456"}],
    }
    out = sanitize(raw)
    text = repr(out)
    assert "sk-test-secret-abcdef123456" not in text
    assert "hdr-secret-998877" not in text
    assert "tok-abcdef-123456" not in text
    assert out["name"] == "目标"
    assert out["extra_headers"]["X-Trace"] == "trace-value"


async def test_audit_record_and_filter(db):
    service = AuditService(AuditRepository(db))
    await service.record(
        "target.create",
        "target",
        "t-1",
        after={"name": "A", "api_key": "sk-super-secret-value-123"},
    )
    await service.record("incident.status", "incident", "i-1", before={"status": "open"}, after={"status": "resolved"})

    listing = await service.list(object_type="target")
    assert listing["total"] == 1
    assert listing["items"][0]["action"] == "target.create"
    assert "sk-super-secret-value-123" not in repr(listing["items"][0]["after"])

    incident_logs = await service.list(object_type="incident", object_id="i-1")
    assert incident_logs["total"] == 1
    assert incident_logs["items"][0]["after"]["status"] == "resolved"


async def test_audit_failure_does_not_raise(db):
    class _BrokenRepo:
        async def record(self, **kwargs):
            raise RuntimeError("db down")

    service = AuditService(_BrokenRepo())
    assert await service.record("x", "y", "z", after={"a": 1}) is None


# ---------------- 目标变更 ----------------
async def test_target_change_repository_records_fields(db):
    repo = TargetChangeRepository(db)
    await repo.record(
        target_id="t-1",
        target_name="目标",
        change_type="update",
        field="timeout_sec",
        old=30,
        new=60,
    )
    items, total = await repo.list("t-1")
    assert total == 1
    assert items[0]["field"] == "timeout_sec"
    assert items[0]["old"] == 30 and items[0]["new"] == 60
    assert items[0]["change_type"] == "update"
    assert await repo.list("t-other") == ([], 0)


def test_target_changes_api_masks_secrets(client, auth):
    created = client.post("/api/targets", json=base_target_payload(), headers=auth)
    assert created.status_code == 200, created.text
    target_id = created.json()["id"]

    changes = client.get(f"/api/targets/{target_id}/changes").json()
    assert changes["total"] >= 1
    fields = {c["field"]: c for c in changes["items"]}
    assert "api_key" in fields
    assert "sk-test-secret-abcdef123456" not in repr(changes)
    assert "hdr-secret-998877" not in repr(changes)
    assert fields["api_key"]["new"] is not None
    assert "sk-test-secret-abcdef123456" not in str(fields["api_key"]["new"])

    updated = client.put(
        f"/api/targets/{target_id}",
        json={"timeout_sec": 45, "notes": "改超时"},
        headers=auth,
    )
    assert updated.status_code == 200, updated.text
    after = client.get(f"/api/targets/{target_id}/changes").json()
    timeout_changes = [c for c in after["items"] if c["field"] == "timeout_sec"]
    assert timeout_changes and timeout_changes[0]["change_type"] == "update"
    assert timeout_changes[0]["old"] == 30 and timeout_changes[0]["new"] == 45

    audit = client.get(f"/api/audit?object_type=target&object_id={target_id}").json()
    assert audit["total"] >= 2
    assert "sk-test-secret-abcdef123456" not in repr(audit)


# ---------------- 配置变更与破坏性操作留痕 ----------------
def test_settings_update_is_audited(client, auth):
    assert client.get("/api/settings").status_code == 200
    res = client.put("/api/settings", json={"monitoring_interval_sec": 20}, headers=auth)
    assert res.status_code == 200, res.text

    logs = client.get("/api/audit?object_type=settings").json()
    assert logs["total"] == 1
    entry = logs["items"][0]
    assert entry["action"] == "settings.update"
    # 只记录真正变化的键，不把整份设置写进审计
    assert set(entry["after"]) == {"monitoring_interval_sec"}
    assert entry["before"]["monitoring_interval_sec"] != entry["after"]["monitoring_interval_sec"]


def test_cleanup_is_audited(client, auth):
    res = client.post("/api/system/cleanup", json={"days": 7, "scopes": []}, headers=auth)
    assert res.status_code == 200, res.text

    logs = client.get("/api/audit?object_type=system").json()
    assert logs["total"] == 1
    entry = logs["items"][0]
    assert entry["action"] == "system.cleanup"
    assert entry["before"]["days"] == 7
    assert "deleted" in entry["after"] and "pre_clean_backup" in entry["after"]


def test_plan_and_strategy_changes_are_audited(client, auth):
    target = client.post("/api/targets", json=base_target_payload(), headers=auth).json()
    strategy = client.post(
        "/api/strategies",
        json={"name": "审计策略", "params": {"max_tokens": 4}},
        headers=auth,
    ).json()
    plan = client.post(
        "/api/plans",
        json={"strategy_id": strategy["id"], "target_ids": [target["id"]], "interval_sec": 60},
        headers=auth,
    ).json()

    assert client.post(f"/api/plans/{plan['id']}/pause", headers=auth).status_code == 200
    assert client.delete(f"/api/plans/{plan['id']}", headers=auth).status_code == 200
    assert client.delete(f"/api/strategies/{strategy['id']}", headers=auth).status_code == 200

    plan_logs = client.get(f"/api/audit?object_type=plan&object_id={plan['id']}").json()
    plan_actions = {item["action"] for item in plan_logs["items"]}
    assert {"plan.create", "plan.pause", "plan.delete"} <= plan_actions

    strategy_logs = client.get(f"/api/audit?object_type=strategy&object_id={strategy['id']}").json()
    strategy_actions = {item["action"] for item in strategy_logs["items"]}
    assert {"strategy.create", "strategy.delete"} <= strategy_actions
