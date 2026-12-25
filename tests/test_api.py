from __future__ import annotations

from pathlib import Path

from conftest import REPO_ROOT, TOKEN, base_target_payload

PNG_PATH = REPO_ROOT / "backend" / "app" / "assets" / "vision_test.png"
SECRET_KEY = "sk-test-secret-abcdef123456"
SECRET_HDR = "Bearer hdr-secret-998877"


def test_hashed_assets_are_immutable_and_plain_scripts_revalidate(client, cfg):
    """Vite 哈希产物长期缓存；非哈希脚本/样式必须每次返回完整体。"""
    assets = cfg.frontend_dist / "assets"
    assets.mkdir(exist_ok=True)
    (assets / "probe-abc123.js").write_text("export const a = 1;\n", encoding="utf-8")
    (assets / "probe-abc123.css").write_text("body{color:#000}\n", encoding="utf-8")

    asset = client.get("/assets/probe-abc123.js")
    assert asset.status_code == 200
    assert asset.headers["cache-control"] == "public, max-age=31536000, immutable"
    asset_etag = asset.headers.get("etag")
    assert asset_etag
    asset_again = client.get("/assets/probe-abc123.js", headers={"If-None-Match": asset_etag})
    assert asset_again.status_code == 304, "带哈希的静态资源保留 ETag 校验"
    css_asset = client.get("/assets/probe-abc123.css")
    assert css_asset.status_code == 200
    assert css_asset.headers["cache-control"] == "public, max-age=31536000, immutable"

    # 非哈希路径的脚本/样式仍每次取完整文件：带条件请求头也不能回 304
    (cfg.frontend_dist / "js").mkdir(exist_ok=True)
    (cfg.frontend_dist / "js" / "probe.js").write_text("export const a = 1;\n", encoding="utf-8")
    (cfg.frontend_dist / "styles.css").write_text("body{color:#000}\n", encoding="utf-8")

    first = client.get("/js/probe.js")
    assert first.status_code == 200
    assert first.headers["cache-control"] == "no-store", "缓存头不应被叠加成多个值"
    etag = first.headers.get("etag")
    assert etag

    again = client.get("/js/probe.js", headers={"If-None-Match": etag})
    assert again.status_code == 200, "带 If-None-Match 时仍应返回完整体，而不是 304"
    assert again.text == first.text
    assert again.headers["cache-control"] == "no-store"

    css = client.get("/styles.css")
    assert css.status_code == 200 and css.headers["cache-control"] == "no-store"

    # 首页不缓存，图片等其他静态资源仍走 ETag 校验
    home = client.get("/")
    assert home.status_code == 200 and home.headers["cache-control"] == "no-store"
    (cfg.frontend_dist / "note.txt").write_text("hello\n", encoding="utf-8")
    other = client.get("/note.txt")
    assert other.status_code == 200 and other.headers["cache-control"] == "no-cache"


def test_guard_and_token_injection(client):
    r = client.get("/")
    assert r.status_code == 200
    assert TOKEN in r.text and "__LOCAL_TOKEN__" not in r.text

    r = client.get("/api/health", headers={"Host": "evil.example:8765"})
    assert r.status_code == 403 and r.json()["error"]["code"] == "FORBIDDEN_HOST"
    r = client.get("/api/health", headers={"Host": "127.0.0.1:9999"})
    assert r.status_code == 403 and r.json()["error"]["code"] == "FORBIDDEN_PORT"
    r = client.get("/api/health", headers={"Host": "localhost:8765"})
    assert r.status_code == 200

    r = client.post("/api/targets", json={"name": "x"})
    assert r.status_code == 403 and r.json()["error"]["code"] == "FORBIDDEN_TOKEN"
    r = client.post("/api/targets", json={"name": "x"}, headers={"X-Local-Token": "wrong"})
    assert r.status_code == 403 and r.json()["error"]["code"] == "FORBIDDEN_TOKEN"

    health = client.get("/api/health").json()
    assert health["status"] == "ok" and health["host"] == "127.0.0.1" and health["port"] == 8765


