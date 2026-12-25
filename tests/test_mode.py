from __future__ import annotations

from app.core.config import MODE_DEMO, MODE_PROD, load_config, read_mode, write_mode


def test_mode_file_and_load_config_scoping(tmp_path, monkeypatch):
    data = tmp_path / "data"
    write_mode(data, MODE_DEMO)
    assert read_mode(data) == MODE_DEMO

    monkeypatch.setenv("PLATFORM_DATA_DIR", str(data))
    cfg = load_config()
    assert cfg.mode == MODE_DEMO
    assert cfg.base_data_dir == data
    assert cfg.data_dir == data / "demo"
    assert cfg.db_path == data / "demo" / "app.db"

    write_mode(data, MODE_PROD)
    cfg2 = load_config()
    assert cfg2.mode == MODE_PROD
    assert cfg2.data_dir == data
    assert cfg2.db_path == data / "app.db"

    # 模式文件损坏时回落到生产模式
    (data / "mode.json").write_text("{bad-json", encoding="utf-8")
    assert read_mode(data) == MODE_PROD


def test_mode_switch_and_demo_seed(client, auth, cfg):
    info = client.get("/api/mode").json()
    assert info["mode"] == MODE_PROD
    assert info["demo_seeded"] is False
    assert client.get("/api/health").json()["mode"] == MODE_PROD

    r = client.post("/api/mode", json={"mode": "demo"}, headers=auth)
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["mode"] == MODE_DEMO
    assert body["switched"] is True
    assert body["seeded"] is True
    assert body["demo_seeded"] is True
    assert body["data_dir"].replace("\\", "/").endswith("/demo")
    assert (cfg.base_data_dir / "demo" / "app.db").exists()
    assert read_mode(cfg.base_data_dir) == MODE_DEMO
    assert client.get("/api/health").json()["mode"] == MODE_DEMO

    # 预置演示数据覆盖主要模块
    targets = client.get("/api/targets").json()["items"]
    assert len(targets) == 3 and all(t["id"].startswith("demo-") for t in targets)
    assert client.get("/api/dials?limit=5").json()["total"] > 10
    trend = client.get("/api/dials/trend?range=24h").json()
    assert len(trend["items"]) > 5
    assert len(client.get("/api/plans").json()["items"]) == 2
    assert len(client.get("/api/strategies").json()["items"]) == 2
    plan_id = client.get("/api/plans").json()["items"][0]["id"]
    assert client.get(f"/api/plans/{plan_id}/runs").json()["total"] >= 1

    tasks = client.get("/api/stress/tasks?limit=10").json()
    assert tasks["total"] == 3
    task_ids = [item["id"] for item in tasks["items"]]
    assert client.get(f"/api/stress/compare?ids={task_ids[0]},{task_ids[1]}").json()["metrics"]
    assert client.get(f"/api/stress/tasks/{task_ids[0]}/report/info").json()["html_name"]
    assert client.get("/api/reports").json()["total"] >= 1

    overview = client.get("/api/monitor/overview").json()["items"]
    assert {item["status"] for item in overview} >= {"healthy", "degraded", "offline"}
    history = client.get("/api/monitor/history?target_id=demo-tg-vllm&range=24h").json()
    assert len(history["items"]) >= 24
    assert client.get("/api/monitor/events?status=open").json()["total"] >= 2

    incidents = client.get("/api/incidents?limit=20").json()["items"]
    assert {item["source"] for item in incidents} == {"dial", "monitor"}
    assert {item["status"] for item in incidents} >= {"open", "acknowledged", "resolved"}
    assert client.get("/api/incidents?source=dial").json()["total"] >= 1
    detail = client.get("/api/incidents/demo-inc-kv-open").json()
    assert detail["source"] == "monitor"
    assert detail["recommendations"]

    ops = client.get("/api/reports/operations?days=7").json()
    assert ops["sla"]["availability_pct"] is not None
    assert ops["incidents"]["total"] >= 3
    assert ops["incidents"]["open"] >= 1
    assert ops["incidents"]["mttr_hours"] is not None
    assert len(client.get("/api/chat/sessions").json()["items"]) == 2
    assert client.get("/api/audit").json()["total"] >= 4

    # 演示计划不自动运行、监测不自动启动，离线环境不会主动发起真实请求
    status = client.get("/api/monitor/status").json()
    assert status["running"] is False
    assert len(status["configured_targets"]) == 3

    # 演示模式下的改动在重置后恢复为预置数据
    created = client.post(
        "/api/targets",
        json={"name": "临时目标", "base_url": "http://127.0.0.1:9999/v1", "model": "x"},
        headers=auth,
    )
    assert created.status_code == 200, created.text
    assert len(client.get("/api/targets").json()["items"]) == 4
    reset = client.post("/api/mode/demo/reset", headers=auth)
    assert reset.status_code == 200, reset.text
    assert reset.json()["mode"] == MODE_DEMO and reset.json()["reset"] is True
    assert len(client.get("/api/targets").json()["items"]) == 3

    # 切回生产模式：生产数据仍为空，演示数据保留在 demo 作用域
    back = client.post("/api/mode", json={"mode": "prod"}, headers=auth)
    assert back.status_code == 200, back.text
    assert back.json()["mode"] == MODE_PROD
    assert len(client.get("/api/targets").json()["items"]) == 0
    assert (cfg.base_data_dir / "demo" / "app.db").exists()
    assert client.get("/api/health").json()["mode"] == MODE_PROD


def test_mode_invalid_and_reset_in_prod(client, auth):
    r = client.post("/api/mode", json={"mode": "invalid"}, headers=auth)
    assert r.status_code == 400
    assert r.json()["error"]["code"] == "INVALID_MODE"
    r = client.post("/api/mode/demo/reset", headers=auth)
    assert r.status_code == 400
    assert r.json()["error"]["code"] == "MODE_NOT_DEMO"


def test_mode_switch_blocked_when_runtime_active(client, auth):
    r = client.post("/api/mode", json={"mode": "demo"}, headers=auth)
    assert r.status_code == 200
    app = client.app
    app.state.monitor._loops["demo-fake"] = None  # type: ignore[assignment]
    try:
        blocked = client.post("/api/mode", json={"mode": "prod"}, headers=auth)
        assert blocked.status_code == 409
        assert blocked.json()["error"]["code"] == "MODE_BUSY"
        assert "健康监测" in blocked.json()["error"]["message"]
        assert client.get("/api/health").json()["mode"] == MODE_DEMO
    finally:
        app.state.monitor._loops.pop("demo-fake", None)
    ok = client.post("/api/mode", json={"mode": "prod"}, headers=auth)
    assert ok.status_code == 200 and ok.json()["mode"] == MODE_PROD
