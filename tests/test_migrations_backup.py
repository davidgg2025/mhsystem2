from __future__ import annotations

import os
import sqlite3
from pathlib import Path

import pytest

from app.core.config import AppConfig
from app.core.errors import AppError
from app.db import migrations
from app.db.migrations import current_schema_version, run_migrations
from app.services.backup import (
    backup_database,
    list_backups,
    manual_backup,
    prune_backups,
    startup_backup,
)


def _tables(db_path: Path) -> set[str]:
    conn = sqlite3.connect(str(db_path))
    try:
        rows = conn.execute("SELECT name FROM sqlite_master WHERE type='table'").fetchall()
        return {r[0] for r in rows}
    finally:
        conn.close()


def test_run_migrations_fresh(tmp_path: Path):
    db_path = tmp_path / "app.db"
    backups = tmp_path / "backups"
    latest = migrations.MIGRATIONS[-1][0]
    version = run_migrations(db_path, backups)
    assert version == latest
    assert current_schema_version(db_path) == latest
    assert {
        "targets",
        "dial_records",
        "settings",
        "images",
        "schema_version",
        "stress_tasks",
        "monitor_samples",
        "monitor_events",
        "dial_plans",
        "dial_strategies",
        "plan_runs",
        "chat_sessions",
    } <= _tables(db_path)
    # 全新库不产生迁移前备份
    assert list(backups.glob("*.db")) == []
    # 幂等
    assert run_migrations(db_path, backups) == latest
    assert current_schema_version(db_path) == latest


def test_current_schema_version_missing_db(tmp_path: Path):
    assert current_schema_version(tmp_path / "nope.db") == 0


def test_migration_failure_rolls_back(tmp_path: Path, monkeypatch):
    db_path = tmp_path / "app.db"
    backups = tmp_path / "backups"
    run_migrations(db_path, backups)
    current = current_schema_version(db_path)
    # 写入一条数据，回滚后应仍在
    conn = sqlite3.connect(str(db_path))
    conn.execute(
        "INSERT INTO settings(key, value_json, updated_at) VALUES ('k', '1', '2026-01-05T10:00:00')"
    )
    conn.commit()
    conn.close()

    monkeypatch.setattr(
        migrations,
        "MIGRATIONS",
        [
            (1, migrations.MIGRATION_1),
            (2, migrations.MIGRATION_2),
            (current + 1, "CREATE TABLE broken ( ;"),
        ],
    )
    with pytest.raises(AppError) as exc:
        run_migrations(db_path, backups)
    assert exc.value.code == "MIGRATION_FAILED"
    assert "已自动回滚" in exc.value.message
    assert current_schema_version(db_path) == current
    assert "targets" in _tables(db_path)
    assert "broken" not in _tables(db_path)
    backup_files = list(backups.glob(f"pre-migrate-v{current}-*.db"))
    assert len(backup_files) == 1
    # 备份中的业务数据仍在
    conn = sqlite3.connect(str(backup_files[0]))
    try:
        row = conn.execute("SELECT value_json FROM settings WHERE key='k'").fetchone()
        assert row is not None and row[0] == "1"
    finally:
        conn.close()


async def test_backup_database_and_manual(tmp_path: Path):
    db_path = tmp_path / "app.db"
    run_migrations(db_path, tmp_path / "backups")
    conn = sqlite3.connect(str(db_path))
    conn.execute("INSERT INTO settings(key, value_json, updated_at) VALUES ('a', '\"x\"', '2026-01-05T10:00:00')")
    conn.commit()
    conn.close()

    dest = tmp_path / "copy.db"
    await backup_database(db_path, dest)
    conn = sqlite3.connect(str(dest))
    try:
        assert conn.execute("SELECT value_json FROM settings WHERE key='a'").fetchone()[0] == '"x"'
    finally:
        conn.close()

    cfg = AppConfig(data_dir=tmp_path / "data")
    cfg.ensure_data_dir()
    # 使用该 data dir 下的 db
    conn = sqlite3.connect(str(cfg.db_path))
    conn.execute("CREATE TABLE t(x)")
    conn.execute("INSERT INTO t VALUES (1)")
    conn.commit()
    conn.close()
    info = await manual_backup(cfg, "manual")
    assert info["name"].startswith("manual-") and info["name"].endswith(".db")
    assert info["size_bytes"] > 0
    items = list_backups(cfg)
    assert any(i["name"] == info["name"] for i in items)


