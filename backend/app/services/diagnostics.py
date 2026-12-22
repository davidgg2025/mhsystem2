from __future__ import annotations

from datetime import datetime
from typing import Any


def _metrics(snapshot: dict | None) -> dict:
    return ((snapshot or {}).get("metrics") or {}) if isinstance(snapshot, dict) else {}


def _dict_delta(before: dict | None, after: dict | None, key: str) -> dict[str, float]:
    """对嵌套在快照 metrics[key] 的计数字典（如 finished_reason 分布）求窗口增量。"""
    b = _metrics(before).get(key)
    a = _metrics(after).get(key)
    if not isinstance(b, dict) or not isinstance(a, dict):
        return {}
    out: dict[str, float] = {}
    for name in sorted(set(a) | set(b)):
        try:
            delta = float(a.get(name, 0.0) or 0.0) - float(b.get(name, 0.0) or 0.0)
        except Exception:
            continue
        if delta:
            out[name] = delta
    return out


def _elapsed_sec(before: dict | None, after: dict | None) -> float | None:
    bt = str((before or {}).get("captured_at") or "")
    at = str((after or {}).get("captured_at") or "")
    if not bt or not at:
        return None
    try:
        dt = (datetime.fromisoformat(at) - datetime.fromisoformat(bt)).total_seconds()
    except Exception:
        return None
    return dt if dt > 0 else None


def _delta(before: dict | None, after: dict | None, key: str) -> float | None:
    b = _metrics(before).get(key)
    a = _metrics(after).get(key)
    if b is None or a is None:
        return None
    try:
        b_f, a_f = float(b), float(a)
    except Exception:
        return None
    if a_f < b_f:
        return None  # 计数器回退（服务重启等）
    return a_f - b_f


def _fmt(value: float | None, digits: int = 2, suffix: str = "") -> str:
    if value is None:
        return "未提供"
    return f"{value:.{digits}f}{suffix}"


