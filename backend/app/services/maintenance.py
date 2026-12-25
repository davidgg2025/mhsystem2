from __future__ import annotations

import asyncio
import io
import json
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
from .backup import backup_database, manual_backup

APP_DB_MEMBER = "app.db"
MANIFEST_MEMBER = "manifest.json"
SQLITE_HEADER = b"SQLite format 3\x00"


def _safe_extract(zf: zipfile.ZipFile, dest: Path) -> None:
    dest.mkdir(parents=True, exist_ok=True)
    base = dest.resolve()
    for member in zf.infolist():
        target = (dest / member.filename).resolve()
        if not str(target).startswith(str(base)):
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

    async def restore_archive(self, data: bytes) -> dict:
        if not data:
            raise bad_request("备份文件为空", "INVALID_BACKUP")
        blockers = self.running_blockers()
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

    # ---------------- 清理 ----------------
    async def cleanup(self, *, days: int, scopes: list[str] | None = None) -> dict:
        try:
            days = int(days)
        except Exception as exc:
            raise bad_request("清理天数应为整数", "INVALID_CLEANUP") from exc
        if not (1 <= days <= 3650):
            raise bad_request("清理天数应在 1–3650 之间", "INVALID_CLEANUP")
        scopes = scopes or ["dials", "stress", "plan_runs", "chat", "reports", "monitor_events"]
        backup = await manual_backup(self.cfg, "pre-clean")
        cutoff = (now_local() - timedelta(days=days)).isoformat(timespec="seconds")
        settings = await self.settings.all()
        deleted: dict[str, int] = {}

        async def count_and_delete(table: str, where: str, params: tuple) -> int:
            row = await self.db.fetchone(f"SELECT COUNT(*) AS c FROM {table} WHERE {where}", params)
            total = int(row["c"]) if row else 0
            await self.db.execute(f"DELETE FROM {table} WHERE {where}", params)
            return total

        if "dials" in scopes:
            deleted["dials"] = await count_and_delete("dial_records", "created_at<?", (cutoff,))
        if "stress" in scopes:
            deleted["stress_tasks"] = await count_and_delete("stress_tasks", "created_at<?", (cutoff,))
        if "plan_runs" in scopes:
            deleted["plan_runs"] = await count_and_delete("plan_runs", "created_at<?", (cutoff,))
        if "chat" in scopes:
            deleted["chat_sessions"] = await count_and_delete("chat_sessions", "updated_at<?", (cutoff,))
        if "monitor_events" in scopes:
            deleted["monitor_events"] = await count_and_delete(
                "monitor_events", "status='closed' AND ended_at IS NOT NULL AND ended_at<?", (cutoff,)
            )
        if "monitor" in scopes:
            raw_days = int(settings.get("raw_retention_days", 7))
            rollup_days = int(settings.get("rollup_retention_days", 90))
            raw_cutoff = (now_local() - timedelta(days=raw_days)).isoformat(timespec="seconds")
            rollup_cutoff = (now_local() - timedelta(days=rollup_days)).isoformat(timespec="seconds")
            deleted["monitor_samples"] = await count_and_delete("monitor_samples", "ts<?", (raw_cutoff,))
            deleted["monitor_rollups"] = await count_and_delete("monitor_rollups", "bucket<?", (rollup_cutoff[:16],))
        removed_files = 0
        if "reports" in scopes:
            report_days = min(days, int(settings.get("report_retention_days", 90)))
            threshold = (datetime.now() - timedelta(days=report_days)).timestamp()
            removed_files = await asyncio.to_thread(_purge_old_files, self.cfg.reports_dir, threshold)
        deleted["report_files"] = removed_files
        return {
            "ok": True,
            "days": days,
            "scopes": scopes,
            "cutoff": cutoff,
            "deleted": deleted,
            "pre_clean_backup": backup,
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
