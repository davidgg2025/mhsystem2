from __future__ import annotations

import csv
import html
import io
import json
import re
from datetime import datetime
from pathlib import Path

from ..core.config import AppConfig
from ..core.timeutil import now_iso

INVALID_FILENAME = re.compile(r'[\\/:*?"<>|\r\n\t]+')


def sanitize_filename(name: str, *, fallback: str = "report") -> str:
    cleaned = INVALID_FILENAME.sub("_", str(name or "")).strip(" ._")
    cleaned = re.sub(r"_{2,}", "_", cleaned)
    return cleaned[:80] or fallback


def _fmt(value, digits: int = 2, suffix: str = "") -> str:
    if value is None or value == "":
        return "—"
    try:
        return f"{float(value):.{digits}f}{suffix}"
    except Exception:
        return html.escape(str(value))


def _svg_line(points: list[dict], key: str, *, width: int = 720, height: int = 180, color: str = "#0ea5e9", title: str = "") -> str:
    values = [(p.get("t"), p.get(key)) for p in points if p.get(key) is not None]
    if not values:
        return f'<div class="muted">暂无 {html.escape(title)} 数据</div>'
    max_y = max(float(v) for _, v in values) or 1.0
    min_y = min(float(v) for _, v in values)
    span = max(max_y - min_y, 1e-6)
    n = max(1, len(values) - 1)
    pad = 28
    coords = []
    for idx, (_, value) in enumerate(values):
        x = pad + (width - pad * 2) * (idx / n)
        y = height - pad - (height - pad * 2) * ((float(value) - min_y) / span)
        coords.append(f"{x:.1f},{y:.1f}")
    polyline = " ".join(coords)
    return f"""
    <figure class="chart">
      <figcaption>{html.escape(title)}（最大 {max_y:.2f}，最小 {min_y:.2f}）</figcaption>
      <svg viewBox="0 0 {width} {height}" width="100%" height="{height}" role="img" aria-label="{html.escape(title)}">
        <rect x="0" y="0" width="{width}" height="{height}" fill="#f8fafc" stroke="#e2e8f0"/>
        <line x1="{pad}" y1="{height - pad}" x2="{width - pad}" y2="{height - pad}" stroke="#cbd5e1"/>
        <line x1="{pad}" y1="{pad}" x2="{pad}" y2="{height - pad}" stroke="#cbd5e1"/>
        <polyline fill="none" stroke="{color}" stroke-width="2.2" points="{polyline}"/>
      </svg>
    </figure>"""


def _target_version(task: dict) -> str:
    metrics = (task.get("server_metrics") or {}).get("after") or {}
    version = metrics.get("vllm_version") or metrics.get("engine_version") or ""
    if version:
        return str(version)
    caps = (task.get("config") or {}).get("target_version")
    return str(caps or "未记录")


def _summary_table(summary: dict) -> str:
    rows = [
        ("状态", summary.get("status")),
        ("总请求数 / 成功", f"{summary.get('total_count') or 0} / {summary.get('success_count') or 0}"),
        ("成功率", _fmt(summary.get("success_rate"), 2, "%")),
        ("QPS（成功/秒）", _fmt(summary.get("qps"), 3)),
        ("输出吞吐", _fmt(summary.get("generation_tps"), 2, " token/s")),
        ("每卡输出吞吐", _fmt(summary.get("per_gpu_gen_tps"), 2, " token/s/卡")),
        ("每卡输入吞吐", _fmt(summary.get("per_gpu_prompt_tps"), 2, " token/s/卡")),
        ("每卡请求速率", _fmt(summary.get("per_gpu_rps"), 3, " req/s/卡")),
        ("TTFT P50 / P95 / P99", f"{_fmt(summary.get('ttft_p50_ms'))} / {_fmt(summary.get('ttft_p95_ms'))} / {_fmt(summary.get('ttft_p99_ms'))} ms"),
        ("TPOT P50 / P95 / P99", f"{_fmt(summary.get('tpot_p50_ms'))} / {_fmt(summary.get('tpot_p95_ms'))} / {_fmt(summary.get('tpot_p99_ms'))} ms"),
        ("E2E P50 / P95 / P99", f"{_fmt(summary.get('e2e_p50_ms'))} / {_fmt(summary.get('e2e_p95_ms'))} / {_fmt(summary.get('e2e_p99_ms'))} ms"),
        ("输入 / 输出 Token", f"{summary.get('prompt_tokens_total') or 0} / {summary.get('completion_tokens_total') or 0}"),
        ("缓存命中 Token", str(summary.get("cached_tokens_total") or 0)),
        ("理论命中率", _fmt(summary.get("theoretical_hit_rate"), 2, "%") + ("（估算）" if summary.get("theoretical_hit_rate_estimated") else "")),
        ("实际命中率", _fmt(summary.get("actual_hit_rate"), 2, "%")),
        ("实际命中率来源", str(summary.get("actual_hit_rate_source") or "无数据")),
        ("指标口径命中率", _fmt(summary.get("prometheus_hit_rate"), 2, "%")),
        ("偏差（百分点）", _fmt(summary.get("deviation_pp"), 2, " pp")),
        ("Token 来源", str(summary.get("token_source") or "未提供")),
    ]
    body = "".join(f"<tr><th>{html.escape(str(k))}</th><td>{html.escape(str(v))}</td></tr>" for k, v in rows)
    return f"<table class='kv'>{body}</table>"


