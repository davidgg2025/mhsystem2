from __future__ import annotations

import base64
import io
import json
import zipfile
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.mock_vllm import MockConfig, create_mock_app
from conftest import HOST, base_target_payload

TINY_PNG = base64.b64decode(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="
)


def _target(client, auth, url: str, name: str = "体验目标") -> dict:
    payload = base_target_payload()
    payload.update(
        {
            "name": name,
            "base_url": url.rstrip("/") + "/v1",
            "model": "mock-vllm-model",
            "max_model_len": 4096,
            "timeout_sec": 10,
            "gpu_count": 1,
        }
    )
    res = client.post("/api/targets", json=payload, headers=auth)
    assert res.status_code == 200, res.text
    return res.json()


def _parse_sse(text: str) -> list[dict]:
    events = []
    for line in text.splitlines():
        if not line.startswith("data:"):
            continue
        raw = line[5:].strip()
        try:
            events.append(json.loads(raw))
        except Exception:
            pass
    return events


def test_templates_crud(client, auth):
    res = client.get("/api/templates")
    assert res.status_code == 200
    items = res.json()["items"]
    assert len(items) >= 4
    assert any(x["id"] == "builtin-quick-check" for x in items)

    saved = client.post(
        "/api/templates",
        json={
            "name": "自定义压测策略A",
            "description": "测试",
            "kind": "single",
            "config": {"concurrency": 3, "input_tokens": 128, "max_tokens": 8, "duration_sec": 5},
        },
        headers=auth,
    )
    assert saved.status_code == 200, saved.text
    template_id = saved.json()["id"]
    assert client.get(f"/api/templates/{template_id}").json()["name"] == "自定义压测策略A"

    # 支持新增多个、同名冲突拒绝
    second = client.post(
        "/api/templates",
        json={"name": "自定义压测策略B", "kind": "group", "config": {"matrix": {"concurrency": [1, 2]}}},
        headers=auth,
    )
    assert second.status_code == 200, second.text
    dup = client.post(
        "/api/templates",
        json={"name": "自定义压测策略A", "kind": "single", "config": {}},
        headers=auth,
    )
    assert dup.status_code == 409 and dup.json()["error"]["code"] == "TEMPLATE_EXISTS"

    # 支持修改自定义策略；内置策略不可改
    updated = client.put(
        f"/api/templates/{template_id}",
        json={
            "name": "自定义压测策略A-改",
            "description": "已更新",
            "kind": "single",
            "config": {"concurrency": 5, "input_tokens": 256, "max_tokens": 16, "duration_sec": 8},
        },
        headers=auth,
    )
    assert updated.status_code == 200, updated.text
    assert updated.json()["name"] == "自定义压测策略A-改"
    assert updated.json()["config"]["concurrency"] == 5
    builtin_update = client.put("/api/templates/builtin-quick-check", json={"name": "改名"}, headers=auth)
    assert builtin_update.status_code == 400

    assert client.delete(f"/api/templates/{template_id}", headers=auth).status_code == 200
    assert client.delete(f"/api/templates/{second.json()['id']}", headers=auth).status_code == 200
    assert client.delete("/api/templates/builtin-quick-check", headers=auth).status_code == 400


def test_export_restore_usage_cleanup(client, auth, mock_server):
    _target(client, auth, mock_server()["url"], "恢复前目标")
    usage = client.get("/api/system/usage").json()
    assert usage["db_bytes"] > 0
    # total_bytes 必须存在且不小于各分项，且与 /system/info 的 data_usage_bytes 同源一致
    assert {"total_bytes", "data_dir", "images_bytes", "reports_bytes", "backups_bytes", "logs_bytes"} <= set(usage)
    assert usage["total_bytes"] >= usage["db_bytes"]
    info = client.get("/api/system/info").json()
    assert info["data_usage_bytes"] == info["disk_usage"]["total_bytes"]

    exported = client.get("/api/system/export?include_images=false")
    assert exported.status_code == 200
    data = exported.content
    with zipfile.ZipFile(io.BytesIO(data)) as zf:
        assert "app.db" in zf.namelist()
        assert "manifest.json" in zf.namelist()

    _target(client, auth, mock_server()["url"], "恢复后应消失的目标")
    assert len(client.get("/api/targets").json()["items"]) == 2

    restored = client.post(
        "/api/system/restore",
        files={"file": ("backup.zip", data, "application/zip")},
        headers=auth,
    )
    assert restored.status_code == 200, restored.text
    body = restored.json()
    assert body["restored_from_version"] == 4
    assert body["pre_restore_backup"]["name"].startswith("pre-restore")
    names = [t["name"] for t in client.get("/api/targets").json()["items"]]
    assert names == ["恢复前目标"]

    cleanup = client.post(
        "/api/system/cleanup",
        json={"days": 30, "scopes": ["reports"]},
        headers=auth,
    )
    assert cleanup.status_code == 200, cleanup.text
    assert cleanup.json()["pre_clean_backup"]["name"].startswith("pre-clean")
    bad = client.post("/api/system/cleanup", json={"days": 0}, headers=auth)
    assert bad.status_code == 400


