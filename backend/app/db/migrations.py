from __future__ import annotations

import shutil
import sqlite3
from datetime import datetime
from pathlib import Path

from ..core.errors import AppError

MIGRATION_1 = """
CREATE TABLE IF NOT EXISTS targets (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    base_url TEXT NOT NULL,
    api_key TEXT NOT NULL DEFAULT '',
    model TEXT NOT NULL,
    gpu_count INTEGER NOT NULL DEFAULT 1,
    gpu_count_confirmed INTEGER NOT NULL DEFAULT 0,
    gpu_model TEXT NOT NULL DEFAULT '',
    vram_per_gpu_gb REAL,
    tensor_parallel INTEGER NOT NULL DEFAULT 1,
    quantization TEXT NOT NULL DEFAULT '',
    max_model_len INTEGER,
    max_model_len_source TEXT NOT NULL DEFAULT '',
    timeout_sec REAL NOT NULL DEFAULT 60,
    metrics_url TEXT NOT NULL DEFAULT '',
    metrics_enabled INTEGER NOT NULL DEFAULT 1,
    extra_headers_json TEXT NOT NULL DEFAULT '{}',
    tls_verify INTEGER NOT NULL DEFAULT 1,
    ca_cert_path TEXT NOT NULL DEFAULT '',
    vision_supported INTEGER,
    slo_json TEXT NOT NULL DEFAULT '{}',
    capabilities_json TEXT NOT NULL DEFAULT '{}',
    notes TEXT NOT NULL DEFAULT '',
    last_probe_at TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS dial_records (
    id TEXT PRIMARY KEY,
    target_id TEXT,
    target_name TEXT NOT NULL DEFAULT '',
    model_name TEXT NOT NULL DEFAULT '',
    gpu_count INTEGER NOT NULL DEFAULT 1,
    gpu_count_confirmed INTEGER NOT NULL DEFAULT 1,
    concurrency INTEGER NOT NULL DEFAULT 1,
    stream INTEGER NOT NULL DEFAULT 1,
    cache_scenario TEXT NOT NULL DEFAULT 'cold',
    target_hit_rate REAL,
    theoretical_hit_rate REAL,
    actual_hit_rate REAL,
    actual_hit_rate_source TEXT,
    theoretical_hit_rate_estimated INTEGER NOT NULL DEFAULT 0,
    prometheus_hit_rate REAL,
    deviation_pp REAL,
    status TEXT NOT NULL DEFAULT 'success',
    success_count INTEGER NOT NULL DEFAULT 0,
    total_count INTEGER NOT NULL DEFAULT 0,
    success_rate REAL,
    qps REAL,
    duration_ms REAL,
    ttft_p50_ms REAL, ttft_p95_ms REAL, ttft_p99_ms REAL,
    tpot_p50_ms REAL, tpot_p95_ms REAL, tpot_p99_ms REAL,
    e2e_p50_ms REAL, e2e_p95_ms REAL, e2e_p99_ms REAL,
    prompt_tokens_total INTEGER NOT NULL DEFAULT 0,
    completion_tokens_total INTEGER NOT NULL DEFAULT 0,
    cached_tokens_total INTEGER NOT NULL DEFAULT 0,
    cached_tokens_samples INTEGER NOT NULL DEFAULT 0,
    generation_tps REAL,
    per_gpu_gen_tps REAL,
    per_gpu_prompt_tps REAL,
    per_gpu_rps REAL,
    time_slot TEXT NOT NULL DEFAULT '',
    trigger_source TEXT NOT NULL DEFAULT 'manual',
    image_count INTEGER NOT NULL DEFAULT 0,
    image_bytes INTEGER NOT NULL DEFAULT 0,
    image_ids_json TEXT NOT NULL DEFAULT '[]',
    input_tokens_target INTEGER,
    max_tokens INTEGER,
    temperature REAL,
    ignore_eos INTEGER NOT NULL DEFAULT 1,
    warmup_count INTEGER NOT NULL DEFAULT 0,
    block_size INTEGER NOT NULL DEFAULT 16,
    token_source TEXT,
    error_summary_json TEXT NOT NULL DEFAULT '{}',
    server_metrics_before_json TEXT NOT NULL DEFAULT '{}',
    server_metrics_after_json TEXT NOT NULL DEFAULT '{}',
    requests_json TEXT NOT NULL DEFAULT '[]',
    diagnostics_json TEXT NOT NULL DEFAULT '[]',
    created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_dial_target_created ON dial_records(target_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_dial_created ON dial_records(created_at DESC);

CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value_json TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS images (
    id TEXT PRIMARY KEY,
    filename TEXT NOT NULL,
    stored_name TEXT NOT NULL,
    mime TEXT NOT NULL,
    size_bytes INTEGER NOT NULL,
    sha256 TEXT NOT NULL,
    width INTEGER,
    height INTEGER,
    created_at TEXT NOT NULL
);
"""