def build_stress_diagnostics(
    summary: dict,
    server_before: dict | None,
    server_after: dict | None,
    *,
    concurrency: int = 1,
    stream: bool = True,
    kv_cache_max: float = 0.9,
    queue_max: int = 10,
    block_size: int | None = None,
) -> list[dict]:
    """基于客户端与服务端指标生成中文诊断结论；缺失指标明确标注「未提供」。"""
    notes: list[dict] = []

    def add(severity: str, title: str, detail: str, evidence: dict | None = None) -> None:
        notes.append({"severity": severity, "title": title, "detail": detail, "evidence": evidence or {}})

    after_metrics = _metrics(server_after)
    before_metrics = _metrics(server_before)
    server_available = bool((server_after or {}).get("available"))
    waiting = after_metrics.get("num_requests_waiting")
    running = after_metrics.get("num_requests_running")
    queue_avg = after_metrics.get("request_queue_time_avg_s")
    e2e_avg = after_metrics.get("e2e_latency_avg_s")
    kv_usage = after_metrics.get("kv_cache_usage_perc")
    preempt_delta = _delta(server_before, server_after, "num_preemptions_total")
    decode_avg = after_metrics.get("request_decode_time_avg_s")
    prefill_avg = after_metrics.get("request_prefill_time_avg_s")
    server_tps = after_metrics.get("avg_generation_throughput_toks_per_s")
    client_tps = summary.get("generation_tps")
    success_rate = summary.get("success_rate")
    error_summary = summary.get("error_summary") or {}

    if not server_available:
        reason = (server_after or {}).get("reason") or (server_before or {}).get("reason") or "未提供"
        add(
            "info",
            "服务端指标不可用",
            f"目标 /metrics 未提供可解析指标（原因：{reason}），本次诊断仅基于客户端指标，排队与 KV Cache 结论无法给出。",
            {"reason": reason},
        )

    # 1. 排队与队列耗时
    if waiting is not None and waiting > 0:
        severity = "critical" if waiting >= max(2, queue_max) else "warning"
        share = None
        if queue_avg is not None and e2e_avg:
            share = queue_avg / e2e_avg * 100.0
        detail = f"采样时排队请求 {waiting:.0f} 个（运行中 {_fmt(running, 0)}），说明请求进入速度超过服务处理能力。"
        if share is not None:
            detail += f" 队列耗时约占端到端延迟 {share:.1f}%。"
        add(
            severity,
            "存在请求排队",
            detail,
            {"num_requests_waiting": waiting, "num_requests_running": running, "queue_time_share_pct": share},
        )
    elif waiting is None:
        add("info", "排队指标未提供", "目标 /metrics 未提供 num_requests_waiting，无法判断是否出现排队。")
    elif queue_avg is not None and e2e_avg and queue_avg / e2e_avg > 0.2:
        add(
            "warning",
            "队列耗时占比偏高",
            f"平均队列耗时 {queue_avg:.3f}s，占端到端延迟 {queue_avg / e2e_avg * 100:.1f}%，可能存在调度或前缀缓存竞争。",
            {"queue_time_avg_s": queue_avg, "e2e_latency_avg_s": e2e_avg},
        )

    # 2. KV Cache 饱和与抢占
    if kv_usage is not None:
        if kv_usage >= kv_cache_max:
            add(
                "critical" if kv_usage >= 0.98 else "warning",
                "KV Cache 接近饱和",
                f"KV Cache 使用率 {kv_usage * 100:.1f}%，达到或超过关注阈值 {kv_cache_max * 100:.0f}%；"
                "继续增加并发或上下文长度可能触发抢占与吞吐下降。",
                {"kv_cache_usage_perc": kv_usage},
            )
        else:
            add(
                "info",
                "KV Cache 状态正常",
                f"KV Cache 使用率 {kv_usage * 100:.1f}%，低于阈值 {kv_cache_max * 100:.0f}%。",
                {"kv_cache_usage_perc": kv_usage},
            )
    else:
        add("info", "KV Cache 指标未提供", "目标 /metrics 未提供 kv_cache_usage_perc / gpu_cache_usage_perc。")

    if preempt_delta is not None:
        if preempt_delta > 0:
            add(
                "warning",
                "发生 KV Cache 抢占",
                f"本次压测窗口内新增抢占 {preempt_delta:.0f} 次，说明显存不足导致请求被回收重算，延迟会明显抖动。",
                {"num_preemptions_delta": preempt_delta},
            )
    elif preempt_delta is None:
        add("info", "抢占指标未提供", "目标 /metrics 未提供 num_preemptions_total，无法判断是否发生抢占。")

    # 3. 实际命中率低于理论
    actual = summary.get("actual_hit_rate")
    theoretical = summary.get("theoretical_hit_rate")
    source = summary.get("actual_hit_rate_source")
    if actual is not None and theoretical is not None and source in ("response_usage", "both") and actual + 5 < theoretical:
        add(
            "warning",
            "实际前缀缓存命中率低于理论值",
            f"响应口径实际命中率 {actual:.1f}%，低于理论值 {theoretical:.1f}%（差 {theoretical - actual:.1f} 个百分点）；"
            "常见原因：共享前缀未按 block 对齐、并发下缓存淘汰、请求提前结束或其他流量干扰。",
            {"actual_hit_rate": actual, "theoretical_hit_rate": theoretical, "actual_hit_rate_source": source},
        )
    elif actual is None:
        add("info", "实际命中率未提供", "目标未返回 cached_tokens，且 /metrics 无可用命中率指标。")

    # 4. TPOT 与解码占比
    tpot = summary.get("tpot_p50_ms")
    if not stream:
        add("info", "非流式模式", "非流式请求不测 TTFT/TPOT，延迟分析以 E2E 与输出吞吐为主。")
    elif tpot is None:
        add("info", "TPOT 未提供", "本次未获得有效流式 TPOT 样本。")
    elif decode_avg is not None and e2e_avg:
        decode_share = decode_avg / e2e_avg * 100.0
        if decode_share >= 80:
            add(
                "info",
                "解码阶段占主导",
                f"服务端平均解码耗时占端到端延迟 {decode_share:.1f}%，客户端 TPOT P50 为 {tpot:.1f}ms/token；"
                "延迟主要受输出长度与解码吞吐影响。",
                {"decode_share_pct": decode_share, "tpot_p50_ms": tpot, "decode_time_avg_s": decode_avg},
            )
        elif prefill_avg is not None:
            prefill_share = prefill_avg / e2e_avg * 100.0
            add(
                "info",
                "预填充与解码耗时构成",
                f"服务端平均预填充占 {prefill_share:.1f}%、解码占 {decode_share:.1f}%；"
                f"客户端 TPOT P50 {tpot:.1f}ms/token。",
                {"prefill_share_pct": prefill_share, "decode_share_pct": decode_share},
            )
    else:
        add("info", "解码耗时指标未提供", "目标 /metrics 未提供 request_decode_time_seconds，无法计算解码占比。")

    # 5. 服务端吞吐与客户端 Token 速率背离
    if server_tps is not None and client_tps:
        ratio = client_tps / server_tps if server_tps else None
        if ratio is not None and (ratio < 0.6 or ratio > 1.6):
            add(
                "warning",
                "服务端与客户端吞吐背离",
                f"服务端 avg_generation_throughput 约 {server_tps:.2f} token/s，客户端统计生成吞吐 {client_tps:.2f} token/s，"
                f"比值 {ratio:.2f}；可能包含其他流量、统计窗口差异或客户端并发等待。",
                {"server_tps": server_tps, "client_tps": client_tps, "ratio": ratio},
            )
        else:
            add(
                "info",
                "服务端与客户端吞吐基本一致",
                f"服务端吞吐约 {server_tps:.2f} token/s，客户端 {client_tps:.2f} token/s。",
                {"server_tps": server_tps, "client_tps": client_tps},
            )
    elif server_tps is None:
        gen_delta = _delta(server_before, server_after, "generation_tokens_total")
        elapsed = _elapsed_sec(server_before, server_after)
        if gen_delta is not None and elapsed and elapsed > 0:
            derived_tps = gen_delta / elapsed
            detail = (
                f"目标未提供 avg_generation_throughput_toks_per_s，改用 generation_tokens_total 计数器增量 "
                f"{gen_delta:.0f} tokens / 窗口 {elapsed:.1f}s ≈ {derived_tps:.2f} token/s（实例级口径，可能包含其他流量）"
            )
            ratio = (client_tps / derived_tps) if (client_tps and derived_tps) else None
            if client_tps:
                detail += f"；客户端生成吞吐 {client_tps:.2f} token/s"
                if ratio is not None:
                    detail += f"，比值 {ratio:.2f}"
                    if ratio < 0.6 or ratio > 1.6:
                        detail += "；差异较大，可能来自其他业务流量、窗口边界或统计口径差异"
            add(
                "warning" if (ratio is not None and (ratio < 0.6 or ratio > 1.6)) else "info",
                "服务端吞吐（计数器派生）",
                detail + "。",
                {"derived_server_tps": round(derived_tps, 3), "generation_tokens_delta": gen_delta, "window_sec": elapsed, "client_tps": client_tps},
            )
        else:
            add("info", "服务端吞吐指标未提供", "目标 /metrics 未提供 avg_generation_throughput_toks_per_s，且窗口内无可用 generation_tokens_total 计数器增量。")

    # 6. 错误与成功率
    if success_rate is not None and success_rate < 100:
        if error_summary:
            brief = "、".join(f"{k}×{v}" for k, v in error_summary.items())
            add("warning", "存在失败请求", f"成功率 {success_rate:.1f}%，错误分类：{brief}。", {"error_summary": error_summary})
        else:
            add("warning", "存在失败请求", f"成功率 {success_rate:.1f}%，未记录具体错误分类。")

    if concurrency >= 50 and kv_usage is not None and kv_usage > 0.8:
        add(
            "info",
            "高并发下资源压力较大",
            f"并发 {concurrency} 时 KV Cache 使用率 {kv_usage * 100:.1f}%，建议结合任务组曲线确认真实容量边界。",
            {"concurrency": concurrency},
        )

    # 7. 以下为 /metrics 全量指标的进一步分析（实例级口径，可能包含其他流量）
    if server_available:
        after_snap = server_after or {}
        before_snap = server_before or {}
        histograms = after_snap.get("histograms") or {}
        inc = "实例级口径，可能包含其他流量"

        def hist_ms(base: str, field: str) -> float | None:
            v = (histograms.get(base) or {}).get(field)
            return round(float(v) * 1000.0, 2) if v is not None else None

        # 7.1 服务端直方图延迟 vs 客户端分位数
        ttft_avg = hist_ms("time_to_first_token_seconds", "avg")
        ttft_p95 = hist_ms("time_to_first_token_seconds", "p95")
        client_ttft_p50 = summary.get("ttft_p50_ms")
        client_ttft_p95 = summary.get("ttft_p95_ms")
        if ttft_avg is not None and client_ttft_p50 is not None:
            ratio = (client_ttft_p50 / ttft_avg) if ttft_avg else None
            detail = (
                f"服务端直方图 TTFT 均值 {ttft_avg:.1f}ms、P95 {_fmt(ttft_p95, 1)}ms；"
                f"客户端 TTFT P50 {_fmt(client_ttft_p50, 1)}ms、P95 {_fmt(client_ttft_p95, 1)}ms（{inc}，累计统计窗口）。"
            )
            if ratio is not None and (ratio > 2.5 or ratio < 0.4):
                add(
                    "info",
                    "服务端与客户端 TTFT 口径差异",
                    detail + " 两者差异较大，可能来自服务端累计窗口、其他业务流量或网络/客户端排队开销。",
                    {"server_ttft_avg_ms": ttft_avg, "server_ttft_p95_ms": ttft_p95, "client_ttft_p50_ms": client_ttft_p50},
                )
            else:
                add("info", "服务端 TTFT 直方图交叉参考", detail, {"server_ttft_avg_ms": ttft_avg, "server_ttft_p95_ms": ttft_p95})
        e2e_avg = hist_ms("e2e_request_latency_seconds", "avg")
        e2e_p95 = hist_ms("e2e_request_latency_seconds", "p95")
        if e2e_avg is not None and summary.get("e2e_p50_ms") is not None:
            add(
                "info",
                "服务端 E2E 直方图交叉参考",
                f"服务端延迟直方图均值 {e2e_avg:.1f}ms、P95 {_fmt(e2e_p95, 1)}ms；客户端 E2E P50 {_fmt(summary.get('e2e_p50_ms'), 1)}ms、"
                f"P95 {_fmt(summary.get('e2e_p95_ms'), 1)}ms（{inc}）。",
                {"server_e2e_avg_ms": e2e_avg, "server_e2e_p95_ms": e2e_p95},
            )
        server_tpot_avg = after_metrics.get("time_per_output_token_avg_s")
        if server_tpot_avg is None:
            server_tpot_avg = after_metrics.get("request_time_per_output_token_avg_s")
        if server_tpot_avg is None:
            server_tpot_avg = after_metrics.get("itl_avg_s")
        if server_tpot_avg is not None and tpot is not None:
            add(
                "info",
                "服务端 TPOT/ITL 直方图交叉参考",
                f"服务端每输出 token 平均耗时 {float(server_tpot_avg) * 1000:.2f}ms；客户端 TPOT P50 {_fmt(tpot, 2)}ms（{inc}）。",
                {"server_tpot_avg_ms": round(float(server_tpot_avg) * 1000, 2), "client_tpot_p50_ms": tpot},
            )

        # 7.2 请求构成、批处理规模与参数分布
        prompt_avg = after_metrics.get("request_prompt_tokens_avg")
        gen_avg = after_metrics.get("request_generation_tokens_avg")
        max_tokens_avg = after_metrics.get("request_params_max_tokens_avg")
        iter_tokens = after_metrics.get("iteration_tokens_avg")
        parts = []
        if prompt_avg is not None:
            parts.append(f"平均输入 {float(prompt_avg):.1f} tokens")
        if gen_avg is not None:
            parts.append(f"平均输出 {float(gen_avg):.1f} tokens")
        if max_tokens_avg is not None:
            parts.append(f"请求 max_tokens 参数均值 {float(max_tokens_avg):.1f}")
        if iter_tokens is not None:
            parts.append(f"每次调度迭代平均处理 {float(iter_tokens):.1f} tokens（批处理规模代理）")
        if parts:
            add(
                "info",
                "服务端请求构成与调度规模",
                "服务端直方图统计：" + "；".join(parts) + f"（{inc}）。",
                {
                    "request_prompt_tokens_avg": prompt_avg,
                    "request_generation_tokens_avg": gen_avg,
                    "request_params_max_tokens_avg": max_tokens_avg,
                    "iteration_tokens_avg": iter_tokens,
                },
            )

        # 7.3 请求完成增量（按 finished_reason）与客户端对照
        success_delta = _delta(server_before, server_after, "request_success_total")
        reason_delta = _dict_delta(server_before, server_after, "request_success_by_reason")
        if success_delta is not None:
            reason_text = "、".join(f"{k} +{v:.0f}" for k, v in reason_delta.items() if v > 0) or "无明细"
            detail = f"服务端成功请求计数增量 {success_delta:.0f}（完成原因：{reason_text}），客户端本次成功 {summary.get('success_count', '—')} 条（{inc}）。"
            if summary.get("total_count") is not None and success_delta > float(summary.get("total_count") or 0) * 1.5:
                detail += " 服务端增量明显大于本次请求数，说明窗口内还有其他流量。"
            add(
                "info",
                "服务端请求完成增量",
                detail,
                {"request_success_delta": success_delta, "request_success_by_reason_delta": reason_delta},
            )
            abort_delta = float(reason_delta.get("abort") or 0.0)
            if abort_delta > 0 and success_rate == 100:
                add("info", "存在被中止的请求", f"服务端记录到 {abort_delta:.0f} 个 abort 完成原因（可能来自其他客户端中断，{inc}）。")

        # 7.4 其余缓存维度
        ext_hits_delta = _delta(server_before, server_after, "external_prefix_cache_hits_total")
        mm_hits_delta = _delta(server_before, server_after, "mm_cache_hits_total")
        cache_parts = []
        if ext_hits_delta is not None and ext_hits_delta > 0:
            cache_parts.append(f"外部前缀缓存命中增量 {ext_hits_delta:.0f}")
        if mm_hits_delta is not None and mm_hits_delta > 0:
            cache_parts.append(f"多模态缓存命中增量 {mm_hits_delta:.0f}")
        mm_rate = after_metrics.get("mm_cache_hit_rate_pct")
        if mm_rate is not None and float(mm_rate) > 0:
            cache_parts.append(f"多模态缓存命中率 {float(mm_rate):.2f}%")
        if cache_parts:
            add("info", "其他缓存维度", "；".join(cache_parts) + f"（{inc}）。", {"cache_parts": cache_parts})

        # 7.5 cache_config 与 block_size 配置比对
        cache_config = after_snap.get("cache_config") or {}
        server_block = cache_config.get("block_size")
        prefix_enabled = str(cache_config.get("enable_prefix_caching", "")).lower() in ("true", "1")
        if server_block is not None:
            detail = f"服务端 cache_config 报告 block_size={server_block}"
            if block_size is not None:
                try:
                    same = int(float(str(server_block))) == int(block_size)
                except Exception:
                    same = True
                if same:
                    detail += f"，与本次配置 block_size={block_size} 一致。"
                    add("info", "Block 大小自动核对一致", detail, {"server_block_size": server_block, "task_block_size": block_size})
                else:
                    add(
                        "warning",
                        "Block 大小配置与服务端不一致",
                        detail + f"，本次配置为 {block_size}；理论命中率与提示词对齐可能存在偏差。",
                        {"server_block_size": server_block, "task_block_size": block_size},
                    )
            else:
                add("info", "服务端缓存配置", detail + "。", {"cache_config": cache_config})
            if "enable_prefix_caching" in cache_config and not prefix_enabled and (theoretical or 0) > 0:
                add(
                    "warning",
                    "服务端未启用前缀缓存",
                    f"cache_config.enable_prefix_caching={cache_config.get('enable_prefix_caching')}，但本次设置了前缀缓存场景，实际命中率可能接近 0。",
                    {"enable_prefix_caching": cache_config.get("enable_prefix_caching")},
                )
        elif cache_config:
            add("info", "服务端缓存配置", "已采集 cache_config：" + "、".join(f"{k}={v}" for k, v in list(cache_config.items())[:8]) + "。", {"cache_config": cache_config})

        # 7.6 引擎状态与进程重启
        sleep_state = after_metrics.get("engine_sleep_state")
        if sleep_state is not None and float(sleep_state) > 0:
            add("warning", "推理引擎处于休眠状态", f"engine_sleep_state={sleep_state}，引擎可能处于 sleep 模式，会显著影响延迟与可用并发。", {"engine_sleep_state": sleep_state})
        start_b = (before_snap.get("process") or {}).get("start_time_seconds")
        start_a = (after_snap.get("process") or {}).get("start_time_seconds")
        if start_b is not None and start_a is not None and float(start_a) != float(start_b):
            add("warning", "服务端进程在压测窗口内发生重启", f"process_start_time_seconds 由 {start_b} 变为 {start_a}，累计指标已重置，窗口增量与诊断结论可能失真。", {"before": start_b, "after": start_a})

        # 7.7 进程资源（CPU 利用率、内存、FD）
        elapsed = _elapsed_sec(server_before, server_after)
        cpu_b = (before_snap.get("process") or {}).get("cpu_seconds_total")
        cpu_a = (after_snap.get("process") or {}).get("cpu_seconds_total")
        rss = (after_snap.get("process") or {}).get("resident_memory_bytes")
        open_fds = (after_snap.get("process") or {}).get("open_fds")
        max_fds = (after_snap.get("process") or {}).get("max_fds")
        if cpu_b is not None and cpu_a is not None and elapsed and float(cpu_a) >= float(cpu_b):
            cpu_pct = (float(cpu_a) - float(cpu_b)) / elapsed * 100.0
            detail = f"窗口 {elapsed:.1f}s 内进程 CPU 利用率约 {cpu_pct:.1f}%"
            if rss is not None:
                detail += f"，常驻内存 {float(rss) / (1024 * 1024):.0f} MB"
            if open_fds is not None and max_fds:
                detail += f"，打开文件描述符 {float(open_fds):.0f}/{float(max_fds):.0f}"
            detail += "（服务端进程级口径）。"
            add(
                "warning" if cpu_pct >= 95 else "info",
                "服务端进程资源",
                detail,
                {"cpu_pct": round(cpu_pct, 2), "rss_bytes": rss, "open_fds": open_fds, "max_fds": max_fds},
            )

        # 7.8 HTTP 接口层指标
        http_after = after_snap.get("http") or {}
        http_delta = _delta(server_before, server_after, "http_requests_total")
        http_latency_ms = None
        if http_after.get("request_duration_avg_s") is not None:
            http_latency_ms = round(float(http_after["request_duration_avg_s"]) * 1000.0, 2)
        status_b = (((before_snap.get("http") or {}).get("by_status")) or {})
        status_a = (http_after.get("by_status") or {})
        bad_status = 0.0
        for code, value in status_a.items():
            if str(code).startswith(("4", "5")):
                try:
                    base = float(status_b.get(code, 0.0) or 0.0)
                    delta = float(value) - base
                except Exception:
                    continue
                if delta > 0:
                    bad_status += delta
        by_handler = http_after.get("by_handler") or {}
        if http_delta is not None or http_latency_ms is not None:
            parts = []
            if http_delta is not None:
                parts.append(f"HTTP 请求增量 {http_delta:.0f}")
            if http_latency_ms is not None:
                parts.append(f"平均耗时 {http_latency_ms:.1f}ms")
            if by_handler:
                top = sorted(by_handler.items(), key=lambda kv: kv[1], reverse=True)[:3]
                parts.append("主要接口：" + "、".join(f"{k}（{v:.0f}）" for k, v in top))
            add(
                "warning" if bad_status > 0 else "info",
                "HTTP 接口层指标",
                "；".join(parts) + f"（{inc}，含健康检查/指标抓取等内部请求）。",
                {"http_requests_delta": http_delta, "http_latency_ms": http_latency_ms, "bad_status_delta": bad_status},
            )
        if bad_status > 0:
            add("warning", "HTTP 层出现 4xx/5xx 响应", f"窗口内 4xx/5xx 响应增量 {bad_status:.0f} 次，可能存在接口调用异常（{inc}）。", {"bad_status_delta": bad_status})

        # 7.9 指标覆盖情况：不遗漏已采集的其他指标族
        families = after_snap.get("families") or {}
        names = after_snap.get("metric_names_found") or []
        unparsed = after_snap.get("unparsed_lines") or 0
        excluded = after_snap.get("excluded_other_model_series") or 0
        cov = []
        if names:
            cov.append(f"解析到 {len(names)} 个指标名")
        if families:
            cov.append(f"{len(families)} 个指标族已汇总")
        if histograms:
            cov.append(f"{len(histograms)} 个直方图已计算分位数")
        if excluded:
            cov.append(f"按模型标签过滤 {excluded} 条其他模型序列")
        if unparsed:
            cov.append(f"{unparsed} 行无法解析")
        if cov:
            add(
                "info",
                "服务端指标覆盖范围",
                "，".join(cov) + "；其余指标值已随快照保存并可在页面查看。",
                {"metric_names": len(names), "families": len(families), "histograms": len(histograms)},
            )
    return notes