async def test_startup_backup_and_prune(tmp_path: Path):
    db_path = tmp_path / "app.db"
    run_migrations(db_path, tmp_path / "backups")
    cfg = AppConfig(data_dir=tmp_path)
    first = await startup_backup(cfg)
    assert first["startup"] and first["startup"].startswith("startup-")
    assert first["daily"] and first["daily"].startswith("daily-")
    assert len(first["created"]) == 2
    second = await startup_backup(cfg)
    # 同一天第二次启动不再生成 daily
    assert second["startup"] and second["daily"] is None
    assert len(second["created"]) == 1

    # 空库/不存在库直接返回空结果
    cfg2 = AppConfig(data_dir=tmp_path / "empty")
    cfg2.ensure_data_dir()
    res = await startup_backup(cfg2)
    assert res["created"] == []


def test_migration_v3_converts_legacy_plans(tmp_path: Path, monkeypatch):
    import json as _json

    db_path = tmp_path / "app.db"
    backups = tmp_path / "backups"
    legacy = [(1, migrations.MIGRATION_1), (2, migrations.MIGRATION_2)]
    monkeypatch.setattr(migrations, "MIGRATIONS", legacy)
    assert run_migrations(db_path, backups) == 2
    conn = sqlite3.connect(str(db_path))
    conn.execute(
        "INSERT INTO dial_plans (id, target_id, target_name, name, mode, interval_sec, concurrency, params_json, enabled, created_at, updated_at) "
        "VALUES ('p1','t1','目标A','旧间隔','interval',60,2,'{\"input_tokens\":256}',1,'2026-01-01T00:00:00','2026-01-01T00:00:00')"
    )
    conn.execute(
        "INSERT INTO dial_plans (id, target_id, target_name, name, mode, daily_times_json, concurrency, params_json, enabled, next_run_at, created_at, updated_at) "
        "VALUES ('p2','t2','目标B','旧每日','daily','[\"09:00\"]',1,'{}',1,'2026-01-02T09:00:00','2026-01-01T00:00:00','2026-01-01T00:00:00')"
    )
    conn.execute(
        "INSERT INTO dial_plans (id, target_id, target_name, name, mode, concurrency, params_json, enabled, one_shot_at, created_at, updated_at) "
        "VALUES ('p3','t3','目标C','旧一次性','once',1,'{}',1,'2099-01-01T10:00:00','2026-01-01T00:00:00','2026-01-01T00:00:00')"
    )
    conn.commit()
    conn.close()

    monkeypatch.setattr(
        migrations,
        "MIGRATIONS",
        [(1, migrations.MIGRATION_1), (2, migrations.MIGRATION_2), (3, migrations.MIGRATION_3)],
    )
    assert run_migrations(db_path, backups) == 3
    conn = sqlite3.connect(str(db_path))
    conn.row_factory = sqlite3.Row
    try:
        rows = {r["id"]: dict(r) for r in conn.execute("SELECT * FROM dial_plans").fetchall()}
        assert rows["p1"]["strategy_id"] == "stg-p1" and rows["p1"]["enabled"] == 1
        assert _json.loads(rows["p1"]["target_ids_json"]) == ["t1"]
        assert rows["p2"]["mode"] == "interval" and rows["p2"]["interval_sec"] == 86400
        assert rows["p2"]["enabled"] == 0 and _json.loads(rows["p2"]["target_ids_json"]) == ["t2"]
        assert rows["p3"]["mode"] == "interval" and rows["p3"]["one_shot_at"] is None and rows["p3"]["enabled"] == 0
        strategies = {r["id"]: dict(r) for r in conn.execute("SELECT * FROM dial_strategies").fetchall()}
        assert set(strategies) == {"stg-p1", "stg-p2", "stg-p3"}
        assert _json.loads(strategies["stg-p1"]["params_json"]) == {"input_tokens": 256, "concurrency": 2}
        index_names = {
            r["name"]
            for r in conn.execute("SELECT name FROM sqlite_master WHERE type='index'").fetchall()
        }
        assert "idx_plan_target_enabled" not in index_names
    finally:
        conn.close()


