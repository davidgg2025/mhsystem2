from __future__ import annotations

import json
import sqlite3


def _insert_task(cfg, task_id: str, name: str = "报告测试") -> None:
    conn = sqlite3.connect(cfg.db_path)
    try:
        conn.execute(
            """INSERT INTO stress_tasks
               (id, kind, name, status, config_json, summary_json, timeseries_json,
                diagnostics_json, created_at, finished_at)
               VALUES (?,?,?,?,?,?,?,?,?,?)""",
            (
                task_id,
                "single",
                name,
                "success",
                json.dumps({"concurrency": 1}),
                json.dumps({"status": "success", "success_rate": 100.0}),
                json.dumps([]),
                json.dumps(["测试诊断"]),
                "2026-01-05T10:00:00",
                "2026-01-05T10:01:00",
            ),
        )
        conn.commit()
    finally:
        conn.close()


def test_stress_report_get_reuses_existing_files_without_db_update(client, auth, cfg, monkeypatch):
    import app.api.routes as routes_mod

    _insert_task(cfg, "task-report-1", "报告复用测试")
    calls: list[str] = []
    real_write = routes_mod.write_stress_report

    def counting_write(cfg_, task):
        calls.append(task["id"])
        return real_write(cfg_, task)

    monkeypatch.setattr(routes_mod, "write_stress_report", counting_write)

    res = client.get("/api/stress/tasks/task-report-1/report?format=html")
    assert res.status_code == 200, res.text
    assert "报告复用测试" in res.text
    assert len(calls) == 1

    reports_dir = cfg.reports_dir
    files = list(reports_dir.glob("*task-rep*"))
    assert any(p.suffix == ".html" for p in files)
    assert any(p.suffix == ".csv" for p in files)

    # GET 不应把报告路径写回数据库
    row = client.get("/api/stress/tasks/task-report-1").json()
    assert row["report_html_path"] == ""
    assert row["report_csv_path"] == ""

    # 第二次请求直接命中已存在的文件，不重复生成
    csv_res = client.get("/api/stress/tasks/task-report-1/report?format=csv")
    assert csv_res.status_code == 200, csv_res.text
    assert csv_res.content.startswith("\ufeff".encode("utf-8"))
    assert len(calls) == 1


def test_stress_report_info_has_no_db_side_effect(client, cfg):
    _insert_task(cfg, "task-report-2", "报告信息测试")
    res = client.get("/api/stress/tasks/task-report-2/report/info")
    assert res.status_code == 200, res.text
    body = res.json()
    assert body["html_path"].endswith(".html")
    assert body["csv_path"].endswith(".csv")
    assert body["reports_dir"] == str(cfg.reports_dir)

    row = client.get("/api/stress/tasks/task-report-2").json()
    assert row["report_html_path"] == ""
    assert row["report_csv_path"] == ""
