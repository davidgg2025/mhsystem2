from __future__ import annotations

import asyncio
import json
from typing import Any

from fastapi import WebSocket

# 单个慢客户端最多等待的发送时间；超时视为死连接并移除，避免拖住其他订阅者
BROADCAST_SEND_TIMEOUT_SEC = 2.0


class WsHub:
    """统一 WebSocket 通道：按任务/目标 ID 订阅，广播压测、任务组、拨测与监测事件。

    单进程单 worker 运行，连接集合仅保存在内存；断线自动清理，不影响后台任务。
    """

    def __init__(self) -> None:
        self._clients: dict[WebSocket, set[str]] = {}
        self._lock = asyncio.Lock()

    async def connect(self, ws: WebSocket) -> None:
        await ws.accept()
        async with self._lock:
            self._clients[ws] = set()

    async def disconnect(self, ws: WebSocket) -> None:
        async with self._lock:
            self._clients.pop(ws, None)

    def subscribe(self, ws: WebSocket, channels: list[str]) -> None:
        entry = self._clients.get(ws)
        if entry is None:
            return
        for channel in channels:
            text = str(channel or "").strip()
            if text:
                entry.add(text)

    @property
    def connection_count(self) -> int:
        return len(self._clients)

    async def _broadcast_one(self, ws: WebSocket, payload: str) -> WebSocket | None:
        """向单个客户端发送；超时或异常返回该连接，由调用方统一清理。"""
        try:
            await asyncio.wait_for(ws.send_text(payload), timeout=BROADCAST_SEND_TIMEOUT_SEC)
            return None
        except asyncio.CancelledError:
            raise
        except Exception:
            return ws

    async def broadcast(self, message: dict, channels: list[str] | None = None) -> None:
        if not self._clients:
            return
        payload = json.dumps(message, ensure_ascii=False)
        tags = {str(c) for c in (channels or []) if c}
        tags.update({"*", "all"})
        targets = [
            ws
            for ws, subs in list(self._clients.items())
            if not subs or (subs & tags)
        ]
        if not targets:
            return
        # 并发发送：某个客户端卡住只影响自己的等待上限，不拖住其他订阅者
        results = await asyncio.gather(*(self._broadcast_one(ws, payload) for ws in targets))
        dead = [ws for ws in results if ws is not None]
        if dead:
            async with self._lock:
                for ws in dead:
                    self._clients.pop(ws, None)

    async def send(self, ws: WebSocket, message: dict[str, Any]) -> None:
        try:
            await ws.send_text(json.dumps(message, ensure_ascii=False))
        except Exception:
            await self.disconnect(ws)
