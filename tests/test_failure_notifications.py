from __future__ import annotations

import asyncio

from app.services.schedule import ScheduleManager
from app.services.stressor import StressManager


class FakeNotify:
    def __init__(self):
        self.calls: list[tuple[str, str, str]] = []

    async def notify_event(self, event: str, title: str, body: str):
        self.calls.append((event, title, body))
        return [{"ok": True}]


def test_stress_circuit_notify_once_per_task():
    manager = object.__new__(StressManager)
    manager.notify = FakeNotify()
    manager._circuit_notified = set()
    asyncio.run(
        manager._notify_circuit(
            "task-1", title="压测任务已自动熔断", name="任务A", target_name="目标A", reason="成功率过低"
        )
    )
    asyncio.run(
        manager._notify_circuit(
            "task-1", title="压测任务已自动熔断", name="任务A", target_name="目标A", reason="成功率过低"
        )
    )
    assert len(manager.notify.calls) == 1
    event, title, body = manager.notify.calls[0]
    assert event == "stress" and title == "压测任务已自动熔断"
    assert "任务A" in body and "成功率过低" in body


def test_schedule_plan_failed_notify_once_and_resets():
    manager = object.__new__(ScheduleManager)
    manager.notify = FakeNotify()
    manager._failed_notified = set()
    plan = {"id": "plan-1", "name": "每日拨测"}
    asyncio.run(manager._notify_plan_failed(plan, "连接失败"))
    asyncio.run(manager._notify_plan_failed(plan, "连接失败"))
    assert len(manager.notify.calls) == 1
    assert manager.notify.calls[0][0] == "plan"
    assert "每日拨测" in manager.notify.calls[0][2]

    manager._failed_notified.discard("plan-1")
    asyncio.run(manager._notify_plan_failed(plan, "再次失败"))
    assert len(manager.notify.calls) == 2