def test_full_upgrade_v1_legacy_db_to_v4_preserves_all_data(tmp_path: Path):
    """真实旧库升级演练：无 schema_version 表的 v1 库，一路升到 v4，核心业务数据不得丢失。

    这是最坏情况的真实场景——schema_version 表是迁移机制引入后才有的，
    早期 v1 库里根本没有这张表，current_schema_version() 会返回 0。
    """
    db_path = tmp_path / "app.db"
    backups = tmp_path / "backups"

    # 用真实的 v1 SQL 建库，但刻意不建 schema_version 表
    conn = sqlite3.connect(str(db_path))
    conn.executescript(migrations.MIGRATION_1)
    conn.execute(
        "INSERT INTO targets(id,name,base_url,api_key,model,created_at,updated_at) "
        "VALUES ('t-legacy','旧目标','http://127.0.0.1:9000/v1','sk-secret-do-not-lose','m-legacy','2026-01-01T00:00:00','2026-01-01T00:00:00')"
    )
    conn.execute(
        "INSERT INTO dial_records(id,target_id,target_name,status,success_count,total_count,created_at) "
        "VALUES ('d-legacy','t-legacy','旧目标','success',9,10,'2026-01-02T00:00:00')"
    )
    conn.execute(
        "INSERT INTO settings(key,value_json,updated_at) VALUES ('notify_channels','[{\"name\":\"n1\"}]','2026-01-03T00:00:00')"
    )
    conn.execute(
        "INSERT INTO images(id,filename,stored_name,mime,size_bytes,sha256,created_at) "
        "VALUES ('i-legacy','a.png','stored-a.png','image/png',123,'abcsha','2026-01-04T00:00:00')"
    )
    conn.commit()
    conn.close()

    assert current_schema_version(db_path) == 0

    latest = migrations.MIGRATIONS[-1][0]
    version = run_migrations(db_path, backups)
    assert version == latest
    assert current_schema_version(db_path) == latest

    conn = sqlite3.connect(str(db_path))
    conn.row_factory = sqlite3.Row
    try:
        # 逐字段比对：密钥、业务数据、配置都不能丢
        target = conn.execute("SELECT * FROM targets WHERE id='t-legacy'").fetchone()
        assert target is not None
        assert target["api_key"] == "sk-secret-do-not-lose"
        assert target["base_url"] == "http://127.0.0.1:9000/v1"
        assert target["model"] == "m-legacy"

        dial = conn.execute("SELECT * FROM dial_records WHERE id='d-legacy'").fetchone()
        assert dial is not None
        assert dial["success_count"] == 9 and dial["total_count"] == 10

        setting = conn.execute("SELECT value_json FROM settings WHERE key='notify_channels'").fetchone()
        assert setting is not None and '"name":"n1"' in setting["value_json"]

        image = conn.execute("SELECT * FROM images WHERE id='i-legacy'").fetchone()
        assert image is not None and image["sha256"] == "abcsha"

        # v4 新增表与新增列都在
        tables = _tables(db_path)
        assert {
            "incidents", "incident_events", "audit_logs", "target_changes",
            "usage_events", "dial_strategies", "stress_tasks", "monitor_samples",
        } <= tables
        plan_cols = {r[1] for r in conn.execute("PRAGMA table_info(dial_plans)").fetchall()}
        assert {"maintenance_window_json", "retry_max", "priority"} <= plan_cols
        event_cols = {r[1] for r in conn.execute("PRAGMA table_info(monitor_events)").fetchall()}
        assert "incident_id" in event_cols
    finally:
        conn.close()

    # 迁移前备份存在，且备份里就是原始数据
    bks = list(backups.glob("pre-migrate-v0-*.db"))
    assert len(bks) == 1
    bk = sqlite3.connect(str(bks[0]))
    try:
        assert bk.execute("SELECT api_key FROM targets WHERE id='t-legacy'").fetchone()[0] == "sk-secret-do-not-lose"
    finally:
        bk.close()

    # 幂等：再跑一次版本不变、数据仍在
    assert run_migrations(db_path, backups) == latest
    conn = sqlite3.connect(str(db_path))
    try:
        assert conn.execute("SELECT COUNT(*) FROM targets").fetchone()[0] == 1
    finally:
        conn.close()


def test_prune_backups_keeps_latest(tmp_path: Path):
    d = tmp_path / "b"
    d.mkdir()
    files = []
    for i in range(10):
        p = d / f"startup-{i:02d}.db"
        p.write_bytes(b"x")
        os.utime(p, (1_700_000_000 + i, 1_700_000_000 + i))
        files.append(p)
    removed = prune_backups(d, "startup-", keep=7)
    remaining = sorted(p.name for p in d.glob("startup-*.db"))
    assert len(remaining) == 7
    assert "startup-00.db" in removed and "startup-02.db" in removed
    assert "startup-03.db" in remaining and "startup-09.db" in remaining
    # 不匹配前缀的不动
    other = d / "other.db"
    other.write_bytes(b"x")
    prune_backups(d, "startup-", keep=1)
    assert other.exists()
