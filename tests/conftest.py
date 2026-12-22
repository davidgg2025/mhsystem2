from __future__ import annotations

import socket
import sys
import threading
import time
from pathlib import Path

import pytest
import uvicorn
from fastapi.testclient import TestClient

REPO_ROOT = Path(__file__).resolve().parents[1]
BACKEND = REPO_ROOT / "backend"
if str(BACKEND) not in sys.path:
    sys.path.insert(0, str(BACKEND))

from app.core.config import AppConfig  # noqa: E402
from app.db.migrations import run_migrations  # noqa: E402
from app.db.database import Database  # noqa: E402
from app.main import create_app  # noqa: E402
from app.mock_vllm import MockConfig, create_mock_app  # noqa: E402

TOKEN = "test-local-token-123456"
HOST = "http://127.0.0.1:8765"


@pytest.fixture
def cfg(tmp_path: Path) -> AppConfig:
    dist = tmp_path / "dist"
    dist.mkdir()
    (dist / "index.html").write_text(
        '<html><head><meta name="x-local-token" content="__LOCAL_TOKEN__" /></head><body>ok</body></html>',
        encoding="utf-8",
    )
    return AppConfig(
        data_dir=tmp_path / "data",
        frontend_dist=dist,
        open_browser=False,
        local_token=TOKEN,
    )


@pytest.fixture
def client(cfg: AppConfig):
    app = create_app(cfg)
    with TestClient(app, base_url=HOST) as c:
        yield c


@pytest.fixture
def auth() -> dict:
    return {"X-Local-Token": TOKEN}


@pytest.fixture
async def db(tmp_path: Path):
    db_path = tmp_path / "test.db"
    run_migrations(db_path, tmp_path / "backups")
    database = Database(db_path)
    await database.connect()
    try:
        yield database
    finally:
        await database.close()


def _free_port() -> int:
    sock = socket.socket()
    sock.bind(("127.0.0.1", 0))
    port = sock.getsockname()[1]
    sock.close()
    return port


@pytest.fixture
def mock_server():
    """在线程中启动 Mock vLLM（uvicorn），返回创建工厂，测试结束统一关闭。"""
    servers: list[tuple[uvicorn.Server, threading.Thread]] = []

    def factory(config: MockConfig | None = None) -> dict:
        cfg = config or MockConfig(prefill_ms=5, decode_ms_per_token=0.4)
        port = _free_port()
        server = uvicorn.Server(
            uvicorn.Config(create_mock_app(cfg), host="127.0.0.1", port=port, log_level="warning")
        )
        thread = threading.Thread(target=server.run, daemon=True)
        thread.start()
        for _ in range(200):
            if server.started:
                break
            time.sleep(0.02)
        servers.append((server, thread))
        return {
            "url": f"http://127.0.0.1:{port}",
            "port": port,
            "config": cfg,
            "server": server,
        }

    yield factory
    for server, thread in servers:
        server.should_exit = True
        thread.join(timeout=10)


@pytest.fixture
def dead_server():
    """模拟「服务不可达」的本地端口：接受连接后立即关闭，失败即时返回。

    Windows 上连接被拒绝的端口要等约 2 秒才报错，一次采样/拨测要探测多个地址，
    多轮测试会被放大到十几二十秒；这里连接能建立但立即断开，客户端同样走连接错误分支。
    """
    listeners: list[tuple[socket.socket, threading.Event, threading.Thread]] = []

    def factory() -> dict:
        sock = socket.socket()
        sock.bind(("127.0.0.1", 0))
        sock.listen(16)
        sock.settimeout(0.2)
        port = sock.getsockname()[1]
        stop = threading.Event()

        def accept_and_drop() -> None:
            while not stop.is_set():
                try:
                    conn, _ = sock.accept()
                except socket.timeout:
                    continue
                except OSError:
                    return
                try:
                    conn.close()
                except OSError:
                    pass

        thread = threading.Thread(target=accept_and_drop, daemon=True)
        thread.start()
        listeners.append((sock, stop, thread))
        return {"url": f"http://127.0.0.1:{port}", "port": port}

    yield factory
    for sock, stop, thread in listeners:
        stop.set()
        try:
            sock.close()
        except OSError:
            pass
        thread.join(timeout=2)


def base_target_payload(**overrides) -> dict:
    payload = {
        "name": "测试目标",
        "base_url": "http://127.0.0.1:8000/v1",
        "api_key": "sk-test-secret-abcdef123456",
        "extra_headers": {"Authorization": "Bearer hdr-secret-998877", "X-Trace": "trace-value"},
        "model": "qwen2-vl-2b-awq",
        "gpu_count": 1,
        "gpu_model": "RTX 3060",
        "vram_per_gpu_gb": 12,
        "quantization": "AWQ",
        "max_model_len": 8192,
        "timeout_sec": 30,
        "vision_supported": True,
        "notes": "初始备注",
    }
    payload.update(overrides)
    return payload


def full_dial_record(**overrides) -> dict:
    record = {
        "id": "dial-0001",
        "target_id": "t-1",
        "target_name": "测试目标",
        "model_name": "qwen2-vl-2b-awq",
        "gpu_count": 1,
        "gpu_count_confirmed": True,
        "concurrency": 1,
        "stream": True,
        "cache_scenario": "target",
        "target_hit_rate": 80.0,
        "theoretical_hit_rate": 80.0,
        "actual_hit_rate": 79.5,
        "actual_hit_rate_source": "both",
        "theoretical_hit_rate_estimated": False,
        "prometheus_hit_rate": 79.0,
        "deviation_pp": -0.5,
        "status": "success",
        "success_count": 5,
        "total_count": 5,
        "success_rate": 100.0,
        "qps": 1.2,
        "duration_ms": 4000.0,
        "ttft_p50_ms": 100.0,
        "ttft_p95_ms": 200.0,
        "ttft_p99_ms": 250.0,
        "tpot_p50_ms": 20.0,
        "tpot_p95_ms": 30.0,
        "tpot_p99_ms": 35.0,
        "e2e_p50_ms": 800.0,
        "e2e_p95_ms": 1200.0,
        "e2e_p99_ms": 1500.0,
        "prompt_tokens_total": 4000,
        "completion_tokens_total": 500,
        "cached_tokens_total": 3200,
        "cached_tokens_samples": 5,
        "generation_tps": 125.0,
        "per_gpu_gen_tps": 125.0,
        "per_gpu_prompt_tps": 1000.0,
        "per_gpu_rps": 1.2,
        "time_slot": "工作时段",
        "trigger_source": "manual",
        "image_count": 0,
        "image_bytes": 0,
        "input_tokens_target": 800,
        "max_tokens": 32,
        "temperature": 0.0,
        "ignore_eos": True,
        "warmup_count": 1,
        "block_size": 16,
        "token_source": "usage",
        "created_at": "2026-01-05T10:00:00",
    }
    record.update(overrides)
    return record