def _server_metrics_table(server: dict) -> str:
    before = ((server or {}).get("before") or {})
    after = ((server or {}).get("after") or {})
    mb = before.get("metrics") or {}
    ma = after.get("metrics") or {}
    keys = [
        ("num_requests_running", "运行中请求"),
        ("num_requests_waiting", "排队请求"),
        ("kv_cache_usage_perc", "KV Cache 使用率"),
        ("prefix_cache_hits_total", "前缀缓存命中计数"),
        ("prefix_cache_queries_total", "前缀缓存查询计数"),
        ("num_preemptions_total", "抢占次数"),
        ("request_queue_time_avg_s", "平均队列耗时（s）"),
        ("request_prefill_time_avg_s", "平均预填充耗时（s）"),
        ("request_decode_time_avg_s", "平均解码耗时（s）"),
        ("avg_generation_throughput_toks_per_s", "服务端平均生成吞吐"),
        ("ttft_avg_s", "TTFT 均值（s，直方图）"),
        ("itl_avg_s", "ITL 均值（s，直方图）"),
        ("e2e_latency_avg_s", "E2E 延迟均值（s，直方图）"),
        ("time_per_output_token_avg_s", "每输出 token 耗时均值（s）"),
        ("request_prompt_tokens_avg", "平均输入 tokens"),
        ("request_generation_tokens_avg", "平均输出 tokens"),
        ("request_params_max_tokens_avg", "max_tokens 参数均值"),
        ("iteration_tokens_avg", "每调度迭代平均 tokens"),
        ("prompt_tokens_total", "输入 Token 累计"),
        ("generation_tokens_total", "输出 Token 累计"),
        ("request_success_total", "成功请求累计"),
        ("external_prefix_cache_hits_total", "外部前缀缓存命中累计"),
        ("mm_cache_hits_total", "多模态缓存命中累计"),
        ("prefix_cache_hit_rate_pct", "前缀缓存命中率（计数器口径 %）"),
        ("cache_block_size", "vLLM 报告 block_size"),
        ("engine_sleep_state", "引擎休眠状态"),
        ("http_requests_total", "HTTP 请求累计"),
        ("http_request_duration_avg_s", "HTTP 平均耗时（s）"),
        ("process_cpu_seconds_total", "进程 CPU 累计秒"),
        ("process_resident_memory_bytes", "进程常驻内存（B）"),
    ]
    rows = []
    for key, label in keys:
        rows.append(
            f"<tr><th>{html.escape(label)}</th><td>{_fmt(mb.get(key))}</td><td>{_fmt(ma.get(key))}</td></tr>"
        )
    available = "可用" if (after.get("available") or before.get("available")) else f"不可用（{html.escape(str(after.get('reason') or before.get('reason') or '未提供'))}）"
    extra_parts = []
    histograms = after.get("histograms") or {}
    if histograms:
        hrows = []
        for base, item in histograms.items():
            if not isinstance(item, dict):
                continue
            hrows.append(
                f"<tr><th>{html.escape(str(base))}</th><td>{_fmt(item.get('avg'), 4)}</td><td>{_fmt(item.get('p50'), 4)}</td>"
                f"<td>{_fmt(item.get('p95'), 4)}</td><td>{_fmt(item.get('p99'), 4)}</td></tr>"
            )
        if hrows:
            extra_parts.append(
                "<p class='muted'>直方图/摘要明细（压测后；秒或 tokens；实例级口径）：</p>"
                "<table class='kv'><tr><th>直方图</th><th>均值</th><th>P50</th><th>P95</th><th>P99</th></tr>"
                + "".join(hrows)
                + "</table>"
            )
    families = after.get("families") or {}
    if families:
        frows = []
        for name, item in families.items():
            if not isinstance(item, dict):
                continue
            frows.append(
                f"<tr><th>{html.escape(str(name))}</th><td>{html.escape(str(item.get('type') or ''))}</td>"
                f"<td>{_fmt(item.get('sum'))}</td><td>{_fmt(item.get('avg'))}</td><td>{_fmt(item.get('max'))}</td></tr>"
            )
        if frows:
            extra_parts.append(
                "<p class='muted'>其余指标族汇总（解析到的指标未丢弃）：</p>"
                "<table class='kv'><tr><th>指标族</th><th>类型</th><th>合计</th><th>均值</th><th>最大</th></tr>"
                + "".join(frows)
                + "</table>"
            )
    groups = after.get("groups") or {}
    grows = []
    for key, label in (
        ("request_success_by_reason", "完成原因"),
        ("http_requests_by_status", "HTTP 状态"),
        ("http_requests_by_handler", "HTTP 接口"),
    ):
        data = groups.get(key) or {}
        if isinstance(data, dict) and data:
            val = "、".join(f"{k}: {_fmt(v, 0)}" for k, v in data.items())
            grows.append(f"<tr><th>{html.escape(label)}</th><td>{html.escape(val)}</td></tr>")
    if grows:
        extra_parts.append("<p class='muted'>分组明细（实例级口径）：</p><table class='kv'>" + "".join(grows) + "</table>")
    cache_config = after.get("cache_config") or {}
    if cache_config:
        extra_parts.append(
            "<p class='muted'>cache_config："
            + html.escape("、".join(f"{k}={v}" for k, v in list(cache_config.items())[:10]))
            + "</p>"
        )
    return (
        f"<p class='muted'>服务端指标：{available}；采集时间 {html.escape(str(before.get('captured_at') or '—'))} → {html.escape(str(after.get('captured_at') or '—'))}</p>"
        "<table class='kv'><tr><th>指标</th><th>压测前</th><th>压测后</th></tr>"
        + "".join(rows)
        + "</table>"
        + "".join(extra_parts)
    )


