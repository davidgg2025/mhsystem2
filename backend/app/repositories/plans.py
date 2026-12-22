from __future__ import annotations

import json
import uuid

from ..core.timeutil import now_iso
from ..db.database import Database

ARRAY_JSON_FIELDS = ("daily_times_json", "target_ids_json", "active_slots_json", "weekly_days_json")
OBJECT_JSON_FIELDS = ("params_json", "maintenance_window_json")
PLAN_JSON = (*ARRAY_JSON_FIELDS, *OBJECT_JSON_FIELDS)


def _decode_plan(row: dict | None) -> dict | None:
    if row is None:
        return None
    out = dict(row)
    for field in PLAN_JSON:
        key = field[:-5]
        raw = out.pop(field, None)
        default = [] if field in ARRAY_JSON_FIELDS else {}
        try:
            value = json.loads(raw) if raw is not None else default
        except Exception:
            value = default
        if field in ARRAY_JSON_FIELDS and not isinstance(value, list):
            value = default
        if field in OBJECT_JSON_FIELDS and not isinstance(value, dict):
            value = default
        out[key] = value
    out["enabled"] = bool(out.get("enabled"))
    for key, default in (("retry_max", 0), ("retry_interval_sec", 60), ("priority", 0)):
        try:
            out[key] = int(out.get(key) if out.get(key) is not None else default)
        except Exception:
            out[key] = default
    out["cancel_reason"] = out.get("cancel_reason") or ""
    out["last_cancelled_at"] = out.get("last_cancelled_at")
    return out


def _decode_strategy(row: dict | None) -> dict | None:
    if row is None:
        return None
    out = dict(row)
    raw = out.pop("params_json", None)
    try:
        params = json.loads(raw) if raw is not None else {}
    except Exception:
        params = {}
    out["params"] = params if isinstance(params, dict) else {}
    return out


class StrategyRepository:
    """拨测策略（不含具体模型目标）：保存可复用的拨测参数组合。"""

    def __init__(self, db: Database):
        self.db = db

    async def create(self, strategy: dict) -> dict:
        strategy_id = strategy.get("id") or uuid.uuid4().hex
        ts = now_iso()
        await self.db.execute(
            """INSERT INTO dial_strategies (id, name, description, params_json, created_at, updated_at)
               VALUES (?,?,?,?,?,?)""",
            (
                strategy_id,
                strategy.get("name", ""),
                strategy.get("description", ""),
                json.dumps(strategy.get("params") or {}, ensure_ascii=False),
                ts,
                ts,
            ),
        )
        return await self.get(strategy_id)  # type: ignore[return-value]

    async def get(self, strategy_id: str) -> dict | None:
        return _decode_strategy(
            await self.db.fetchone("SELECT * FROM dial_strategies WHERE id=?", (strategy_id,))
        )

    async def get_by_name(self, name: str) -> dict | None:
        return _decode_strategy(
            await self.db.fetchone("SELECT * FROM dial_strategies WHERE name=?", (name,))
        )

    async def list(self) -> list[dict]:
        rows = await self.db.fetchall("SELECT * FROM dial_strategies ORDER BY updated_at DESC, created_at DESC")
        return [_decode_strategy(r) for r in rows]  # type: ignore[misc]

    async def update(self, strategy_id: str, patch: dict) -> dict | None:
        allowed = {"name", "description"}
        sets = []
        values = []
        for key, value in patch.items():
            if key == "params":
                sets.append("params_json=?")
                values.append(json.dumps(value or {}, ensure_ascii=False))
            elif key in allowed:
                sets.append(f"{key}=?")
                values.append(value)
        if not sets:
            return await self.get(strategy_id)
        sets.append("updated_at=?")
        values.append(now_iso())
        values.append(strategy_id)
        await self.db.execute(f"UPDATE dial_strategies SET {','.join(sets)} WHERE id=?", values)
        return await self.get(strategy_id)

    async def delete(self, strategy_id: str) -> bool:
        existing = await self.get(strategy_id)
        if existing is None:
            return False
        await self.db.execute("DELETE FROM dial_strategies WHERE id=?", (strategy_id,))
        return True


