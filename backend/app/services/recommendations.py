from __future__ import annotations

from typing import Any

RULE_VERSION = "1.0.0"

RULE_IDS = (
    "offline",
    "ttft_rise",
    "hit_rate_drop",
    "success_rate_drop",
    "throughput_drop",
    "health_score_drop",
)

# 每条规则的说明，便于前端展示与版本比对
RULES: list[dict] = [
    {"id": "offline", "title": "目标离线", "metric": "health_ok"},
    {"id": "ttft_rise", "title": "TTFT 升高", "metric": "ttft"},
    {"id": "hit_rate_drop", "title": "缓存命中率下降", "metric": "hit_rate"},
    {"id": "success_rate_drop", "title": "成功率下降", "metric": "success_rate"},
    {"id": "throughput_drop", "title": "吞吐下降", "metric": "throughput"},
    {"id": "health_score_drop", "title": "健康分下降", "metric": "health_score"},
]

TTFT_RISE_RATIO = 1.3
TTFT_RISE_MIN_MS = 50.0
HIT_RATE_DROP_PP = 5.0
SUCCESS_RATE_DROP_PP = 5.0
THROUGHPUT_DROP_RATIO = 0.8
HEALTH_SCORE_DROP = 10.0


def _num(value: Any) -> float | None:
    """严格数值解析：未提供 / 无法解析一律返回 None，绝不当成 0。"""
    if value is None or isinstance(value, bool):
        return None
    try:
        num = float(value)
    except Exception:
        return None
    if num != num or num in (float("inf"), float("-inf")):
        return None
    return num


def _baseline_item(baseline: dict | None, key: str) -> dict:
    item = (baseline or {}).get(key)
    return item if isinstance(item, dict) else {}


def _current(evidence: dict, baseline: dict | None, evidence_key: str, baseline_key: str) -> float | None:
    if evidence.get(evidence_key) is not None:
        return _num(evidence.get(evidence_key))
    return _num(_baseline_item(baseline, baseline_key).get("current"))


def _base(evidence: dict, baseline: dict | None, base_key: str, baseline_key: str) -> float | None:
    if evidence.get(base_key) is not None:
        return _num(evidence.get(base_key))
    return _num(_baseline_item(baseline, baseline_key).get("baseline"))


def _confidence(magnitude: float, low: float, high: float) -> float:
    if high <= low:
        return 0.5
    ratio = (magnitude - low) / (high - low)
    return round(max(0.3, min(0.95, 0.5 + 0.45 * max(0.0, min(1.0, ratio)))), 2)


def _rec(rule_id: str, title: str, action: str, evidence: dict, confidence: float, expected: str, verify: str) -> dict:
    return {
        "rule_id": rule_id,
        "rule_version": RULE_VERSION,
        "title": title,
        "action": action,
        "evidence": evidence,
        "confidence": confidence,
        "expected": expected,
        "verify": verify,
    }


def _rule_offline(status: str, evidence: dict) -> dict | None:
    failures = _num(evidence.get("consecutive_failures"))
    health_ok = evidence.get("health_ok")
    if status != "offline" and health_ok is not False and not (failures is not None and failures >= 3):
        return None
    return _rec(
        "offline",
        "目标离线",
        "确认服务进程是否存活、端口是否可达，再排查网关/网络连通性；必要时重启服务并回看 /health。",
        {
            "status": status or None,
            "health_ok": health_ok,
            "consecutive_failures": failures,
        },
        _confidence(failures or 1.0, 1.0, 5.0),
        "探活恢复为 200，健康状态从 offline 回到 healthy/degraded。",
        "执行「立即采样」或等待下一轮监测，确认 health_ok=true 且连续失败计数归零。",
    )


def _rule_ttft_rise(evidence: dict, baseline: dict | None) -> dict | None:
    cur = _current(evidence, baseline, "ttft_ms", "ttft")
    base = _base(evidence, baseline, "ttft_baseline_ms", "ttft")
    if cur is None or base is None or base <= 0:
        return None
    if cur < base * TTFT_RISE_RATIO or (cur - base) < TTFT_RISE_MIN_MS:
        return None
    return _rec(
        "ttft_rise",
        "TTFT 升高",
        "检查排队长度与 KV Cache 使用率，必要时降低并发或缩短输入长度；确认未关闭前缀缓存。",
        {"current_ms": round(cur, 2), "baseline_ms": round(base, 2), "delta_ms": round(cur - base, 2)},
        _confidence((cur - base) / base, TTFT_RISE_RATIO - 1, 2.0),
        "TTFT 回落至基线的 130% 以内。",
        "查看监测历史 TTFT 曲线与排队请求数，连续 3 个采样点低于基线 130%。",
    )


