from __future__ import annotations

import os
from datetime import timedelta
from pathlib import Path

import pytest

from app.core.config import AppConfig
from app.core.timeutil import now_local
from app.db.database import Database
from app.db.migrations import run_migrations
from app.repositories.settings import SettingsRepository
from app.services.backup import prune_retained_backups
from app.services.maintenance import MaintenanceService
from app.services.settings_service import SettingsService


def _ago(days: int) -> str:
    return (now_local() - timedelta(days=days)).isoformat(timespec="seconds")


async def _make_service(tmp_path: Path) -> tuple[AppConfig, Database, MaintenanceService]:
    data_dir = tmp_path / "data"
    cfg = AppConfig(
        data_dir=data_dir,
        frontend_dist=tmp_path / "dist",
        open_browser=False,
        local_token="test-token",
    )
    cfg.ensure_data_dir()
    run_migrations(cfg.db_path, cfg.backups_dir)
    db = Database(cfg.db_path)
    await db.connect()
    settings = SettingsService(SettingsRepository(db))
    service = MaintenanceService(cfg=cfg, db=db, settings=settings)
    return cfg, db, service


async def _insert_monitor_data(db: Database) -> None:
    await db.execute(
        "INSERT INTO monitor_samples (target_id, ts, created_at) VALUES (?,?,?)",
        ("t1", _ago(8), _ago(8)),
    )
    await db.execute(
        "INSERT INTO monitor_samples (target_id, ts, created_at) VALUES (?,?,?)",
        ("t1", _ago(6), _ago(6)),
    )
    await db.execute(
        "INSERT INTO monitor_rollups (target_id, bucket, created_at) VALUES (?,?,?)",
        ("t1", _ago(91)[:16], _ago(91)),
    )
    await db.execute(
        "INSERT INTO monitor_rollups (target_id, bucket, created_at) VALUES (?,?,?)",
        ("t1", _ago(89)[:16], _ago(89)),
    )
    await db.execute(
        "INSERT INTO monitor_events (id, target_id, kind, status, title, started_at, ended_at, created_at) "
        "VALUES (?,?,?,?,?,?,?,?)",
        ("evt-old-closed", "t1", "offline", "closed", "旧离线", _ago(92), _ago(91), _ago(92)),
    )
    await db.execute(
        "INSERT INTO monitor_events (id, target_id, kind, status, title, started_at, ended_at, created_at) "
        "VALUES (?,?,?,?,?,?,?,?)",
        ("evt-old-open", "t1", "offline", "open", "仍开放", _ago(200), None, _ago(200)),
    )
    await db.execute(
        "INSERT INTO monitor_events (id, target_id, kind, status, title, started_at, ended_at, created_at) "
        "VALUES (?,?,?,?,?,?,?,?)",
        ("evt-recent-closed", "t1", "offline", "closed", "近期离线", _ago(90), _ago(89), _ago(90)),
    )


async def _insert_retention_rows(db: Database) -> None:
    for table, old_id, recent_id in (
        ("audit_logs", "audit-old", "audit-recent"),
        ("target_changes", "chg-old", "chg-recent"),
    ):
        await db.execute(
            f"INSERT INTO {table} (id, created_at) VALUES (?,?)",
            (old_id, _ago(181 if table == "audit_logs" else 91)),
        )
        await db.execute(
            f"INSERT INTO {table} (id, created_at) VALUES (?,?)",
            (recent_id, _ago(179 if table == "audit_logs" else 89)),
        )
    await db.execute(
        "INSERT INTO incident_events (id, incident_id, created_at) VALUES (?,?,?)",
        ("ie-old", "inc-1", _ago(91)),
    )
    await db.execute(
        "INSERT INTO incident_events (id, incident_id, created_at) VALUES (?,?,?)",
        ("ie-recent", "inc-1", _ago(89)),
    )
    await db.execute(
        "INSERT INTO dial_records (id, status, created_at) VALUES (?,?,?)",
        ("dial-old", "success", _ago(181)),
    )
    await db.execute(
        "INSERT INTO dial_records (id, status, created_at) VALUES (?,?,?)",
        ("dial-recent", "success", _ago(179)),
    )
    await db.execute(
        "INSERT INTO stress_tasks (id, status, created_at) VALUES (?,?,?)",
        ("stress-old", "success", _ago(181)),
    )
    await db.execute(
        "INSERT INTO stress_tasks (id, status, created_at) VALUES (?,?,?)",
        ("stress-recent", "success", _ago(179)),
    )


