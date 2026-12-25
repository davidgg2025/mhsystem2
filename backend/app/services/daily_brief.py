"""每日运营简报：复用运营概览聚合，归档 HTML/CSV，并可通过现有 Webhook 渠道推送摘要。"""

from __future__ import annotations

import asyncio
import logging
import os
import uuid
import weakref
from datetime import datetime, timedelta
from pathlib import Path

from ..core.timeutil import now_local
from .operations_report import render_brief_text, render_operations_csv, render_operations_html

log = logging.getLogger(__name__)

# 手动触发与后台自动生成共用同一把锁，避免同一天文件并发写入；
# 按事件循环隔离，避免测试里多个 asyncio.run 复用到已绑定的旧 loop。
_BRIEF_LOCKS: weakref.WeakKeyDictionary = weakref.WeakKeyDictionary()


def _brief_lock() -> asyncio.Lock:
    loop = asyncio.get_running_loop()
    lock = _BRIEF_LOCKS.get(loop)
    if lock is None:
        lock = asyncio.Lock()
        _BRIEF_LOCKS[loop] = lock
    return lock


def brief_name(date_str: str | None, fmt: str) -> str:
    stamp = str(date_str or "").replace("-", "") or now_local().strftime("%Y%m%d")
    return f"mh-ops-brief-{stamp}.{fmt}"


def brief_path(reports_dir, date_str: str | None, fmt: str = "html") -> Path:
    return Path(reports_dir) / brief_name(date_str, fmt)


def natural_day_window(now: datetime | None = None) -> tuple[datetime, datetime]:
    """每日简报的统计窗口：昨日 00:00（含）至今日 00:00（不含）。"""
    end = (now or now_local()).replace(hour=0, minute=0, second=0, microsecond=0)
    return end - timedelta(days=1), end


def _push_status(push: bool, deliveries: list[dict], delivered: int) -> str:
    if not push:
        return "skipped"
    if not deliveries:
        return "no_channels"
    if delivered and delivered == len(deliveries):
        return "sent"
    if delivered:
        return "partial"
    return "failed"


async def generate_brief(
    state, *, push: bool = True, days: int = 1, skip_if_exists: bool = False
) -> dict | None:
    """生成简报并归档 HTML + CSV；push=True 时投递到已订阅 brief 的 Webhook 渠道。

    skip_if_exists=True 供后台自动生成使用：已存在当天 HTML 时直接跳过。
    """
    async with _brief_lock():
        today = now_local().strftime("%Y-%m-%d")
        html_name = brief_name(today, "html")
        csv_name = brief_name(today, "csv")
        reports_dir = Path(state.cfg.reports_dir)
        if skip_if_exists and await asyncio.to_thread((reports_dir / html_name).exists):
            return None

        kwargs: dict = {"days": days}
        window_label = ""
        if int(days or 1) == 1:
            start, end = natural_day_window()
            kwargs["since"] = start.isoformat(timespec="seconds")
            kwargs["until"] = end.isoformat(timespec="seconds")
            window_label = (
                f"{start.strftime('%Y-%m-%d %H:%M')} 至 {end.strftime('%Y-%m-%d %H:%M')}（昨日自然日）"
            )
        data = await state.operations.overview(**kwargs)
        if window_label:
            data["window_label"] = window_label
        date_str = str(data.get("generated_at") or now_local().isoformat())[:10]
        # generated_at 与 today 理论上一致；若跨零点以实际日期重新定名
        if date_str != today:
            html_name = brief_name(date_str, "html")
            csv_name = brief_name(date_str, "csv")
        html_text = render_operations_html(data)
        csv_text = render_operations_csv(data)

        def _write() -> None:
            reports_dir.mkdir(parents=True, exist_ok=True)
            token = uuid.uuid4().hex
            html_tmp = reports_dir / f".{html_name}.{token}.tmp"
            csv_tmp = reports_dir / f".{csv_name}.{token}.tmp"
            try:
                csv_tmp.write_text(csv_text, encoding="utf-8")
                html_tmp.write_text(html_text, encoding="utf-8")
                # 先 CSV 后 HTML：HTML 是归档完成标志，最后原子替换
                os.replace(csv_tmp, reports_dir / csv_name)
                os.replace(html_tmp, reports_dir / html_name)
            finally:
                for tmp in (csv_tmp, html_tmp):
                    try:
                        tmp.unlink(missing_ok=True)
                    except OSError:
                        pass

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
        status = _push_status(push, deliveries, pushed)
        result = {
            "date": date_str,
            "window": window_label,
            "files": [html_name, csv_name],
            "pushed": len(deliveries),
            "delivered": pushed,
            "push_status": status,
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
                    "push_status": status,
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
    try:
        return await generate_brief(state, push=True, days=1, skip_if_exists=True)
    except Exception as exc:
        log.warning("每日运营简报自动生成失败：%s", exc)
        return None