def _diagnostics_block(diagnostics: list) -> str:
    if not diagnostics:
        return "<p class='muted'>无诊断结论（指标不足）。</p>"
    items = []
    for item in diagnostics:
        if isinstance(item, str):
            items.append(f"<li>{html.escape(item)}</li>")
            continue
        severity = str(item.get("severity") or "info")
        title = html.escape(str(item.get("title") or ""))
        detail = html.escape(str(item.get("detail") or ""))
        items.append(f"<li class='sev-{html.escape(severity)}'><strong>{title}</strong>：{detail}</li>")
    return f"<ul class='diag'>{''.join(items)}</ul>"


def _group_block(task: dict) -> str:
    summary = task.get("summary") or {}
    rows = summary.get("rows") or []
    curve = summary.get("curve") or []
    recommendation = summary.get("recommendation") or task.get("recommendation") or {}
    if not rows and not curve:
        return ""
    header = (
        "<tr><th>档位</th><th>并发</th><th>输入</th><th>输出</th><th>理论命中率</th><th>状态</th><th>样本</th>"
        "<th>成功率</th><th>QPS</th><th>输出吞吐</th><th>每卡吞吐</th><th>TTFT P95</th><th>TPOT P95</th><th>KV Cache</th></tr>"
    )
    body = []
    for row in rows:
        body.append(
            "<tr>"
            f"<td>{html.escape(str(row.get('label') or ''))}</td>"
            f"<td>{_fmt(row.get('concurrency'), 0)}</td>"
            f"<td>{_fmt(row.get('input_tokens'), 0)}</td>"
            f"<td>{_fmt(row.get('max_tokens'), 0)}</td>"
            f"<td>{_fmt(row.get('hit_rate'), 1, '%')}</td>"
            f"<td>{html.escape(str(row.get('status') or ''))}</td>"
            f"<td>{_fmt(row.get('sample_count'), 0)}{'' if row.get('sample_sufficient') else '（不足）'}</td>"
            f"<td>{_fmt(row.get('success_rate'), 2, '%')}</td>"
            f"<td>{_fmt(row.get('qps'), 3)}</td>"
            f"<td>{_fmt(row.get('generation_tps'), 2)}</td>"
            f"<td>{_fmt(row.get('per_gpu_gen_tps'), 2)}</td>"
            f"<td>{_fmt(row.get('ttft_p95_ms'))} ms</td>"
            f"<td>{_fmt(row.get('tpot_p95_ms'))} ms</td>"
            f"<td>{_fmt(row.get('kv_cache_usage_perc'))}</td>"
            "</tr>"
        )
    chart_specs = [
        ("per_gpu_gen_tps", "每卡生成吞吐 vs 并发", "#0ea5e9"),
        ("ttft_p95_ms", "TTFT P95 vs 并发", "#f97316"),
        ("success_rate", "成功率 vs 并发", "#22c55e"),
        ("kv_cache_usage_perc", "KV Cache 使用率 vs 并发", "#a855f7"),
        ("num_requests_waiting", "排队请求数 vs 并发", "#ef4444"),
    ]
    charts = []
    for key, title, color in chart_specs:
        points = [{"t": c.get("concurrency"), key: c.get(key)} for c in curve]
        charts.append(_svg_line(points, key, title=f"{title}（横轴为并发）", color=color))
    rec_rows = []
    for key, label in (
        ("best_concurrency", "最佳并发"),
        ("max_safe_concurrency", "最大安全并发"),
    ):
        rec_rows.append(f"<tr><th>{label}</th><td>{_fmt(recommendation.get(key), 0)}</td></tr>")
    per_gpu = recommendation.get("per_gpu") or {}
    rec_rows.append(
        f"<tr><th>每卡最佳并发 / 最大安全并发</th><td>{_fmt(per_gpu.get('best_concurrency_per_gpu'), 2)} / {_fmt(per_gpu.get('max_safe_concurrency_per_gpu'), 2)}</td></tr>"
    )
    knee = recommendation.get("knee") or {}
    rec_rows.append(f"<tr><th>吞吐拐点</th><td>{_fmt(knee.get('concurrency'), 0)}</td></tr>")
    reasons = recommendation.get("reasons") or []
    suggestions = recommendation.get("suggestions") or []
    return f"""
    <h2>任务组参数矩阵</h2>
    <table class="grid"><thead>{header}</thead><tbody>{''.join(body)}</tbody></table>
    <h2>分组曲线</h2>
    <div class="charts">{''.join(charts)}</div>
    <h2>最佳并发推荐</h2>
    <table class="kv">{''.join(rec_rows)}</table>
    {('<h3>推荐依据</h3><ul>' + ''.join(f'<li>{html.escape(x)}</li>' for x in reasons) + '</ul>') if reasons else ''}
    {('<h3>建议</h3><ul>' + ''.join(f'<li>{html.escape(x)}</li>' for x in suggestions) + '</ul>') if suggestions else ''}
    """


