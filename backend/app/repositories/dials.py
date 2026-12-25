from __future__ import annotations

import json

from ..db.database import Database

JSON_FIELDS = (
    "error_summary_json",
    "server_metrics_before_json",
    "server_metrics_after_json",
    "requests_json",
    "diagnostics_json",
    "image_ids_json",
)


def _decode(row: dict | None, include_requests: bool = True, include_details: bool = True) -> dict | None:
    if row is None:
        return None
    out = dict(row)
    for f in JSON_FIELDS:
        key = f[:-5]
        raw = out.pop(f, None)
        if key == "requests" and not include_requests:
            continue
        if not include_details:
            continue
        try:
            out[key] = json.loads(raw) if raw else ([] if f in ("requests_json", "diagnostics_json", "image_ids_json") else {})
        except Exception:
            out[key] = [] if f in ("requests_json", "diagnostics_json", "image_ids_json") else {}
    out["stream"] = bool(out.get("stream"))
    out["ignore_eos"] = bool(out.get("ignore_eos"))
    out["theoretical_hit_rate_estimated"] = bool(out.get("theoretical_hit_rate_estimated"))
    out["gpu_count_confirmed"] = bool(out.get("gpu_count_confirmed"))
    return out


COLUMNS = [
    "id",
    "target_id",
    "target_name",
    "model_name",
    "gpu_count",
    "gpu_count_confirmed",
    "concurrency",
    "stream",
    "cache_scenario",
    "target_hit_rate",
    "theoretical_hit_rate",
    "actual_hit_rate",
    "actual_hit_rate_source",
    "theoretical_hit_rate_estimated",
    "prometheus_hit_rate",
    "deviation_pp",
    "status",
    "success_count",
    "total_count",
    "success_rate",
    "qps",
    "duration_ms",
    "ttft_p50_ms",
    "ttft_p95_ms",
    "ttft_p99_ms",
    "tpot_p50_ms",
    "tpot_p95_ms",
    "tpot_p99_ms",
    "e2e_p50_ms",
    "e2e_p95_ms",
    "e2e_p99_ms",
    "prompt_tokens_total",
    "completion_tokens_total",
    "cached_tokens_total",
    "cached_tokens_samples",
    "generation_tps",
    "per_gpu_gen_tps",
    "per_gpu_prompt_tps",
    "per_gpu_rps",
    "time_slot",
    "trigger_source",
    "image_count",
    "image_bytes",
    "image_ids_json",
    "input_tokens_target",
    "max_tokens",
    "temperature",
    "ignore_eos",
    "warmup_count",
    "block_size",
    "token_source",
    "error_summary_json",
    "server_metrics_before_json",
    "server_metrics_after_json",
    "requests_json",
    "diagnostics_json",
    "created_at",
]

JSON_COLUMNS = set(JSON_FIELDS)

# 列表/卡片/趋势关联只需要的轻量字段；完整请求明细、服务端快照与诊断在详情接口按需读取。
SUMMARY_COLUMNS = [
    "id",
    "target_id",
    "target_name",
    "model_name",
    "concurrency",
    "stream",
    "cache_scenario",
    "target_hit_rate",
    "theoretical_hit_rate",
    "actual_hit_rate",
    "actual_hit_rate_source",
    "theoretical_hit_rate_estimated",
    "deviation_pp",
    "status",
    "success_count",
    "total_count",
    "success_rate",
    "ttft_p95_ms",
    "tpot_p95_ms",
    "e2e_p95_ms",
    "per_gpu_gen_tps",
    "time_slot",
    "trigger_source",
    "created_at",
]


