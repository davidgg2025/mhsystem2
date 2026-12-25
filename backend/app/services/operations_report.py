"""运营周报 / 月报渲染：把 OperationsService.overview() 的结果转成可下载文件。

设计约束：
- 纯函数，输入 overview() 的 dict，输出 HTML / CSV 字符串；不写文件、不联网。
- 复用 report.py 的约定：CSV 带 UTF-8 BOM（\\ufeff），HTML 自包含（内联 CSS，无外部资源）。
- 「—」表示无数据，绝不把缺失显示成 0；口径说明随报告一起导出，避免脱离平台后被误读。
- 无第三方依赖，离线可用。
"""

from __future__ import annotations

import csv
import html
import io

from ..core.timeutil import now_iso


def _fmt(value, digits: int = 2, suffix: str = "") -> str:
    if value is None or value == "":
        return "—"
    try:
        return f"{float(value):.{digits}f}{suffix}"
    except (TypeError, ValueError):
        return html.escape(str(value))


def _title(data: dict) -> str:
    days = int(data.get("days") or 7)
    if days <= 1:
        return "简报"
    return "周报" if days <= 7 else ("月报" if days <= 31 else f"{days} 天报告")


def render_brief_text(data: dict) -> str:
    """每日运营简报的纯文本摘要，用于前端展示与 Webhook 推送。"""
    sla = data.get("sla") or {}
    incidents = data.get("incidents") or {}
    capacity = data.get("capacity") or {}
    date_str = str(data.get("generated_at") or now_iso())[:10]
    availability = sla.get("availability_pct")
    pct = f"{float(availability):.2f}%" if availability is not None else "—"
    mttr = incidents.get("mttr_hours")
    mttr_text = f"{float(mttr):.1f} 小时" if mttr is not None else "—"
    headroom = capacity.get("kv_headroom_pct")
    headroom_text = f"{float(headroom):.1f}%" if headroom is not None else "—"
    if capacity.get("idle_only"):
        headroom_text += "（仅空载样本，仅供参考）"
    lines = [
        f"日期：{date_str}",
    ]
    if data.get("window_label"):
        lines.append(f"统计窗口：{data.get('window_label')}")
    lines += [
        f"可用性：{pct}（有效样本 {sla.get('counted_samples') if sla.get('counted_samples') is not None else '—'} 条）",
        f"异常：新增 {incidents.get('total') if incidents.get('total') is not None else '—'}，待处理 {incidents.get('open') if incidents.get('open') is not None else '—'}，MTTR {mttr_text}",
        f"容量余量：{headroom_text}",
    ]
    if availability is None and sla.get("note"):
        lines.append(f"说明：{sla.get('note')}")
    quality_note = (data.get("data_quality") or {}).get("note")
    if quality_note:
        lines.append(f"数据质量：{quality_note}")
    return "\n".join(lines)


def render_operations_csv(data: dict) -> str:
    """每日趋势明细 CSV；首行是报告元信息，口径说明作为末尾独立行。"""
    buffer = io.StringIO()
    writer = csv.writer(buffer)
    title = _title(data)
    writer.writerow(["模型运营组件 运营" + title])
    writer.writerow(["生成时间", data.get("generated_at") or now_iso()])
    writer.writerow(["统计天数", data.get("days")])
    if data.get("window_label"):
        writer.writerow(["统计窗口", data.get("window_label")])
    scope = data.get("scope") or {}
    writer.writerow(["范围", "全部目标" if scope.get("all_targets") else ("目标 " + str(scope.get("target_id") or ""))])
    sla = data.get("sla") or {}
    writer.writerow(["可用性(%)", _fmt(sla.get("availability_pct")), "有效样本", sla.get("counted_samples")])
    incidents = data.get("incidents") or {}
    writer.writerow(["新增异常", incidents.get("total"), "待处理", incidents.get("open"), "MTTR(小时)", _fmt(incidents.get("mttr_hours"), 1)])
    capacity = data.get("capacity") or {}
    writer.writerow(["KV 余量(%)", _fmt(capacity.get("kv_headroom_pct")), "仅空载样本", "是" if capacity.get("idle_only") else "否"])
    writer.writerow([])
    writer.writerow(["日期", "可用性(%)", "样本数", "新增异常"])
    for row in data.get("trend") or []:
        writer.writerow([
            row.get("date") or "",
            _fmt(row.get("availability_pct")),
            row.get("sample_count") if row.get("sample_count") is not None else "—",
            row.get("incidents") if row.get("incidents") is not None else "—",
        ])
    writer.writerow([])
    writer.writerow(["口径说明", sla.get("note") or ""])
    writer.writerow(["MTTR 口径", incidents.get("mttr_note") or (incidents.get("note") or "")])
    writer.writerow(["容量口径", capacity.get("note") or ""])
    writer.writerow(["数据质量", (data.get("data_quality") or {}).get("note") or ""])
    return "\ufeff" + buffer.getvalue()


