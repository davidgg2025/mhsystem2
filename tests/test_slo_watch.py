from __future__ import annotations

from conftest import base_target_payload, full_dial_record

from app.repositories.dials import DialRepository
from app.repositories.incidents import IncidentRepository
from app.repositories.settings import SettingsRepository
from app.repositories.targets import TargetRepository
from app.services.incidents import IncidentService
from app.services.settings_service import SettingsService
from app.services.slo_watch import SloWatchService


def _watch(db) -> SloWatchService:
    return SloWatchService(
        settings=SettingsService(SettingsRepository(db)),
        dials=DialRepository(db),
        incidents=IncidentService(IncidentRepository(db)),
    )


def _failed_dial(seq: int, target_id: str) -> dict:
    return full_dial_record(
        id=f"dial-fail-{seq}",
        target_id=target_id,
        status="failed",
        success_count=0,
        total_count=1,
        success_rate=0.0,
        created_at=f"2026-01-05T10:00:0{seq}",
    )


def _passed_dial(seq: int, target_id: str) -> dict:
    return full_dial_record(
        id=f"dial-pass-{seq}",
        target_id=target_id,
        status="success",
        success_count=5,
        total_count=5,
        success_rate=100.0,
        created_at=f"2026-01-05T11:00:0{seq}",
    )


async def test_two_consecutive_slo_failures_open_single_incident(db):
    target = await TargetRepository(db).create(
        base_target_payload(slo={"consecutive_fail_threshold": 2})
    )
    dials = DialRepository(db)
    await dials.create(_failed_dial(1, target["id"]))
    second = await dials.create(_failed_dial(2, target["id"]))

    watch = _watch(db)
    result = await watch.evaluate(target, second)
    assert result["action"] == "opened"

    incidents = IncidentRepository(db)
    active = await incidents.find_active(target["id"], "slo")
    assert active is not None
    assert active["severity"] == "critical"
    assert active["title"] == "SLO 连续 2 次未达标"
    assert active["evidence"]["streak"] == 2
    assert active["evidence"]["threshold"] == 2

    # 再次评估同一情况只合并不新建
    await watch.evaluate(target, second)
    active_again = await incidents.find_active(target["id"], "slo")
    assert active_again["id"] == active["id"]
    assert active_again["occurrence_count"] == 2


async def test_single_slo_failure_does_not_open_incident(db):
    target = await TargetRepository(db).create(
        base_target_payload(slo={"consecutive_fail_threshold": 3})
    )
    dial = await DialRepository(db).create(_failed_dial(1, target["id"]))
    assert await _watch(db).evaluate(target, dial) is None
    assert await IncidentRepository(db).find_active(target["id"], "slo") is None


async def test_slo_recovery_auto_closes_incident(db):
    target = await TargetRepository(db).create(
        base_target_payload(slo={"consecutive_fail_threshold": 1})
    )
    dials = DialRepository(db)
    failed = await dials.create(_failed_dial(1, target["id"]))
    watch = _watch(db)
    assert (await watch.evaluate(target, failed))["action"] == "opened"

    passed = await dials.create(_passed_dial(2, target["id"]))
    result = await watch.evaluate(target, passed)
    assert result["action"] == "closed"

    incidents = IncidentRepository(db)
    assert await incidents.find_active(target["id"], "slo") is None
    item = await incidents.get(result["incident_id"])
    assert item["status"] == "resolved"
    assert item["close_reason"] == "拨测重新达标"

    # 已关闭后再达标不会重复动作
    assert await watch.evaluate(target, passed) is None


async def test_unknown_verdict_is_ignored(db):
    target = await TargetRepository(db).create(base_target_payload())
    record = full_dial_record(
        id="dial-null",
        target_id=target["id"],
        ttft_p95_ms=None,
        tpot_p95_ms=None,
        e2e_p95_ms=None,
        success_rate=None,
    )
    assert await _watch(db).evaluate(target, record) is None