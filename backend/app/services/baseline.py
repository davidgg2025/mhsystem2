from __future__ import annotations

import statistics
from datetime import datetime, timedelta
from typing import Any

from ..core.errors import not_found
from ..core.timeutil import now_iso, now_local
from ..repositories.monitor import MonitorRepository
from ..repositories.targets import TargetRepository

MIN_SAMPLES = 30

METRICS: list[tuple[str, str, str]] = [
    ("health_score", "健康分", "分"),
    ("latency", "探活延迟", "ms"),
    ("kv", "KV Cache 使用率", "ratio"),
    ("queue", "排队请求数", "个"),
    ("throughput", "生成吞吐", "token/s"),
    ("ttft", "TTFT 均值", "ms"),
    ("hit_rate", "前缀缓存命中率", "%"),
]


def _num(value: Any) -> float | None:
    if value is None or isinstance(value, bool):
        return None
    try:
        num = float(value)
    except Exception:
        return None
    if num != num or num in (float("inf"), float("-inf")):
        return None
    return num


def extract_metric(sample: dict | None, key: str) -> float | None:
    """从样本中提取指标；未提供一律返回 None（绝不当成 0）。"""
    if not sample:
        return None
    metrics = sample.get("metrics") or {}
    derived = sample.get("derived") or {}
    if key == "health_score":
        return _num(sample.get("score"))
    if key == "latency":
        return _num(sample.get("health_latency_ms"))
    if key == "kv":
        return _num(metrics.get("kv_cache_usage_perc"))
    if key == "queue":
        return _num(metrics.get("num_requests_waiting"))
    if key == "throughput":
        value = metrics.get("avg_generation_throughput_toks_per_s")
        if value is None:
            value = derived.get("generation_tps")
        return _num(value)
    if key == "ttft":
        seconds = _num(metrics.get("ttft_avg_s"))
        return None if seconds is None else round(seconds * 1000, 2)
    if key == "hit_rate":
        # 优先用服务端 pct 口径（0-100，与建议规则的 5pp 阈值一致）；
        # 缺失时兼容 0-1 的 gauge 口径并换算，避免单位不一致造成误判。
        pct = _num(metrics.get("prefix_cache_hit_rate_pct"))
        if pct is not None:
            return pct
        ratio = _num(metrics.get("prefix_cache_hit_rate_gauge"))
        return None if ratio is None else round(ratio * 100, 4)
    return None


def _state(current: float | None, baseline: float | None, building: bool) -> str:
    if building:
        return "building"
    if current is None:
        return "missing"
    if baseline is None:
        return "unknown"
    if baseline == 0:
        # 基线为 0 时无法计算相对偏离（除零无意义）。
        # 空载期吞吐基线常为 0，若把任意非 0 判为 high，会造成"第一个真实请求即异常"的误报。
        # 统一返回 unknown，由前端标注"基线为 0，无法判定偏离"。
        return "unknown"
    pct = (current - baseline) / abs(baseline) * 100
    if pct >= 5:
        return "high"
    if pct <= -5:
        return "low"
    return "ok"


