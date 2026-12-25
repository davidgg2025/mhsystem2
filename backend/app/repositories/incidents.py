from __future__ import annotations

import json
import uuid

from ..core.timeutil import now_iso
from ..db.database import Database

INCIDENT_JSON = ("evidence_json", "recommendations_json")
EVENT_JSON = ("detail_json",)

OPEN_STATUSES = ("open", "acknowledged", "in_progress")
CLOSED_STATUSES = ("resolved", "ignored", "false_positive")

# 级别归一化：库里可能同时存在 critical/high/warning/medium/... 等写法，
# 统一成四档（另有 unknown 兜底），供「按级别筛选」在 SQL 层生效。
SEVERITY_BUCKETS: dict[str, tuple[str, ...]] = {
    "critical": ("critical", "fatal", "p0"),
    "high": ("high", "error", "p1"),
    "medium": ("warning", "warn", "medium", "p2"),
    "low": ("low", "info", "p3"),
    "unknown": (),
}
KNOWN_SEVERITIES = {raw for raws in SEVERITY_BUCKETS.values() for raw in raws}


def _decode_incident(row: dict | None) -> dict | None:
    if row is None:
        return None
    out = dict(row)
    for field in INCIDENT_JSON:
        key = field[:-5]
        default: object = [] if key == "recommendations" else {}
        raw = out.pop(field, None)
        try:
            parsed = json.loads(raw) if raw else default
        except Exception:
            parsed = default
        if not isinstance(parsed, type(default)):
            parsed = default
        out[key] = parsed
    try:
        out["occurrence_count"] = int(out.get("occurrence_count") or 1)
    except Exception:
        out["occurrence_count"] = 1
    # 告警来源：拨测 SLO 看门狗 kind='slo'，其余来自常态监测事件
    out["source"] = "dial" if out.get("kind") == "slo" else "monitor"
    return out


def _decode_event(row: dict | None) -> dict | None:
    if row is None:
        return None
    out = dict(row)
    for field in EVENT_JSON:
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


