from __future__ import annotations

import asyncio
import json
from typing import Any

from fastapi import WebSocket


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

    async def broadcast(self, message: dict, channels: list[str] | None = None) -> None:
        if not self._clients:
            return
        payload = json.dumps(message, ensure_ascii=False)
        tags = {str(c) for c in (channels or []) if c}
        tags.update({"*", "all"})
        dead: list[WebSocket] = []
        for ws, subs in list(self._clients.items()):
            if subs and not (subs & tags):
                continue
            try:
                await ws.send_text(payload)
            except Exception:
                dead.append(ws)
        if dead:
            async with self._lock:
                for ws in dead:
                    self._clients.pop(ws, None)

    async def send(self, ws: WebSocket, message: dict[str, Any]) -> None:
        try:
            await ws.send_text(json.dumps(message, ensure_ascii=False))
        except Exception:
            await self.disconnect(ws)