MIGRATION_2 = """
CREATE TABLE IF NOT EXISTS stress_tasks (
    id TEXT PRIMARY KEY,
    kind TEXT NOT NULL DEFAULT 'single',
    parent_id TEXT,
    queue_index INTEGER NOT NULL DEFAULT 0,
    name TEXT NOT NULL DEFAULT '',
    target_id TEXT,
    target_name TEXT NOT NULL DEFAULT '',
    model_name TEXT NOT NULL DEFAULT '',
    gpu_count INTEGER NOT NULL DEFAULT 1,
    gpu_count_confirmed INTEGER NOT NULL DEFAULT 1,
    status TEXT NOT NULL DEFAULT 'queued',
    config_json TEXT NOT NULL DEFAULT '{}',
    summary_json TEXT NOT NULL DEFAULT '{}',
    timeseries_json TEXT NOT NULL DEFAULT '[]',
    server_metrics_json TEXT NOT NULL DEFAULT '{}',
    diagnostics_json TEXT NOT NULL DEFAULT '[]',
    recommendation_json TEXT NOT NULL DEFAULT '{}',
    children_json TEXT NOT NULL DEFAULT '[]',
    sample_count INTEGER NOT NULL DEFAULT 0,
    sample_sufficient INTEGER NOT NULL DEFAULT 0,
    degraded INTEGER NOT NULL DEFAULT 0,
    circuit_breaker_json TEXT NOT NULL DEFAULT '{}',
    error_message TEXT NOT NULL DEFAULT '',
    concurrency INTEGER NOT NULL DEFAULT 1,
    input_tokens INTEGER,
    max_tokens INTEGER,
    hit_rate REAL,
    duration_sec REAL,
    started_at TEXT,
    finished_at TEXT,
    created_at TEXT NOT NULL,
    time_slot TEXT NOT NULL DEFAULT '',
    report_html_path TEXT NOT NULL DEFAULT '',
    report_csv_path TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_stress_created ON stress_tasks(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_stress_parent ON stress_tasks(parent_id);

CREATE TABLE IF NOT EXISTS monitor_samples (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    target_id TEXT NOT NULL,
    ts TEXT NOT NULL,
    time_slot TEXT NOT NULL DEFAULT '',
    health_ok INTEGER,
    health_latency_ms REAL,
    inference_ok INTEGER,
    inference_latency_ms REAL,
    metrics_json TEXT NOT NULL DEFAULT '{}',
    derived_json TEXT NOT NULL DEFAULT '{}',
    score REAL,
    status TEXT NOT NULL DEFAULT '',
    score_detail_json TEXT NOT NULL DEFAULT '{}',
    during_stress INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_monitor_target_ts ON monitor_samples(target_id, ts DESC);

CREATE TABLE IF NOT EXISTS monitor_rollups (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    target_id TEXT NOT NULL,
    bucket TEXT NOT NULL,
    sample_count INTEGER NOT NULL DEFAULT 0,
    avg_score REAL,
    min_score REAL,
    max_score REAL,
    health_ok_ratio REAL,
    metrics_json TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL,
    UNIQUE(target_id, bucket)
);

CREATE TABLE IF NOT EXISTS monitor_events (
    id TEXT PRIMARY KEY,
    target_id TEXT NOT NULL,
    target_name TEXT NOT NULL DEFAULT '',
    kind TEXT NOT NULL,
    severity TEXT NOT NULL DEFAULT 'warning',
    status TEXT NOT NULL DEFAULT 'open',
    title TEXT NOT NULL,
    detail_json TEXT NOT NULL DEFAULT '{}',
    started_at TEXT NOT NULL,
    ended_at TEXT,
    duration_sec INTEGER,
    during_stress INTEGER NOT NULL DEFAULT 0,
    time_slot TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_monitor_events_target ON monitor_events(target_id, started_at DESC);

CREATE TABLE IF NOT EXISTS dial_plans (
    id TEXT PRIMARY KEY,
    target_id TEXT NOT NULL,
    target_name TEXT NOT NULL DEFAULT '',
    name TEXT NOT NULL DEFAULT '',
    mode TEXT NOT NULL DEFAULT 'interval',
    interval_sec INTEGER,
    daily_times_json TEXT NOT NULL DEFAULT '[]',
    concurrency INTEGER NOT NULL DEFAULT 1,
    params_json TEXT NOT NULL DEFAULT '{}',
    enabled INTEGER NOT NULL DEFAULT 1,
    one_shot_at TEXT,
    last_run_at TEXT,
    next_run_at TEXT,
    last_status TEXT NOT NULL DEFAULT '',
    last_error TEXT NOT NULL DEFAULT '',
    run_count INTEGER NOT NULL DEFAULT 0,
    missed_count INTEGER NOT NULL DEFAULT 0,
    skipped_count INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_plan_target_enabled ON dial_plans(target_id) WHERE enabled=1;

CREATE TABLE IF NOT EXISTS plan_runs (
    id TEXT PRIMARY KEY,
    plan_id TEXT NOT NULL,
    target_id TEXT NOT NULL,
    scheduled_at TEXT,
    started_at TEXT,
    finished_at TEXT,
    status TEXT NOT NULL,
    reason TEXT NOT NULL DEFAULT '',
    concurrency INTEGER NOT NULL DEFAULT 1,
    dial_record_id TEXT,
    time_slot TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_plan_runs_plan ON plan_runs(plan_id, created_at DESC);

CREATE TABLE IF NOT EXISTS chat_sessions (
    id TEXT PRIMARY KEY,
    target_id TEXT NOT NULL,
    target_name TEXT NOT NULL DEFAULT '',
    model_name TEXT NOT NULL DEFAULT '',
    title TEXT NOT NULL DEFAULT '',
    messages_json TEXT NOT NULL DEFAULT '[]',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_chat_updated ON chat_sessions(updated_at DESC);
"""

