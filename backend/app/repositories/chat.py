from __future__ import annotations

import json

from ..core.timeutil import now_iso
from ..db.database import Database


def _decode(row: dict | None) -> dict | None:
    if row is None:
        return None
    out = dict(row)
    try:
        out["messages"] = json.loads(out.pop("messages_json", None) or "[]")
    except Exception:
        out["messages"] = []
    return out


class ChatRepository:
    def __init__(self, db: Database):
        self.db = db

    async def create(self, data: dict) -> dict:
        ts = now_iso()
        await self.db.execute(
            """INSERT INTO chat_sessions (id, target_id, target_name, model_name, title, messages_json, created_at, updated_at)
               VALUES (?,?,?,?,?,?,?,?)""",
            (
                data["id"],
                data["target_id"],
                data.get("target_name", ""),
                data.get("model_name", ""),
                data.get("title", "") or "新会话",
                json.dumps(data.get("messages") or [], ensure_ascii=False),
                ts,
                ts,
            ),
        )
        return await self.get(data["id"])  # type: ignore[return-value]

    async def get(self, session_id: str) -> dict | None:
        return _decode(await self.db.fetchone("SELECT * FROM chat_sessions WHERE id=?", (session_id,)))

    async def list(self, limit: int = 50, offset: int = 0) -> tuple[list[dict], int]:
        total_row = await self.db.fetchone("SELECT COUNT(*) AS c FROM chat_sessions")
        total = int(total_row["c"]) if total_row else 0
        rows = await self.db.fetchall(
            "SELECT * FROM chat_sessions ORDER BY updated_at DESC LIMIT ? OFFSET ?", (int(limit), int(offset))
        )
        return [_decode(r) for r in rows], total  # type: ignore[misc]

    async def update(self, session_id: str, patch: dict) -> dict | None:
        sets = []
        values = []
        if "title" in patch:
            sets.append("title=?")
            values.append(str(patch["title"])[:120])
        if "messages" in patch:
            sets.append("messages_json=?")
            values.append(json.dumps(patch.get("messages") or [], ensure_ascii=False))
        if not sets:
            return await self.get(session_id)
        sets.append("updated_at=?")
        values.append(now_iso())
        values.append(session_id)
        await self.db.execute(f"UPDATE chat_sessions SET {','.join(sets)} WHERE id=?", values)
        return await self.get(session_id)

    async def delete(self, session_id: str) -> bool:
        existing = await self.get(session_id)
        if existing is None:
            return False
        await self.db.execute("DELETE FROM chat_sessions WHERE id=?", (session_id,))
        return True