class PlanRepository:
    def __init__(self, db: Database):
        self.db = db

    async def create(self, plan: dict) -> dict:
        plan_id = plan.get("id") or uuid.uuid4().hex
        ts = now_iso()
        await self.db.execute(
            """INSERT INTO dial_plans (
                id, target_id, target_name, name, mode, interval_sec, daily_times_json, concurrency,
                params_json, enabled, one_shot_at, last_run_at, next_run_at, last_status, last_error,
                run_count, missed_count, skipped_count, strategy_id, target_ids_json, active_slots_json,
                weekly_days_json, maintenance_window_json, retry_max, retry_interval_sec, priority,
                cancel_reason, last_cancelled_at, created_at, updated_at
            ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)""",
            (
                plan_id,
                plan.get("target_id", ""),
                plan.get("target_name", ""),
                plan.get("name", ""),
                plan.get("mode", "interval"),
                plan.get("interval_sec"),
                json.dumps(plan.get("daily_times") or [], ensure_ascii=False),
                int(plan.get("concurrency") or 1),
                json.dumps(plan.get("params") or {}, ensure_ascii=False),
                1 if plan.get("enabled", True) else 0,
                plan.get("one_shot_at"),
                plan.get("last_run_at"),
                plan.get("next_run_at"),
                plan.get("last_status", ""),
                plan.get("last_error", ""),
                int(plan.get("run_count") or 0),
                int(plan.get("missed_count") or 0),
                int(plan.get("skipped_count") or 0),
                plan.get("strategy_id", ""),
                json.dumps(plan.get("target_ids") or [], ensure_ascii=False),
                json.dumps(plan.get("active_slots") or [], ensure_ascii=False),
                json.dumps(plan.get("weekly_days") or [], ensure_ascii=False),
                json.dumps(plan.get("maintenance_window") or {}, ensure_ascii=False),
                int(plan.get("retry_max") or 0),
                int(plan.get("retry_interval_sec") if plan.get("retry_interval_sec") is not None else 60),
                int(plan.get("priority") or 0),
                plan.get("cancel_reason", ""),
                plan.get("last_cancelled_at"),
                ts,
                ts,
            ),
        )
        return await self.get(plan_id)  # type: ignore[return-value]

    async def get(self, plan_id: str) -> dict | None:
        return _decode_plan(await self.db.fetchone("SELECT * FROM dial_plans WHERE id=?", (plan_id,)))

    async def get_enabled_for_target(self, target_id: str) -> dict | None:
        for plan in await self.list_enabled():
            if target_id in (plan.get("target_ids") or []):
                return plan
        return None

    async def list(self) -> list[dict]:
        rows = await self.db.fetchall("SELECT * FROM dial_plans ORDER BY created_at ASC")
        return [_decode_plan(r) for r in rows]  # type: ignore[misc]

    async def list_enabled(self) -> list[dict]:
        rows = await self.db.fetchall(
            "SELECT * FROM dial_plans WHERE enabled=1 ORDER BY priority DESC, created_at ASC"
        )
        return [_decode_plan(r) for r in rows]  # type: ignore[misc]

    async def update(self, plan_id: str, patch: dict) -> dict | None:
        allowed = {
            "target_id",
            "target_name",
            "name",
            "mode",
            "interval_sec",
            "concurrency",
            "enabled",
            "one_shot_at",
            "last_run_at",
            "next_run_at",
            "last_status",
            "last_error",
            "run_count",
            "missed_count",
            "skipped_count",
            "strategy_id",
            "retry_max",
            "retry_interval_sec",
            "priority",
            "cancel_reason",
            "last_cancelled_at",
        }
        json_fields = {
            "daily_times": "daily_times_json",
            "target_ids": "target_ids_json",
            "active_slots": "active_slots_json",
            "weekly_days": "weekly_days_json",
            "maintenance_window": "maintenance_window_json",
            "params": "params_json",
        }
        sets = []
        values = []
        for key, value in patch.items():
            if key in json_fields:
                default: object = {} if key in ("params", "maintenance_window") else []
                sets.append(f"{json_fields[key]}=?")
                values.append(json.dumps(value if value is not None else default, ensure_ascii=False))
            elif key in allowed:
                if key == "enabled":
                    value = 1 if value else 0
                sets.append(f"{key}=?")
                values.append(value)
        if not sets:
            return await self.get(plan_id)
        sets.append("updated_at=?")
        values.append(now_iso())
        values.append(plan_id)
        await self.db.execute(f"UPDATE dial_plans SET {','.join(sets)} WHERE id=?", values)
        return await self.get(plan_id)

    async def delete(self, plan_id: str) -> bool:
        existing = await self.get(plan_id)
        if existing is None:
            return False
        await self.db.execute("DELETE FROM dial_plans WHERE id=?", (plan_id,))
        await self.db.execute("DELETE FROM plan_runs WHERE plan_id=?", (plan_id,))
        return True

    # ---------------- 运行记录 ----------------
    async def add_run(self, run: dict) -> dict:
        run_id = run.get("id") or uuid.uuid4().hex
        await self.db.execute(
            """INSERT INTO plan_runs (
                id, plan_id, target_id, target_name, scheduled_at, started_at, finished_at, status, reason,
                concurrency, dial_record_id, time_slot, attempt, cancelled_by, cancel_reason, operator, created_at
            ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)""",
            (
                run_id,
                run["plan_id"],
                run["target_id"],
                run.get("target_name", ""),
                run.get("scheduled_at"),
                run.get("started_at"),
                run.get("finished_at"),
                run.get("status", "running"),
                run.get("reason", ""),
                int(run.get("concurrency") or 1),
                run.get("dial_record_id"),
                run.get("time_slot", ""),
                int(run.get("attempt") or 1),
                run.get("cancelled_by", ""),
                run.get("cancel_reason", ""),
                run.get("operator", "local"),
                now_iso(),
            ),
        )
        row = await self.db.fetchone("SELECT * FROM plan_runs WHERE id=?", (run_id,))
        return row or {}

    async def update_run(self, run_id: str, patch: dict) -> None:
        allowed = {
            "started_at",
            "finished_at",
            "status",
            "reason",
            "dial_record_id",
            "time_slot",
            "attempt",
            "cancelled_by",
            "cancel_reason",
            "operator",
        }
        sets = []
        values = []
        for key, value in patch.items():
            if key in allowed:
                sets.append(f"{key}=?")
                values.append(value)
        if not sets:
            return
        values.append(run_id)
        await self.db.execute(f"UPDATE plan_runs SET {','.join(sets)} WHERE id=?", values)

    async def list_runs(self, plan_id: str, limit: int = 50, offset: int = 0) -> tuple[list[dict], int]:
        total_row = await self.db.fetchone("SELECT COUNT(*) AS c FROM plan_runs WHERE plan_id=?", (plan_id,))
        total = int(total_row["c"]) if total_row else 0
        rows = await self.db.fetchall(
            "SELECT * FROM plan_runs WHERE plan_id=? ORDER BY created_at DESC LIMIT ? OFFSET ?",
            (plan_id, int(limit), int(offset)),
        )
        return rows, total