def test_settings_validation(client, auth):
    bad_cases = [
        {"dial_interval_min_sec": 1},
        {"work_start": "18:00", "work_end": "09:00"},
        {"default_dial_concurrency": 10, "max_dial_concurrency": 5},
        {"raw_retention_days": 30, "rollup_retention_days": 7},
        {"nonexistent_key": 1},
        {"default_ignore_eos": "yes"},
        {"workdays": []},
        {"default_slo": {"success_rate_min": 120}},
        {"default_slo": {"unknown_field": 1}},
    ]
    for payload in bad_cases:
        r = client.put("/api/settings", json=payload, headers=auth)
        assert r.status_code == 400, (payload, r.text)
        assert r.json()["error"]["code"] in ("INVALID_SETTINGS", "INVALID_SLO")

    r = client.put("/api/settings", json={"default_dial_max_tokens": 64, "work_start": "08:30"}, headers=auth)
    assert r.status_code == 200
    data = r.json()
    assert data["default_dial_max_tokens"] == 64
    assert data["work_start"] == "08:30"
    # 交叉校验使用合并后的值，默认值不应被破坏
    assert data["default_dial_concurrency"] <= data["max_dial_concurrency"]

    # 模块设置页分区保存 SLO：只提交 ttft 时，其余阈值保持当前值（不被重置为默认）
    r = client.put("/api/settings", json={"default_slo": {"ttft_p95_ms": 2500, "kv_cache_usage_max": 0.8}}, headers=auth)
    assert r.status_code == 200
    slo = r.json()["default_slo"]
    assert slo["ttft_p95_ms"] == 2500 and slo["kv_cache_usage_max"] == 0.8
    r = client.put("/api/settings", json={"default_slo": {"queue_max": 6}}, headers=auth)
    assert r.status_code == 200
    slo = r.json()["default_slo"]
    assert slo["queue_max"] == 6
    assert slo["ttft_p95_ms"] == 2500 and slo["kv_cache_usage_max"] == 0.8


