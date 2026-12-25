"""运营概览聚合：把已有的监测/异常数据变成管理者能读的结论。

设计约束：
- 只读，不改任何表结构，不写数据。
- 样本不足返回 None 并在 note 里说明，绝不把「没有数据」显示成 0。
- 压测样本会污染可用性统计（已知架构问题），统计时排除。
- 口径随响应返回，避免使用者误读。
"""

from __future__ import annotations

import statistics
from collections import defaultdict
from datetime import timedelta

from ..core.timeutil import now_iso, now_local, parse_iso

MIN_SAMPLES = 30
MIN_MTTR_CASES = 3
AVAILABLE_STATUSES = ("healthy", "degraded")
UNAVAILABLE_STATUSES = ("abnormal", "offline")

SLA_NOTE = (
    "口径：status ∈ {healthy, degraded} 计为可用；abnormal/offline 计为不可用；"
    "learning 与压测期间样本不计入分母；有效样本 < 30 时不给出百分比。"
)
MTTR_NOTE = (
    "口径：窗口内首次发生且已解决的异常，resolved_at - first_seen_at 的中位数；"
    "少于 3 个样本时不给出数值。"
)
CAPACITY_NOTE = (
    "口径：按目标取最新监测样本的 KV Cache 占用率，余量 = 100 - 占用率；"
    "空载样本的吞吐不代表业务体验，仅标注不作为容量结论。"
)


def _num(value) -> float | None:
    try:
        if value is None or isinstance(value, bool):
            return None
        result = float(value)
        return result if result == result and abs(result) != float("inf") else None
    except (TypeError, ValueError):
        return None


def _rounded(value: float | None, digits: int = 2) -> float | None:
    return None if value is None else round(value, digits)


def _parse_ts(value) :
    """parse_iso 对空串会抛异常；聚合层必须容忍脏数据。"""
    if not value:
        return None
    try:
        return parse_iso(str(value))
    except (ValueError, TypeError):
        return None


