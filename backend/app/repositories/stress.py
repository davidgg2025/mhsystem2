from __future__ import annotations

import json

from ..db.database import Database

JSON_FIELDS = (
    "config_json",
    "summary_json",
    "timeseries_json",
    "server_metrics_json",
    "diagnostics_json",
    "recommendation_json",
    "children_json",
    "circuit_breaker_json",
)
JSON_DEFAULTS = {
    "config_json": {},
    "summary_json": {},
    "timeseries_json": [],
    "server_metrics_json": {},
    "diagnostics_json": [],
    "recommendation_json": {},
    "children_json": [],
    "circuit_breaker_json": {},
}
BOOL_FIELDS = ("gpu_count_confirmed", "sample_sufficient", "degraded")


def _decode(row: dict | None) -> dict | None:
    if row is None:
        return None
    out = dict(row)
    for field in JSON_FIELDS:
        key = field[:-5]
        raw = out.pop(field, None)
        try:
            out[key] = json.loads(raw) if raw else JSON_DEFAULTS[field]
        except Exception:
            out[key] = JSON_DEFAULTS[field]
    for field in BOOL_FIELDS:
        out[field] = bool(out.get(field))
    return out


COLUMNS = (
    "id",
    "kind",
    "parent_id",
    "queue_index",
    "name",
    "target_id",
    "target_name",
    "model_name",
    "gpu_count",
    "gpu_count_confirmed",
    "status",
    "config_json",
    "summary_json",
    "timeseries_json",
    "server_metrics_json",
    "diagnostics_json",
    "recommendation_json",
    "children_json",
    "sample_count",
    "sample_sufficient",
    "degraded",
    "circuit_breaker_json",
    "error_message",
    "concurrency",
    "input_tokens",
    "max_tokens",
    "hit_rate",
    "duration_sec",
    "started_at",
    "finished_at",
    "created_at",
    "time_slot",
    "report_html_path",
    "report_csv_path",
)


NOT_NULL_DEFAULTS = {
    "kind": "single",
    "queue_index": 0,
    "name": "",
    "target_name": "",
    "model_name": "",
    "gpu_count": 1,
    "status": "queued",
    "sample_count": 0,
    "error_message": "",
    "concurrency": 1,
    "time_slot": "",
    "report_html_path": "",
    "report_csv_path": "",
}


def _to_db_value(col: str, value):
    if value is None and col in NOT_NULL_DEFAULTS:
        value = NOT_NULL_DEFAULTS[col]
    if col in JSON_FIELDS:
        if value is None:
            value = JSON_DEFAULTS[col]
        return json.dumps(value, ensure_ascii=False)
    if col in BOOL_FIELDS:
        return 1 if value else 0
    return value


class StressRepository:
    def __init__(self, db: Database):
        self.db = db

    async def create(self, record: dict) -> dict:
        values = [_to_db_value(col, record.get(col) if col not in JSON_FIELDS else record.get(col) or record.get(col[:-5])) for col in COLUMNS]
        placeholders = ",".join("?" for _ in COLUMNS)
        await self.db.execute(
            f"INSERT INTO stress_tasks ({','.join(COLUMNS)}) VALUES ({placeholders})", values
        )
        result = await self.get(record["id"])
        assert result is not None
        return result

    async def update(self, task_id: str, patch: dict) -> dict | None:
        if not patch:
            return await self.get(task_id)
        sets = []
        values = []
        for key, value in patch.items():
            col = f"{key}_json" if f"{key}_json" in JSON_FIELDS else key
            if col not in COLUMNS:
                continue
            sets.append(f"{col}=?")
            values.append(_to_db_value(col, value))
        if not sets:
            return await self.get(task_id)
        values.append(task_id)
        await self.db.execute(f"UPDATE stress_tasks SET {','.join(sets)} WHERE id=?", values)
        return await self.get(task_id)

    async def get(self, task_id: str, include_timeseries: bool = True) -> dict | None:
        task = _decode(await self.db.fetchone("SELECT * FROM stress_tasks WHERE id=?", (task_id,)))
        if task is not None and not include_timeseries:
            task["timeseries"] = []
        return task

    async def list(
        self,
        *,
        kind: str | None = None,
        parent_id: str | None = None,
        target_id: str | None = None,
        status: str | None = None,
        keyword: str | None = None,
        limit: int = 50,
        offset: int = 0,
    ) -> tuple[list[dict], int]:
        where = []
        params: list = []
        for col, value in (("kind", kind), ("parent_id", parent_id), ("target_id", target_id), ("status", status)):
            if value:
                where.append(f"{col}=?")
                params.append(value)
        if keyword and keyword.strip():
            # 名称/目标/模型模糊匹配；转义 LIKE 通配符，避免用户输入的 % _ 变成通配
            escaped = keyword.strip().replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
            pattern = f"%{escaped}%"
            where.append(
                "(name LIKE ? ESCAPE '\\' OR target_name LIKE ? ESCAPE '\\' OR model_name LIKE ? ESCAPE '\\')"
            )
            params.extend([pattern, pattern, pattern])
        clause = (" WHERE " + " AND ".join(where)) if where else ""
        total_row = await self.db.fetchone(f"SELECT COUNT(*) AS c FROM stress_tasks{clause}", params)
        total = int(total_row["c"]) if total_row else 0
        rows = await self.db.fetchall(
            f"SELECT * FROM stress_tasks{clause} ORDER BY created_at DESC, queue_index ASC LIMIT ? OFFSET ?",
            [*params, int(limit), int(offset)],
        )
        items = []
        for row in rows:
            item = _decode(row)
            assert item is not None
            item["timeseries"] = []
            item["server_metrics"] = {}
            items.append(item)
        return items, total

    async def delete(self, task_id: str) -> bool:
        existing = await self.get(task_id)
        if existing is None:
            return False
        await self.db.execute("DELETE FROM stress_tasks WHERE id=? OR parent_id=?", (task_id, task_id))
        return True

    async def mark_running_interrupted(self) -> int:
        rows = await self.db.fetchall("SELECT id FROM stress_tasks WHERE status IN ('running','queued')")
        for row in rows:
            await self.db.execute(
                "UPDATE stress_tasks SET status='interrupted', error_message=?, finished_at=? WHERE id=?",
                ("服务进程重启，该压测任务已中断，可一键复跑", None, row["id"]),
            )
        return len(rows)
