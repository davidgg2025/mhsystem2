"""每日运营简报：复用运营概览聚合，归档 HTML/CSV，并可通过现有 Webhook 渠道推送摘要。"""

from __future__ import annotations

import asyncio
import logging
from pathlib import Path

from ..core.timeutil import now_local
from .operations_report import render_brief_text, render_operations_csv, render_operations_html

log = logging.getLogger(__name__)


def brief_name(date_str: str | None, fmt: str) -> str:
    stamp = str(date_str or "").replace("-", "") or now_local().strftime("%Y%m%d")
    return f"mh-ops-brief-{stamp}.{fmt}"


def brief_path(reports_dir, date_str: str | None, fmt: str = "html") -> Path:
    return Path(reports_dir) / brief_name(date_str, fmt)


async def generate_brief(state, *, push: bool = True, days: int = 1) -> dict:
    """生成简报并归档 HTML + CSV；push=True 时投递到已订阅 brief 的 Webhook 渠道。"""
    data = await state.operations.overview(days=days)
    date_str = str(data.get("generated_at") or now_local().isoformat())[:10]
    html_name = brief_name(date_str, "html")
    csv_name = brief_name(date_str, "csv")
    html_text = render_operations_html(data)
    csv_text = render_operations_csv(data)
    reports_dir = Path(state.cfg.reports_dir)

    def _write() -> None:
        reports_dir.mkdir(parents=True, exist_ok=True)
        (reports_dir / html_name).write_text(html_text, encoding="utf-8")
        (reports_dir / csv_name).write_text(csv_text, encoding="utf-8")

    try:
        await asyncio.to_thread(_write)
    except OSError as exc:
        log.warning("每日运营简报归档失败：%s", exc)
        raise

    text = render_brief_text(data)
    deliveries = []
    if push and getattr(state, "notify", None) is not None:
        try:
            deliveries = await state.notify.notify_brief(text)
        except Exception as exc:  # 推送失败不影响归档
            log.warning("每日运营简报推送失败：%s", exc)
            deliveries = [{"ok": False, "error": type(exc).__name__}]
    pushed = sum(1 for item in deliveries if item.get("ok"))
    result = {
        "date": date_str,
        "files": [html_name, csv_name],
        "pushed": len(deliveries),
        "delivered": pushed,
        "text": text,
    }
    if getattr(state, "audit", None) is not None:
        await state.audit.record(
            "reports.brief",
            "report",
            html_name,
            after={
                "date": date_str,
                "files": result["files"],
                "pushed": len(deliveries),
                "delivered": pushed,
            },
        )
    return result


async def maybe_generate_daily_brief(state) -> dict | None:
    """工作时段开始后每日自动生成一次；已归档则跳过。"""
    try:
        settings = await state.settings.all()
    except Exception:
        settings = {}
    work_start = str(settings.get("work_start") or "09:00")
    now = now_local()
    if now.strftime("%H:%M") < work_start:
        return None
    date_str = now.strftime("%Y-%m-%d")
    target = brief_path(state.cfg.reports_dir, date_str, "html")
    if await asyncio.to_thread(target.exists):
        return None
    try:
        return await generate_brief(state, push=True, days=1)
    except Exception as exc:
        log.warning("每日运营简报自动生成失败：%s", exc)
        return None