class IncidentRepository:
    """异常闭环（incidents）与异常事件流（incident_events）读写。"""

    def __init__(self, db: Database):
        self.db = db

    # ---------------- incidents ----------------
    async def create(self, data: dict) -> dict:
        incident_id = data.get("id") or uuid.uuid4().hex
        ts = now_iso()
        first_seen = data.get("first_seen_at") or ts
        last_seen = data.get("last_seen_at") or first_seen
        await self.db.execute(
            """INSERT INTO incidents (
                id, target_id, target_name, kind, severity, status, title, summary,
                evidence_json, recommendations_json, rule_version, owner, note, close_reason,
                first_seen_at, last_seen_at, acknowledged_at, resolved_at, closed_by,
                occurrence_count, silenced_until, source_event_id, created_at, updated_at
            ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)""",
            (
                incident_id,
                data.get("target_id", "") or "",
                data.get("target_name", "") or "",
                data.get("kind", "") or "",
                data.get("severity", "warning") or "warning",
                data.get("status", "open") or "open",
                data.get("title", "") or "",
                data.get("summary", "") or "",
                json.dumps(data.get("evidence") or {}, ensure_ascii=False),
                json.dumps(data.get("recommendations") or [], ensure_ascii=False),
                data.get("rule_version", "") or "",
                data.get("owner", "") or "",
                data.get("note", "") or "",
                data.get("close_reason", "") or "",
                first_seen,
                last_seen,
                data.get("acknowledged_at"),
                data.get("resolved_at"),
                data.get("closed_by", "") or "",
                int(data.get("occurrence_count") or 1),
                data.get("silenced_until"),
                data.get("source_event_id", "") or "",
                ts,
                ts,
            ),
        )
        created = await self.get(incident_id)
        assert created is not None
        return created

    async def get(self, incident_id: str) -> dict | None:
        return _decode_incident(await self.db.fetchone("SELECT * FROM incidents WHERE id=?", (incident_id,)))

    async def find_active(self, target_id: str, kind: str) -> dict | None:
        """按目标 + 类型查找尚未关闭的异常（用于合并重复事件）。"""
        placeholders = ",".join("?" for _ in OPEN_STATUSES)
        return _decode_incident(
            await self.db.fetchone(
                f"""SELECT * FROM incidents
                    WHERE target_id=? AND kind=? AND status IN ({placeholders})
                    ORDER BY last_seen_at DESC LIMIT 1""",
                (target_id, kind, *OPEN_STATUSES),
            )
        )

    async def find_by_source_event(self, event_id: str) -> dict | None:
        return _decode_incident(
            await self.db.fetchone(
                "SELECT * FROM incidents WHERE source_event_id=? ORDER BY created_at DESC LIMIT 1", (event_id,)
            )
        )

    async def list_active(self, target_id: str, limit: int = 5) -> list[dict]:
        """目标的未关闭异常（按严重度、最近发生时间排序），用于观测快照。"""
        placeholders = ",".join("?" for _ in OPEN_STATUSES)
        rows = await self.db.fetchall(
            f"""SELECT * FROM incidents
                WHERE target_id=? AND status IN ({placeholders})
                ORDER BY CASE severity WHEN 'critical' THEN 0 WHEN 'warning' THEN 1 ELSE 2 END,
                         last_seen_at DESC LIMIT ?""",
            (target_id, *OPEN_STATUSES, int(limit)),
        )
        return [_decode_incident(r) for r in rows]  # type: ignore[misc]

    async def count_active(self, target_id: str) -> int:
        placeholders = ",".join("?" for _ in OPEN_STATUSES)
        row = await self.db.fetchone(
            f"SELECT COUNT(*) AS c FROM incidents WHERE target_id=? AND status IN ({placeholders})",
            (target_id, *OPEN_STATUSES),
        )
        return int(row["c"]) if row else 0

    async def last_closed(self, target_id: str, kind: str) -> dict | None:
        """最近一次已关闭的同目标同类型异常（用于识别「复发」）。"""
        placeholders = ",".join("?" for _ in CLOSED_STATUSES)
        return _decode_incident(
            await self.db.fetchone(
                f"""SELECT * FROM incidents
                    WHERE target_id=? AND kind=? AND status IN ({placeholders})
                    ORDER BY COALESCE(resolved_at, updated_at) DESC LIMIT 1""",
                (target_id, kind, *CLOSED_STATUSES),
            )
        )

    async def count_closed(self, target_id: str, kind: str) -> int:
        placeholders = ",".join("?" for _ in CLOSED_STATUSES)
        row = await self.db.fetchone(
            f"SELECT COUNT(*) AS c FROM incidents WHERE target_id=? AND kind=? AND status IN ({placeholders})",
            (target_id, kind, *CLOSED_STATUSES),
        )
        try:
            return int(row["c"]) if row else 0
        except Exception:
            return 0

    async def update(self, incident_id: str, patch: dict) -> dict | None:
        allowed = {
            "severity",
            "status",
            "title",
            "summary",
            "rule_version",
            "owner",
            "note",
            "close_reason",
            "first_seen_at",
            "last_seen_at",
            "acknowledged_at",
            "resolved_at",
            "closed_by",
            "occurrence_count",
            "silenced_until",
            "source_event_id",
        }
        sets: list[str] = []
        values: list = []
        for key, value in patch.items():
            if key in ("evidence", "recommendations"):
                sets.append(f"{key}_json=?")
                values.append(
                    json.dumps(value if value is not None else ([] if key == "recommendations" else {}), ensure_ascii=False)
                )
            elif key in allowed:
                sets.append(f"{key}=?")
                values.append(value)
        if not sets:
            return await self.get(incident_id)
        sets.append("updated_at=?")
        values.append(now_iso())
        values.append(incident_id)
        await self.db.execute(f"UPDATE incidents SET {','.join(sets)} WHERE id=?", values)
        return await self.get(incident_id)

    async def list(
        self,
        *,
        status: str | None = None,
        target_id: str | None = None,
        severity_in: list[str] | None = None,
        severity_unknown: bool = False,
        kind: str | None = None,
        exclude_kind: str | None = None,
        limit: int = 50,
        offset: int = 0,
    ) -> tuple[list[dict], int]:
        where: list[str] = []
        params: list = []
        if status:
            where.append("status=?")
            params.append(status)
        if target_id:
            where.append("target_id=?")
            params.append(target_id)
        if kind:
            where.append("kind=?")
            params.append(kind)
        if exclude_kind:
            where.append("kind<>?")
            params.append(exclude_kind)
        if severity_in:
            placeholders = ",".join("?" for _ in severity_in)
            where.append(f"LOWER(COALESCE(severity,'')) IN ({placeholders})")
            params.extend(severity_in)
        elif severity_unknown:
            known = sorted(KNOWN_SEVERITIES)
            placeholders = ",".join("?" for _ in known)
            where.append(f"LOWER(COALESCE(severity,'')) NOT IN ({placeholders})")
            params.extend(known)
        clause = (" WHERE " + " AND ".join(where)) if where else ""
        total_row = await self.db.fetchone(f"SELECT COUNT(*) AS c FROM incidents{clause}", params)
        total = int(total_row["c"]) if total_row else 0
        rows = await self.db.fetchall(
            f"SELECT * FROM incidents{clause} ORDER BY last_seen_at DESC, created_at DESC LIMIT ? OFFSET ?",
            [*params, int(limit), int(offset)],
        )
        return [_decode_incident(r) for r in rows], total  # type: ignore[misc]

    # ---------------- incident_events ----------------
    async def add_event(
        self,
        *,
        incident_id: str,
        action: str,
        actor: str = "local",
        from_status: str = "",
        to_status: str = "",
        note: str = "",
        detail: dict | None = None,
    ) -> dict:
        event_id = uuid.uuid4().hex
        await self.db.execute(
            """INSERT INTO incident_events (
                id, incident_id, action, actor, from_status, to_status, note, detail_json, created_at
            ) VALUES (?,?,?,?,?,?,?,?,?)""",
            (
                event_id,
                incident_id,
                action or "",
                actor or "local",
                from_status or "",
                to_status or "",
                note or "",
                json.dumps(detail or {}, ensure_ascii=False),
                now_iso(),
            ),
        )
        row = await self.db.fetchone("SELECT * FROM incident_events WHERE id=?", (event_id,))
        return _decode_event(row) or {}

    async def list_events(self, incident_id: str, *, limit: int = 100, offset: int = 0) -> tuple[list[dict], int]:
        total_row = await self.db.fetchone(
            "SELECT COUNT(*) AS c FROM incident_events WHERE incident_id=?", (incident_id,)
        )
        total = int(total_row["c"]) if total_row else 0
        rows = await self.db.fetchall(
            "SELECT * FROM incident_events WHERE incident_id=? ORDER BY created_at DESC, rowid DESC LIMIT ? OFFSET ?",
            (incident_id, int(limit), int(offset)),
        )
        return [_decode_event(r) for r in rows], total  # type: ignore[misc]

    # ---------------- monitor_events 关联 ----------------
    async def link_monitor_event(
        self,
        event_id: str,
        incident_id: str,
        *,
        last_seen_at: str | None = None,
        occurrence_count: int | None = None,
    ) -> None:
        """把 monitor_events 关联到异常；保留旧字段不动，仅补写新增列。"""
        if not event_id:
            return
        await self.db.execute(
            """UPDATE monitor_events
               SET incident_id=?,
                   last_seen_at=COALESCE(?, last_seen_at, started_at),
                   occurrence_count=COALESCE(?, occurrence_count)
               WHERE id=?""",
            (incident_id or "", last_seen_at, occurrence_count, event_id),
        )

    async def monitor_event_occurrence(self, event_id: str) -> int:
        row = await self.db.fetchone("SELECT occurrence_count FROM monitor_events WHERE id=?", (event_id,))
        try:
            return int(row["occurrence_count"]) if row else 1
        except Exception:
            return 1

    async def bump_monitor_event(self, event_id: str, last_seen_at: str) -> int:
        await self.db.execute(
            """UPDATE monitor_events
               SET last_seen_at=?, occurrence_count=COALESCE(occurrence_count, 1) + 1
               WHERE id=?""",
            (last_seen_at, event_id),
        )
        return await self.monitor_event_occurrence(event_id)

    async def open_monitor_events(self, target_id: str, kind: str) -> list[dict]:
        """同一目标同一类型仍开放的监测事件（人工关闭异常时一并收拢）。"""
        if not target_id or not kind:
            return []
        rows = await self.db.fetchall(
            "SELECT * FROM monitor_events WHERE target_id=? AND kind=? AND status='open'",
            (target_id, kind),
        )
        return [_decode_event(r) for r in rows]  # type: ignore[misc]

    async def close_monitor_event(
        self,
        event_id: str,
        *,
        ended_at: str,
        duration_sec: int | None = None,
        close_reason: str = "",
    ) -> None:
        """按人工处置关闭监测事件，避免下一次采样把已关闭的异常重新上报。"""
        if not event_id:
            return
        row = await self.db.fetchone("SELECT detail_json FROM monitor_events WHERE id=?", (event_id,))
        detail: dict = {}
        if row and row.get("detail_json"):
            try:
                parsed = json.loads(row["detail_json"])
                detail = parsed if isinstance(parsed, dict) else {}
            except Exception:
                detail = {}
        if close_reason:
            detail["close_reason"] = close_reason
        await self.db.execute(
            """UPDATE monitor_events
               SET status='closed', ended_at=?, duration_sec=?, detail_json=?
               WHERE id=?""",
            (ended_at, duration_sec, json.dumps(detail, ensure_ascii=False), event_id),
        )
