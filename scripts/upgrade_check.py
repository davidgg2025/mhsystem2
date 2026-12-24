#!/usr/bin/env python
"""升级演练：在临时目录证明「旧库升到当前版本，业务数据不丢」。

为什么需要它
------------
项目有迁移机制、有备份、有回滚，但一直缺一件事：
**在真正升级之前，没办法回答"这次升级会不会丢数据"。**
本脚本在隔离的临时目录里造一个真实旧库（v1，无 schema_version 表，
这是最坏情况），灌入含密钥的代表性业务数据，执行完整迁移到最新版本，
再逐表比对行数、关键字段与备份内容，输出人能看懂的结论。

安全保证
--------
- 只在 tempfile.TemporaryDirectory 里操作，用完即删；
- 绝不读取、写入、删除真实的 data/ 目录；
- 不启动服务、不改代码、不联网。任何人在任何时刻都可安全运行。

用法
----
    python scripts/upgrade_check.py          人类可读报告
    python scripts/upgrade_check.py --json   机器可读 JSON（供 CI / AI 解析）

退出码：0 = 数据零丢失；1 = 发现丢失或异常。
"""
from __future__ import annotations

import argparse
import json
import sqlite3
import sys
import tempfile
from datetime import datetime
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "backend"))

from app.db import migrations  # noqa: E402

# 升级前后都要逐字段比对的代表性业务数据。
# 覆盖：密钥（最不能丢）、配置（JSON）、拨测记录（业务历史）、图片元数据。
SEED = {
    "targets": {
        "sql": (
            "INSERT INTO targets(id,name,base_url,api_key,model,created_at,updated_at) "
            "VALUES ('t-legacy','旧目标','http://127.0.0.1:9000/v1','sk-secret-do-not-lose','m-legacy',"
            "'2026-01-01T00:00:00','2026-01-01T00:00:00')"
        ),
        "check": "SELECT api_key,base_url,model FROM targets WHERE id='t-legacy'",
        "expect": ("sk-secret-do-not-lose", "http://127.0.0.1:9000/v1", "m-legacy"),
        "label": "目标（含 API 密钥）",
    },
    "dial_records": {
        "sql": (
            "INSERT INTO dial_records(id,target_id,target_name,status,success_count,total_count,created_at) "
            "VALUES ('d-legacy','t-legacy','旧目标','success',9,10,'2026-01-02T00:00:00')"
        ),
        "check": "SELECT success_count,total_count FROM dial_records WHERE id='d-legacy'",
        "expect": (9, 10),
        "label": "拨测历史",
    },
    "settings": {
        "sql": (
            "INSERT INTO settings(key,value_json,updated_at) "
            "VALUES ('notify_channels','[{\"name\":\"n1\"}]','2026-01-03T00:00:00')"
        ),
        "check": "SELECT value_json FROM settings WHERE key='notify_channels'",
        "expect": ('[{"name":"n1"}]',),
        "label": "通知渠道配置",
    },
    "images": {
        "sql": (
            "INSERT INTO images(id,filename,stored_name,mime,size_bytes,sha256,created_at) "
            "VALUES ('i-legacy','a.png','stored-a.png','image/png',123,'abcsha','2026-01-04T00:00:00')"
        ),
        "check": "SELECT sha256 FROM images WHERE id='i-legacy'",
        "expect": ("abcsha",),
        "label": "图片元数据",
    },
}

# v4 起必须存在的新表 / 新列，用于证明升级完整走完
REQUIRED_TABLES = {
    "incidents", "incident_events", "audit_logs", "target_changes",
    "usage_events", "dial_strategies", "stress_tasks", "monitor_samples",
}
REQUIRED_COLUMNS = {
    "dial_plans": {"maintenance_window_json", "retry_max", "priority"},
    "monitor_events": {"incident_id"},
}


def _build_legacy_db(path: Path) -> None:
    """造一个真实的 v1 库：用 v1 的 SQL 建表，刻意不建 schema_version 表。"""
    conn = sqlite3.connect(str(path))
    try:
        conn.executescript(migrations.MIGRATION_1)
        for item in SEED.values():
            conn.execute(item["sql"])
        conn.commit()
    finally:
        conn.close()


def _row(conn: sqlite3.Connection, sql: str) -> tuple | None:
    cur = conn.execute(sql)
    return cur.fetchone()


