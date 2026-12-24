from __future__ import annotations

import asyncio
import logging
import re
from datetime import datetime

from pathlib import Path

from fastapi import APIRouter, Body, Query, Request
from fastapi.responses import FileResponse, Response

from ..core.errors import bad_request, not_found
from ..services.operations_report import render_operations_csv, render_operations_html

log = logging.getLogger(__name__)
router = APIRouter(prefix="/api")


def _st(request: Request):
    return request.app.state


def _actor(payload: dict | None) -> str:
    return str((payload or {}).get("actor") or "local")


# ---------------- 异常闭环 ----------------
OPEN_STATUSES = {"open", "acknowledged", "in_progress"}


@router.get("/incidents")
async def incidents_list(
    request: Request,
    status: str | None = None,
    target_id: str | None = None,
    severity: str | None = None,
    source: str | None = None,
    limit: int = 50,
    offset: int = 0,
):
    st = _st(request)
    return await st.incidents.list(
        status=status or None,
        target_id=target_id or None,
        severity=severity or None,
        source=source or None,
        limit=min(max(1, limit), 200),
        offset=max(0, offset),
    )


@router.get("/incidents/{incident_id}")
async def incident_detail(request: Request, incident_id: str):
    return await _st(request).incidents.detail(incident_id)


@router.post("/incidents/{incident_id}/ack")
async def incident_ack(request: Request, incident_id: str, payload: dict = Body(...)):
    if not isinstance(payload, dict):
        raise bad_request("请求体应为 JSON 对象", "INVALID_PAYLOAD")
    result = await _st(request).incidents.ack(
        incident_id,
        owner=str(payload.get("owner") or ""),
        note=str(payload.get("note") or ""),
        actor=_actor(payload),
    )
    if result:
        try:
            await _st(request).notify.notify_incident(result, "ack")
        except Exception:
            pass
    return result


@router.post("/incidents/{incident_id}/status")
async def incident_status(request: Request, incident_id: str, payload: dict = Body(...)):
    if not isinstance(payload, dict):
        raise bad_request("请求体应为 JSON 对象", "INVALID_PAYLOAD")
    result = await _st(request).incidents.set_status(
        incident_id,
        status=str(payload.get("status") or ""),
        note=str(payload.get("note") or ""),
        close_reason=str(payload.get("close_reason") or ""),
        actor=_actor(payload),
    )
    if result:
        try:
            await _st(request).notify.notify_incident(result, "status")
        except Exception:
            pass
    return result


@router.post("/incidents/{incident_id}/silence")
async def incident_silence(request: Request, incident_id: str, payload: dict = Body(...)):
    if not isinstance(payload, dict):
        raise bad_request("请求体应为 JSON 对象", "INVALID_PAYLOAD")
    return await _st(request).incidents.silence(
        incident_id,
        until=str(payload.get("until") or ""),
        note=str(payload.get("note") or ""),
        actor=_actor(payload),
    )


@router.post("/incidents/{incident_id}/verify")
async def incident_verify(request: Request, incident_id: str):
    """关闭后验证：立即对该目标做一次监测采样，并把结果写回异常事件流。"""
    st = _st(request)
    incident = await st.incidents.get(incident_id)
    target_id = str(incident.get("target_id") or "")
    if not target_id:
        raise bad_request("该异常未关联目标，无法做验证采样", "TARGET_REQUIRED")
    sample = await st.monitor.sample_now(target_id)
    updated = await st.incidents.record_verification(incident_id, sample=sample)
    return {
        "incident": updated,
        "sample": {
            "status": sample.get("status"),
            "score": sample.get("score"),
            "health_ok": sample.get("health_ok"),
            "health_latency_ms": sample.get("health_latency_ms"),
            "ts": sample.get("ts"),
            "load_state": (sample.get("derived") or {}).get("load_state"),
        },
    }


@router.get("/incidents/{incident_id}/events")
async def incident_events(request: Request, incident_id: str, limit: int = 100, offset: int = 0):
    return await _st(request).incidents.events(
        incident_id, limit=min(max(1, limit), 500), offset=max(0, offset)
    )


