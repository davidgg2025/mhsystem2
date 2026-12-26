from __future__ import annotations

import itertools
import math
from typing import Any

from ..core.errors import bad_request


def _int_list(value: Any, default: list[int], name: str) -> list[int]:
    if value is None or value == []:
        return list(default)
    if not isinstance(value, list):
        value = [value]
    out: list[int] = []
    for item in value:
        try:
            num = int(item)
        except Exception as exc:
            raise bad_request(f"{name} 应为整数列表", "INVALID_MATRIX") from exc
        if num < 1:
            raise bad_request(f"{name} 必须为正整数", "INVALID_MATRIX")
        if num not in out:
            out.append(num)
    return out


def _float_list(value: Any, default: list[float], name: str) -> list[float]:
    if value is None or value == []:
        return list(default)
    if not isinstance(value, list):
        value = [value]
    out: list[float] = []
    for item in value:
        try:
            num = float(item)
        except Exception as exc:
            raise bad_request(f"{name} 应为数值列表", "INVALID_MATRIX") from exc
        if not (0.0 <= num <= 100.0):
            raise bad_request(f"{name} 应在 0–100 之间", "INVALID_MATRIX")
        if num not in out:
            out.append(num)
    return out


def expand_matrix(matrix: dict, *, max_children: int = 50, max_concurrency: int = 200) -> dict:
    """展开参数矩阵（并发 × 输入长度 × 输出长度 × 理论命中率）。"""
    if not isinstance(matrix, dict):
        raise bad_request("矩阵参数应为对象", "INVALID_MATRIX")
    concurrency = _int_list(matrix.get("concurrency"), [1], "并发")
    for c in concurrency:
        if c > max_concurrency:
            raise bad_request(f"并发 {c} 超过上限 {max_concurrency}", "INVALID_MATRIX")
    input_tokens = _int_list(matrix.get("input_tokens"), [512], "输入长度")
    max_tokens = _int_list(matrix.get("max_tokens"), [32], "输出长度")
    hit_rates = _float_list(matrix.get("hit_rates"), [0.0], "理论命中率")
    repeats = int(matrix.get("repeats") or 1)
    if repeats < 1 or repeats > 3:
        raise bad_request("重复次数应在 1–3 之间", "INVALID_MATRIX")
    limit_mode = str(matrix.get("limit_mode") or "duration")
    if limit_mode not in ("duration", "requests"):
        raise bad_request("运行规模仅支持按时长（duration）或按请求数（requests）", "INVALID_MATRIX")
    limit_total = 0
    if limit_mode == "requests":
        try:
            limit_total = int(matrix.get("total_requests") or 0)
        except Exception as exc:
            raise bad_request("每档请求数上限应为正整数", "INVALID_MATRIX") from exc
        if limit_total < 1:
            raise bad_request("按请求数运行时，每档请求数上限至少为 1", "INVALID_MATRIX")

    specs: list[dict] = []
    for c, inp, out, hit in itertools.product(concurrency, input_tokens, max_tokens, hit_rates):
        for rep in range(repeats):
            specs.append(
                {
                    "concurrency": c,
                    "input_tokens": inp,
                    "max_tokens": out,
                    "hit_rate": hit,
                    "repeat_index": rep + 1,
                    "label": f"并发{c} / 输入{inp} / 输出{out} / 命中{hit:g}%"
                    + (f" · 第{rep + 1}次" if repeats > 1 else ""),
                }
            )
    if len(specs) > max_children:
        raise bad_request(
            f"矩阵展开后共 {len(specs)} 个子任务，超过上限 {max_children}；请减少档位或重复次数。",
            "MATRIX_TOO_LARGE",
        )
    duration_sec = float(matrix.get("duration_sec") or 30)
    assumed_latency = float(matrix.get("assumed_latency_sec") or 2.0)
    if limit_mode == "requests":
        estimated_requests = limit_total * len(specs)
        estimated_duration = sum(
            limit_total * assumed_latency / max(1, spec["concurrency"]) for spec in specs
        )
    else:
        estimated_requests = 0
        for spec in specs:
            per_child = duration_sec / max(0.1, assumed_latency) * spec["concurrency"]
            estimated_requests += int(per_child)
        estimated_duration = duration_sec * len(specs)
    return {
        "specs": specs,
        "count": len(specs),
        "repeats": repeats,
        "limit_mode": limit_mode,
        "total_requests": limit_total if limit_mode == "requests" else 0,
        "estimate": {
            "duration_sec": round(estimated_duration, 1),
            "requests": estimated_requests,
            "assumed_latency_sec": assumed_latency,
            "note": "预计时长/请求数按假设单请求耗时估算，实际以运行结果为准。",
        },
    }


