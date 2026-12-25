from __future__ import annotations

import asyncio
import io
import json
import logging
import shutil
import sqlite3
import tempfile
import zipfile
from datetime import datetime, timedelta
from pathlib import Path

from ..core.config import AppConfig
from ..core.errors import AppError, bad_request, conflict
from ..core.timeutil import now_iso, now_local
from ..db.database import Database
from ..repositories.monitor import MonitorRepository
from .backup import backup_database, manual_backup, prune_retained_backups

log = logging.getLogger(__name__)

APP_DB_MEMBER = "app.db"
MANIFEST_MEMBER = "manifest.json"
SQLITE_HEADER = b"SQLite format 3\x00"

# 统一保留策略默认值（模块常量，不新增页面配置项，不新增数据库迁移）
AUDIT_RETENTION_DAYS = 180
INCIDENT_EVENT_RETENTION_DAYS = 90
TARGET_CHANGE_RETENTION_DAYS = 90
MONITOR_EVENT_RETENTION_DAYS = 90
IMAGE_ORPHAN_RETENTION_DAYS = 30
STRESS_RETENTION_DAYS = 180
PLAN_RUN_RETENTION_DAYS = 180
CHAT_RETENTION_DAYS = 180
REPORT_RETENTION_DAYS_DEFAULT = 90
AUTO_CLEANUP_INTERVAL_SEC = 24 * 60 * 60

DEFAULT_CLEANUP_SCOPES = [
    "dials",
    "stress",
    "plan_runs",
    "chat",
    "reports",
    "monitor_events",
    "monitor",
]
AUTO_CLEANUP_SCOPES = [
    "dials",
    "stress",
    "plan_runs",
    "chat",
    "reports",
    "monitor_events",
    "monitor",
    "audit_logs",
    "incident_events",
    "target_changes",
    "images",
    "backups",
]


def _cutoff_iso(days: int, now: datetime | None = None) -> str:
    base = now or now_local()
    return (base - timedelta(days=max(1, int(days)))).isoformat(timespec="seconds")


def _cutoff_ts(days: int, now: datetime | None = None) -> float:
    base = now or now_local()
    return (base - timedelta(days=max(1, int(days)))).timestamp()


def _safe_extract(zf: zipfile.ZipFile, dest: Path) -> None:
    dest.mkdir(parents=True, exist_ok=True)
    base = dest.resolve()
    for member in zf.infolist():
        target = (dest / member.filename).resolve()
        if not target.is_relative_to(base):
            raise bad_request("备份包包含非法路径，已拒绝导入", "INVALID_BACKUP")
        if member.is_dir():
            target.mkdir(parents=True, exist_ok=True)
            continue
        target.parent.mkdir(parents=True, exist_ok=True)
        with zf.open(member) as src, open(target, "wb") as out:
            shutil.copyfileobj(src, out)


def _check_sqlite(path: Path) -> None:
    if not path.exists():
        raise bad_request("备份包缺少 app.db", "INVALID_BACKUP")
    with open(path, "rb") as fh:
        header = fh.read(16)
    if header != SQLITE_HEADER:
        raise bad_request("备份包中的 app.db 不是有效的 SQLite 数据库", "INVALID_BACKUP")