def render_stress_html(task: dict) -> str:
    """生成自包含静态 HTML 报告（内联样式与 SVG，无外部资源）。"""
    summary = task.get("summary") or {}
    config = task.get("config") or {}
    title = sanitize_filename(task.get("name") or "压测报告", fallback="压测报告")
    generated = now_iso()
    is_group = task.get("kind") == "group"
    status = summary.get("status") or task.get("status")
    rows = [
        ("任务名称", task.get("name")),
        ("任务类型", "参数矩阵（任务组）" if is_group else "单任务压测"),
        ("目标", f"{task.get('target_name') or ''}（{task.get('model_name') or ''}）"),
        ("GPU 卡数", f"{task.get('gpu_count') or 1}" + ("" if task.get("gpu_count_confirmed") else "（未确认，按 1 卡归一化）")),
        ("vLLM 版本", _target_version(task)),
        ("时间标签", task.get("time_slot") or "—"),
        ("开始 / 结束", f"{task.get('started_at') or '—'} / {task.get('finished_at') or '—'}"),
        ("运行时长", _fmt(task.get("duration_sec"), 2, " s")),
        ("并发 / 输入 / 输出", f"{config.get('concurrency', '—')} / {config.get('input_tokens', '—')} / {config.get('max_tokens', '—')}"),
        ("QPS 上限 / 斜坡升温", f"{config.get('qps_limit') or '不限'} / {config.get('ramp_up_sec') or 0}s"),
        ("熔断", (task.get("circuit_breaker") or {}).get("reason") or ("已启用（未触发）" if (task.get("circuit_breaker") or {}).get("enabled") else "未启用")),
        ("样本量", f"{summary.get('total_count') or task.get('sample_count') or 0}" + ("（充足）" if task.get("sample_sufficient") else "（不足或未判定）")),
        ("报告生成时间", generated),
    ]
    meta = "".join(f"<tr><th>{html.escape(k)}</th><td>{html.escape(str(v))}</td></tr>" for k, v in rows)
    bucket_svg = _svg_line(task.get("timeseries") or [], "ttft_p95_ms", title="TTFT P95（每秒）", color="#f97316")
    qps_svg = _svg_line(task.get("timeseries") or [], "qps", title="QPS（每秒成功数）", color="#0ea5e9")
    hit_svg = _svg_line(task.get("timeseries") or [], "actual_hit_rate", title="实际命中率（每秒）", color="#22c55e")
    return f"""<!DOCTYPE html>
<html lang="zh-CN"><head><meta charset="utf-8"/>
<meta name="viewport" content="width=device-width, initial-scale=1"/>
<title>{html.escape(title)}</title>
<style>
:root {{ color-scheme: light; }}
body {{ font-family: "Microsoft YaHei", "PingFang SC", -apple-system, Segoe UI, sans-serif; margin: 0; background: #f1f5f9; color: #0f172a; }}
.page {{ max-width: 1180px; margin: 0 auto; padding: 28px 28px 60px; background: #fff; }}
h1 {{ font-size: 24px; margin: 0 0 6px; }}
h2 {{ font-size: 18px; margin: 32px 0 12px; padding-bottom: 8px; border-bottom: 1px solid #e2e8f0; }}
h3 {{ font-size: 15px; margin: 18px 0 8px; }}
.sub {{ color: #64748b; font-size: 13px; }}
table {{ border-collapse: collapse; width: 100%; font-size: 12.5px; }}
table.kv th {{ width: 210px; text-align: left; background: #f8fafc; color: #475569; font-weight: 600; }}
table.kv th, table.kv td {{ border: 1px solid #e2e8f0; padding: 7px 10px; vertical-align: top; }}
table.grid th, table.grid td {{ border: 1px solid #e2e8f0; padding: 6px 8px; text-align: right; }}
table.grid th {{ background: #f8fafc; }}
table.grid td:first-child, table.grid th:first-child {{ text-align: left; }}
.muted {{ color: #94a3b8; font-size: 12.5px; }}
.diag li, .diag li.sev-info {{ margin: 4px 0; }}
.diag li.sev-warning {{ color: #b45309; }}
.diag li.sev-critical {{ color: #b91c1c; }}
.charts {{ display: grid; grid-template-columns: 1fr 1fr; gap: 14px; }}
.chart {{ margin: 0; border: 1px solid #e2e8f0; border-radius: 8px; padding: 10px; background: #fff; }}
.chart figcaption {{ font-size: 12.5px; color: #475569; margin-bottom: 6px; }}
footer {{ margin-top: 40px; color: #94a3b8; font-size: 12px; border-top: 1px solid #e2e8f0; padding-top: 12px; }}
@media print {{ body {{ background: #fff; }} .page {{ box-shadow: none; }} }}
</style></head>
<body><div class="page">
<h1>{html.escape(title)}</h1>
<div class="sub">大模型拨测与健康监测平台 · 离线报告 · 状态：{html.escape(str(status))}</div>
<h2>任务信息</h2>
<table class="kv">{meta}</table>
<h2>指标汇总</h2>
{_summary_table(summary)}
<h2>每秒时间序列</h2>
<div class="charts">{bucket_svg}{qps_svg}{hit_svg}</div>
<h2>服务端指标</h2>
{_server_metrics_table(task.get("server_metrics") or {})}
<h2>诊断结论</h2>
{_diagnostics_block(task.get("diagnostics") or [])}
{_group_block(task) if is_group else ""}
<footer>本报告由平台服务端渲染生成，无外部资源依赖；时间为本机本地时间（naive ISO8601）。</footer>
</div></body></html>"""


