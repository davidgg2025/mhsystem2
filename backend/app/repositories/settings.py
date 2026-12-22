from __future__ import annotations

import json

from ..core.timeutil import now_iso
from ..db.database import Database


class SettingsRepository:
    def __init__(self, db: Database):
        self.db = db

    async def get_all(self) -> dict:
        rows = await self.db.fetchall("SELECT key, value_json FROM settings")
        out = {}
        for r in rows:
            try:
                out[r["key"]] = json.loads(r["value_json"])
            except Exception:
                out[r["key"]] = None
        return out

    async def set_many(self, values: dict) -> None:
        ts = now_iso()
        async with self.db.transaction():
            for key, value in values.items():
                await self.db.execute(
                    "INSERT INTO settings(key, value_json, updated_at) VALUES (?,?,?) "
                    "ON CONFLICT(key) DO UPDATE SET value_json=excluded.value_json, updated_at=excluded.updated_at",
                    (key, json.dumps(value, ensure_ascii=False), ts),
                )
