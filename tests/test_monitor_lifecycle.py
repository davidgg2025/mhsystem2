from __future__ import annotations

import asyncio

import pytest

from app.core.errors import AppError
from app.repositories.monitor import MonitorRepository
from app.services import monitor as monitor_mod
from app.services.monitor import MonitorManager


class _FakeTargets:
    def __init__(self, targets: dict):
        self._targets = dict(targets)

    async def get(self, target_id: str):
        return self._targets.get(target_id)


class _FakeSettings:
    def __init__(self):
        self.saved: list[dict] = []

    async def all(self) -> dict:
        return {
            "monitoring_interval_sec": 15,
            "monitor_inference_probe_sec": 0,
            "monitor_learning_samples": 1,
            "monitor_active_start": "00:00",
            "monitor_active_end": "23:59",
            "monitor_targets": [],
            "monitor_auto_start": False,
        }

    async def update(self, patch: dict) -> None:
        self.saved.append(patch)


class _FakeCalendar:
    async def now_slot(self) -> str:
        return "工作时段"


def _target(target_id: str = "t-1") -> dict:
    return {
        "id": target_id,
        "name": "生命周期目标",
        "model": "mock-model",
        "base_url": "http://127.0.0.1:9/v1",
        "timeout_sec": 1,
        "metrics_enabled": True,
    }


def _manager(repo, targets, settings, calendar, **kwargs) -> MonitorManager:
    return MonitorManager(
        repo=repo, targets=targets, settings=settings, calendar=calendar, **kwargs
    )


async def test_concurrent_samples_do_not_duplicate_open_events(db, monkeypatch):
    """手动采样与后台循环并发时按目标串行，避免“先查后建”产生重复开放事件。"""
    async def down(self, *_args, **_kwargs):
        return {"ok": False, "status_code": None, "text": "", "latency_ms": 1.0, "error": "down"}

    monkeypatch.setattr(monitor_mod.LLMClient, "probe_health", down)
    monkeypatch.setattr(monitor_mod.LLMClient, "probe_metrics", down)
    repo = MonitorRepository(db)
    manager = _manager(
        repo,
        _FakeTargets({"t-1": _target()}),
        _FakeSettings(),
        _FakeCalendar(),
    )
    manager._config["learning_samples"] = 1
    manager._config["inference_probe_sec"] = 0

    samples = await asyncio.gather(manager.sample_now("t-1"), manager.sample_now("t-1"))
    assert len(samples) == 2
    events, total = await repo.list_events(target_id="t-1", status="open")
    assert total == 1 and len(events) == 1, [e.get("kind") for e in events]
    assert events[0]["kind"] == "offline"


async def test_monitor_loop_cleans_up_when_target_deleted(db):
    """循环因目标被删除而退出时，要清理运行登记/状态/配置，而不是继续假装运行。"""
    repo = MonitorRepository(db)
    targets = _FakeTargets({"t-1": _target()})
    settings = _FakeSettings()
    manager = _manager(repo, targets, settings, _FakeCalendar())
    manager._in_active_window = lambda now=None: False  # 跳过真实采样
    manager._config["interval_sec"] = 0.05
    manager._config["targets"] = ["t-1"]
    manager._started_at = "2026-01-01T00:00:00"
    manager._loops["t-1"] = asyncio.create_task(manager._loop("t-1"))
    await asyncio.sleep(0.05)
    assert "t-1" in manager._loops
    assert "t-1" in manager._state

    targets._targets.clear()
    for _ in range(50):
        if "t-1" not in manager._loops:
            break
        await asyncio.sleep(0.02)

    assert "t-1" not in manager._loops
    assert "t-1" not in manager._state
    assert manager._started_at is None
    assert manager._config["targets"] == []
    assert settings.saved and settings.saved[-1] == {"monitor_targets": []}


async def test_start_skips_missing_targets_and_raises_when_all_missing(db):
    repo = MonitorRepository(db)
    targets = _FakeTargets({"t-1": _target()})
    settings = _FakeSettings()
    manager = _manager(repo, targets, settings, _FakeCalendar())
    manager._in_active_window = lambda now=None: False
    manager._config["interval_sec"] = 0.05

    result = await manager.start(["t-1", "missing"])
    assert result["started"] == ["t-1"]
    assert result["missing"] == ["missing"]
    assert result["running_targets"] == ["t-1"]
    assert settings.saved[-1] == {"monitor_targets": ["t-1"]}
    await manager.stop(["t-1"])

    with pytest.raises(AppError) as exc:
        await manager.start(["ghost"])
    assert exc.value.status_code == 404