def render_stress_csv(task: dict) -> str:
    buffer = io.StringIO()
    writer = csv.writer(buffer)
    writer.writerow(["时间序列（每秒桶）"])
    writer.writerow(
        [
            "秒",
            "请求数",
            "成功数",
            "QPS",
            "成功率(%)",
            "TTFT_P50_ms",
            "TTFT_P95_ms",
            "TPOT_P50_ms",
            "TPOT_P95_ms",
            "E2E_P50_ms",
            "E2E_P95_ms",
            "输入Token",
            "输出Token",
            "实际命中率(%)",
        ]
    )
    for bucket in task.get("timeseries") or []:
        writer.writerow(
            [
                bucket.get("t"),
                bucket.get("count"),
                bucket.get("success_count"),
                bucket.get("qps"),
                bucket.get("success_rate"),
                bucket.get("ttft_p50_ms"),
                bucket.get("ttft_p95_ms"),
                bucket.get("tpot_p50_ms"),
                bucket.get("tpot_p95_ms"),
                bucket.get("e2e_p50_ms"),
                bucket.get("e2e_p95_ms"),
                bucket.get("prompt_tokens"),
                bucket.get("completion_tokens"),
                bucket.get("actual_hit_rate"),
            ]
        )
    summary = task.get("summary") or {}
    if task.get("kind") == "group":
        writer.writerow([])
        writer.writerow(["任务组子任务对比"])
        writer.writerow(["档位", "并发", "输入", "输出", "理论命中率", "状态", "样本", "成功率", "QPS", "输出吞吐", "每卡吞吐", "TTFT_P95", "TPOT_P95"])
        for row in summary.get("rows") or []:
            writer.writerow(
                [
                    row.get("label"),
                    row.get("concurrency"),
                    row.get("input_tokens"),
                    row.get("max_tokens"),
                    row.get("hit_rate"),
                    row.get("status"),
                    row.get("sample_count"),
                    row.get("success_rate"),
                    row.get("qps"),
                    row.get("generation_tps"),
                    row.get("per_gpu_gen_tps"),
                    row.get("ttft_p95_ms"),
                    row.get("tpot_p95_ms"),
                ]
            )
        recommendation = summary.get("recommendation") or {}
        writer.writerow([])
        writer.writerow(["最佳并发", "最大安全并发", "每卡最佳并发", "吞吐拐点"])
        writer.writerow(
            [
                recommendation.get("best_concurrency"),
                recommendation.get("max_safe_concurrency"),
                (recommendation.get("per_gpu") or {}).get("best_concurrency_per_gpu"),
                (recommendation.get("knee") or {}).get("concurrency"),
            ]
        )
    return "\ufeff" + buffer.getvalue()