MIGRATION_3 = """
CREATE TABLE IF NOT EXISTS dial_strategies (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL DEFAULT '',
    description TEXT NOT NULL DEFAULT '',
    params_json TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

ALTER TABLE dial_plans ADD COLUMN strategy_id TEXT NOT NULL DEFAULT '';
ALTER TABLE dial_plans ADD COLUMN target_ids_json TEXT NOT NULL DEFAULT '[]';
ALTER TABLE dial_plans ADD COLUMN active_slots_json TEXT NOT NULL DEFAULT '[]';
ALTER TABLE plan_runs ADD COLUMN target_name TEXT NOT NULL DEFAULT '';

UPDATE dial_plans SET target_ids_json = json_array(target_id)
WHERE (target_ids_json = '[]' OR target_ids_json = '') AND target_id IS NOT NULL AND target_id != '';

INSERT INTO dial_strategies (id, name, description, params_json, created_at, updated_at)
SELECT 'stg-' || id,
       '旧计划策略 · ' || CASE WHEN name != '' THEN name ELSE substr(id, 1, 8) END,
       '由旧版拨测计划参数自动转换',
       json_set(CASE WHEN json_valid(params_json) THEN params_json ELSE '{}' END, '$.concurrency', COALESCE(concurrency, 1)),
       created_at,
       updated_at
FROM dial_plans
WHERE strategy_id = '';

UPDATE dial_plans SET strategy_id = 'stg-' || id WHERE strategy_id = '';

UPDATE dial_plans
SET mode = 'interval',
    interval_sec = COALESCE(interval_sec, 86400),
    enabled = 0,
    next_run_at = NULL,
    one_shot_at = NULL,
    daily_times_json = '[]'
WHERE mode != 'interval' OR daily_times_json != '[]' OR one_shot_at IS NOT NULL;

DROP INDEX IF EXISTS idx_plan_target_enabled;
CREATE INDEX IF NOT EXISTS idx_plans_strategy ON dial_plans(strategy_id);
CREATE INDEX IF NOT EXISTS idx_plan_runs_target ON plan_runs(target_id, created_at DESC);
"""