def test_target_crud_masking_and_import_export(client, auth):
    payload = base_target_payload()
    r = client.post("/api/targets", json=payload, headers=auth)
    assert r.status_code == 200
    created = r.json()
    tid = created["id"]
    assert "api_key" not in created
    assert created["has_api_key"] is True
    assert SECRET_KEY not in r.text and SECRET_HDR not in r.text
    assert created["extra_headers"]["Authorization"] == "Bea••••877"

    # 重名与非法 URL
    r = client.post("/api/targets", json=payload, headers=auth)
    assert r.status_code == 409 and r.json()["error"]["code"] == "DUPLICATE_NAME"
    r = client.post("/api/targets", json=base_target_payload(name="坏地址", base_url="ftp://x"), headers=auth)
    assert r.status_code == 400 and r.json()["error"]["code"] == "INVALID_URL"

    r = client.get(f"/api/targets/{tid}")
    detail = r.json()
    assert detail["latest_dial"] is None
    assert secret_not_in(r.text)

    # 更新时掩码占位符应保留原请求头
    r = client.put(
        f"/api/targets/{tid}",
        json={"notes": "改备注", "extra_headers": {"Authorization": "Bea••••877", "X-New": "n"}},
        headers=auth,
    )
    assert r.status_code == 200
    exported = client.post("/api/targets/export", json={"include_api_key": True}, headers=auth).json()
    item = [t for t in exported["targets"] if t["id"] == tid][0] if "id" in exported["targets"][0] else [t for t in exported["targets"] if t["name"] == payload["name"]][0]
    assert item["api_key"] == SECRET_KEY
    assert item["extra_headers"]["Authorization"] == SECRET_HDR
    assert item["extra_headers"]["X-New"] == "n"
    assert item["notes"] == "改备注"

    # 导出脱敏
    exported_mask = client.post("/api/targets/export", json={"include_api_key": False}, headers=auth)
    assert SECRET_KEY not in exported_mask.text and SECRET_HDR not in exported_mask.text
    mask_item = exported_mask.json()["targets"][0]
    assert mask_item["api_key"] == "<REDACTED>"

    # 导入预览：1 重复 + 1 新建
    import_payload = {
        "format_version": 1,
        "targets": [
            dict(mask_item, notes="覆盖备注"),
            base_target_payload(
                name="新建目标 C",
                model="other-model",
                api_key="<REDACTED>",
                extra_headers={},
            ),
        ],
    }
    r = client.post("/api/targets/import/preview", json=import_payload, headers=auth)
    pv = r.json()
    assert pv["summary"] == {"create": 1, "duplicate": 1, "error": 0}
    assert pv["items"][0]["existing_id"] == tid

    # 格式版本错误
    r = client.post("/api/targets/import/preview", json={"format_version": 2, "targets": [payload]}, headers=auth)
    assert r.status_code == 400 and r.json()["error"]["code"] == "UNSUPPORTED_FORMAT_VERSION"

    # 覆盖导入：保留原 key 与请求头，更新备注；C 使用占位符 key → 空
    r = client.post(
        "/api/targets/import/commit",
        json={"format_version": 1, "conflict_strategy": "overwrite", "targets": import_payload["targets"]},
        headers=auth,
    )
    assert r.status_code == 200
    assert r.json()["updated"] == 1 and r.json()["created"] == 1 and r.json()["skipped"] == 0
    detail = client.get(f"/api/targets/{tid}").json()
    assert detail["notes"] == "覆盖备注"
    assert detail["has_api_key"] is True
    exported2 = client.post("/api/targets/export", json={"include_api_key": True}, headers=auth).json()
    item2 = [t for t in exported2["targets"] if t["name"] == payload["name"]][0]
    assert item2["api_key"] == SECRET_KEY
    assert item2["extra_headers"]["Authorization"] == SECRET_HDR
    listed = client.get("/api/targets").json()["items"]
    c_item = [t for t in listed if t["name"] == "新建目标 C"][0]
    assert c_item["has_api_key"] is False
    cid = c_item["id"]

    # skip 策略
    r = client.post(
        "/api/targets/import/commit",
        json={"format_version": 1, "conflict_strategy": "skip", "targets": [dict(mask_item, notes="不应生效")]},
        headers=auth,
    )
    assert r.json()["skipped"] == 1 and r.json()["updated"] == 0
    assert client.get(f"/api/targets/{tid}").json()["notes"] == "覆盖备注"

    # 原子性：含非法项的导入整体失败，不写入任何数据
    atomic = {
        "format_version": 1,
        "targets": [
            base_target_payload(name="应回滚目标", model="m-rollback", extra_headers={}),
            {"name": "坏数据", "base_url": "not-a-url", "model": "m"},
        ],
    }
    r = client.post("/api/targets/import/commit", json=atomic, headers=auth)
    assert r.status_code == 400 and r.json()["error"]["code"] == "IMPORT_VALIDATION_FAILED"
    names = [t["name"] for t in client.get("/api/targets").json()["items"]]
    assert "应回滚目标" not in names and "坏数据" not in names

    # 冲突策略非法
    r = client.post(
        "/api/targets/import/commit",
        json={"format_version": 1, "conflict_strategy": "merge", "targets": [payload]},
        headers=auth,
    )
    assert r.status_code == 400

    # 克隆与删除
    r = client.post(f"/api/targets/{tid}/clone", headers=auth)
    assert r.status_code == 200
    clone = r.json()
    assert clone["name"] != payload["name"] and clone["has_api_key"] is True
    assert client.delete(f"/api/targets/{clone['id']}", headers=auth).status_code == 200
    assert client.delete(f"/api/targets/{cid}", headers=auth).status_code == 200
    r = client.delete(f"/api/targets/{tid}", headers=auth)
    assert r.status_code == 200 and r.json()["ok"] is True
    assert client.get(f"/api/targets/{tid}").status_code == 404
    assert client.get("/api/targets").json()["items"] == []