# ---------------- 目标变更与基线 ----------------
@router.get("/targets/{target_id}/changes")
async def target_changes(request: Request, target_id: str, limit: int = 50, offset: int = 0):
    st = _st(request)
    items, total = await st.target_changes_repo.list(
        target_id, limit=min(max(1, limit), 200), offset=max(0, offset)
    )
    return {"items": items, "total": total, "limit": limit, "offset": offset}


@router.get("/targets/{target_id}/baseline")
async def target_baseline(
    request: Request,
    target_id: str,
    days: int = Query(7),
    min_days: int | None = Query(None, ge=0, le=90),
):
    """目标基线。min_days 可指定最小覆盖天数，引导页传 3 以避免短期样本误判为已建立。"""
    return await _st(request).baseline.build(
        target_id,
        days=max(1, min(int(days or 7), 90)),
        min_days=min_days,
    )


# ---------------- 审计 ----------------
@router.get("/audit")
async def audit_list(
    request: Request,
    object_type: str | None = None,
    object_id: str | None = None,
    limit: int = 50,
    offset: int = 0,
):
    return await _st(request).audit.list(
        object_type=object_type or None,
        object_id=object_id or None,
        limit=min(max(1, limit), 200),
        offset=max(0, offset),
    )


# ---------------- P1-5 运营概览（SLA / 可用性 / MTTR / 容量） ----------------
@router.get("/reports/download")
async def report_download(request: Request, name: str = Query(...)):
    """下载 data/reports 下的归档报告；只接受目录内单层文件名。"""
    cfg = _st(request).cfg
    raw = str(name or "").strip()
    if not raw or raw != Path(raw).name or raw in {".", ".."} or "/" in raw or "\\" in raw:
        raise bad_request("报告文件名不合法", "INVALID_REPORT_NAME")

    def _resolve() -> Path:
        try:
            root = cfg.reports_dir.resolve()
            target = (cfg.reports_dir / raw).resolve(strict=True)
        except (OSError, RuntimeError):
            raise not_found("报告文件不存在")
        if target.parent != root or not target.is_file():
            raise not_found("报告文件不存在")
        return target

    target = await asyncio.to_thread(_resolve)
    suffix = target.suffix.lower()
    media = "text/html; charset=utf-8" if suffix == ".html" else (
        "text/csv; charset=utf-8" if suffix == ".csv" else "application/octet-stream"
    )
    return FileResponse(target, media_type=media, filename=raw)


@router.get("/reports")
async def reports_list(request: Request, limit: int = Query(50, ge=1, le=200)):
    """列出 data/reports 下已生成的压测报告文件（按修改时间倒序）。"""
    cfg = _st(request).cfg
    size_limit = max(1, min(int(limit or 50), 200))

    def _scan() -> dict:
        directory = cfg.reports_dir
        if not directory.exists():
            return {"items": [], "total": 0}
        rows = []
        for path in directory.iterdir():
            if not path.is_file():
                continue
            try:
                stat = path.stat()
            except OSError:
                continue
            rows.append(
                {
                    "name": path.name,
                    "format": path.suffix.lstrip(".").lower(),
                    "size_bytes": stat.st_size,
                    "modified_at": datetime.fromtimestamp(stat.st_mtime)
                    .replace(microsecond=0)
                    .isoformat(),
                }
            )
        rows.sort(key=lambda row: row["modified_at"], reverse=True)
        return {"items": rows[:size_limit], "total": len(rows)}

    return await asyncio.to_thread(_scan)


@router.get("/reports/operations")
async def operations_report(
    request: Request,
    days: int = Query(30),
    target_id: str | None = Query(None),
):
    """只读聚合；样本不足返回 null 并在 note 中说明，绝不返回 0。"""
    return await _st(request).operations.overview(
        days=max(1, min(int(days or 30), 90)),
        target_id=(str(target_id).strip() or None) if target_id else None,
    )