def _child_metric(child: dict, *path: str, default=None):
    node: Any = child
    for key in path:
        if not isinstance(node, dict):
            return default
        node = node.get(key)
    return node if node is not None else default


def build_group_summary(children: list[dict], *, slo: dict, gpu_count: int = 1) -> dict:
    """汇总子任务对比表、曲线与最佳并发/最大安全并发/吞吐拐点。"""
    rows = []
    for child in children:
        summary = child.get("summary") or {}
        metrics = ((child.get("server_metrics") or {}).get("after") or {}).get("metrics") or {}
        row = {
            "id": child.get("id"),
            "label": child.get("name") or "",
            "status": child.get("status"),
            "concurrency": child.get("concurrency"),
            "input_tokens": child.get("input_tokens"),
            "max_tokens": child.get("max_tokens"),
            "hit_rate": child.get("hit_rate"),
            "sample_count": child.get("sample_count"),
            "sample_sufficient": bool(child.get("sample_sufficient")),
            "success_rate": summary.get("success_rate"),
            "qps": summary.get("qps"),
            "generation_tps": summary.get("generation_tps"),
            "per_gpu_gen_tps": summary.get("per_gpu_gen_tps"),
            "per_gpu_prompt_tps": summary.get("per_gpu_prompt_tps"),
            "per_gpu_rps": summary.get("per_gpu_rps"),
            "ttft_p50_ms": summary.get("ttft_p50_ms"),
            "ttft_p95_ms": summary.get("ttft_p95_ms"),
            "tpot_p50_ms": summary.get("tpot_p50_ms"),
            "tpot_p95_ms": summary.get("tpot_p95_ms"),
            "e2e_p95_ms": summary.get("e2e_p95_ms"),
            "actual_hit_rate": summary.get("actual_hit_rate"),
            "theoretical_hit_rate": summary.get("theoretical_hit_rate"),
            "kv_cache_usage_perc": metrics.get("kv_cache_usage_perc"),
            "num_requests_waiting": metrics.get("num_requests_waiting"),
            "queue_time_avg_s": metrics.get("request_queue_time_avg_s"),
            "circuit_breaker": child.get("circuit_breaker") or {},
            "duration_sec": child.get("duration_sec"),
        }
        rows.append(row)

    completed = [
        r
        for r in rows
        if r["status"] in ("success", "partial", "failed") and r["sample_count"]
    ]
    # 只对成功且样本充足的档位做推荐；同并发重复时取中位数代表
    by_concurrency: dict[int, list[dict]] = {}
    for row in completed:
        by_concurrency.setdefault(int(row["concurrency"] or 1), []).append(row)

    def median(values: list[float]) -> float | None:
        vals = sorted(float(v) for v in values if v is not None)
        if not vals:
            return None
        mid = len(vals) // 2
        return vals[mid] if len(vals) % 2 else (vals[mid - 1] + vals[mid]) / 2

    curve = []
    for concurrency in sorted(by_concurrency):
        group = by_concurrency[concurrency]
        curve.append(
            {
                "concurrency": concurrency,
                "runs": len(group),
                "qps": median([g["qps"] for g in group]),
                "generation_tps": median([g["generation_tps"] for g in group]),
                "per_gpu_gen_tps": median([g["per_gpu_gen_tps"] for g in group]),
                "per_gpu_rps": median([g["per_gpu_rps"] for g in group]),
                "ttft_p95_ms": median([g["ttft_p95_ms"] for g in group]),
                "tpot_p95_ms": median([g["tpot_p95_ms"] for g in group]),
                "success_rate": median([g["success_rate"] for g in group]),
                "kv_cache_usage_perc": median([g["kv_cache_usage_perc"] for g in group]),
                "num_requests_waiting": median([g["num_requests_waiting"] for g in group]),
                "queue_time_avg_s": median([g["queue_time_avg_s"] for g in group]),
                "sample_sufficient": all(g["sample_sufficient"] for g in group),
            }
        )

    slo_success = float(slo.get("success_rate_min", 95.0))
    slo_ttft = float(slo.get("ttft_p95_ms", 3000.0))
    slo_tpot = float(slo.get("tpot_p95_ms", 120.0))
    slo_e2e = float(slo.get("e2e_p95_ms", 15000.0))

    def violations(row: dict) -> dict:
        out = {}
        if row.get("success_rate") is not None and row["success_rate"] < slo_success:
            out["success_rate"] = slo_success - row["success_rate"]
        if row.get("ttft_p95_ms") is not None and row["ttft_p95_ms"] > slo_ttft:
            out["ttft_p95_ms"] = row["ttft_p95_ms"] - slo_ttft
        if row.get("tpot_p95_ms") is not None and row["tpot_p95_ms"] > slo_tpot:
            out["tpot_p95_ms"] = row["tpot_p95_ms"] - slo_tpot
        if row.get("e2e_p95_ms") is not None and row["e2e_p95_ms"] > slo_e2e:
            out["e2e_p95_ms"] = row["e2e_p95_ms"] - slo_e2e
        return out

    eligible = [r for r in completed if r["sample_sufficient"] and not violations(r)]
    best = None
    if eligible:
        best = max(eligible, key=lambda r: (r.get("per_gpu_gen_tps") or r.get("generation_tps") or 0, -(r["concurrency"] or 0)))

    safe = [r for r in completed if r["sample_sufficient"] and (r.get("success_rate") or 0) >= slo_success]
    max_safe = max(safe, key=lambda r: r["concurrency"] or 1) if safe else None

    knee = None
    usable_curve = [c for c in curve if c.get("per_gpu_gen_tps") is not None]
    for prev, cur in zip(usable_curve, usable_curve[1:]):
        if not prev.get("per_gpu_gen_tps") or not cur.get("per_gpu_gen_tps"):
            continue
        gain = (cur["per_gpu_gen_tps"] - prev["per_gpu_gen_tps"]) / prev["per_gpu_gen_tps"]
        latency_rise = 0.0
        if prev.get("ttft_p95_ms"):
            latency_rise = ((cur.get("ttft_p95_ms") or prev["ttft_p95_ms"]) - prev["ttft_p95_ms"]) / prev["ttft_p95_ms"]
        if gain < 0.1 and latency_rise > 0.2:
            knee = cur
            break

    recommendation: dict[str, Any] = {
        "slo": {
            "success_rate_min": slo_success,
            "ttft_p95_ms": slo_ttft,
            "tpot_p95_ms": slo_tpot,
            "e2e_p95_ms": slo_e2e,
        },
        "best_concurrency": best["concurrency"] if best else None,
        "best": best,
        "max_safe_concurrency": max_safe["concurrency"] if max_safe else None,
        "max_safe": max_safe,
        "knee": knee,
        "per_gpu": {
            "gpu_count": gpu_count,
            "best_concurrency_per_gpu": (best["concurrency"] / gpu_count) if best and gpu_count else None,
            "best_per_gpu_gen_tps": best.get("per_gpu_gen_tps") if best else None,
            "max_safe_concurrency_per_gpu": (max_safe["concurrency"] / gpu_count) if max_safe and gpu_count else None,
        },
        "reasons": [],
        "suggestions": [],
    }
    if best:
        recommendation["reasons"].append(
            f"并发 {best['concurrency']} 在满足 SLO（成功率 ≥ {slo_success:g}%、TTFT P95 ≤ {slo_ttft:g}ms、"
            f"TPOT P95 ≤ {slo_tpot:g}ms）的档位中每卡生成吞吐最高（{best.get('per_gpu_gen_tps') or 0:.2f} token/s/卡）。"
        )
    else:
        closest = None
        closest_penalty = math.inf
        for row in completed:
            if not row["sample_sufficient"]:
                continue
            penalty = sum(violations(row).values())
            if penalty < closest_penalty:
                closest, closest_penalty = row, penalty
        if closest:
            diff = violations(closest)
            detail = "、".join(f"{k} 超出 {v:.2f}" for k, v in diff.items())
            recommendation["suggestions"].append(
                f"当前没有档位同时满足全部 SLO；最接近的是并发 {closest['concurrency']}（{detail or '接近阈值'}）。"
                "建议降低并发、减小 max_tokens 或提升模型实例资源后重测。"
            )
            recommendation["closest"] = closest
        else:
            recommendation["suggestions"].append("没有样本充足的已完成档位，请先完成至少一个满足最小样本量的子任务。")
    if max_safe and (not best or max_safe["concurrency"] != best["concurrency"]):
        recommendation["reasons"].append(
            f"最大安全并发为 {max_safe['concurrency']}（成功率 ≥ {slo_success:g}% 的最高档位），超过该并发后错误率可能上升。"
        )
    if knee:
        recommendation["reasons"].append(
            f"吞吐拐点约在并发 {knee['concurrency']}：继续提升并发时每卡吞吐增益低于 10% 而 TTFT P95 上升超过 20%。"
        )
    insufficient = [r for r in completed if not r["sample_sufficient"]]
    if insufficient:
        recommendation["suggestions"].append(
            f"有 {len(insufficient)} 个档位样本量不足（默认要求 ≥100 请求或 ≥30 秒），已排除在推荐之外。"
        )
    return {"rows": rows, "curve": curve, "recommendation": recommendation}