class OperationsService:
    """把监测样本与异常记录聚合为 SLA / 可用性 / MTTR / 容量概览。"""

    def __init__(self, incidents_repo, monitor_repo):
        self.incidents = incidents_repo
        self.monitor = monitor_repo

    async def overview(
        self,
        *,
        days: int = 30,
        target_id: str | None = None,
        since: str | None = None,
        until: str | None = None,
    ) -> dict:
        days = max(1, min(int(days or 30), 90))
        end_dt = _parse_ts(until) or now_local()
        since_dt = _parse_ts(since) or (end_dt - timedelta(days=days))
        since = since_dt.isoformat(timespec="seconds")
        until_iso = end_dt.isoformat(timespec="seconds")
        tid = str(target_id or "") or None

        incidents, _ = await self.incidents.list(limit=5000, target_id=tid)
        in_window = []
        for item in incidents:
            first = _parse_ts(item.get("first_seen_at"))
            if first is not None and since_dt <= first < end_dt:
                in_window.append((item, first))

        resolved_hours: list[float] = []
        by_severity: dict[str, int] = defaultdict(int)
        by_target: dict[str, int] = defaultdict(int)
        open_count = 0
        for item, _ in in_window:
            sev = str(item.get("severity") or "unknown")
            by_severity[sev] += 1
            name = str(item.get("target_name") or item.get("target_id") or "未指定")
            by_target[name] += 1
            status = str(item.get("status") or "")
            if status in ("open", "acknowledged", "in_progress"):
                open_count += 1
            resolved_at = _parse_ts(item.get("resolved_at"))
            first_at = _parse_ts(item.get("first_seen_at"))
            if resolved_at is not None and first_at is not None and resolved_at >= first_at:
                resolved_hours.append((resolved_at - first_at).total_seconds() / 3600)

        mttr_hours = (
            _rounded(statistics.median(resolved_hours))
            if len(resolved_hours) >= MIN_MTTR_CASES
            else None
        )

        samples = await self.monitor.list_samples(
            target_id=tid, since=since, limit=20000, order="asc"
        )
        samples = [
            s for s in samples
            if (ts := _parse_ts(s.get("ts"))) is not None and ts < end_dt
        ]
        excluded_stress = sum(1 for s in samples if s.get("during_stress"))
        normal = [s for s in samples if not s.get("during_stress")]
        counted = [s for s in normal if str(s.get("status") or "") != "learning"]
        excluded_learning = len(normal) - len(counted)
        available = sum(1 for s in counted if str(s.get("status") or "") in AVAILABLE_STATUSES)
        unavailable = sum(
            1 for s in counted if str(s.get("status") or "") in UNAVAILABLE_STATUSES
        )
        sufficient = len(counted) >= MIN_SAMPLES
        availability_pct = (
            _rounded(available / len(counted) * 100) if counted and sufficient else None
        )

        by_day: dict[str, dict] = defaultdict(lambda: {"available": 0, "counted": 0, "incidents": 0})
        for sample in counted:
            ts = str(sample.get("ts") or "")[:10]
            if not ts:
                continue
            bucket = by_day[ts]
            bucket["counted"] += 1
            if str(sample.get("status") or "") in AVAILABLE_STATUSES:
                bucket["available"] += 1
        for item, first in in_window:
            bucket = by_day[first.isoformat()[:10]]
            bucket["incidents"] += 1
        trend = []
        for day in sorted(by_day):
            bucket = by_day[day]
            trend.append(
                {
                    "date": day,
                    "availability_pct": (
                        _rounded(bucket["available"] / bucket["counted"] * 100)
                        if bucket["counted"] >= MIN_SAMPLES
                        else None
                    ),
                    "sample_count": bucket["counted"],
                    "incidents": bucket["incidents"],
                }
            )

        capacity = await self._capacity(samples, tid)

        return {
            "days": days,
            "since": since,
            "until": until_iso,
            "generated_at": now_iso(),
            "scope": {"target_id": tid or "", "all_targets": tid is None},
            "sla": {
                "availability_pct": availability_pct,
                "available_samples": available,
                "unavailable_samples": unavailable,
                "counted_samples": len(counted),
                "excluded_stress_samples": excluded_stress,
                "excluded_learning_samples": excluded_learning,
                "sample_sufficient": sufficient,
                "min_samples": MIN_SAMPLES,
                "note": SLA_NOTE,
            },
            "incidents": {
                "total": len(in_window),
                "open": open_count,
                "resolved": len(resolved_hours),
                "mttr_hours": mttr_hours,
                "mttr_sample_count": len(resolved_hours),
                "by_severity": dict(sorted(by_severity.items())),
                "by_target": dict(sorted(by_target.items(), key=lambda kv: -kv[1])),
                "note": MTTR_NOTE,
            },
            "capacity": capacity,
            "trend": trend,
            "data_quality": {
                "sample_count": len(samples),
                "counted_sample_count": len(counted),
                "note": "样本不足或缺失时数值为 null，不按 0 处理；趋势按自然日聚合。",
            },
        }

    async def _capacity(self, samples: list[dict], target_id: str | None) -> dict:
        latest: dict[str, dict] = {}
        for sample in samples:
            tid = str(sample.get("target_id") or "")
            if not tid:
                continue
            if target_id and tid != target_id:
                continue
            latest[tid] = sample

        if not latest:
            return {
                "kv_usage_pct": None,
                "kv_headroom_pct": None,
                "queue_waiting": None,
                "load_state": None,
                "idle_only": False,
                "by_target": [],
                "note": "窗口内无监测样本，容量数据不可用。",
            }

        by_target = []
        for tid, sample in sorted(latest.items()):
            derived = sample.get("derived") if isinstance(sample.get("derived"), dict) else {}
            kv = _num(derived.get("kv_cache_usage_perc"))
            if kv is not None and 0 <= kv <= 1:
                kv = kv * 100
            queue = _num(derived.get("num_requests_waiting"))
            load_state = str(derived.get("load_state") or "")
            by_target.append(
                {
                    "target_id": tid,
                    "target_name": str(sample.get("target_name") or tid),
                    "kv_usage_pct": _rounded(kv),
                    "kv_headroom_pct": _rounded(100 - kv) if kv is not None else None,
                    "queue_waiting": int(queue) if queue is not None else None,
                    "load_state": load_state,
                    "idle_only": load_state == "idle",
                    "sample_at": sample.get("ts"),
                }
            )

        with_kv = [t for t in by_target if t["kv_headroom_pct"] is not None]
        tightest = min(with_kv, key=lambda t: t["kv_headroom_pct"]) if with_kv else None
        idle_only = bool(by_target) and all(t["idle_only"] for t in by_target)
        return {
            "kv_usage_pct": tightest["kv_usage_pct"] if tightest else None,
            "kv_headroom_pct": tightest["kv_headroom_pct"] if tightest else None,
            "queue_waiting": tightest["queue_waiting"] if tightest else None,
            "load_state": tightest["load_state"] if tightest else None,
            "idle_only": idle_only,
            "by_target": by_target,
            "note": CAPACITY_NOTE + (" 当前仅为空载样本，不代表业务容量。" if idle_only else ""),
        }