async def _insert_image_rows(cfg: AppConfig, db: Database) -> None:
    old = _ago(31)
    recent = _ago(5)
    for image_id, stored_name, created_at in (
        ("img-old-orphan", "img-old-orphan.png", old),
        ("img-old-chat", "img-old-chat.png", old),
        ("img-old-dial", "img-old-dial.png", old),
        ("img-recent-orphan", "img-recent-orphan.png", recent),
    ):
        (cfg.images_dir / stored_name).write_bytes(b"png")
        await db.execute(
            "INSERT INTO images (id, filename, stored_name, mime, size_bytes, sha256, created_at) "
            "VALUES (?,?,?,?,?,?,?)",
            (image_id, stored_name, stored_name, "image/png", 3, image_id, created_at),
        )
    # 旧图片被近期会话引用，应保留
    await db.execute(
        "INSERT INTO chat_sessions (id, target_id, messages_json, created_at, updated_at) VALUES (?,?,?,?,?)",
        ("chat-ref-image", "t1", '[{"role":"user","image_id":"img-old-chat"}]', _ago(5), _ago(5)),
    )
    # 旧图片被保留的拨测记录引用，也应保留
    await db.execute(
        "INSERT INTO dial_records (id, status, image_ids_json, created_at) VALUES (?,?,?,?)",
        ("dial-ref-image", "success", '["img-old-dial"]', _ago(5)),
    )
    # 不在 images 表中的旧孤儿文件应删除，近期文件保留
    stray_old = cfg.images_dir / "stray-old.png"
    stray_old.write_bytes(b"old")
    stray_new = cfg.images_dir / "stray-new.png"
    stray_new.write_bytes(b"new")
    os.utime(stray_old, (now_local().timestamp() - 31 * 86400,) * 2)
    os.utime(stray_new, (now_local().timestamp(),) * 2)


async def _insert_report_files(cfg: AppConfig) -> tuple[Path, Path]:
    old_report = cfg.reports_dir / "old-report.html"
    old_report.write_text("old", encoding="utf-8")
    recent_report = cfg.reports_dir / "recent-report.html"
    recent_report.write_text("recent", encoding="utf-8")
    old_ts = now_local().timestamp() - 100 * 86400
    os.utime(old_report, (old_ts, old_ts))
    return old_report, recent_report


@pytest.mark.asyncio
async def test_auto_cleanup_removes_expired_keeps_recent_and_is_idempotent(tmp_path: Path):
    cfg, db, service = await _make_service(tmp_path)
    try:
        await _insert_monitor_data(db)
        await _insert_retention_rows(db)
        await _insert_image_rows(cfg, db)
        old_report, recent_report = await _insert_report_files(cfg)

        first = await service.auto_cleanup()
        deleted = first["deleted"]
        assert deleted["monitor_samples"] == 1
        assert deleted["monitor_rollups"] == 1
        assert deleted["monitor_events"] == 1
        assert deleted["audit_logs"] == 1
        assert deleted["incident_events"] == 1
        assert deleted["target_changes"] == 1
        assert deleted["dials"] == 1
        assert deleted["stress_tasks"] == 1
        assert deleted["images"] == 1
        assert deleted["orphan_image_files"] == 1
        assert deleted["report_files"] == 1

        # 超期数据被删除
        assert (await db.fetchone("SELECT COUNT(*) AS c FROM monitor_samples"))["c"] == 1
        assert (await db.fetchone("SELECT COUNT(*) AS c FROM monitor_rollups"))["c"] == 1
        events = {
            row["id"]
            for row in await db.fetchall("SELECT id FROM monitor_events")
        }
        assert events == {"evt-old-open", "evt-recent-closed"}
        assert (await db.fetchone("SELECT COUNT(*) AS c FROM audit_logs"))["c"] == 1
        assert (await db.fetchone("SELECT COUNT(*) AS c FROM incident_events"))["c"] == 1
        assert (await db.fetchone("SELECT COUNT(*) AS c FROM target_changes"))["c"] == 1
        assert (await db.fetchone("SELECT COUNT(*) AS c FROM dial_records WHERE id='dial-old'"))["c"] == 0
        assert (await db.fetchone("SELECT COUNT(*) AS c FROM dial_records WHERE id='dial-recent'"))["c"] == 1
        assert (await db.fetchone("SELECT COUNT(*) AS c FROM stress_tasks WHERE id='stress-old'"))["c"] == 0
        assert (await db.fetchone("SELECT COUNT(*) AS c FROM stress_tasks WHERE id='stress-recent'"))["c"] == 1

        # 图片：无引用旧图片与旧孤儿文件删除，被引用或未超期保留
        image_ids = {row["id"] for row in await db.fetchall("SELECT id FROM images")}
        assert image_ids == {"img-old-chat", "img-old-dial", "img-recent-orphan"}
        assert not (cfg.images_dir / "img-old-orphan.png").exists()
        assert (cfg.images_dir / "img-old-chat.png").exists()
        assert (cfg.images_dir / "img-old-dial.png").exists()
        assert (cfg.images_dir / "img-recent-orphan.png").exists()
        assert not (cfg.images_dir / "stray-old.png").exists()
        assert (cfg.images_dir / "stray-new.png").exists()

        # 报告文件按修改时间清理
        assert not old_report.exists()
        assert recent_report.exists()

        # 重复执行幂等：无更多可删数据
        second = await service.auto_cleanup()
        deleted2 = second["deleted"]
        for key in (
            "monitor_samples",
            "monitor_rollups",
            "monitor_events",
            "audit_logs",
            "incident_events",
            "target_changes",
            "dials",
            "stress_tasks",
            "images",
            "orphan_image_files",
            "report_files",
            "backup_files",
        ):
            assert deleted2.get(key, 0) == 0, f"{key} 第二次清理不应再删除数据：{deleted2}"
    finally:
        await db.close()