def _rule_hit_rate_drop(evidence: dict, baseline: dict | None) -> dict | None:
    cur = _current(evidence, baseline, "hit_rate", "hit_rate")
    base = _base(evidence, baseline, "hit_rate_baseline", "hit_rate")
    if cur is None or base is None:
        return None
    if (base - cur) < HIT_RATE_DROP_PP:
        return None
    return _rec(
        "hit_rate_drop",
        "缓存命中率下降",
        "确认前缀缓存是否被关闭或 block_size 发生变化；核对请求前缀是否稳定。",
        {"current_pct": round(cur, 2), "baseline_pct": round(base, 2), "delta_pp": round(cur - base, 2)},
        _confidence(base - cur, HIT_RATE_DROP_PP, 40.0),
        "命中率回到基线 -5pp 以内。",
        "执行一次拨测并查看 actual_hit_rate 与 server cache_config.block_size。",
    )


def _rule_success_rate_drop(evidence: dict, baseline: dict | None) -> dict | None:
    cur = _current(evidence, baseline, "success_rate", "success_rate")
    base = _base(evidence, baseline, "success_rate_baseline", "success_rate")
    if cur is None or base is None:
        return None
    if (base - cur) < SUCCESS_RATE_DROP_PP:
        return None
    return _rec(
        "success_rate_drop",
        "成功率下降",
        "查看失败请求的错误类型（超时/5xx/连接拒绝），确认是否为服务端限流或过载。",
        {"current_pct": round(cur, 2), "baseline_pct": round(base, 2), "delta_pp": round(cur - base, 2)},
        _confidence(base - cur, SUCCESS_RATE_DROP_PP, 50.0),
        "成功率回到基线 -5pp 以内。",
        "重跑拨测或小并发压测，确认 success_rate 与错误分布恢复正常。",
    )


def _rule_throughput_drop(evidence: dict, baseline: dict | None) -> dict | None:
    cur = _current(evidence, baseline, "throughput_tps", "throughput")
    base = _base(evidence, baseline, "throughput_baseline_tps", "throughput")
    if cur is None or base is None or base <= 0:
        return None
    if cur > base * THROUGHPUT_DROP_RATIO:
        return None
    return _rec(
        "throughput_drop",
        "吞吐下降",
        "确认是否处于空闲窗口（无新增调用）；若确有流量，检查 GPU 利用率、排队与显存占用。",
        {"current_tps": round(cur, 3), "baseline_tps": round(base, 3), "ratio": round(cur / base, 3)},
        _confidence(1 - cur / base, 1 - THROUGHPUT_DROP_RATIO, 0.7),
        "生成吞吐回到基线的 80% 以上。",
        "查看监测历史吞吐曲线与 load_state，连续 3 个 active 采样点达标。",
    )


def _rule_health_score_drop(evidence: dict, baseline: dict | None) -> dict | None:
    cur = _current(evidence, baseline, "health_score", "health_score")
    base = _base(evidence, baseline, "health_score_baseline", "health_score")
    if cur is None or base is None:
        return None
    if (base - cur) < HEALTH_SCORE_DROP:
        return None
    return _rec(
        "health_score_drop",
        "健康分下降",
        "按健康分维度定位：可用性、延迟、服务端压力、错误、吞吐稳定性，优先处理得分最低且权重最高的维度。",
        {"current": round(cur, 2), "baseline": round(base, 2), "delta": round(cur - base, 2)},
        _confidence(base - cur, HEALTH_SCORE_DROP, 50.0),
        "健康分回到基线 -10 分以内。",
        "查看监测总览的五维依据，确认缺失维度已补齐且分数回升。",
    )


def build_recommendations(
    *,
    status: str = "",
    evidence: dict | None = None,
    baseline: dict | None = None,
) -> list[dict]:
    """按当前证据 + 基线生成建议。

    任何指标未提供（None）都不会被当作 0 参与比较，对应规则直接不出结论。
    baseline 传入 BaselineService 的 metrics 映射（key -> {current, baseline}）。
    """
    ev = evidence or {}
    out: list[dict] = []
    offline = _rule_offline(status or "", ev)
    if offline:
        out.append(offline)
    for builder in (
        _rule_ttft_rise,
        _rule_hit_rate_drop,
        _rule_success_rate_drop,
        _rule_throughput_drop,
        _rule_health_score_drop,
    ):
        item = builder(ev, baseline)
        if item:
            out.append(item)
    return out