def test_images_api(client, auth):
    png = PNG_PATH.read_bytes()
    r = client.post("/api/images", files={"file": ("verify.png", png, "image/png")}, headers=auth)
    assert r.status_code == 200
    img = r.json()
    assert img["mime"] == "image/png" and img["size_bytes"] == len(png)
    assert client.get(img["url"]).content == png

    r = client.post("/api/images", files={"file": ("bad.png", b"not-an-image", "image/png")}, headers=auth)
    assert r.status_code == 400 and r.json()["error"]["code"] == "INVALID_IMAGE"
    r = client.post("/api/images", files={"file": ("empty.png", b"", "image/png")}, headers=auth)
    assert r.status_code == 400 and r.json()["error"]["code"] == "INVALID_IMAGE"
    r = client.post("/api/images", files={"file": ("verify.png", png, "image/png")})
    assert r.status_code == 403

    assert client.delete(f"/api/images/{img['id']}", headers=auth).status_code == 200
    assert client.get(img["url"]).status_code == 404
    assert client.delete(f"/api/images/{img['id']}", headers=auth).status_code == 404


def test_system_backup_time_and_periodic_validation(client, auth):
    info = client.get("/api/system/info").json()
    assert info["app"] == "mhsystem"
    assert info["schema_version"] == 4
    assert info["backups_count"] >= 0
    assert info["running_periodic"] == 0 and info["running_plans"] == 0
    r = client.get("/api/system/time")
    assert r.status_code == 200 and "time_slot" in r.json()

    before = len(client.get("/api/system/backups").json()["items"])
    r = client.post("/api/system/backup", headers=auth)
    assert r.status_code == 200 and r.json()["ok"] is True
    assert len(r.json()["items"]) == before + 1
    assert client.post("/api/system/backup").status_code == 403

    # 周期拨测统一使用拨测策略 + 拨测计划（/api/strategies 与 /api/plans）
    created = client.post("/api/targets", json=base_target_payload(name="周期参数测试", extra_headers={}), headers=auth).json()
    assert client.get("/api/dials/periodic/list").status_code == 404
    assert client.post("/api/dials/periodic/start", json={"target_id": created["id"], "interval_sec": 10}, headers=auth).status_code in (404, 405)
    assert client.post("/api/dials/periodic/stop", json={"target_id": created["id"]}, headers=auth).status_code in (404, 405)
    strategy = client.post(
        "/api/strategies",
        json={"name": "基础策略", "params": {"input_tokens": 128, "max_tokens": 4, "warmup_count": 0}},
        headers=auth,
    )
    assert strategy.status_code == 200, strategy.text
    strategy_id = strategy.json()["id"]
    r = client.post(
        "/api/plans",
        json={"strategy_id": strategy_id, "target_ids": [created["id"]], "mode": "interval", "interval_sec": 2},
        headers=auth,
    )
    assert r.status_code == 400 and r.json()["error"]["code"] == "INVALID_INTERVAL"
    r = client.post(
        "/api/plans",
        json={"strategy_id": strategy_id, "target_ids": ["missing"], "mode": "interval", "interval_sec": 10},
        headers=auth,
    )
    assert r.status_code == 404

    # 拨测记录列表/详情/删除的基础行为
    dials = client.get("/api/dials").json()
    assert dials["items"] == [] and dials["total"] == 0 and dials["view"] == "full"
    summary_dials = client.get("/api/dials?view=summary").json()
    assert summary_dials["items"] == [] and summary_dials["view"] == "summary"
    assert client.get("/api/dials/nope").status_code == 404
    assert client.delete("/api/dials/nope", headers=auth).status_code == 404

    # 目标详情与诊断依赖目标存在性
    assert client.get("/api/targets/nope/diagnostics").status_code == 404


