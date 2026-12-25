"""运行模式（生产 / 演示）切换服务。

- 模式标记保存在基础数据目录的 mode.json，跨数据作用域共享；
- 生产模式使用基础数据目录，演示模式使用独立的 `<base>/demo/` 作用域，互不污染；
- 切换/重置前检查运行中的压测、拨测、监测与计划，避免中途切换破坏正在写入的数据；
- 切换到演示模式且演示库为空时自动写入预置演示数据，重置时先清空演示作用域再重建。
"""

from __future__ import annotations

import asyncio
import shutil
from pathlib import Path

from ..core.config import (
    MODE_DEMO,
    MODE_PROD,
    VALID_MODES,
    AppConfig,
    mode_label,
    write_mode,
)
from ..core.errors import bad_request, conflict
from ..db.database import Database
from ..db.migrations import run_migrations
from .audit import AuditService
from .demo_data import demo_has_data, seed_demo_data
from .maintenance import MaintenanceService
from .monitor import MonitorManager
from .schedule import ScheduleManager
from .settings_service import SettingsService


def _reset_demo_scope(path: Path) -> None:
    """清空演示作用域中的业务数据（保留日志目录，避免 Windows 下占用文件删除失败）。"""
    if path.name != MODE_DEMO:
        return
    for name in ("app.db", "app.db-wal", "app.db-shm"):
        try:
            (path / name).unlink(missing_ok=True)
        except OSError:
            pass
    for sub in ("backups", "reports", "images", "certs"):
        target = path / sub
        if target.exists():
            shutil.rmtree(target, ignore_errors=True)


class ModeService:
    def __init__(
        self,
        *,
        cfg: AppConfig,
        db: Database,
        settings: SettingsService,
        monitor: MonitorManager,
        schedule: ScheduleManager,
        maintenance: MaintenanceService,
        audit: AuditService,
    ):
        self.cfg = cfg
        self.db = db
        self.settings = settings
        self.monitor = monitor
        self.schedule = schedule
        self.maintenance = maintenance
        self.audit = audit
        self._lock = asyncio.Lock()
        self._busy = False

    async def info(self) -> dict:
        demo_dir = self.cfg.scoped_data_dir(MODE_DEMO)
        return {
            "mode": self.cfg.mode,
            "mode_label": mode_label(self.cfg.mode),
            "base_data_dir": str(self.cfg.base_data_dir),
            "data_dir": str(self.cfg.data_dir),
            "demo_data_dir": str(demo_dir),
            "demo_seeded": (demo_dir / "app.db").exists(),
        }

    async def switch(self, mode: str, *, reset_demo: bool = False) -> dict:
        target = str(mode or "").strip().lower()
        if target not in VALID_MODES:
            raise bad_request("运行模式仅支持生产模式（prod）或演示模式（demo）", "INVALID_MODE")
        if target == MODE_PROD and reset_demo:
            raise bad_request("仅演示模式支持重置演示数据", "MODE_NOT_DEMO")
        if self._busy:
            raise conflict("正在切换或重置运行模式，请稍后再试", "MODE_BUSY")
        self._busy = True
        try:
            async with self._lock:
                same = target == self.cfg.mode
                if same and not (target == MODE_DEMO and reset_demo):
                    return {**(await self.info()), "switched": False, "reset": False}
                blockers = self.maintenance.running_blockers()
                blockers.extend(await self.maintenance._db_running_blockers())
                blockers = list(dict.fromkeys(blockers))
                if blockers:
                    raise conflict("切换运行模式前需要先停止运行中的：" + "、".join(blockers), "MODE_BUSY")

                previous_mode = self.cfg.mode
                await self.monitor.shutdown()
                await self.schedule.shutdown()
                self.monitor.reset_runtime()

                if target == MODE_DEMO and reset_demo:
                    await self.db.close()
                    await asyncio.to_thread(_reset_demo_scope, self.cfg.scoped_data_dir(MODE_DEMO))
                    self.cfg.apply_mode(MODE_DEMO)
                else:
                    await asyncio.to_thread(write_mode, self.cfg.base_data_dir, target)
                    self.cfg.apply_mode(target)

                self.cfg.ensure_data_dir()
                await asyncio.to_thread(run_migrations, self.cfg.db_path, self.cfg.backups_dir)
                await self.db.reconnect(self.cfg.db_path)

                seeded = False
                if target == MODE_DEMO and (reset_demo or not await demo_has_data(self.db)):
                    await seed_demo_data(self.db, self.settings, self.cfg)
                    seeded = True

                await self.monitor.refresh_config()
                schedule_info: dict = {}
                try:
                    schedule_info = await self.schedule.start()
                except Exception as exc:  # 启动失败不应阻断模式切换结果
                    schedule_info = {"error": str(exc)}
                try:
                    await self.monitor.auto_start()
                except Exception as exc:
                    schedule_info = {**schedule_info, "monitor_error": str(exc)}

                audit_action = "mode.reset_demo" if reset_demo else "mode.switch"
                try:
                    await self.audit.record(
                        audit_action,
                        "mode",
                        target,
                        before={"mode": previous_mode},
                        after={"mode": target, "reset": bool(reset_demo), "seeded": seeded},
                    )
                except Exception:
                    pass

                return {
                    **(await self.info()),
                    "switched": True,
                    "reset": bool(reset_demo),
                    "seeded": seeded,
                    "schedule_start": schedule_info,
                }
        finally:
            self._busy = False

    async def reset_demo(self) -> dict:
        if self.cfg.mode != MODE_DEMO:
            raise bad_request("当前不是演示模式，无需重置演示数据", "MODE_NOT_DEMO")
        return await self.switch(MODE_DEMO, reset_demo=True)