@router.get("/reports/model-versions")
async def report_model_versions(
    request: Request,
    days: int = Query(30),
    target_id: str | None = Query(None),
):
    """按目标与模型版本聚合拨测表现，识别模型切换前后的差异；缺失指标返回 null。"""
    return await _st(request).model_versions.compare(
        days=max(1, min(int(days or 30), 90)),
        target_id=(str(target_id).strip() or None) if target_id else None,
    )


@router.get("/reports/operations/export")
async def operations_report_export(
    request: Request,
    days: int = Query(7),
    target_id: str | None = Query(None),
    format: str = Query("csv"),
):
    """导出周报/月报：days=7 周报、days=30 月报；format=csv|html。生成结果同时归档到 reports 目录，供报告清单追溯。"""
    fmt = str(format or "csv").lower()
    if fmt not in ("csv", "html"):
        raise bad_request("format 仅支持 csv 或 html")
    window = max(1, min(int(days or 7), 90))
    tid = (str(target_id).strip() or None) if target_id else None
    data = await _st(request).operations.overview(days=window, target_id=tid)
    period = "weekly" if window <= 7 else ("monthly" if window <= 31 else f"{window}d")
    stamp = (data.get("generated_at") or "")[:10].replace("-", "") or "report"
    safe_tid = re.sub(r"[^A-Za-z0-9_-]", "", tid or "")[:8]
    filename = f"mh-ops-{period}-{stamp}{'-' + safe_tid if safe_tid else ''}.{fmt}"
    if fmt == "csv":
        content = render_operations_csv(data)
        media_type = "text/csv; charset=utf-8"
    else:
        content = render_operations_html(data)
        media_type = "text/html; charset=utf-8"
    reports_dir = _st(request).cfg.reports_dir

    def _archive() -> None:
        reports_dir.mkdir(parents=True, exist_ok=True)
        (reports_dir / filename).write_text(content, encoding="utf-8")

    try:
        await asyncio.to_thread(_archive)
    except OSError as exc:  # 留档失败不阻断下载
        log.warning("运营报告归档失败：%s", exc)
    return Response(
        content=content,
        media_type=media_type,
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


# ---------------- P1-1 告警推送（Webhook 渠道） ----------------
@router.get("/notify/channels")
async def notify_channels(request: Request):
    return {"items": await _st(request).notify.channels()}


@router.put("/notify/channels")
async def notify_channels_save(request: Request, payload: dict = Body(...)):
    channels = payload.get("channels") if isinstance(payload, dict) else None
    if not isinstance(channels, list):
        raise bad_request("请求体应包含 channels 列表", "INVALID_CHANNEL")
    try:
        items = await _st(request).notify.save_channels(channels)
    except ValueError as exc:
        raise bad_request(str(exc), "INVALID_CHANNEL")
    return {"items": items}


@router.get("/notify/deliveries")
async def notify_deliveries(request: Request):
    return {"items": await _st(request).notify.deliveries()}


@router.get("/notify/escalation")
async def notify_escalation(request: Request):
    return await _st(request).notify.escalation()


@router.put("/notify/escalation")
async def notify_escalation_save(request: Request, payload: dict = Body(...)):
    if not isinstance(payload, dict):
        raise bad_request("请求体应为 JSON 对象", "INVALID_ESCALATION")
    try:
        return await _st(request).notify.save_escalation(payload)
    except ValueError as exc:
        raise bad_request(str(exc), "INVALID_ESCALATION")


@router.post("/notify/test")
async def notify_test(request: Request, payload: dict = Body(...)):
    channel_id = str((payload or {}).get("channel_id") or "")
    if not channel_id:
        raise bad_request("缺少 channel_id", "INVALID_CHANNEL")
    return await _st(request).notify.test(channel_id)


@router.post("/incidents/{incident_id}/notify")
async def incident_notify(request: Request, incident_id: str, payload: dict = Body(...)):
    incident = await _st(request).incidents.get(incident_id)
    if not incident:
        raise bad_request("异常记录不存在", "INCIDENT_NOT_FOUND")
    action = str((payload or {}).get("action") or "manual")
    return {"results": await _st(request).notify.notify_incident(incident, action)}