def write_stress_report(cfg: AppConfig, task: dict) -> dict:
    cfg.reports_dir.mkdir(parents=True, exist_ok=True)
    stamp = (task.get("finished_at") or task.get("created_at") or now_iso()).replace("-", "").replace(":", "").replace("T", "-")
    base = sanitize_filename(f"{task.get('name') or '压测报告'}-{task.get('id', '')[:8]}-{stamp}")
    html_path = cfg.reports_dir / f"{base}.html"
    csv_path = cfg.reports_dir / f"{base}.csv"
    html_path.write_text(render_stress_html(task), encoding="utf-8")
    csv_path.write_text(render_stress_csv(task), encoding="utf-8")
    return {
        "html_path": str(html_path),
        "csv_path": str(csv_path),
        "html_name": html_path.name,
        "csv_name": csv_path.name,
    }


_DIAG_SEVERITY_RANK = {"critical": 0, "warning": 1, "info": 2}
_DIAG_SEVERITY_LABEL = {"critical": "严重", "warning": "警告"}


def compare_diagnostic_points(task: dict, limit: int = 3) -> list[str]:
    """提取任务诊断要点：执行异常与严重/警告优先，其后按原顺序补提示项；
    没有逐任务诊断时用任务组的推荐理由/建议；兼容旧数据的纯字符串诊断。"""
    limit = max(0, int(limit))
    ranked = []
    err = str(task.get("error_message") or "").strip()
    if err:
        ranked.append((0, -1, "警告", f"执行异常：{err}"))
    raw = task.get("diagnostics") or []
    for idx, item in enumerate(raw):
        if isinstance(item, str):
            title, detail, severity = item.strip(), "", "info"
        elif isinstance(item, dict):
            title = str(item.get("title") or "").strip()
            detail = str(item.get("detail") or "").strip()
            severity = str(item.get("severity") or "info").strip()
            if not title and detail:
                title, detail = detail, ""
        else:
            continue
        if not title and not detail:
            continue
        rank = _DIAG_SEVERITY_RANK.get(severity, 2)
        tag = _DIAG_SEVERITY_LABEL.get(severity, "")
        ranked.append((rank, idx, tag, f"{title}：{detail}" if detail else title))
    if not ranked:
        rec = task.get("recommendation") or {}
        texts = list(rec.get("reasons") or []) + list(rec.get("suggestions") or [])
        for idx, text in enumerate(texts):
            value = str(text or "").strip()
            if value:
                ranked.append((2, idx, "", value))
    ranked.sort(key=lambda it: (it[0], it[1]))
    points = []
    for _, _, tag, text in ranked[:limit]:
        points.append(f"[{tag}] {text}" if tag else text)
    return points


# ---------------- 对比结论：把配置差异与指标差异对齐 ----------------

# 关键指标：key、中文、单位、方向、差异阈值键（阈值取设置项，见 DEFAULT_COMPARE_THRESHOLDS）
_COMPARE_FOCUS = [
    ("success_rate", "成功率", "%", "higher", "success_pp"),
    ("qps", "QPS", "", "higher", "diff_pct"),
    ("per_gpu_gen_tps", "每卡输出吞吐", "tok/s", "higher", "diff_pct"),
    ("ttft_p95_ms", "TTFT P95", "ms", "lower", "diff_pct"),
    ("tpot_p95_ms", "TPOT P95", "ms", "lower", "diff_pct"),
    ("e2e_p95_ms", "E2E P95", "ms", "lower", "diff_pct"),
    ("actual_hit_rate", "实际命中率", "%", "higher", "hit_pp"),
]

# 默认阈值：百分比指标按百分点，其余按相对差异 %；可由设置项 compare_diff_pct/compare_success_pp/compare_hit_pp 覆盖
DEFAULT_COMPARE_THRESHOLDS = {"diff_pct": 5.0, "success_pp": 0.5, "hit_pp": 1.0}


def normalize_compare_thresholds(raw: dict | None) -> dict:
    """把外部传入的阈值收敛到默认值与合理范围，非法值静默回退默认，避免设置异常导致对比报错。"""
    out = dict(DEFAULT_COMPARE_THRESHOLDS)
    for key in out:
        value = _num((raw or {}).get(key))
        if value is not None and value > 0:
            out[key] = float(value)
    return out

