"""模型版本对比：同一目标跨模型名（model_name）对比窗口内的拨测表现。

设计约束：
- 只读 dial_records，不改表结构、不写数据。
- 缺失指标返回 None，不冒充 0。
- 口径随响应返回；版本顺序按最近一次拨测时间，差异对比取最近版本与上一版本。
"""

from __future__ import annotations

from collections import defaultdict
from datetime import timedelta

from ..core.timeutil import now_iso, now_local

MAX_ROWS = 5000
VERSION_NOTE = (
    "口径：按同一目标内的模型名分组统计窗口内拨测记录；成功率按请求加权（Σ成功/Σ总数），"
    "TTFT/TPOT/E2E P95 与每卡吞吐取各轮平均值（仅统计有值轮次），实际命中率按 Token 加权（Σcached/Σprompt）；"
    "差异对比取最近使用的版本与上一版本，成功率/命中率为百分点差，每卡吞吐为相对变化百分比。"
)


def _num(value):
    if value is None or isinstance(value, bool):
        return None
    try:
        result = float(value)
    except (TypeError, ValueError):
        return None
    if result != result or result in (float("inf"), float("-inf")):
        return None
    return result


def _avg(values) -> float | None:
    nums = [_num(v) for v in values]
    nums = [n for n in nums if n is not None]
    if not nums:
        return None
    return round(sum(nums) / len(nums), 2)


def _diff(new, old, digits: int = 2) -> float | None:
    a, b = _num(new), _num(old)
    if a is None or b is None:
        return None
    return round(a - b, digits)


def _diff_pct(new, old) -> float | None:
    a, b = _num(new), _num(old)
    if a is None or b is None or b == 0:
        return None
    return round((a - b) / b * 100, 2)


def _version_entry(model_name: str, items: list[dict]) -> dict:
    ordered = sorted(items, key=lambda r: str(r.get("created_at") or ""))
    latest = ordered[-1]
    total = 0
    success = 0
    has_total = False
    for row in items:
        t = _num(row.get("total_count"))
        if t is None:
            continue
        has_total = True
        total += int(t)
        success += int(_num(row.get("success_count")) or 0)
    success_rate = round(success / total * 100, 2) if has_total and total > 0 else None
    cached_sum = 0.0
    prompt_sum = 0.0
    hit_values: list[float] = []
    for row in ordered:
        cached = _num(row.get("cached_tokens_total"))
        prompt = _num(row.get("prompt_tokens_total"))
        # 未采集到 cached_tokens（samples=0，如未开 prompt-token-details 或仅 Prometheus 口径）时，
        # 落库的 cached_tokens_total=0 不代表真实命中率为 0，必须退回各轮 actual_hit_rate 平均。
        samples = _num(row.get("cached_tokens_samples"))
        if cached is not None and prompt is not None and (samples is None or samples > 0):
            cached_sum += cached
            prompt_sum += prompt
        hit = _num(row.get("actual_hit_rate"))
        if hit is not None:
            hit_values.append(hit)
    actual_hit_rate = round(cached_sum / prompt_sum * 100, 2) if prompt_sum > 0 else _avg(hit_values)
    return {
        "model_name": model_name,
        "rounds": len(items),
        "requests": total if has_total else None,
        "success_count": success if has_total else None,
        "success_rate": success_rate,
        "ttft_p95_ms": _avg(r.get("ttft_p95_ms") for r in ordered),
        "tpot_p95_ms": _avg(r.get("tpot_p95_ms") for r in ordered),
        "e2e_p95_ms": _avg(r.get("e2e_p95_ms") for r in ordered),
        "per_gpu_gen_tps": _avg(r.get("per_gpu_gen_tps") for r in ordered),
        "actual_hit_rate": actual_hit_rate,
        "first_at": ordered[0].get("created_at"),
        "last_at": latest.get("created_at"),
        "latest_status": latest.get("status"),
    }


def _comparison(newest: dict, previous: dict) -> dict:
    return {
        "latest_model": newest["model_name"],
        "previous_model": previous["model_name"],
        "success_rate_delta_pp": _diff(newest["success_rate"], previous["success_rate"]),
        "ttft_p95_ms_delta": _diff(newest["ttft_p95_ms"], previous["ttft_p95_ms"]),
        "tpot_p95_ms_delta": _diff(newest["tpot_p95_ms"], previous["tpot_p95_ms"]),
        "e2e_p95_ms_delta": _diff(newest["e2e_p95_ms"], previous["e2e_p95_ms"]),
        "per_gpu_gen_tps_delta_pct": _diff_pct(newest["per_gpu_gen_tps"], previous["per_gpu_gen_tps"]),
        "actual_hit_rate_delta_pp": _diff(newest["actual_hit_rate"], previous["actual_hit_rate"]),
    }


def aggregate_versions(rows: list[dict] | None) -> list[dict]:
    """把拨测记录聚合成按目标分组的版本列表；发生过版本切换的目标排在前面。"""
    groups: dict[tuple[str, str], list[dict]] = defaultdict(list)
    latest_names: dict[str, tuple[str, str]] = {}
    for row in rows or []:
        if not isinstance(row, dict):
            continue
        tid = str(row.get("target_id") or "").strip()
        if not tid:
            continue
        model = str(row.get("model_name") or "").strip() or "未知模型"
        groups[(tid, model)].append(row)
        name = str(row.get("target_name") or "").strip()
        ts = str(row.get("created_at") or "")
        prev = latest_names.get(tid)
        if name and (prev is None or ts >= prev[0]):
            latest_names[tid] = (ts, name)

    by_target: dict[str, list[dict]] = defaultdict(list)
    for (tid, model), items in groups.items():
        by_target[tid].append(_version_entry(model, items))

    result: list[dict] = []
    for tid, versions in by_target.items():
        versions.sort(key=lambda v: str(v.get("last_at") or ""), reverse=True)
        item = {
            "target_id": tid,
            "target_name": latest_names.get(tid, ("", tid))[1],
            "changed": len(versions) > 1,
            "versions": versions,
            "last_at": versions[0].get("last_at"),
        }
        if len(versions) > 1:
            item["comparison"] = _comparison(versions[0], versions[1])
        result.append(item)
    result.sort(key=lambda it: str(it.get("last_at") or ""), reverse=True)
    result.sort(key=lambda it: not it["changed"])
    return result


class ModelVersionService:
    """按目标与模型版本聚合拨测表现的只读服务。"""

    def __init__(self, dials):
        self.dials = dials

    async def compare(self, *, days: int = 30, target_id: str | None = None) -> dict:
        window = max(1, min(int(days or 30), 90))
        since = (now_local() - timedelta(days=window)).isoformat(timespec="seconds")
        tid = str(target_id or "").strip() or None
        rows = await self.dials.model_window(since, target_id=tid, limit=MAX_ROWS + 1)
        truncated = len(rows) > MAX_ROWS
        items = aggregate_versions(rows[:MAX_ROWS])
        return {
            "days": window,
            "target_id": tid,
            "generated_at": now_iso(),
            "truncated": truncated,
            "notes": [VERSION_NOTE],
            "summary": {
                "targets": len(items),
                "changed_targets": sum(1 for item in items if item["changed"]),
            },
            "items": items,
        }