def _write_archive(dest: Path, tmp_db: Path, images: list[Path], manifest: dict) -> None:
    """压缩写入备份包（纯同步，调用方负责放进线程池，避免阻塞事件循环）。"""
    with zipfile.ZipFile(dest, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        zf.write(tmp_db, APP_DB_MEMBER)
        for path in images:
            if path.is_file():
                zf.write(path, f"images/{path.name}")
        zf.writestr(MANIFEST_MEMBER, json.dumps(manifest, ensure_ascii=False))


def _disk_usage_sync(cfg: AppConfig) -> dict:
    """统计数据目录占用（纯同步，全目录遍历，调用方负责放进线程池）。"""

    def usage(path: Path) -> int:
        total = 0
        if path.exists():
            for p in path.rglob("*"):
                if p.is_file():
                    try:
                        total += p.stat().st_size
                    except OSError:
                        pass
        return total

    return {
        "db_bytes": cfg.db_path.stat().st_size if cfg.db_path.exists() else 0,
        "images_bytes": usage(cfg.images_dir),
        "reports_bytes": usage(cfg.reports_dir),
        "backups_bytes": usage(cfg.backups_dir),
        "logs_bytes": usage(cfg.logs_dir),
        # 整个数据目录（含 app.db、备份、报告、日志、图片）的合计占用
        "total_bytes": usage(cfg.data_dir),
    }


def _replace_data_files(cfg: AppConfig, src_db: Path, images_src: Path) -> None:
    """用备份内容替换数据文件（纯同步，调用方须已关闭数据库连接）。"""
    for suffix in ("-wal", "-shm"):
        Path(str(cfg.db_path) + suffix).unlink(missing_ok=True)
    shutil.copy2(src_db, cfg.db_path)
    if cfg.images_dir.exists():
        shutil.rmtree(cfg.images_dir, ignore_errors=True)
    cfg.images_dir.mkdir(parents=True, exist_ok=True)
    if images_src.exists():
        for path in images_src.iterdir():
            if path.is_file():
                shutil.copy2(path, cfg.images_dir / path.name)


def _list_files(directory: Path) -> list[Path]:
    """列出目录下的文件（纯同步，调用方负责放进线程池）。"""
    return sorted(directory.glob("*")) if directory.exists() else []


def _schema_version_of(db_path: Path) -> int:
    """读取备份库中的 schema 版本（纯同步，调用方负责放进线程池）。"""
    source = sqlite3.connect(str(db_path))
    try:
        has_table = source.execute(
            "SELECT name FROM sqlite_master WHERE type='table' AND name='schema_version'"
        ).fetchone() is not None
        if not has_table:
            return 0
        return int(source.execute("SELECT COALESCE(MAX(version),0) FROM schema_version").fetchone()[0])
    finally:
        source.close()


def _purge_old_files(directory: Path, threshold: float) -> int:
    """删除目录中修改时间早于阈值（unix 时间戳）的文件，返回删除数量。"""
    removed = 0
    if not directory.exists():
        return removed
    for path in directory.glob("*"):
        try:
            if path.is_file() and path.stat().st_mtime < threshold:
                path.unlink()
                removed += 1
        except OSError:
            pass
    return removed


def _collect_stray_old_files(directory: Path, known_names: set[str], threshold: float) -> list[Path]:
    """找出图片目录中不在 images 表且修改时间早于阈值的孤儿文件（纯同步）。"""
    out: list[Path] = []
    if not directory.exists():
        return out
    for path in directory.glob("*"):
        try:
            if path.is_file() and path.name not in known_names and path.stat().st_mtime < threshold:
                out.append(path)
        except OSError:
            pass
    return out


def _unlink_files(paths: list[Path]) -> int:
    """删除给定文件，返回成功删除数量（纯同步，调用方负责放入线程池）。"""
    removed = 0
    for path in paths:
        try:
            if path.is_file():
                path.unlink()
                removed += 1
        except OSError:
            pass
    return removed


class MaintenanceService:
    """备份导出/恢复、数据清理与占用统计（M4）。"""

    def __init__(
        self,
        *,
        cfg: AppConfig,
        db: Database,
        settings,
        stress=None,
        monitor=None,
        schedule=None,
    ):
        self.cfg = cfg
        self.db = db
        self.settings = settings
        self.stress = stress
        self.monitor = monitor
        self.schedule = schedule
        # 清理与恢复共用一把互斥锁，避免请求清理、自动清理与整库恢复互相踩踏
        self._maintenance_lock = asyncio.Lock()
        self.restore_in_progress = False

    # ---------------- 导出 ----------------
    async def export_archive(self, *, include_images: bool = True) -> dict:
        self.cfg.backups_dir.mkdir(parents=True, exist_ok=True)
        stamp = now_local().strftime("%Y%m%d-%H%M%S")
        dest = self.cfg.backups_dir / f"export-{stamp}.zip"
        with tempfile.TemporaryDirectory() as tmp:
            tmp_db = Path(tmp) / APP_DB_MEMBER
            await backup_database(self.cfg.db_path, tmp_db)
            images = await asyncio.to_thread(_list_files, self.cfg.images_dir) if include_images else []
            manifest = {
                "app": "llm-dial-platform",
                "format_version": 1,
                "exported_at": now_iso(),
                "include_images": bool(include_images),
                "images_count": len(images),
            }
            # 压缩属于 CPU + 磁盘密集操作，压测期间若在事件循环里执行会推高该窗口的 TTFT
            await asyncio.to_thread(_write_archive, dest, tmp_db, images, manifest)
        return {
            "ok": True,
            "name": dest.name,
            "path": str(dest),
            "size_bytes": dest.stat().st_size,
            "created_at": now_iso(),
        }

    # ---------------- 恢复 ----------------
    def running_blockers(self) -> list[str]:
        blockers = []
        try:
            if self.stress is not None and self.stress.running_state().get("active"):
                blockers.append("压测任务或任务组")
        except Exception:
            pass
        try:
            if self.monitor is not None and self.monitor.running_targets:
                blockers.append("健康监测")
        except Exception:
            pass
        try:
            if self.schedule is not None and self.schedule.running_state().get("running"):
                blockers.append("拨测计划执行")
        except Exception:
            pass
        return blockers

    async def _db_running_blockers(self) -> list[str]:
        """查询数据库中仍在运行/排队的压测或拨测任务，避免恢复时覆盖正在写入的数据。"""
        blockers: list[str] = []
        if self.db is None:
            return blockers
        try:
            row = await self.db.fetchone(
                "SELECT COUNT(*) AS c FROM stress_tasks WHERE status IN ('running','queued')"
            )
            if row and int(row["c"] or 0) > 0:
                blockers.append("运行中的压测任务")
        except Exception as exc:
            log.warning("检查运行中压测任务失败：%s", exc)
        try:
            row = await self.db.fetchone(
                "SELECT COUNT(*) AS c FROM dial_records WHERE status IN ('running','queued')"
            )
            if row and int(row["c"] or 0) > 0:
                blockers.append("运行中的拨测任务")
        except Exception as exc:
            log.warning("检查运行中拨测任务失败：%s", exc)
        return blockers

    async def restore_archive(self, data: bytes) -> dict:
        if self.restore_in_progress:
            raise conflict("已有恢复操作正在进行，请稍后再试", "RESTORE_IN_PROGRESS")
        self.restore_in_progress = True
        try:
            if not data:
                raise bad_request("备份文件为空", "INVALID_BACKUP")
            async with self._maintenance_lock:
                blockers = self.running_blockers()
                blockers.extend(await self._db_running_blockers())
                blockers = list(dict.fromkeys(blockers))
                if blockers:
                    raise conflict("恢复前需要先停止运行中的：" + "、".join(blockers), "RESTORE_BUSY")
                pre_backup = await manual_backup(self.cfg, "pre-restore")
                with tempfile.TemporaryDirectory() as tmp:
                    tmp_dir = Path(tmp)
                    zip_path = tmp_dir / "upload.zip"
                    await asyncio.to_thread(zip_path.write_bytes, data)
                    try:
                        zf = zipfile.ZipFile(zip_path)
                    except Exception as exc:
                        raise bad_request("无法解析备份包（需为 zip 文件）", "INVALID_BACKUP") from exc
                    with zf:
                        names = set(zf.namelist())
                        if APP_DB_MEMBER not in names:
                            raise bad_request("备份包缺少 app.db", "INVALID_BACKUP")
                        await asyncio.to_thread(_safe_extract, zf, tmp_dir / "extract")
                    src_db = tmp_dir / "extract" / APP_DB_MEMBER
                    await asyncio.to_thread(_check_sqlite, src_db)
                    version = await asyncio.to_thread(_schema_version_of, src_db)
                    images_src = tmp_dir / "extract" / "images"
                    await self.db.close()
                    try:
                        await asyncio.to_thread(_replace_data_files, self.cfg, src_db, images_src)
                    finally:
                        await self.db.connect()
                    images_restored = len(await asyncio.to_thread(_list_files, self.cfg.images_dir))
                    return {
                        "ok": True,
                        "restored_from_version": int(version),
                        "pre_restore_backup": pre_backup,
                        "images_restored": images_restored,
                        "note": "恢复完成，页面将自动刷新；如结构版本较旧，重启平台会执行顺序迁移。",
                    }
        finally:
            self.restore_in_progress = False

    # ---------------- 清理 ----------------
    async def _count_and_delete(self, table: str, where: str, params: tuple) -> int:
        if self.db is None:
            return 0
        row = await self.db.fetchone(f"SELECT COUNT(*) AS c FROM {table} WHERE {where}", params)
        total = int(row["c"]) if row else 0
        await self.db.execute(f"DELETE FROM {table} WHERE {where}", params)
        return total

    def _monitor_repo(self) -> MonitorRepository | None:
        repo = getattr(self.monitor, "repo", None) if self.monitor is not None else None
        if repo is not None and all(
            hasattr(repo, name) for name in ("purge_samples", "purge_rollups", "purge_events")
        ):
            return repo  # type: ignore[return-value]
        if self.db is not None:
            return MonitorRepository(self.db)
        return None

    async def _purge_monitor_samples(self, before: str) -> int:
        repo = self._monitor_repo()
        if repo is not None and hasattr(repo, "purge_samples"):
            return int(await repo.purge_samples(before))
        return await self._count_and_delete("monitor_samples", "ts<?", (before,))

    async def _purge_monitor_rollups(self, before: str) -> int:
        repo = self._monitor_repo()
        if repo is not None and hasattr(repo, "purge_rollups"):
            return int(await repo.purge_rollups(before))
        return await self._count_and_delete("monitor_rollups", "bucket<?", (before[:16],))

    async def _purge_monitor_events(self, before: str) -> int:
        repo = self._monitor_repo()
        if repo is not None and hasattr(repo, "purge_events"):
            return int(await repo.purge_events(before))
        return await self._count_and_delete(
            "monitor_events", "status='closed' AND ended_at IS NOT NULL AND ended_at<?", (before,)
        )

    async def _referenced_image_ids(self) -> set[str] | None:
        """收集可能引用图片的 ID；任一查询失败返回 None，调用方应跳过图片清理。"""
        if self.db is None:
            return None
        queries = [
            "SELECT DISTINCT value AS image_id FROM dial_records, json_each(dial_records.image_ids_json) "
            "WHERE json_valid(dial_records.image_ids_json) AND json_type(dial_records.image_ids_json)='array'",
            "SELECT DISTINCT json_extract(value, '$.image_id') AS image_id FROM chat_sessions, "
            "json_each(chat_sessions.messages_json) WHERE json_valid(chat_sessions.messages_json) "
            "AND json_type(chat_sessions.messages_json)='array' AND json_type(value)='object'",
            "SELECT DISTINCT value AS image_id FROM stress_tasks, json_each(stress_tasks.config_json, '$.image_ids') "
            "WHERE json_valid(stress_tasks.config_json) AND json_type(stress_tasks.config_json, '$.image_ids')='array'",
            "SELECT DISTINCT value AS image_id FROM dial_strategies, json_each(dial_strategies.params_json, '$.image_ids') "
            "WHERE json_valid(dial_strategies.params_json) AND json_type(dial_strategies.params_json, '$.image_ids')='array'",
            "SELECT DISTINCT value AS image_id FROM dial_plans, json_each(dial_plans.params_json, '$.image_ids') "
            "WHERE json_valid(dial_plans.params_json) AND json_type(dial_plans.params_json, '$.image_ids')='array'",
        ]
        refs: set[str] = set()
        try:
            for sql in queries:
                for row in await self.db.fetchall(sql):
                    value = row.get("image_id")
                    if value is not None and str(value):
                        refs.add(str(value))
            return refs
        except Exception as exc:
            log.warning("收集图片引用关系失败，本次跳过图片清理：%s", exc)
            return None

    async def _purge_images(self, days: int) -> dict:
        refs = await self._referenced_image_ids()
        if refs is None:
            return {"image_records": 0, "orphan_image_files": 0, "skipped": True}
        cutoff = _cutoff_iso(days)
        threshold = _cutoff_ts(days)
        rows = await self.db.fetchall("SELECT id, stored_name FROM images WHERE created_at<?", (cutoff,))
        all_rows = await self.db.fetchall("SELECT stored_name FROM images")
        known_names = {str(r.get("stored_name") or "") for r in all_rows if r.get("stored_name")}
        targets = [row for row in rows if str(row.get("id") or "") not in refs]
        base = self.cfg.images_dir.resolve()
        files: list[Path] = []
        for row in targets:
            stored = str(row.get("stored_name") or "")
            if not stored:
                continue
            path = (self.cfg.images_dir / stored).resolve()
            if path.is_relative_to(base) and path.is_file():
                files.append(path)
        stray = await asyncio.to_thread(
            _collect_stray_old_files, self.cfg.images_dir, known_names, threshold
        )
        await asyncio.to_thread(_unlink_files, files + stray)
        ids = [str(row["id"]) for row in targets if row.get("id")]
        if ids:
            placeholders = ",".join("?" for _ in ids)
            await self.db.execute(f"DELETE FROM images WHERE id IN ({placeholders})", ids)
        return {"image_records": len(ids), "orphan_image_files": len(stray), "skipped": False}

    async def _prune_backups(self, protect: set[Path] | None = None) -> list[str]:
        return await asyncio.to_thread(
            prune_retained_backups, self.cfg.backups_dir, None, protect=protect
        )

    async def _execute_cleanup(
        self,
        *,
        scopes: list[str],
        retention: dict[str, int],
        raw_days: int,
        rollup_days: int,
        include_backups: bool,
    ) -> tuple[dict[str, int], list[str], dict]:
        backup = await manual_backup(self.cfg, "pre-clean")
        deleted: dict[str, int] = {}
        notes: list[str] = []

        def cutoff_of(scope: str, default: int) -> str:
            try:
                days = int(retention.get(scope, default))
            except Exception:
                days = default
            return _cutoff_iso(days)

        if "dials" in scopes:
            deleted["dials"] = await self._count_and_delete(
                "dial_records", "created_at<?", (cutoff_of("dials", 180),)
            )
        if "stress" in scopes:
            deleted["stress_tasks"] = await self._count_and_delete(
                "stress_tasks", "created_at<?", (cutoff_of("stress", STRESS_RETENTION_DAYS),)
            )
        if "plan_runs" in scopes:
            deleted["plan_runs"] = await self._count_and_delete(
                "plan_runs", "created_at<?", (cutoff_of("plan_runs", PLAN_RUN_RETENTION_DAYS),)
            )
        if "chat" in scopes:
            deleted["chat_sessions"] = await self._count_and_delete(
                "chat_sessions", "updated_at<?", (cutoff_of("chat", CHAT_RETENTION_DAYS),)
            )
        if "monitor_events" in scopes:
            deleted["monitor_events"] = await self._purge_monitor_events(
                cutoff_of("monitor_events", MONITOR_EVENT_RETENTION_DAYS)
            )
        if "monitor" in scopes:
            raw_cutoff = _cutoff_iso(raw_days)
            rollup_cutoff = _cutoff_iso(rollup_days)
            deleted["monitor_samples"] = await self._purge_monitor_samples(raw_cutoff)
            deleted["monitor_rollups"] = await self._purge_monitor_rollups(rollup_cutoff)
        if "audit_logs" in scopes:
            deleted["audit_logs"] = await self._count_and_delete(
                "audit_logs", "created_at<?", (cutoff_of("audit_logs", AUDIT_RETENTION_DAYS),)
            )
        if "incident_events" in scopes:
            deleted["incident_events"] = await self._count_and_delete(
                "incident_events",
                "created_at<?",
                (cutoff_of("incident_events", INCIDENT_EVENT_RETENTION_DAYS),),
            )
        if "target_changes" in scopes:
            deleted["target_changes"] = await self._count_and_delete(
                "target_changes",
                "created_at<?",
                (cutoff_of("target_changes", TARGET_CHANGE_RETENTION_DAYS),),
            )
        if "images" in scopes:
            image_result = await self._purge_images(int(retention.get("images", IMAGE_ORPHAN_RETENTION_DAYS)))
            deleted["images"] = int(image_result.get("image_records") or 0)
            deleted["orphan_image_files"] = int(image_result.get("orphan_image_files") or 0)
            if image_result.get("skipped"):
                notes.append("图片引用关系检查失败，本次跳过图片清理")
        if "reports" in scopes:
            try:
                report_days = int(retention.get("reports", REPORT_RETENTION_DAYS_DEFAULT))
            except Exception:
                report_days = REPORT_RETENTION_DAYS_DEFAULT
            deleted["report_files"] = await asyncio.to_thread(
                _purge_old_files, self.cfg.reports_dir, _cutoff_ts(report_days)
            )
        if include_backups or "backups" in scopes:
            protect = {Path(backup["path"])} if backup.get("path") else set()
            pruned = await self._prune_backups(protect)
            deleted["backup_files"] = len(pruned)
        return deleted, notes, backup

    async def cleanup(self, *, days: int, scopes: list[str] | None = None) -> dict:
        try:
            days = int(days)
        except Exception as exc:
            raise bad_request("清理天数应为整数", "INVALID_CLEANUP") from exc
        if not (1 <= days <= 3650):
            raise bad_request("清理天数应在 1–3650 之间", "INVALID_CLEANUP")
        scopes = list(scopes) if scopes else list(DEFAULT_CLEANUP_SCOPES)
        settings = await self.settings.all() if self.settings is not None else {}
        raw_days = int(settings.get("raw_retention_days", 7))
        rollup_days = int(settings.get("rollup_retention_days", 90))
        report_days = min(days, int(settings.get("report_retention_days", REPORT_RETENTION_DAYS_DEFAULT)))
        retention = {scope: days for scope in scopes if scope not in ("monitor", "backups")}
        if "reports" in scopes:
            retention["reports"] = report_days
        async with self._maintenance_lock:
            deleted, notes, backup = await self._execute_cleanup(
                scopes=scopes,
                retention=retention,
                raw_days=raw_days,
                rollup_days=rollup_days,
                include_backups="backups" in scopes,
            )
        deleted.setdefault("report_files", 0)
        return {
            "ok": True,
            "days": days,
            "scopes": scopes,
            "cutoff": _cutoff_iso(days),
            "deleted": deleted,
            "notes": notes,
            "pre_clean_backup": backup,
        }

    async def auto_cleanup(self) -> dict:
        """每日自动清理：按各模块保留策略清理过期数据与孤儿文件，可重复执行。"""
        settings = await self.settings.all() if self.settings is not None else {}
        raw_days = int(settings.get("raw_retention_days", 7))
        rollup_days = int(settings.get("rollup_retention_days", 90))
        retention = {
            "dials": int(settings.get("dial_retention_days", 180)),
            "stress": STRESS_RETENTION_DAYS,
            "plan_runs": PLAN_RUN_RETENTION_DAYS,
            "chat": CHAT_RETENTION_DAYS,
            "reports": int(settings.get("report_retention_days", REPORT_RETENTION_DAYS_DEFAULT)),
            "monitor_events": MONITOR_EVENT_RETENTION_DAYS,
            "audit_logs": AUDIT_RETENTION_DAYS,
            "incident_events": INCIDENT_EVENT_RETENTION_DAYS,
            "target_changes": TARGET_CHANGE_RETENTION_DAYS,
            "images": IMAGE_ORPHAN_RETENTION_DAYS,
        }
        async with self._maintenance_lock:
            deleted, notes, backup = await self._execute_cleanup(
                scopes=list(AUTO_CLEANUP_SCOPES),
                retention=retention,
                raw_days=raw_days,
                rollup_days=rollup_days,
                include_backups=True,
            )
        return {
            "ok": True,
            "auto": True,
            "scopes": list(AUTO_CLEANUP_SCOPES),
            "retention": retention,
            "deleted": deleted,
            "notes": notes,
            "pre_clean_backup": backup,
            "cleaned_at": now_iso(),
        }

    # ---------------- 统计 ----------------
    async def disk_usage(self) -> dict:
        # 全目录遍历是同步磁盘 IO，压测期间放在事件循环里会污染该窗口的 TTFT 测量
        stats = await asyncio.to_thread(_disk_usage_sync, self.cfg)
        images_count = len(await asyncio.to_thread(_list_files, self.cfg.images_dir))
        return {
            "data_dir": str(self.cfg.data_dir),
            **stats,
            "reports_dir": str(self.cfg.reports_dir),
            "images_count": images_count,
        }