# 配置项 → 它可能影响的关键指标（只列 _COMPARE_FOCUS 中的 key）
_CONFIG_IMPACT = {
    "stream": {"ttft_p95_ms", "tpot_p95_ms", "e2e_p95_ms"},
    "concurrency": {"qps", "per_gpu_gen_tps", "ttft_p95_ms", "tpot_p95_ms"},
    "input_tokens": {"ttft_p95_ms", "tpot_p95_ms", "e2e_p95_ms", "per_gpu_gen_tps"},
    "max_tokens": {"tpot_p95_ms", "e2e_p95_ms", "per_gpu_gen_tps"},
    "hit_rate": {"ttft_p95_ms", "actual_hit_rate", "qps", "per_gpu_gen_tps"},
    "qps_limit": {"qps", "ttft_p95_ms", "success_rate"},
    "ramp_up_sec": {"qps", "ttft_p95_ms", "success_rate"},
    "warmup_count": {"success_rate", "ttft_p95_ms", "actual_hit_rate"},
    "block_size": {"actual_hit_rate"},
}

_CONFIG_LABEL = {
    "concurrency": "并发",
    "input_tokens": "输入长度",
    "max_tokens": "输出长度",
    "hit_rate": "理论命中率",
    "stream": "流式",
    "qps_limit": "QPS 上限",
    "ramp_up_sec": "斜坡升温",
    "warmup_count": "预热请求数",
    "block_size": "Block 大小",
}


def _num(value) -> float | None:
    if isinstance(value, bool) or value is None or value == "":
        return None
    try:
        return float(value)
    except (TypeError, ValueError):
        return None


def _short_num(value: float) -> str:
    return f"{value:.6g}"


def _unit_text(value: float, unit: str) -> str:
    text = _short_num(value)
    if not unit:
        return text
    return f"{text}{unit}" if unit == "%" else f"{text} {unit}"


def _config_value_text(value) -> str:
    if isinstance(value, bool):
        return "是" if value else "否"
    if value is None or value == "":
        return "—"
    return str(value)


def build_comparison_verdict(tasks: list[dict], config_diffs: list[dict], thresholds: dict | None = None) -> dict:
    """对比结论：挑出差异达到阈值的关键指标，并与配置差异做归因对齐。"""
    th = normalize_compare_thresholds(thresholds)
    diff_keys = [str(d.get("key")) for d in config_diffs or []]
    stream_diff = "stream" in diff_keys
    comparable = not stream_diff
    notes: list[dict] = []
    highlights: list[dict] = []

    if stream_diff:
        stream_values = next((d.get("values") for d in config_diffs if d.get("key") == "stream"), None) or []
        vals = " / ".join(_config_value_text(v) for v in stream_values)
        notes.append({
            "level": "bad",
            "text": f"流式配置不同（{vals}）：流式与非流式的 TTFT/TPOT/E2E 口径不一致，延迟指标不可直接比较。",
        })

    for key, label, unit, direction, threshold_key in _COMPARE_FOCUS:
        threshold = th[threshold_key]
        pairs = []
        for idx, task in enumerate(tasks):
            value = _num((task.get("summary") or {}).get(key))
            if value is not None:
                pairs.append((idx, value))
        if len(pairs) < 2:
            continue
        lo_idx, lo_val = min(pairs, key=lambda item: item[1])
        hi_idx, hi_val = max(pairs, key=lambda item: item[1])
        if hi_val == lo_val:
            continue
        if unit == "%":
            gap = hi_val - lo_val
            gap_text = f"{gap:.1f} 个百分点"
        else:
            base = max(abs(hi_val), abs(lo_val)) or 1.0
            gap = (hi_val - lo_val) / base * 100
            gap_text = f"{gap:.1f}%"
        if gap < threshold:
            continue
        if direction == "lower":
            best_idx, best_val, worst_idx, worst_val = lo_idx, lo_val, hi_idx, hi_val
        else:
            best_idx, best_val, worst_idx, worst_val = hi_idx, hi_val, lo_idx, lo_val
        attributable = [k for k in diff_keys if key in _CONFIG_IMPACT.get(k, set())]
        if attributable:
            labels = "、".join(_CONFIG_LABEL.get(k, k) for k in attributable)
            level = "warn"
            note = f"可能由配置差异解释：{labels}"
        else:
            level = "info"
            note = "更可能来自运行时段、负载或服务端环境"
        highlights.append({
            "key": key,
            "label": label,
            "unit": unit,
            "direction": direction,
            "values": [_num((t.get("summary") or {}).get(key)) for t in tasks],
            "best_index": best_idx,
            "worst_index": worst_idx,
            "diff_pct": round(gap, 1),
            "text": f"#{best_idx + 1} 最优（{_unit_text(best_val, unit)}），#{worst_idx + 1} 最差（{_unit_text(worst_val, unit)}），相差 {gap_text}",
            "attributable": attributable,
            "level": level,
            "note": note,
        })

    attributable_count = sum(1 for h in highlights if h["level"] == "warn")
    if config_diffs:
        labels = "、".join(_CONFIG_LABEL.get(k, k) for k in diff_keys)
        notes.append({"level": "warn", "text": f"配置差异 {len(diff_keys)} 项：{labels}。"})
    else:
        notes.append({"level": "info", "text": "关键配置一致，指标差异更可能来自运行时段、缓存状态或服务端环境。"})

    if not highlights:
        notes.append({"level": "info", "text": "没有相对差异超过阈值的关键指标（或缺少可比较样本）。"})
    elif attributable_count:
        notes.append({"level": "warn", "text": f"{attributable_count} 项关键指标差异可由配置差异解释，先对齐配置再比较时段与环境。"})
    else:
        notes.append({"level": "info", "text": f"{len(highlights)} 项关键指标差异与关键配置无关，可重点排查运行时段与服务端环境。"})

    if not comparable:
        headline = "流式口径不一致，延迟指标不可直接比较；其余指标仍需结合配置差异解读。"
    elif not highlights:
        headline = "关键指标接近：未发现达到差异阈值的指标。" if not config_diffs else "存在配置差异，但关键指标接近，差异尚未体现在核心指标上。"
    elif attributable_count:
        headline = "关键差异与配置不同有关，建议先对齐配置再复测。"
    else:
        headline = "关键配置一致，指标差异更可能来自运行时段或服务端环境。"

    return {
        "comparable": comparable,
        "headline": headline,
        "notes": notes,
        "highlights": highlights,
        "thresholds": th,
    }


