from __future__ import annotations

import json
import uuid

from ..core.timeutil import now_iso
from ..db.database import Database


def _decode(row: dict | None) -> dict | None:
    if row is None:
        return None
    out = dict(row)
    for field in ("old_json", "new_json"):
        key = field[:-5]
        raw = out.pop(field, None)
        try:
            parsed = json.loads(raw) if raw else None
        except Exception:
            parsed = None
        out[key] = parsed
    return out


class TargetChangeRepository:
    """目标字段级变更记录（target_changes）读写。"""

    def __init__(self, db: Database):
        self.db = db

    async def record(
        self,
        *,
        target_id: str,
        target_name: str = "",
        change_type: str = "update",
        field: str = "",
        old=None,
        new=None,
        source: str = "local",
    ) -> dict:
        change_id = uuid.uuid4().hex
        await self.db.execute(
            """INSERT INTO target_changes (
                id, target_id, target_name, change_type, field, old_json, new_json, source, created_at
            ) VALUES (?,?,?,?,?,?,?,?,?)""",
            (
                change_id,
                target_id or "",
                target_name or "",
                change_type or "update",
                field or "",
                json.dumps(old, ensure_ascii=False),
                json.dumps(new, ensure_ascii=False),
                source or "local",
                now_iso(),
            ),
        )
        return _decode(await self.db.fetchone("SELECT * FROM target_changes WHERE id=?", (change_id,))) or {}

    async def list(
        self, target_id: str, *, limit: int = 50, offset: int = 0
    ) -> tuple[list[dict], int]:
        total_row = await self.db.fetchone(
            "SELECT COUNT(*) AS c FROM target_changes WHERE target_id=?", (target_id,)
        )
        total = int(total_row["c"]) if total_row else 0
        rows = await self.db.fetchall(
            """SELECT * FROM target_changes WHERE target_id=?
               ORDER BY created_at DESC, rowid DESC LIMIT ? OFFSET ?""",
            (target_id, int(limit), int(offset)),
        )
        return [_decode(r) for r in rows], total  # type: ignore[misc]