@pytest.mark.asyncio
async def test_cleanup_default_scopes_include_monitor(tmp_path: Path):
    cfg, db, service = await _make_service(tmp_path)
    try:
        await _insert_monitor_data(db)
        # 关闭超过 30 天的事件按传入天数清理
        await db.execute(
            "INSERT INTO monitor_events (id, target_id, kind, status, title, started_at, ended_at, created_at) "
            "VALUES (?,?,?,?,?,?,?,?)",
            ("evt-old-enough", "t1", "offline", "closed", "40天前", _ago(41), _ago(40), _ago(41)),
        )
        result = await service.cleanup(days=30)
        assert "monitor_samples" in result["deleted"]
        assert "monitor_rollups" in result["deleted"]
        assert result["deleted"]["monitor_samples"] == 1
        assert result["deleted"]["monitor_rollups"] == 1
        event_ids = {row["id"] for row in await db.fetchall("SELECT id FROM monitor_events")}
        assert "evt-old-enough" not in event_ids
        assert "evt-old-open" in event_ids
    finally:
        await db.close()


def test_backup_prune_keeps_latest_and_protects_main_db(tmp_path: Path):
    cfg = AppConfig(
        data_dir=tmp_path / "data",
        frontend_dist=tmp_path / "dist",
        open_browser=False,
        local_token="test-token",
    )
    cfg.ensure_data_dir()
    cfg.db_path.write_bytes(b"main-db")
    unrelated = cfg.backups_dir / "other.db"
    unrelated.write_bytes(b"keep")

    base_ts = now_local().timestamp() - 10 * 86400
    rules = {
        "manual-": (12, 10, ".db"),
        "daily-": (9, 7, ".db"),
        "startup-": (8, 7, ".db"),
        "pre-clean-": (7, 5, ".db"),
        "pre-restore-": (6, 5, ".db"),
        "pre-migrate-": (6, 5, ".db"),
        "export-": (12, 10, ".zip"),
    }
    newest: dict[str, Path] = {}
    for prefix, (count, _keep, suffix) in rules.items():
        for i in range(count):
            path = cfg.backups_dir / f"{prefix}20200101-0000{i:02d}{suffix}"
            path.write_bytes(b"backup")
            ts = base_ts + i * 60
            os.utime(path, (ts, ts))
            newest[prefix] = path

    removed = prune_retained_backups(cfg.backups_dir)
    assert removed
    assert cfg.db_path.exists(), "主库 app.db 不能被备份裁剪删除"
    assert unrelated.exists(), "非保留规则的文件不能被删除"
    for prefix, (_count, keep, suffix) in rules.items():
        remaining = sorted(cfg.backups_dir.glob(f"{prefix}*{suffix}"))
        assert len(remaining) == keep, f"{prefix} 应保留 {keep} 份，实际 {len(remaining)}"
        assert newest[prefix].exists(), f"{prefix} 最新备份不能删除"
