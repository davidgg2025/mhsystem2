from __future__ import annotations

import json
import uuid

from ..core.timeutil import now_iso
from ..db.database import Database


def _decode(row: dict | None) -> dict | None:
    if row is None:
        return None
    out = dict(row)
    for field in ("before_json", "after_json"):
        key = field[:-5]
        raw = out.pop(field, None)
        try:
            parsed = json.loads(raw) if raw else {}
        except Exception:
            parsed = {}
        if not isinstance(parsed, dict):
            parsed = {}
        out[key] = parsed
    return out


class AuditRepository:
    """统一审计日志（audit_logs）读写。"""

    def __init__(self, db: Database):
        self.db = db

    async def record(
        self,
        *,
        action: str,
        object_type: str,
        object_id: str = "",
        actor: str = "local",
        before: dict | None = None,
        after: dict | None = None,
    ) -> dict:
        log_id = uuid.uuid4().hex
        await self.db.execute(
            """INSERT INTO audit_logs (
                id, actor, action, object_type, object_id, before_json, after_json, created_at
            ) VALUES (?,?,?,?,?,?,?,?)""",
            (
                log_id,
                actor or "local",
                action or "",
                object_type or "",
                object_id or "",
                json.dumps(before or {}, ensure_ascii=False),
                json.dumps(after or {}, ensure_ascii=False),
                now_iso(),
            ),
        )
        return _decode(await self.db.fetchone("SELECT * FROM audit_logs WHERE id=?", (log_id,))) or {}

    async def list(
        self,
        *,
        object_type: str | None = None,
        object_id: str | None = None,
        limit: int = 50,
        offset: int = 0,
    ) -> tuple[list[dict], int]:
        where: list[str] = []
        params: list = []
        if object_type:
            where.append("object_type=?")
            params.append(object_type)
        if object_id:
            where.append("object_id=?")
            params.append(object_id)
        clause = (" WHERE " + " AND ".join(where)) if where else ""
        total_row = await self.db.fetchone(f"SELECT COUNT(*) AS c FROM audit_logs{clause}", params)
        total = int(total_row["c"]) if total_row else 0
        rows = await self.db.fetchall(
            f"SELECT * FROM audit_logs{clause} ORDER BY created_at DESC, rowid DESC LIMIT ? OFFSET ?",
            [*params, int(limit), int(offset)],
        )
        return [_decode(r) for r in rows], total  # type: ignore[misc]