MIGRATION_4 = """
CREATE TABLE IF NOT EXISTS incidents (
    id TEXT PRIMARY KEY,
    target_id TEXT NOT NULL DEFAULT '',
    target_name TEXT NOT NULL DEFAULT '',
    kind TEXT NOT NULL DEFAULT '',
    severity TEXT NOT NULL DEFAULT 'warning',
    status TEXT NOT NULL DEFAULT 'open',
    title TEXT NOT NULL DEFAULT '',
    summary TEXT NOT NULL DEFAULT '',
    evidence_json TEXT NOT NULL DEFAULT '{}',
    recommendations_json TEXT NOT NULL DEFAULT '[]',
    rule_version TEXT NOT NULL DEFAULT '',
    owner TEXT NOT NULL DEFAULT '',
    note TEXT NOT NULL DEFAULT '',
    close_reason TEXT NOT NULL DEFAULT '',
    first_seen_at TEXT NOT NULL,
    last_seen_at TEXT NOT NULL,
    acknowledged_at TEXT,
    resolved_at TEXT,
    closed_by TEXT NOT NULL DEFAULT '',
    occurrence_count INTEGER NOT NULL DEFAULT 1,
    silenced_until TEXT,
    source_event_id TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_incidents_status ON incidents(status, last_seen_at DESC);
CREATE INDEX IF NOT EXISTS idx_incidents_target ON incidents(target_id, last_seen_at DESC);
CREATE INDEX IF NOT EXISTS idx_incidents_source ON incidents(source_event_id);

CREATE TABLE IF NOT EXISTS incident_events (
    id TEXT PRIMARY KEY,
    incident_id TEXT NOT NULL,
    action TEXT NOT NULL DEFAULT '',
    actor TEXT NOT NULL DEFAULT 'local',
    from_status TEXT NOT NULL DEFAULT '',
    to_status TEXT NOT NULL DEFAULT '',
    note TEXT NOT NULL DEFAULT '',
    detail_json TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_incident_events ON incident_events(incident_id, created_at DESC);

CREATE TABLE IF NOT EXISTS audit_logs (
    id TEXT PRIMARY KEY,
    actor TEXT NOT NULL DEFAULT 'local',
    action TEXT NOT NULL DEFAULT '',
    object_type TEXT NOT NULL DEFAULT '',
    object_id TEXT NOT NULL DEFAULT '',
    before_json TEXT NOT NULL DEFAULT '{}',
    after_json TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_logs(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_object ON audit_logs(object_type, object_id, created_at DESC);

CREATE TABLE IF NOT EXISTS target_changes (
    id TEXT PRIMARY KEY,
    target_id TEXT NOT NULL DEFAULT '',
    target_name TEXT NOT NULL DEFAULT '',
    change_type TEXT NOT NULL DEFAULT 'update',
    field TEXT NOT NULL DEFAULT '',
    old_json TEXT NOT NULL DEFAULT '{}',
    new_json TEXT NOT NULL DEFAULT '{}',
    source TEXT NOT NULL DEFAULT 'local',
    created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_target_changes ON target_changes(target_id, created_at DESC);

CREATE TABLE IF NOT EXISTS usage_events (
    id TEXT PRIMARY KEY,
    event_type TEXT NOT NULL DEFAULT '',
    page TEXT NOT NULL DEFAULT '',
    task TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT '',
    error_code TEXT NOT NULL DEFAULT '',
    detail_json TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_usage_created ON usage_events(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_usage_type ON usage_events(event_type, created_at DESC);

ALTER TABLE monitor_events ADD COLUMN incident_id TEXT NOT NULL DEFAULT '';
ALTER TABLE monitor_events ADD COLUMN last_seen_at TEXT;
ALTER TABLE monitor_events ADD COLUMN occurrence_count INTEGER NOT NULL DEFAULT 1;

ALTER TABLE dial_plans ADD COLUMN weekly_days_json TEXT NOT NULL DEFAULT '[]';
ALTER TABLE dial_plans ADD COLUMN maintenance_window_json TEXT NOT NULL DEFAULT '{}';
ALTER TABLE dial_plans ADD COLUMN retry_max INTEGER NOT NULL DEFAULT 0;
ALTER TABLE dial_plans ADD COLUMN retry_interval_sec INTEGER NOT NULL DEFAULT 60;
ALTER TABLE dial_plans ADD COLUMN priority INTEGER NOT NULL DEFAULT 0;
ALTER TABLE dial_plans ADD COLUMN cancel_reason TEXT NOT NULL DEFAULT '';
ALTER TABLE dial_plans ADD COLUMN last_cancelled_at TEXT;

ALTER TABLE plan_runs ADD COLUMN attempt INTEGER NOT NULL DEFAULT 1;
ALTER TABLE plan_runs ADD COLUMN cancelled_by TEXT NOT NULL DEFAULT '';
ALTER TABLE plan_runs ADD COLUMN cancel_reason TEXT NOT NULL DEFAULT '';
ALTER TABLE plan_runs ADD COLUMN operator TEXT NOT NULL DEFAULT 'local';

CREATE INDEX IF NOT EXISTS idx_monitor_events_incident ON monitor_events(incident_id);
CREATE INDEX IF NOT EXISTS idx_plans_priority ON dial_plans(priority DESC, next_run_at);
"""

