from __future__ import annotations

import asyncio
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any, Iterable

import aiosqlite


class Database:
    """单连接异步 SQLite 封装：WAL、busy_timeout、可重入事务锁。

    全系统以单进程单 worker 运行，所有读写通过同一连接排队执行，
    事务期间其他协程会等待锁，从而保证导入等批量操作的原子性。
    """

    def __init__(self, path: Path | str):
        self.path = Path(path)
        self._conn: aiosqlite.Connection | None = None
        self._lock = asyncio.Lock()
        self._owner: asyncio.Task | None = None
        self._tx_depth = 0

    async def connect(self) -> None:
        self.path.parent.mkdir(parents=True, exist_ok=True)
        self._conn = await aiosqlite.connect(str(self.path))
        self._conn.row_factory = aiosqlite.Row
        await self._conn.execute("PRAGMA journal_mode=WAL")
        await self._conn.execute("PRAGMA synchronous=NORMAL")
        await self._conn.execute("PRAGMA busy_timeout=5000")
        await self._conn.execute("PRAGMA foreign_keys=ON")
        await self._conn.commit()

    async def close(self) -> None:
        if self._conn is not None:
            await self._conn.close()
            self._conn = None

    async def reconnect(self, path: Path | str) -> None:
        """关闭当前连接并切换到新的数据库文件（运行模式切换时使用）。"""
        await self.close()
        self.path = Path(path)
        await self.connect()

    @asynccontextmanager
    async def _acquire(self):
        task = asyncio.current_task()
        if self._owner is task:
            yield
            return
        async with self._lock:
            self._owner = task
            try:
                yield
            finally:
                self._owner = None

    def _ensure(self) -> aiosqlite.Connection:
        if self._conn is None:
            raise RuntimeError("数据库尚未连接")
        return self._conn

    async def execute(self, sql: str, params: Iterable[Any] = ()) -> int:
        async with self._acquire():
            conn = self._ensure()
            cur = await conn.execute(sql, tuple(params))
            if self._tx_depth == 0:
                await conn.commit()
            return cur.lastrowid or 0

    async def executemany(self, sql: str, seq: Iterable[Iterable[Any]]) -> None:
        async with self._acquire():
            conn = self._ensure()
            await conn.executemany(sql, [tuple(x) for x in seq])
            if self._tx_depth == 0:
                await conn.commit()

    async def fetchall(self, sql: str, params: Iterable[Any] = ()) -> list[dict[str, Any]]:
        async with self._acquire():
            conn = self._ensure()
            cur = await conn.execute(sql, tuple(params))
            rows = await cur.fetchall()
            await cur.close()
            return [dict(r) for r in rows]

    async def fetchone(self, sql: str, params: Iterable[Any] = ()) -> dict[str, Any] | None:
        rows = await self.fetchall(sql, params)
        return rows[0] if rows else None

    @asynccontextmanager
    async def transaction(self):
        async with self._acquire():
            conn = self._ensure()
            if self._tx_depth > 0:
                # 同任务内嵌套事务：复用外层事务，避免 SQLite 报 "cannot start a transaction within a transaction"
                self._tx_depth += 1
                try:
                    yield
                finally:
                    self._tx_depth -= 1
                return
            await conn.execute("BEGIN IMMEDIATE")
            self._tx_depth = 1
            try:
                yield
                await conn.commit()
            except Exception:
                await conn.rollback()
                raise
            finally:
                self._tx_depth = 0