def render_operations_html(data: dict) -> str:
    """自包含 HTML 报告：内联 CSS，无外部资源，可直接存档或邮件发送。"""
    title = _title(data)
    days = int(data.get("days") or 7)
    scope = data.get("scope") or {}
    scope_text = "全部目标" if scope.get("all_targets") else ("目标 " + str(scope.get("target_id") or ""))
    sla = data.get("sla") or {}
    incidents = data.get("incidents") or {}
    capacity = data.get("capacity") or {}
    quality = data.get("data_quality") or {}

    trend_rows = []
    for row in data.get("trend") or []:
        trend_rows.append(
            "<tr>"
            f"<td>{html.escape(str(row.get('date') or ''))}</td>"
            f"<td class='num'>{_fmt(row.get('availability_pct'))}</td>"
            f"<td class='num'>{html.escape(str(row.get('sample_count') if row.get('sample_count') is not None else '—'))}</td>"
            f"<td class='num'>{html.escape(str(row.get('incidents') if row.get('incidents') is not None else '—'))}</td>"
            "</tr>"
        )
    trend_table = (
        "<table><thead><tr><th>日期</th><th class='num'>可用性(%)</th><th class='num'>样本数</th><th class='num'>新增异常</th></tr></thead>"
        "<tbody>" + "".join(trend_rows) + "</tbody></table>"
        if trend_rows
        else "<p class='muted'>窗口内暂无每日趋势数据。</p>"
    )

    sev = incidents.get("by_severity") or {}
    sev_text = "、".join(f"{html.escape(str(k))} {v}" for k, v in sev.items()) or "无"
    tgt = incidents.get("by_target") or {}
    tgt_rows = "".join(
        f"<tr><td>{html.escape(str(k))}</td><td class='num'>{v}</td></tr>"
        for k, v in tgt.items()
    ) or "<tr><td colspan='2' class='muted'>无</td></tr>"

    def note(text) -> str:
        return html.escape(str(text or ""))

    return f"""<!DOCTYPE html>
<html lang="zh-CN"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>模型运营组件 运营{title}</title>
<style>
  body{{font-family:-apple-system,"Segoe UI","Microsoft YaHei",sans-serif;color:#1e293b;background:#f8fafc;margin:0;padding:32px;line-height:1.6}}
  .wrap{{max-width:960px;margin:0 auto;background:#fff;border:1px solid #e2e8f0;border-radius:12px;padding:32px}}
  h1{{font-size:24px;margin:0 0 4px}} h2{{font-size:16px;margin:28px 0 12px;border-left:3px solid #0ea5e9;padding-left:10px}}
  .meta{{color:#64748b;font-size:13px;margin-bottom:24px}}
  .kpis{{display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:12px}}
  .kpi{{background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;padding:14px}}
  .kpi .label{{font-size:12px;color:#64748b}} .kpi .val{{font-size:26px;font-weight:600;margin-top:4px}}
  table{{width:100%;border-collapse:collapse;font-size:13px}} th,td{{border:1px solid #e2e8f0;padding:8px 10px;text-align:left}}
  th{{background:#f1f5f9}} .num{{text-align:right;font-variant-numeric:tabular-nums}}
  .note{{background:#f8fafc;border-left:3px solid #cbd5e1;padding:10px 14px;font-size:12px;color:#475569;margin:8px 0}}
  .muted{{color:#94a3b8}} .foot{{margin-top:32px;font-size:12px;color:#94a3b8;border-top:1px solid #e2e8f0;padding-top:12px}}
</style></head><body><div class="wrap">
<h1>模型运营组件 运营{title}</h1>
<div class="meta">统计范围：{html.escape(scope_text)} · 近 {days} 天{(' · 统计窗口：' + html.escape(str(data.get('window_label')))) if data.get('window_label') else ''} · 生成于 {html.escape(str(data.get('generated_at') or now_iso()))}</div>

<h2>关键指标</h2>
<div class="kpis">
  <div class="kpi"><div class="label">可用性</div><div class="val">{_fmt(sla.get('availability_pct'), 2, '%')}</div></div>
  <div class="kpi"><div class="label">新增异常</div><div class="val">{html.escape(str(incidents.get('total') if incidents.get('total') is not None else '—'))}</div></div>
  <div class="kpi"><div class="label">待处理异常</div><div class="val">{html.escape(str(incidents.get('open') if incidents.get('open') is not None else '—'))}</div></div>
  <div class="kpi"><div class="label">平均恢复 MTTR</div><div class="val">{_fmt(incidents.get('mttr_hours'), 1, 'h')}</div></div>
  <div class="kpi"><div class="label">容量余量(KV)</div><div class="val">{_fmt(capacity.get('kv_headroom_pct'), 1, '%')}</div></div>
</div>

<h2>每日趋势</h2>
{trend_table}

<h2>异常分布</h2>
<p>按级别：{sev_text}</p>
<table><thead><tr><th>目标</th><th class="num">异常数</th></tr></thead><tbody>{tgt_rows}</tbody></table>

<h2>口径说明</h2>
<div class="note">可用性：{note(sla.get('note'))}</div>
<div class="note">MTTR：{note(incidents.get('note'))}</div>
<div class="note">容量：{note(capacity.get('note'))}</div>
<div class="note">数据质量：{note(quality.get('note'))}</div>

<div class="foot">本报告由本机模型运营组件生成，数据保存在本地。「—」代表样本不足或无数据，不代表 0。</div>
</div></body></html>"""