def test_chat_stream_and_images(client, auth, mock_server):
    target = _target(client, auth, mock_server()["url"])
    upload = client.post(
        "/api/images",
        files={"file": ("tiny.png", TINY_PNG, "image/png")},
        headers=auth,
    )
    assert upload.status_code == 200, upload.text
    image = upload.json()

    res = client.post(
        "/api/chat/stream",
        json={
            "target_id": target["id"],
            "message": "你好，请介绍一下你自己。",
            "max_tokens": 4,
            "temperature": 0.2,
        },
        headers=auth,
    )
    assert res.status_code == 200, res.text
    assert res.headers["content-type"].startswith("text/event-stream")
    events = _parse_sse(res.text)
    types = [e["type"] for e in events]
    assert "meta" in types
    assert "delta" in types
    assert "done" in types
    assert "complete" in types
    meta = next(e for e in events if e["type"] == "meta")
    done = next(e for e in events if e["type"] == "done")
    assert done["metrics"]["completion_tokens"] >= 1
    assert done["metrics"]["ttft_ms"] is not None

    sessions = client.get("/api/chat/sessions").json()
    assert sessions["total"] == 1
    session = client.get(f"/api/chat/sessions/{meta['session_id']}").json()
    assert len(session["messages"]) == 2
    assert session["messages"][1]["metrics"]["completion_tokens"] >= 1

    with_image = client.post(
        "/api/chat/stream",
        json={
            "target_id": target["id"],
            "session_id": meta["session_id"],
            "message": "这张图片是什么颜色？",
            "image_id": image["id"],
            "max_tokens": 2,
        },
        headers=auth,
    )
    assert with_image.status_code == 200
    events2 = _parse_sse(with_image.text)
    assert any(e["type"] == "done" for e in events2)

    renamed = client.put(
        f"/api/chat/sessions/{meta['session_id']}", json={"title": "改名后的会话"}, headers=auth
    )
    assert renamed.status_code == 200
    assert renamed.json()["title"] == "改名后的会话"
    assert client.delete(f"/api/chat/sessions/{meta['session_id']}", headers=auth).status_code == 200
    assert client.get("/api/chat/sessions").json()["total"] == 0


def test_mock_vllm_behaviors():
    app = create_mock_app(MockConfig(prefill_ms=1, decode_ms_per_token=0, max_model_len=512))
    with TestClient(app, base_url=HOST) as c:
        assert c.get("/version").json()["version"] == "0.11.2-mock"
        metrics = c.get("/metrics").text
        assert "vllm:num_requests_running" in metrics
        assert "vllm:kv_cache_usage_perc" in metrics
        token = c.post("/tokenize", json={"prompt": "你好世界"}).json()
        assert token["count"] >= 1
        body = c.post(
            "/v1/chat/completions",
            json={"model": "mock-vllm-model", "messages": [{"role": "user", "content": "hello"}], "max_tokens": 3},
        ).json()
        assert body["choices"][0]["message"]["content"]
        stream = c.post(
            "/v1/chat/completions",
            json={"model": "mock-vllm-model", "messages": [{"role": "user", "content": "hello"}], "max_tokens": 2, "stream": True},
        )
        assert "[DONE]" in stream.text
        too_long = c.post(
            "/v1/chat/completions",
            json={"model": "mock-vllm-model", "messages": [{"role": "user", "content": "x" * 3000}], "max_tokens": 32},
        )
        assert too_long.status_code == 400

    old = create_mock_app(MockConfig(old_metric_names=True, no_usage=True, decode_ms_per_token=0))
    with TestClient(old, base_url=HOST) as c:
        assert "vllm_num_requests_running" in c.get("/metrics").text
        body = c.post(
            "/v1/chat/completions",
            json={"model": "mock-vllm-model", "messages": [{"role": "user", "content": "hello"}], "max_tokens": 2},
        ).json()
        assert "usage" not in body


@pytest.mark.asyncio
async def test_disk_usage_does_not_block_event_loop(tmp_path: Path):
    """压测期间调用系统信息不得阻塞事件循环（否则会污染 TTFT 测量）。

    构造大量文件让全目录遍历产生可观耗时，同时用一个 5ms 间隔的心跳协程
    检测事件循环是否被卡住。修复前遍历在循环内同步执行，心跳会出现明显长间隔。
    """
    import asyncio

    from app.core.config import AppConfig
    from app.services.maintenance import MaintenanceService

    data_dir = tmp_path / "data"
    # 分多个子目录 + 较多文件，模拟真实 data/ 规模（app.db 18MB、多次备份）。
    # 实测：同步执行会阻塞事件循环约 229ms，足以污染 TTFT 测量，故断言阈值 80ms。
    heavy = data_dir / "backups"
    heavy.mkdir(parents=True)
    for d in range(12):
        sub = heavy / f"d{d}"
        sub.mkdir()
        for i in range(1000):
            (sub / f"f{i}.bin").write_bytes(b"x" * 256)
    (data_dir / "logs").mkdir()
    (data_dir / "reports").mkdir()
    (data_dir / "images").mkdir()

    cfg = AppConfig(data_dir=data_dir, frontend_dist=tmp_path, open_browser=False, local_token="t")
    service = MaintenanceService(cfg=cfg, db=None, settings=None)

    gaps: list[float] = []
    stop = asyncio.Event()

    async def heartbeat() -> None:
        last = asyncio.get_running_loop().time()
        while not stop.is_set():
            await asyncio.sleep(0.005)
            now = asyncio.get_running_loop().time()
            gaps.append(now - last)
            last = now

    beat = asyncio.create_task(heartbeat())
    await asyncio.sleep(0.02)  # 让心跳先跑几轮建立基线
    usage = await service.disk_usage()
    stop.set()
    await beat

    assert usage["backups_bytes"] == 12 * 1000 * 256
    worst = max(gaps)
    # 同步遍历 3000 个文件会卡住循环数十毫秒；移入线程后心跳间隔应保持在合理范围
    assert worst < 0.08, f"事件循环曾被阻塞 {worst * 1000:.0f}ms，压测测量会被污染"
