from __future__ import annotations

import asyncio

import pytest

import app.services.ws as ws_module
from app.services.ws import WsHub


class FakeWS:
    def __init__(self, *, hang: bool = False, fail: bool = False):
        self.hang = hang
        self.fail = fail
        self.sent: list[str] = []
        self.accepted = False

    async def accept(self) -> None:
        self.accepted = True

    async def send_text(self, payload: str) -> None:
        if self.hang:
            await asyncio.sleep(30)
        if self.fail:
            raise RuntimeError("connection closed")
        self.sent.append(payload)


@pytest.mark.asyncio
async def test_broadcast_timeout_removes_slow_client_without_blocking_others(monkeypatch):
    monkeypatch.setattr(ws_module, "BROADCAST_SEND_TIMEOUT_SEC", 0.05)
    hub = WsHub()
    fast = FakeWS()
    slow = FakeWS(hang=True)
    dead = FakeWS(fail=True)
    for ws in (fast, slow, dead):
        await hub.connect(ws)
        hub.subscribe(ws, ["stress"])

    loop = asyncio.get_running_loop()
    t0 = loop.time()
    await hub.broadcast({"type": "stress_event", "n": 1}, channels=["stress"])
    elapsed = loop.time() - t0

    assert elapsed < 0.5
    assert len(fast.sent) == 1 and '"n": 1' in fast.sent[0]
    assert hub.connection_count == 1

    # 卡住与已断开的连接都被清理，后续广播不再等待它们
    t1 = loop.time()
    await hub.broadcast({"type": "stress_event", "n": 2}, channels=["stress"])
    assert loop.time() - t1 < 0.2
    assert len(fast.sent) == 2


@pytest.mark.asyncio
async def test_broadcast_channel_filtering_keeps_delivery_semantics():
    hub = WsHub()
    stress_ws = FakeWS()
    monitor_ws = FakeWS()
    wildcard_ws = FakeWS()
    await hub.connect(stress_ws)
    await hub.connect(monitor_ws)
    await hub.connect(wildcard_ws)
    hub.subscribe(stress_ws, ["stress"])
    hub.subscribe(monitor_ws, ["monitor"])
    # 未订阅任何频道的连接按原语义视为接收全部消息

    await hub.broadcast({"type": "stress_event"}, channels=["stress"])

    assert len(stress_ws.sent) == 1
    assert monitor_ws.sent == []
    assert len(wildcard_ws.sent) == 1
