from __future__ import annotations

import asyncio
import shutil
import sqlite3
from datetime import datetime
from pathlib import Path

from ..core.config import AppConfig
from ..core.logging import mask_secret  # noqa: F401  (保持日志脱敏工具同模块依赖)


def _backup_sync(db_path: Path, dest_path: Path) -> None:
    """使用 SQLite Online Backup API 生成一致性快照，不直接复制主库文件。"""
    dest_path.parent.mkdir(parents=True, exist_ok=True)
    src = sqlite3.connect(str(db_path))
    try:
        dst = sqlite3.connect(str(dest_path))
        try:
            src.backup(dst)
        finally:
            dst.close()
    finally:
        src.close()


async def backup_database(db_path: Path, dest_path: Path) -> Path:
    await asyncio.to_thread(_backup_sync, Path(db_path), Path(dest_path))
    return dest_path


# 各类备份文件按前缀保留最近 N 份（模块常量默认值，不新增配置项与数据库迁移）。
# 只匹配已知前缀与扩展名，避免误删当前主库 app.db 或其他无关文件。
BACKUP_KEEP_DEFAULTS: dict[str, int] = {
    "daily-": 7,
    "startup-": 7,
    "manual-": 10,
    "pre-clean-": 5,
    "pre-restore-": 5,
    "pre-migrate-": 5,
    "export-": 10,
}
BACKUP_PREFIX_SUFFIX: dict[str, str] = {"export-": ".zip"}


def prune_backups(directory: Path, prefix: str, keep: int = 7) -> list[str]:
    if not directory.exists():
        return []
    files = sorted(directory.glob(f"{prefix}*.db"), key=lambda p: p.stat().st_mtime, reverse=True)
    removed = []
    for old in files[keep:]:
        try:
            old.unlink()
            removed.append(old.name)
        except OSError:
            pass
    return removed


def prune_retained_backups(
    directory: Path,
    keep_map: dict[str, int] | None = None,
    *,
    protect: set[Path] | None = None,
) -> list[str]:
    """按前缀保留最近的备份文件，返回被删除的文件名列表。

    - 只处理 BACKUP_KEEP_DEFAULTS 中声明的前缀，绝不触碰 app.db / app.db-wal / app.db-shm；
    - 每个前缀至少保留 1 份（最新文件不会被删）；
    - protect 中的路径（如正在使用的备份）跳过；
    - 纯同步操作，调用方负责放进线程池。
    """
    if not directory.exists():
        return []
    rules = keep_map or BACKUP_KEEP_DEFAULTS
    protected: set[Path] = set()
    for item in protect or set():
        try:
            protected.add(Path(item).resolve())
        except OSError:
            continue
    removed: list[str] = []
    for prefix, keep in rules.items():
        try:
            keep_count = max(1, int(keep))
        except Exception:
            keep_count = 1
        suffix = BACKUP_PREFIX_SUFFIX.get(prefix, ".db")
        files: list[Path] = []
        for path in directory.glob(f"{prefix}*{suffix}"):
            try:
                if not path.is_file():
                    continue
                if path.resolve() in protected:
                    continue
                files.append(path)
            except OSError:
                continue
        files.sort(key=lambda p: (p.stat().st_mtime, p.name), reverse=True)
        for old in files[keep_count:]:
            try:
                old.unlink()
                removed.append(old.name)
            except OSError:
                pass
    return removed


async def startup_backup(cfg: AppConfig) -> dict:
    """启动自动备份 + 每日首次启动滚动备份（仅数据库，保留最近 7 份）。"""
    result: dict = {"startup": None, "daily": None, "created": []}
    if not cfg.db_path.exists() or cfg.db_path.stat().st_size == 0:
        return result
    cfg.backups_dir.mkdir(parents=True, exist_ok=True)
    stamp = datetime.now().strftime("%Y%m%d-%H%M%S")
    startup_path = cfg.backups_dir / f"startup-{stamp}.db"
    await backup_database(cfg.db_path, startup_path)
    result["startup"] = startup_path.name
    result["created"].append(startup_path.name)

    daily_path = cfg.backups_dir / f"daily-{datetime.now().strftime('%Y%m%d')}.db"
    if not daily_path.exists():
        await backup_database(cfg.db_path, daily_path)
        result["daily"] = daily_path.name
        result["created"].append(daily_path.name)

    await asyncio.to_thread(prune_retained_backups, cfg.backups_dir)
    return result


async def manual_backup(cfg: AppConfig, reason: str = "manual") -> dict:
    cfg.backups_dir.mkdir(parents=True, exist_ok=True)
    stamp = datetime.now().strftime("%Y%m%d-%H%M%S")
    safe_reason = "".join(ch for ch in reason if ch.isalnum() or ch in "-_") or "manual"
    dest = cfg.backups_dir / f"{safe_reason}-{stamp}.db"
    if cfg.db_path.exists():
        await backup_database(cfg.db_path, dest)
    return {
        "name": dest.name,
        "path": str(dest),
        "size_bytes": dest.stat().st_size if dest.exists() else 0,
        "created_at": datetime.now().replace(microsecond=0).isoformat(timespec="seconds"),
    }


def list_backups(cfg: AppConfig) -> list[dict]:
    if not cfg.backups_dir.exists():
        return []
    items = []
    for p in sorted(cfg.backups_dir.glob("*.db"), key=lambda x: x.stat().st_mtime, reverse=True):
        st = p.stat()
        items.append(
            {
                "name": p.name,
                "size_bytes": st.st_size,
                "created_at": datetime.fromtimestamp(st.st_mtime).replace(microsecond=0).isoformat(timespec="seconds"),
            }
        )
    return items


def dir_usage_bytes(path: Path) -> int:
    total = 0
    if path.exists():
        for p in path.rglob("*"):
            if p.is_file():
                try:
                    total += p.stat().st_size
                except OSError:
                    pass
    return total


def copy_file(src: Path, dst: Path) -> None:
    dst.parent.mkdir(parents=True, exist_ok=True)
    shutil.copy2(src, dst)