MIGRATIONS: list[tuple[int, str]] = [(1, MIGRATION_1), (2, MIGRATION_2), (3, MIGRATION_3), (4, MIGRATION_4)]


def current_schema_version(db_path: Path) -> int:
    if not db_path.exists():
        return 0
    conn = sqlite3.connect(str(db_path))
    try:
        cur = conn.execute("SELECT name FROM sqlite_master WHERE type='table' AND name='schema_version'")
        if cur.fetchone() is None:
            return 0
        row = conn.execute("SELECT COALESCE(MAX(version), 0) FROM schema_version").fetchone()
        return int(row[0] or 0)
    finally:
        conn.close()


def _backup_sync(src: Path, dest: Path) -> None:
    dest.parent.mkdir(parents=True, exist_ok=True)
    source = sqlite3.connect(str(src))
    try:
        target = sqlite3.connect(str(dest))
        try:
            source.backup(target)
        finally:
            target.close()
    finally:
        source.close()


def _restore_sync(backup: Path, target: Path) -> None:
    for suffix in ("-wal", "-shm"):
        p = Path(str(target) + suffix)
        p.unlink(missing_ok=True)
    shutil.copy2(backup, target)


def run_migrations(db_path: Path, backups_dir: Path) -> int:
    """顺序执行结构迁移；迁移前备份、失败自动回滚。返回迁移后的版本号。"""
    db_path.parent.mkdir(parents=True, exist_ok=True)
    backups_dir.mkdir(parents=True, exist_ok=True)
    latest = MIGRATIONS[-1][0]

    conn = sqlite3.connect(str(db_path))
    try:
        existing_tables = {
            r[0]
            for r in conn.execute(
                "SELECT name FROM sqlite_master WHERE type='table' AND name != 'schema_version'"
            ).fetchall()
        }
        conn.execute(
            "CREATE TABLE IF NOT EXISTS schema_version ("
            "version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL)"
        )
        conn.commit()
        current = int(conn.execute("SELECT COALESCE(MAX(version),0) FROM schema_version").fetchone()[0])
        if current >= latest:
            return current

        backup_path: Path | None = None
        if current > 0 or existing_tables:
            stamp = datetime.now().strftime("%Y%m%d-%H%M%S")
            backup_path = backups_dir / f"pre-migrate-v{current}-{stamp}.db"
            # 先关闭当前连接再备份，避免锁冲突
            conn.close()
            _backup_sync(db_path, backup_path)
            conn = sqlite3.connect(str(db_path))
            conn.execute(
                "CREATE TABLE IF NOT EXISTS schema_version ("
                "version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL)"
            )
            conn.commit()

        for version, sql in MIGRATIONS:
            if version <= current:
                continue
            try:
                conn.executescript("BEGIN;\n" + sql + "\nCOMMIT;")
                conn.execute(
                    "INSERT INTO schema_version(version, applied_at) VALUES (?, ?)",
                    (version, datetime.now().replace(microsecond=0).isoformat()),
                )
                conn.commit()
            except Exception as exc:
                try:
                    conn.rollback()
                except Exception:
                    pass
                conn.close()
                if backup_path is not None and backup_path.exists():
                    _restore_sync(backup_path, db_path)
                else:
                    db_path.unlink(missing_ok=True)
                raise AppError(
                    "MIGRATION_FAILED",
                    f"数据库结构迁移到版本 {version} 失败，已自动回滚到迁移前状态。原因：{exc}",
                    status_code=500,
                ) from exc
        return int(conn.execute("SELECT COALESCE(MAX(version),0) FROM schema_version").fetchone()[0])
    finally:
        try:
            conn.close()
        except Exception:
            pass