def build_comparison(tasks: list[dict], thresholds: dict | None = None) -> dict:
    """历史对比：指标表并列 + 配置差异提示。"""
    if len(tasks) < 2:
        raise ValueError("至少需要两个任务进行对比")
    metric_paths = [
        ("success_rate", "成功率(%)"),
        ("qps", "QPS"),
        ("generation_tps", "输出吞吐(token/s)"),
        ("per_gpu_gen_tps", "每卡输出吞吐(token/s)"),
        ("per_gpu_rps", "每卡请求速率"),
        ("ttft_p50_ms", "TTFT P50(ms)"),
        ("ttft_p95_ms", "TTFT P95(ms)"),
        ("ttft_p99_ms", "TTFT P99(ms)"),
        ("tpot_p50_ms", "TPOT P50(ms)"),
        ("tpot_p95_ms", "TPOT P95(ms)"),
        ("e2e_p95_ms", "E2E P95(ms)"),
        ("prompt_tokens_total", "输入Token"),
        ("completion_tokens_total", "输出Token"),
        ("cached_tokens_total", "缓存命中Token"),
        ("theoretical_hit_rate", "理论命中率(%)"),
        ("actual_hit_rate", "实际命中率(%)"),
        ("prometheus_hit_rate", "指标口径命中率(%)"),
    ]
    metrics_rows = []
    for key, label in metric_paths:
        metrics_rows.append(
            {
                "key": key,
                "label": label,
                "values": [((task.get("summary") or {}).get(key)) for task in tasks],
            }
        )
    server_keys = [
        ("kv_cache_usage_perc", "KV Cache 使用率"),
        ("num_requests_waiting", "排队请求"),
        ("request_queue_time_avg_s", "平均队列耗时(s)"),
        ("avg_generation_throughput_toks_per_s", "服务端生成吞吐"),
        ("ttft_avg_s", "TTFT 均值(s)"),
        ("itl_avg_s", "ITL 均值(s)"),
        ("e2e_latency_avg_s", "E2E 均值(s)"),
        ("request_prompt_tokens_avg", "平均输入 tokens"),
        ("request_generation_tokens_avg", "平均输出 tokens"),
        ("iteration_tokens_avg", "每迭代平均 tokens"),
        ("num_preemptions_total", "抢占累计"),
        ("cache_block_size", "block_size"),
        ("process_resident_memory_bytes", "进程常驻内存(B)"),
    ]
    server_rows = []
    for key, label in server_keys:
        values = []
        for task in tasks:
            metrics = ((task.get("server_metrics") or {}).get("after") or {}).get("metrics") or {}
            values.append(metrics.get(key))
        server_rows.append({"key": key, "label": label, "values": values})
    config_keys = ["concurrency", "input_tokens", "max_tokens", "hit_rate", "stream", "qps_limit", "ramp_up_sec", "warmup_count", "block_size"]
    diffs = []
    for key in config_keys:
        values = [(task.get("config") or {}).get(key) for task in tasks]
        if len({json.dumps(v, ensure_ascii=False) for v in values}) > 1:
            diffs.append({"key": key, "values": values})
    return {
        "tasks": [
            {
                "id": t.get("id"),
                "name": t.get("name"),
                "target_name": t.get("target_name"),
                "kind": t.get("kind"),
                "status": (t.get("summary") or {}).get("status") or t.get("status"),
                "created_at": t.get("created_at"),
                "finished_at": t.get("finished_at"),
                "gpu_count": t.get("gpu_count"),
            }
            for t in tasks
        ],
        "metrics": metrics_rows,
        "server_metrics": server_rows,
        "config_diffs": diffs,
        "verdict": build_comparison_verdict(tasks, diffs, thresholds),
        "generated_at": now_iso(),
    }