class BaselineService:
    """目标基线：默认 7 天窗口，按中位数建立，样本不足时返回 building=true 与原因。"""

    def __init__(
        self,
        repo: MonitorRepository,
        targets: TargetRepository,
        *,
        min_samples: int = MIN_SAMPLES,
        min_days: int = 0,
    ):
        self.repo = repo
        self.targets = targets
        self.min_samples = int(min_samples)
        # 默认 0（不限制天数）保持向后兼容；引导场景显式要求 min_days=3。
        self.min_days = max(0, int(min_days))

    @staticmethod
    def _is_idle(sample: dict) -> bool:
        derived = sample.get("derived") or {}
        return str(derived.get("load_state") or "").lower() == "idle"

    async def build(self, target_id: str, days: int = 7, min_days: int | None = None) -> dict:
        # 允许单次调用覆盖最小覆盖天数；不传时用实例默认值（向后兼容）。
        effective_min_days = self.min_days if min_days is None else max(0, int(min_days))
        target = await self.targets.get(target_id)
        if target is None:
            raise not_found("目标不存在")
        days = max(1, int(days or 7))
        since = (now_local() - timedelta(days=days)).isoformat(timespec="seconds")
        samples = await self.repo.list_samples(target_id=target_id, since=since, limit=20000, order="asc")
        latest = await self.repo.latest_sample(target_id)
        sample_count = len(samples)

        # 覆盖天数：用首末样本的时间跨度，而非去重日期数（跨天边界更稳健）。
        covered_days = 0.0
        if samples:
            try:
                first_ts = datetime.fromisoformat(samples[0]["ts"])
                last_ts = datetime.fromisoformat(samples[-1]["ts"])
                covered_days = round((last_ts - first_ts).total_seconds() / 86400, 2)
            except (ValueError, TypeError, KeyError):
                covered_days = 0.0

        enough_samples = sample_count >= self.min_samples
        enough_days = covered_days >= effective_min_days
        building = not (enough_samples and enough_days)
        reason = ""
        if building:
            parts = []
            if not enough_samples:
                parts.append(f"样本 {sample_count} 条，至少需要 {self.min_samples} 条")
            if not enough_days:
                parts.append(f"仅覆盖 {covered_days} 天，至少需要 {effective_min_days} 天")
            reason = f"基线构建中：{'；'.join(parts)}。"

        # 性能类指标排除空载样本；健康类指标保留全部样本。
        PERFORMANCE_KEYS = {"ttft", "throughput"}
        active_samples = [s for s in samples if not self._is_idle(s)]
        idle_only = bool(samples) and not active_samples

        # 时段分桶：按 time_slot 分组，桶内样本不足时回退全时段。
        slot_groups: dict[str, list[dict]] = {}
        for s in active_samples:
            slot = str(s.get("time_slot") or "").strip() or "未标注时段"
            slot_groups.setdefault(slot, []).append(s)

        metrics: dict[str, dict] = {}
        for key, label, unit in METRICS:
            current = extract_metric(latest, key)
            source = active_samples if key in PERFORMANCE_KEYS else samples
            values = [v for v in (extract_metric(s, key) for s in source) if v is not None]
            baseline = None
            if not building and values:
                baseline = round(statistics.median(values), 4)

            slot_baselines: dict[str, dict] = {}
            if key in METRICS and not building:
                for slot, group in slot_groups.items():
                    slot_values = [v for v in (extract_metric(s, key) for s in group) if v is not None]
                    if len(slot_values) >= 5:
                        slot_baselines[slot] = {
                            "baseline": round(statistics.median(slot_values), 4),
                            "sample_count": len(slot_values),
                            "bucketed": True,
                        }

            deviation = None
            deviation_pct = None
            if current is not None and baseline is not None:
                deviation = round(current - baseline, 4)
                if baseline != 0:
                    deviation_pct = round((current - baseline) / abs(baseline) * 100, 2)

            state = _state(current, baseline, building)
            if idle_only and key in PERFORMANCE_KEYS:
                state = "missing"

            metrics[key] = {
                "key": key,
                "label": label,
                "unit": unit,
                "current": None if current is None else round(current, 4),
                "baseline": baseline,
                "deviation": deviation,
                "deviation_pct": deviation_pct,
                "sample_count": len(values),
                "state": state,
                "slot_baselines": slot_baselines,
            }

        return {
            "target_id": target_id,
            "target_name": target.get("name", ""),
            "days": days,
            "since": since,
            "generated_at": now_iso(),
            "sample_count": sample_count,
            "min_samples": self.min_samples,
            "min_days": effective_min_days,
            "covered_days": covered_days,
            "idle_only": idle_only,
            "excluded_idle_samples": sample_count - len(active_samples),
            "building": building,
            "reason": reason,
            "metrics": metrics,
        }
