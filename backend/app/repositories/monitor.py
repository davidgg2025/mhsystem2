from __future__ import annotations

import json
import uuid

from ..core.timeutil import now_iso
from ..db.database import Database

SAMPLE_JSON = ("metrics_json", "derived_json", "score_detail_json")
EVENT_JSON = ("detail_json",)


def _decode_sample(row: dict | None) -> dict | None:
    if row is None:
        return None
    out = dict(row)
    for field in SAMPLE_JSON:
        key = field[:-5]
        try:
            out[key] = json.loads(out.pop(field, "{}") or "{}")
        except Exception:
            out[key] = {}
            out.pop(field, None)
    for field in ("health_ok", "inference_ok", "during_stress"):
        if out.get(field) is not None:
            out[field] = bool(out[field])
    return out


def _decode_event(row: dict | None) -> dict | None:
    if row is None:
        return None
    out = dict(row)
    for field in EVENT_JSON:
        key = field[:-5]
        try:
            out[key] = json.loads(out.pop(field, "{}") or "{}")
        except Exception:
            out[key] = {}
            out.pop(field, None)
    out["during_stress"] = bool(out.get("during_stress"))
    return out


class MonitorRepository:
    def __init__(self, db: Database):
        self.db = db

    # ---------------- 样本 ----------------
    async def add_sample(self, sample: dict) -> dict:
        await self.db.execute(
            """INSERT INTO monitor_samples (
                target_id, ts, time_slot, health_ok, health_latency_ms, inference_ok, inference_latency_ms,
                metrics_json, derived_json, score, status, score_detail_json, during_stress, created_at
            ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)""",
            (
                sample["target_id"],
                sample["ts"],
                sample.get("time_slot", ""),
                None if sample.get("health_ok") is None else (1 if sample["health_ok"] else 0),
                sample.get("health_latency_ms"),
                None if sample.get("inference_ok") is None else (1 if sample["inference_ok"] else 0),
                sample.get("inference_latency_ms"),
                json.dumps(sample.get("metrics") or {}, ensure_ascii=False),
                json.dumps(sample.get("derived") or {}, ensure_ascii=False),
                sample.get("score"),
                sample.get("status", ""),
                json.dumps(sample.get("score_detail") or {}, ensure_ascii=False),
                1 if sample.get("during_stress") else 0,
                now_iso(),
            ),
        )
        row = await self.db.fetchone("SELECT * FROM monitor_samples ORDER BY id DESC LIMIT 1")
        return _decode_sample(row)  # type: ignore[return-value]

    async def list_samples(
        self,
        *,
        target_id: str | None = None,
        since: str | None = None,
        until: str | None = None,
        limit: int = 2000,
        order: str = "asc",
    ) -> list[dict]:
        where = []
        params: list = []
        if target_id:
            where.append("target_id=?")
            params.append(target_id)
        if since:
            where.append("ts>=?")
            params.append(since)
        if until:
            where.append("ts<=?")
            params.append(until)
        clause = (" WHERE " + " AND ".join(where)) if where else ""
        direction = "ASC" if order == "asc" else "DESC"
        rows = await self.db.fetchall(
            f"SELECT * FROM monitor_samples{clause} ORDER BY ts {direction}, id {direction} LIMIT ?",
            [*params, int(limit)],
        )
        return [_decode_sample(r) for r in rows]  # type: ignore[misc]

    async def latest_sample(self, target_id: str) -> dict | None:
        return _decode_sample(
            await self.db.fetchone(
                "SELECT * FROM monitor_samples WHERE target_id=? ORDER BY id DESC LIMIT 1", (target_id,)
            )
        )

    async def count_samples(self, target_id: str, since: str | None = None) -> int:
        if since:
            row = await self.db.fetchone(
                "SELECT COUNT(*) AS c FROM monitor_samples WHERE target_id=? AND ts>=?", (target_id, since)
            )
        else:
            row = await self.db.fetchone("SELECT COUNT(*) AS c FROM monitor_samples WHERE target_id=?", (target_id,))
        return int(row["c"]) if row else 0

    async def minute_rollup(self, target_id: str, since: str, until: str | None = None) -> list[dict]:
        """按 1 分钟桶聚合原始样本（用于长时间范围降采样查询），并展开绘图指标字段。"""
        where = ["target_id=?", "ts>=?"]
        params: list = [target_id, since]
        if until:
            where.append("ts<=?")
            params.append(until)

        def m(key: str) -> str:
            return f"json_extract(metrics_json, '$.{key}')"

        def d(path: str) -> str:
            return f"json_extract(derived_json, '$.{path}')"

        def avg(expr: str) -> str:
            return f"AVG(CAST(({expr}) AS REAL))"

        gen_tps = f"COALESCE({d('generation_tps')}, {m('avg_generation_throughput_toks_per_s')})"
        ttft_avg = f"COALESCE({m('ttft_avg_s')}, {d('server.histograms.time_to_first_token_seconds.avg')})"
        itl_avg = f"COALESCE({m('itl_avg_s')}, {d('server.histograms.inter_token_latency_seconds.avg')})"
        e2e_avg = f"COALESCE({m('e2e_latency_avg_s')}, {d('server.histograms.e2e_request_latency_seconds.avg')})"
        tpot_avg = (
            f"COALESCE({m('time_per_output_token_avg_s')}, {m('request_time_per_output_token_avg_s')}, "
            f"{d('server.histograms.time_per_output_token_seconds.avg')})"
        )
        http_avg = f"COALESCE({m('http_request_duration_avg_s')}, {d('server.http.request_duration_avg_s')})"
        rss = f"COALESCE({m('process_resident_memory_bytes')}, {d('server.process.resident_memory_bytes')})"
        fds = f"COALESCE({m('process_open_fds')}, {d('server.process.open_fds')})"
        columns = [
            "substr(ts, 1, 16) AS bucket",
            "COUNT(*) AS sample_count",
            "AVG(score) AS score",
            "MIN(score) AS min_score",
            "MAX(score) AS max_score",
            "AVG(CASE WHEN health_ok THEN 1.0 ELSE 0.0 END) AS health_ok_ratio",
            "AVG(health_latency_ms) AS health_latency_ms",
            "MAX(during_stress) AS during_stress",
            f"{avg(m('num_requests_running'))} AS num_requests_running",
            f"{avg(m('num_requests_waiting'))} AS num_requests_waiting",
            f"{avg(m('kv_cache_usage_perc'))} AS kv_cache_usage_perc",
            f"{avg(m('avg_generation_throughput_toks_per_s'))} AS avg_generation_throughput_toks_per_s",
            f"{avg(gen_tps)} AS generation_tps",
            f"{avg(d('request_qps'))} AS request_qps",
            f"{avg(ttft_avg)} AS ttft_avg_s",
            f"{avg(d('server.histograms.time_to_first_token_seconds.p95'))} AS ttft_p95_s",
            f"{avg(itl_avg)} AS itl_avg_s",
            f"{avg(d('server.histograms.inter_token_latency_seconds.p95'))} AS itl_p95_s",
            f"{avg(e2e_avg)} AS e2e_latency_avg_s",
            f"{avg(d('server.histograms.e2e_request_latency_seconds.p95'))} AS e2e_p95_s",
            f"{avg(tpot_avg)} AS tpot_avg_s",
            f"{avg(m('request_prompt_tokens_avg'))} AS prompt_tokens_avg",
            f"{avg(m('request_generation_tokens_avg'))} AS generation_tokens_avg",
            f"{avg(m('iteration_tokens_avg'))} AS iteration_tokens_avg",
            f"{avg(m('prefix_cache_hit_rate_pct'))} AS prefix_cache_hit_rate_pct",
            f"{avg(m('request_success_total'))} AS request_success_total",
            f"{avg(m('num_preemptions_total'))} AS preemptions_total",
            f"{avg(m('external_prefix_cache_hits_total'))} AS external_cache_hits_total",
            f"{avg(m('mm_cache_hits_total'))} AS mm_cache_hits_total",
            f"{avg(m('http_requests_total'))} AS http_requests_total",
            f"{avg(http_avg)} AS http_duration_avg_s",
            f"{avg(rss)} AS process_rss_bytes",
            f"{avg(fds)} AS open_fds",
            f"{avg(m('engine_sleep_state'))} AS engine_sleep_state",
            f"{avg(m('cache_block_size'))} AS cache_block_size",
        ]
        rows = await self.db.fetchall(
            f"""SELECT {', '.join(columns)}
                FROM monitor_samples
                WHERE {' AND '.join(where)}
                GROUP BY bucket ORDER BY bucket ASC""",
            params,
        )
        out = []
        for row in rows:
            item = dict(row)
            item["ts"] = item.get("bucket")
            item["status"] = None
            item["during_stress"] = bool(item.get("during_stress"))
            out.append(item)
        return out

    async def purge_samples(self, before: str) -> int:
        row = await self.db.fetchone("SELECT COUNT(*) AS c FROM monitor_samples WHERE ts<?", (before,))
        count = int(row["c"]) if row else 0
        await self.db.execute("DELETE FROM monitor_samples WHERE ts<?", (before,))
        return count

    async def upsert_rollup(self, target_id: str, bucket: str, data: dict) -> None:
        await self.db.execute(
            """INSERT INTO monitor_rollups (
                target_id, bucket, sample_count, avg_score, min_score, max_score,
                health_ok_ratio, metrics_json, created_at
            ) VALUES (?,?,?,?,?,?,?,?,?)
            ON CONFLICT(target_id, bucket) DO UPDATE SET
                sample_count=excluded.sample_count,
                avg_score=excluded.avg_score,
                min_score=excluded.min_score,
                max_score=excluded.max_score,
                health_ok_ratio=excluded.health_ok_ratio,
                metrics_json=excluded.metrics_json,
                created_at=excluded.created_at""",
            (
                target_id,
                bucket,
                int(data.get("sample_count") or 0),
                data.get("avg_score"),
                data.get("min_score"),
                data.get("max_score"),
                data.get("health_ok_ratio"),
                json.dumps(data.get("metrics") or {}, ensure_ascii=False),
                now_iso(),
            ),
        )

    async def list_rollups(self, target_id: str, since: str) -> list[dict]:
        rows = await self.db.fetchall(
            "SELECT * FROM monitor_rollups WHERE target_id=? AND bucket>=? ORDER BY bucket ASC",
            (target_id, since[:16]),
        )
        out = []
        for row in rows:
            item = dict(row)
            try:
                item["metrics"] = json.loads(item.pop("metrics_json", "{}") or "{}")
            except Exception:
                item["metrics"] = {}
            item.setdefault("ts", item.get("bucket"))
            out.append(item)
        return out

    async def purge_rollups(self, before: str) -> int:
        row = await self.db.fetchone("SELECT COUNT(*) AS c FROM monitor_rollups WHERE bucket<?", (before[:16],))
        count = int(row["c"]) if row else 0
        await self.db.execute("DELETE FROM monitor_rollups WHERE bucket<?", (before[:16],))
        return count

    # ---------------- 事件 ----------------
    async def create_event(self, event: dict) -> dict:
        event_id = event.get("id") or uuid.uuid4().hex
        await self.db.execute(
            """INSERT INTO monitor_events (
                id, target_id, target_name, kind, severity, status, title, detail_json,
                started_at, ended_at, duration_sec, during_stress, time_slot, created_at
            ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)""",
            (
                event_id,
                event["target_id"],
                event.get("target_name", ""),
                event["kind"],
                event.get("severity", "warning"),
                event.get("status", "open"),
                event["title"],
                json.dumps(event.get("detail") or {}, ensure_ascii=False),
                event["started_at"],
                event.get("ended_at"),
                event.get("duration_sec"),
                1 if event.get("during_stress") else 0,
                event.get("time_slot", ""),
                now_iso(),
            ),
        )
        return await self.get_event(event_id)  # type: ignore[return-value]

    async def get_event(self, event_id: str) -> dict | None:
        return _decode_event(await self.db.fetchone("SELECT * FROM monitor_events WHERE id=?", (event_id,)))

    async def open_event(self, target_id: str, kind: str) -> dict | None:
        return _decode_event(
            await self.db.fetchone(
                "SELECT * FROM monitor_events WHERE target_id=? AND kind=? AND status='open' ORDER BY started_at DESC LIMIT 1",
                (target_id, kind),
            )
        )

    async def update_event(self, event_id: str, patch: dict) -> dict | None:
        allowed = {
            "severity",
            "status",
            "title",
            "started_at",
            "ended_at",
            "duration_sec",
            "during_stress",
            "time_slot",
        }
        sets = []
        values = []
        for key, value in patch.items():
            if key == "detail":
                sets.append("detail_json=?")
                values.append(json.dumps(value or {}, ensure_ascii=False))
            elif key in allowed:
                if key == "during_stress":
                    value = 1 if value else 0
                sets.append(f"{key}=?")
                values.append(value)
        if not sets:
            return await self.get_event(event_id)
        values.append(event_id)
        await self.db.execute(f"UPDATE monitor_events SET {','.join(sets)} WHERE id=?", values)
        return await self.get_event(event_id)

    async def list_events(
        self,
        *,
        target_id: str | None = None,
        status: str | None = None,
        kind: str | None = None,
        severity: str | None = None,
        since: str | None = None,
        limit: int = 100,
        offset: int = 0,
    ) -> tuple[list[dict], int]:
        where = []
        params: list = []
        if target_id:
            where.append("target_id=?")
            params.append(target_id)
        if status:
            where.append("status=?")
            params.append(status)
        if kind:
            where.append("kind=?")
            params.append(kind)
        if severity:
            where.append("severity=?")
            params.append(severity)
        if since:
            where.append("started_at>=?")
            params.append(since)
        clause = (" WHERE " + " AND ".join(where)) if where else ""
        total_row = await self.db.fetchone(f"SELECT COUNT(*) AS c FROM monitor_events{clause}", params)
        total = int(total_row["c"]) if total_row else 0
        rows = await self.db.fetchall(
            f"SELECT * FROM monitor_events{clause} ORDER BY started_at DESC LIMIT ? OFFSET ?",
            [*params, int(limit), int(offset)],
        )
        return [_decode_event(r) for r in rows], total  # type: ignore[misc]

    async def purge_events(self, before: str) -> int:
        row = await self.db.fetchone(
            "SELECT COUNT(*) AS c FROM monitor_events WHERE status='closed' AND ended_at IS NOT NULL AND ended_at<?",
            (before,),
        )
        count = int(row["c"]) if row else 0
        await self.db.execute(
            "DELETE FROM monitor_events WHERE status='closed' AND ended_at IS NOT NULL AND ended_at<?", (before,)
        )
        return count