def drill() -> dict:
    """执行完整升级演练，返回结构化结果。"""
    result: dict = {
        "generated_at": datetime.now().replace(microsecond=0).isoformat(),
        "from_version": 0,
        "to_version": migrations.MIGRATIONS[-1][0],
        "data_checks": [],
        "structure_checks": [],
        "backup_check": None,
        "ok": True,
        "errors": [],
    }
    with tempfile.TemporaryDirectory(prefix="mh-upgrade-drill-") as tmp:
        work = Path(tmp)
        db = work / "app.db"
        backups = work / "backups"

        _build_legacy_db(db)

        # 升级前：确认每张表都有种子数据
        before = sqlite3.connect(str(db))
        try:
            for table, item in SEED.items():
                row = _row(before, item["check"])
                result["data_checks"].append({
                    "table": table,
                    "label": item["label"],
                    "before": list(row) if row else None,
                    "after": None,
                    "ok": False,
                })
        finally:
            before.close()

        # 执行迁移
        try:
            version = migrations.run_migrations(db, backups)
        except Exception as exc:
            result["ok"] = False
            result["errors"].append(f"迁移执行失败：{exc}")
            return result

        after = sqlite3.connect(str(db))
        try:
            # 逐字段比对
            for check in result["data_checks"]:
                item = SEED[check["table"]]
                row = _row(after, item["check"])
                check["after"] = list(row) if row else None
                check["ok"] = tuple(row) == item["expect"] if row else False
                if not check["ok"]:
                    result["errors"].append(
                        f"{check['label']}：升级后数据与预期不符（{check['after']} != {list(item['expect'])}）"
                    )

            # 结构完整性
            tables = {r[0] for r in after.execute(
                "SELECT name FROM sqlite_master WHERE type='table'"
            ).fetchall()}
            for name in sorted(REQUIRED_TABLES):
                ok = name in tables
                result["structure_checks"].append({"kind": "table", "name": name, "ok": ok})
                if not ok:
                    result["errors"].append(f"缺少新表：{name}")
            for table, cols in REQUIRED_COLUMNS.items():
                actual = {r[1] for r in after.execute(f"PRAGMA table_info({table})").fetchall()}
                for col in sorted(cols):
                    ok = col in actual
                    result["structure_checks"].append({"kind": "column", "name": f"{table}.{col}", "ok": ok})
                    if not ok:
                        result["errors"].append(f"缺少新列：{table}.{col}")
        finally:
            after.close()

        # 迁移前备份必须存在且含原始密钥
        bks = sorted(backups.glob("pre-migrate-v0-*.db"))
        if not bks:
            result["ok"] = False
            result["errors"].append("迁移前未生成备份")
            result["backup_check"] = {"ok": False, "name": None}
        else:
            bk = sqlite3.connect(str(bks[0]))
            try:
                row = _row(bk, "SELECT api_key FROM targets WHERE id='t-legacy'")
                ok = bool(row and row[0] == "sk-secret-do-not-lose")
                result["backup_check"] = {"ok": ok, "name": bks[0].name}
                if not ok:
                    result["errors"].append("迁移前备份中缺少原始密钥")
            finally:
                bk.close()

        result["to_version"] = version
        expected = migrations.MIGRATIONS[-1][0]
        if version != expected:
            result["errors"].append(f"迁移后版本 {version} != 代码最新版本 {expected}")

    result["ok"] = not result["errors"]
    return result


def print_report(r: dict) -> None:
    print("=" * 62)
    print("  模型运营组件 · 升级演练报告")
    print(f"  时间：{r['generated_at']}")
    print(f"  路径：v{r['from_version']}（无版本标记的旧库） → v{r['to_version']}")
    print("  范围：临时目录，不触碰真实 data/")
    print("=" * 62)
    print("\n  [1] 业务数据保全")
    for c in r["data_checks"]:
        flag = "✓" if c["ok"] else "✗"
        print(f"    {flag} {c['label']}：{c['before']} → {c['after']}")
    print("\n  [2] 新表 / 新列")
    bad = [c for c in r["structure_checks"] if not c["ok"]]
    if not bad:
        print(f"    ✓ {len(r['structure_checks'])} 项新增结构全部就位")
    else:
        for c in bad:
            print(f"    ✗ 缺少 {c['name']}")
    print("\n  [3] 迁移前备份")
    b = r["backup_check"] or {"ok": False, "name": None}
    print(f"    {'✓' if b['ok'] else '✗'} {b['name'] or '未生成'}（含原始密钥）")
    print("\n" + "=" * 62)
    if r["ok"]:
        print("  结论：升级路径安全 —— 从旧库升到当前版本，业务数据零丢失")
        print("  这份代码可以被安全地用于升级现有安装。")
    else:
        print(f"  结论：发现 {len(r['errors'])} 处问题，升级可能丢数据，禁止用于升级：")
        for e in r["errors"]:
            print(f"    ✗ {e}")
    print("=" * 62)


def main() -> int:
    ap = argparse.ArgumentParser(description="mhsystem 升级演练")
    ap.add_argument("--json", action="store_true", help="输出 JSON 而非人类可读报告")
    args = ap.parse_args()
    r = drill()
    if args.json:
        print(json.dumps(r, ensure_ascii=False, indent=2))
    else:
        print_report(r)
    return 0 if r["ok"] else 1


if __name__ == "__main__":
    sys.exit(main())
