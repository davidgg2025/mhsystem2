from __future__ import annotations

import asyncio
from pathlib import Path

from app.core.config import AppConfig
from app.db.database import Database
from app.db.migrations import run_migrations
from app.repositories.settings import SettingsRepository
from app.repositories.stress import StressRepository
from app.services.settings_service import SettingsService
from app.services.stressor import StressManager, StressRuntime


class _FakeTargets:
    async def get(self, target_id: str) -> dict | None:
        if target_id != "t1":
            return None
        return {
            "id": "t1",
            "name": "测试目标",
            "model": "demo-model",
            "gpu_count": 1,
            "gpu_count_confirmed": True,
            "max_model_len": 8192,
        }


class _FakeCalendar:
    async def now_slot(self) -> str:
        return "工作时段"


class _FakeHub:
    def __init__(self) -> None:
        self.events: list[dict] = []

    async def broadcast(self, payload: dict, channels=None) -> None:
        self.events.append(payload)


async def _make_manager(tmp_path: Path) -> tuple[Database, StressManager]:
    cfg = AppConfig(
        data_dir=tmp_path / "data",
        frontend_dist=tmp_path / "dist",
        open_browser=False,
        local_token="test-token",
    )
    cfg.ensure_data_dir()
    run_migrations(cfg.db_path, cfg.backups_dir)
    db = Database(cfg.db_path)
    await db.connect()
    manager = StressManager(
        repo=StressRepository(db),
        targets=_FakeTargets(),
        settings=SettingsService(SettingsRepository(db)),
        calendar=_FakeCalendar(),
        images=None,
        hub=_FakeHub(),
    )
    return db, manager


def _payload() -> dict:
    return {
        "target_id": "t1",
        "name": "中断测试",
        "concurrency": 1,
        "duration_sec": 30,
        "stream": False,
        "input_tokens": 128,
        "max_tokens": 4,
        "warmup_count": 0,
        "circuit_breaker": {"enabled": False},
    }


async def test_shutdown_waits_single_task_and_persists_interrupted(tmp_path: Path, monkeypatch):
    db, manager = await _make_manager(tmp_path)
    started = asyncio.Event()

    async def fake_execute(self: StressRuntime):
        started.set()
        await asyncio.Event().wait()

    monkeypatch.setattr(StressRuntime, "execute", fake_execute)
    try:
        created = await manager.start_single(_payload())
        task_id = created["id"]
        task = manager._tasks[task_id]
        await asyncio.wait_for(started.wait(), timeout=1.0)
        assert not task.done()

        await manager.shutdown()

        assert task.done(), "shutdown 必须等待单任务结束"
        assert manager._tasks == {}
        assert manager._runtimes == {}
        saved = await manager.repo.get(task_id)
        assert saved is not None
        assert saved["status"] == "interrupted"
        assert "服务进程关闭" in saved["error_message"]
        assert saved["finished_at"]
    finally:
        await db.close()


async def test_single_task_reference_cleaned_on_normal_completion(tmp_path: Path, monkeypatch):
    db, manager = await _make_manager(tmp_path)

    async def fake_execute(self: StressRuntime):
        self.status = "success"
        self.finished_at = "2026-01-01T00:00:00"
        self.summary = {"total_count": 1}

    monkeypatch.setattr(StressRuntime, "execute", fake_execute)
    try:
        created = await manager.start_single(_payload())
        task_id = created["id"]
        task = manager._tasks[task_id]
        await asyncio.wait_for(task, timeout=1.0)
        await asyncio.sleep(0)
        assert task_id not in manager._tasks
        assert manager._runtimes == {}
        saved = await manager.repo.get(task_id)
        assert saved is not None and saved["status"] == "success"
    finally:
        await db.close()