def secret_not_in(text: str) -> bool:
    return SECRET_KEY not in text and SECRET_HDR not in text and "trace-secret" not in text


def test_target_probe_runs_independent_checks_concurrently(client, auth, monkeypatch):
    """目标探测里彼此独立的请求应并发发出，而不是逐个累加等待。"""
    import asyncio
    import time as _time

    from app.clients.openai_client import LLMClient

    async def slow_ok(self, *_args, **_kwargs):
        await asyncio.sleep(0.3)
        return {"ok": True, "status_code": 200, "latency_ms": 1.0, "error": None, "text": "", "version": "v0",
                "models": [], "model_found": True, "max_model_len": None, "count": 1}

    async def slow_chat(self, *_args, **_kwargs):
        await asyncio.sleep(0.3)
        return {"success": False, "error_message": "mock-chat-unavailable"}

    monkeypatch.setattr(LLMClient, "probe_health", slow_ok)
    monkeypatch.setattr(LLMClient, "probe_version", slow_ok)
    monkeypatch.setattr(LLMClient, "probe_models", slow_ok)
    monkeypatch.setattr(LLMClient, "probe_metrics", slow_ok)
    monkeypatch.setattr(LLMClient, "tokenize", slow_ok)
    monkeypatch.setattr(LLMClient, "chat", slow_chat)

    target = client.post(
        "/api/targets", json=base_target_payload(name="并发探测测试", extra_headers={}), headers=auth
    ).json()
    t0 = _time.monotonic()
    res = client.post(f"/api/targets/{target['id']}/probe", headers=auth)
    elapsed = _time.monotonic() - t0
    assert res.status_code == 200, res.text
    probe = res.json()["probe"]
    assert probe["health_ok"] and probe["models_supported"] and probe["tokenize_supported"]
    assert probe["chat_ok"] is False and probe["error_message"] == "mock-chat-unavailable"
    # 6 个请求各 0.3s：串行 ≥1.8s，并发约 0.3s；留足环境抖动余量
    assert elapsed < 1.2, f"探测仍像是串行执行：{elapsed:.2f}s"


def test_origin_allowed_rule():
    from app.core.security import origin_allowed

    assert origin_allowed(None, 8765) is True  # 非浏览器客户端不发送 Origin，由令牌把关
    assert origin_allowed("http://127.0.0.1:8765", 8765) is True
    assert origin_allowed("http://localhost:8765", 8765) is True
    assert origin_allowed("http://127.0.0.1:9999", 8765) is False
    assert origin_allowed("https://evil.example", 8765) is False
    assert origin_allowed("null", 8765) is False
    assert origin_allowed("http://127.0.0.1", 80) is True


def test_websocket_guard_requires_local_origin_and_token(client):
    """WebSocket 握手必须同时通过 Host、本机同端口 Origin 与本地令牌校验，防止跨站劫持。"""
    import pytest
    from starlette.websockets import WebSocketDisconnect

    token = client.app.state.local_token
    assert token

    host = {"host": "127.0.0.1:8765"}

    # 缺少令牌：即使来源合法也拒绝
    with pytest.raises(WebSocketDisconnect):
        with client.websocket_connect(
            "/api/ws", headers={**host, "origin": "http://127.0.0.1:8765"}
        ) as ws:
            ws.receive_json()

    # 跨站 Origin：即使带了令牌也拒绝
    with pytest.raises(WebSocketDisconnect):
        with client.websocket_connect(
            f"/api/ws?token={token}", headers={**host, "origin": "http://evil.example"}
        ) as ws:
            ws.receive_json()

    # 本机同端口来源 + 正确令牌：正常握手并 ping/pong
    with client.websocket_connect(
        f"/api/ws?token={token}", headers={**host, "origin": "http://127.0.0.1:8765"}
    ) as ws:
        assert ws.receive_json()["type"] == "hello"
        ws.send_json({"type": "ping"})
        assert ws.receive_json()["type"] == "pong"
