from __future__ import annotations

import asyncio
from datetime import timedelta

from app.core.timeutil import now_local
from app.services import schedule as schedule_mod
from app.services.schedule import ScheduleManager


class _FakePlanRepo:
    def __init__(self, plans: list[dict]):
        self.plans = {plan["id"]: dict(plan) for plan in plans}
        self.fail_first_list = False
        self.list_calls = 0

    async def list_enabled(self) -> list[dict]:
        self.list_calls += 1
        if self.fail_first_list and self.list_calls == 1:
            raise RuntimeError("仓库临时故障")
        return [dict(plan) for plan in self.plans.values() if plan.get("enabled")]

    async def get(self, plan_id: str) -> dict | None:
        plan = self.plans.get(plan_id)
        return dict(plan) if plan else None

    async def update(self, plan_id: str, patch: dict) -> dict | None:
        plan = self.plans.get(plan_id)
        if plan is None:
            return None
        plan.update(patch)
        return dict(plan)


def _make_manager(repo: _FakePlanRepo) -> ScheduleManager:
    return ScheduleManager(
        repo=repo,
        strategies=None,
        targets=None,
        dialer=None,
        settings=None,
        calendar=None,
    )


def _plan(plan_id: str, next_run_at: str) -> dict:
    return {
        "id": plan_id,
        "name": f"计划-{plan_id}",
        "enabled": True,
        "priority": 0,
        "mode": "interval",
        "interval_sec": 3600,
        "next_run_at": next_run_at,
        "active_slots": [],
        "maintenance_window": {},
        "target_ids": ["t1"],
    }


async def test_due_plans_run_concurrently_without_same_plan_overlap(monkeypatch):
    monkeypatch.setattr(schedule_mod, "DISPATCH_INTERVAL_SEC", 0.02)
    past = (now_local() - timedelta(seconds=5)).isoformat(timespec="seconds")
    future = (now_local() + timedelta(hours=1)).isoformat(timespec="seconds")
    repo = _FakePlanRepo([_plan("p1", past), _plan("p2", past)])
    manager = _make_manager(repo)

    started: list[str] = []
    active: dict[str, int] = {}
    max_active: dict[str, int] = {"p1": 0, "p2": 0}
    both_started = asyncio.Event()
    release = asyncio.Event()

    async def fake_trigger(plan: dict, scheduled_at, *, force: bool = False) -> None:
        plan_id = plan["id"]
        active[plan_id] = active.get(plan_id, 0) + 1
        max_active[plan_id] = max(max_active[plan_id], active[plan_id])
        started.append(plan_id)
        if len(started) >= 2:
            both_started.set()
        await release.wait()
        active[plan_id] -= 1
        await repo.update(plan_id, {"next_run_at": future})

    manager._trigger = fake_trigger  # type: ignore[method-assign]
    manager._start_loop("p1")
    manager._start_loop("p2")
    try:
        # 若调度器按旧逻辑逐个 await，第一个计划会卡在 release.wait()，第二个永远启动不了
        await asyncio.wait_for(both_started.wait(), timeout=1.0)
        assert set(started) == {"p1", "p2"}
        # 等待若干调度轮询，确认同一计划不会被重复并发启动
        await asyncio.sleep(0.12)
        assert max_active == {"p1": 1, "p2": 1}
    finally:
        release.set()
        await asyncio.sleep(0.05)
        await manager.shutdown()


async def test_trigger_exception_is_logged_and_loop_keeps_running(monkeypatch):
    warnings: list[str] = []
    original_warning = schedule_mod.log.warning

    def spy_warning(msg, *args, **kwargs):
        try:
            warnings.append(str(msg) % args if args else str(msg))
        except Exception:
            warnings.append(str(msg))
        return original_warning(msg, *args, **kwargs)

    monkeypatch.setattr(schedule_mod.log, "warning", spy_warning)
    monkeypatch.setattr(schedule_mod, "DISPATCH_INTERVAL_SEC", 0.02)
    past = (now_local() - timedelta(seconds=5)).isoformat(timespec="seconds")
    future = (now_local() + timedelta(hours=1)).isoformat(timespec="seconds")
    repo = _FakePlanRepo([_plan("p1", past), _plan("p2", past)])
    manager = _make_manager(repo)
    p2_done = asyncio.Event()

    async def fake_trigger(plan: dict, scheduled_at, *, force: bool = False) -> None:
        await repo.update(plan["id"], {"next_run_at": future})
        if plan["id"] == "p1":
            raise RuntimeError("模拟计划执行异常")
        p2_done.set()

    manager._trigger = fake_trigger  # type: ignore[method-assign]
    manager._start_loop("p1")
    manager._start_loop("p2")
    try:
        await asyncio.wait_for(p2_done.wait(), timeout=1.0)
        await asyncio.sleep(0.05)
        assert any("拨测计划任务异常" in message for message in warnings)
        assert manager._dispatcher is not None and not manager._dispatcher.done()
    finally:
        await manager.shutdown()


async def test_dispatch_loop_logs_repo_error_and_survives(monkeypatch):
    warnings: list[str] = []
    original_warning = schedule_mod.log.warning

    def spy_warning(msg, *args, **kwargs):
        try:
            warnings.append(str(msg) % args if args else str(msg))
        except Exception:
            warnings.append(str(msg))
        return original_warning(msg, *args, **kwargs)

    monkeypatch.setattr(schedule_mod.log, "warning", spy_warning)
    monkeypatch.setattr(schedule_mod, "DISPATCH_INTERVAL_SEC", 0.02)
    past = (now_local() - timedelta(seconds=5)).isoformat(timespec="seconds")
    repo = _FakePlanRepo([_plan("p1", past)])
    repo.fail_first_list = True
    manager = _make_manager(repo)
    triggered = asyncio.Event()

    async def fake_trigger(plan: dict, scheduled_at, *, force: bool = False) -> None:
        triggered.set()
        await repo.update(plan["id"], {"next_run_at": (now_local() + timedelta(hours=1)).isoformat(timespec="seconds")})

    manager._trigger = fake_trigger  # type: ignore[method-assign]
    manager._start_loop("p1")
    try:
        await asyncio.wait_for(triggered.wait(), timeout=1.0)
        assert any("拨测计划调度循环异常" in message for message in warnings)
        assert manager._dispatcher is not None and not manager._dispatcher.done()
    finally:
        await manager.shutdown()