class DialRepository:
    def __init__(self, db: Database):
        self.db = db

    async def create(self, record: dict) -> dict:
        values = []
        for col in COLUMNS:
            val = record.get(col)
            if col in JSON_COLUMNS:
                alt = col[:-5]  # 去掉 "_json" 后缀，兼容服务层传入的字段名
                if val is None and alt in record:
                    val = record.get(alt)
                if val is None:
                    val = [] if col in ("requests_json", "diagnostics_json", "image_ids_json") else {}
                val = json.dumps(val, ensure_ascii=False)
            elif isinstance(val, bool):
                val = 1 if val else 0
            values.append(val)
        placeholders = ",".join("?" for _ in COLUMNS)
        await self.db.execute(
            f"INSERT INTO dial_records ({','.join(COLUMNS)}) VALUES ({placeholders})", values
        )
        return await self.get(record["id"])  # type: ignore[return-value]

    async def get(self, record_id: str) -> dict | None:
        return _decode(await self.db.fetchone("SELECT * FROM dial_records WHERE id=?", (record_id,)))

    async def list(
        self,
        target_id: str | None = None,
        time_slot: str | None = None,
        status: str | None = None,
        keyword: str | None = None,
        limit: int = 50,
        offset: int = 0,
        include_requests: bool = False,
        summary: bool = False,
    ) -> tuple[list[dict], int]:
        where = []
        params: list = []
        if target_id:
            where.append("target_id=?")
            params.append(target_id)
        if time_slot:
            where.append("time_slot=?")
            params.append(time_slot)
        if status:
            where.append("status=?")
            params.append(status)
        if keyword and keyword.strip():
            # 目标名/模型名模糊匹配；转义 LIKE 通配符，避免用户输入的 % _ 变成通配
            escaped = keyword.strip().replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
            pattern = f"%{escaped}%"
            where.append("(target_name LIKE ? ESCAPE '\\' OR model_name LIKE ? ESCAPE '\\')")
            params.extend([pattern, pattern])
        clause = (" WHERE " + " AND ".join(where)) if where else ""
        total_row = await self.db.fetchone(f"SELECT COUNT(*) AS c FROM dial_records{clause}", params)
        total = int(total_row["c"]) if total_row else 0
        columns = ",".join(SUMMARY_COLUMNS) if summary else "*"
        rows = await self.db.fetchall(
            f"SELECT {columns} FROM dial_records{clause} ORDER BY created_at DESC LIMIT ? OFFSET ?",
            [*params, int(limit), int(offset)],
        )
        return [
            _decode(r, include_requests=include_requests, include_details=not summary) for r in rows
        ], total

    async def delete(self, record_id: str) -> bool:
        existing = await self.get(record_id)
        if existing is None:
            return False
        await self.db.execute("DELETE FROM dial_records WHERE id=?", (record_id,))
        return True

    async def latest_for_target(self, target_id: str) -> dict | None:
        columns = ",".join(SUMMARY_COLUMNS)
        row = await self.db.fetchone(
            f"SELECT {columns} FROM dial_records WHERE target_id=? ORDER BY created_at DESC LIMIT 1",
            (target_id,),
        )
        return _decode(row, include_requests=False, include_details=False)

    async def slo_window(
        self, since: str, *, target_id: str | None = None, limit: int = 2000
    ) -> list[dict]:
        """统计窗口内拨测的最小子集：只取 SLO 判定需要的列。"""
        clause = " WHERE created_at>=?"
        params: list = [since]
        if target_id:
            clause += " AND target_id=?"
            params.append(target_id)
        rows = await self.db.fetchall(
            f"""SELECT target_id, status, created_at, success_rate, ttft_p95_ms, tpot_p95_ms, e2e_p95_ms
               FROM dial_records{clause} ORDER BY created_at DESC LIMIT ?""",
            [*params, int(limit)],
        )
        return [dict(row) for row in rows]

    async def model_window(self, since: str, *, target_id: str | None = None, limit: int = 5000) -> list[dict]:
        """模型版本对比所需的最小子集：窗口内按创建时间倒序取最近 limit 条。"""
        clause = " WHERE created_at>=?"
        params: list = [since]
        if target_id:
            clause += " AND target_id=?"
            params.append(target_id)
        rows = await self.db.fetchall(
            f"""SELECT target_id, target_name, model_name, status, success_count, total_count,
                ttft_p95_ms, tpot_p95_ms, e2e_p95_ms, per_gpu_gen_tps,
                actual_hit_rate, cached_tokens_total, cached_tokens_samples, prompt_tokens_total, created_at
                FROM dial_records{clause} ORDER BY created_at DESC LIMIT ?""",
            [*params, int(limit)],
        )
        return [dict(row) for row in rows]

    async def trend(
        self,
        target_id: str | None,
        since: str | None,
        limit: int = 500,
        *,
        time_slot: str | None = None,
        status: str | None = None,
        keyword: str | None = None,
    ) -> list[dict]:
        where = []
        params: list = []
        if target_id:
            where.append("target_id=?")
            params.append(target_id)
        if since:
            where.append("created_at>=?")
            params.append(since)
        if time_slot:
            where.append("time_slot=?")
            params.append(time_slot)
        if status:
            where.append("status=?")
            params.append(status)
        if keyword and keyword.strip():
            escaped = keyword.strip().replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
            pattern = f"%{escaped}%"
            where.append("(target_name LIKE ? ESCAPE '\\' OR model_name LIKE ? ESCAPE '\\')")
            params.extend([pattern, pattern])
        clause = (" WHERE " + " AND ".join(where)) if where else ""
        rows = await self.db.fetchall(
            f"""SELECT id, target_id, target_name, concurrency, stream, cache_scenario,
                success_rate, qps, ttft_p95_ms, tpot_p95_ms, e2e_p95_ms,
                theoretical_hit_rate, actual_hit_rate, actual_hit_rate_source,
                deviation_pp, status, time_slot, created_at
                FROM dial_records{clause} ORDER BY created_at DESC, id DESC LIMIT ?""",
            [*params, int(limit)],
        )
        # 先取最新 N 条，再反转为时间升序，满足前端折线图从左到右的时间轴
        rows.reverse()
        return rows

    async def mark_running_interrupted(self) -> int:
        rows = await self.db.fetchall("SELECT id FROM dial_records WHERE status IN ('running','queued')")
        for r in rows:
            await self.db.execute(
                "UPDATE dial_records SET status='interrupted', diagnostics_json=? WHERE id=?",
                (json.dumps(["服务进程重启，该拨测任务已中断"], ensure_ascii=False), r["id"]),
            )
        return len(rows)
