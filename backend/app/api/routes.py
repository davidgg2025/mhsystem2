from __future__ import annotations

import asyncio
import csv
import io
import json
import secrets
import time
import uuid
from datetime import timedelta
from pathlib import Path

from fastapi import APIRouter, Body, File, Query, Request, UploadFile, WebSocket, WebSocketDisconnect
from fastapi.responses import FileResponse, JSONResponse, Response, StreamingResponse

from ..core.config import APP_ID
from ..core.errors import AppError, bad_request, not_found
from ..core.security import origin_allowed
from ..core.timeutil import now_iso, now_local
from ..services.backup import list_backups, manual_backup
from ..services.report import build_comparison, compare_diagnostic_points, sanitize_filename, write_stress_report
from ..db.migrations import current_schema_version

router = APIRouter(prefix="/api")

UPLOAD_CHUNK_BYTES = 1024 * 1024
MAX_RESTORE_UPLOAD_BYTES = 500 * 1024 * 1024
_DIAL_TREND_HOURS = {"1h": 1, "24h": 24, "7d": 24 * 7, "all": None}


def _limit_text(max_bytes: int) -> str:
    if max_bytes >= 1024 * 1024 and max_bytes % (1024 * 1024) == 0:
        return f"{max_bytes // (1024 * 1024)}MB"
    if max_bytes >= 1024 and max_bytes % 1024 == 0:
        return f"{max_bytes // 1024}KB"
    return f"{max_bytes} 字节"


async def _read_upload_limited(file: UploadFile, max_bytes: int, code: str, label: str) -> bytes:
    """按块读取上传文件并在超限时立即拒绝，避免一次性把超大文件读入内存。"""
    chunks: list[bytes] = []
    total = 0
    while True:
        chunk = await file.read(UPLOAD_CHUNK_BYTES)
        if not chunk:
            break
        total += len(chunk)
        if total > max_bytes:
            raise AppError(code, f"{label}超过大小上限 {_limit_text(max_bytes)}", status_code=413)
        chunks.append(chunk)
    return b"".join(chunks)


def _st(request: Request):
    return request.app.state


def _cell(value):
    """CSV 单元格：None 输出空串，避免 Excel 里出现字面量 None。"""
    return "" if value is None else value


def _csv_export(columns: list[str], rows: list[list], prefix: str) -> Response:
    """统一的 CSV 导出应答：UTF-8 BOM（Excel 直接可读）+ 带时间戳的附件名。"""
    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow(columns)
    writer.writerows(rows)
    body = "\ufeff" + buf.getvalue()
    stamp = now_local().strftime("%Y%m%d-%H%M%S")
    return Response(
        content=body.encode("utf-8"),
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="{prefix}-{stamp}.csv"'},
    )


# ---------------- 系统 ----------------
@router.get("/providers")
async def providers():
    """返回支持的接入类型预设（vLLM / SGLang / Ollama / OpenAI / DeepSeek / 自定义）。"""
    from ..clients.providers import provider_catalog

    return {"items": provider_catalog(), "default": "auto"}


@router.get("/health")
async def health(request: Request):
    st = _st(request)
    return {
        "status": "ok",
        "app": APP_ID,
        "version": st.cfg.version,
        "mode": st.cfg.mode,
        "instance_id": st.cfg.instance_id,
        "time": now_iso(),
        "host": st.cfg.host,
        "port": st.cfg.port,
    }


@router.get("/mode")
async def get_mode(request: Request):
    return await _st(request).mode_service.info()


@router.post("/mode")
async def set_mode(request: Request, payload: dict = Body(...)):
    st = _st(request)
    next_mode = str((payload or {}).get("mode") or "").strip().lower()
    reset = bool((payload or {}).get("reset"))
    result = await st.mode_service.switch(next_mode, reset_demo=reset)
    if result.get("schedule_start"):
        st.schedule_start = result["schedule_start"]
    return result


@router.post("/mode/demo/reset")
async def reset_demo_mode(request: Request):
    st = _st(request)
    result = await st.mode_service.reset_demo()
    if result.get("schedule_start"):
        st.schedule_start = result["schedule_start"]
    return result


@router.get("/system/info")
async def system_info(request: Request):
    st = _st(request)
    backups = await asyncio.to_thread(list_backups, st.cfg)
    plans = await st.schedule.list()
    # disk_usage 内部已包含 data_dir 全量统计（total_bytes），不再重复调用 dir_usage_bytes 遍历第二遍
    usage = await st.maintenance.disk_usage()
    schema_version = await asyncio.to_thread(current_schema_version, st.cfg.db_path)
    mode_info = await st.mode_service.info()
    return {
        "app": APP_ID,
        "version": st.cfg.version,
        "mode": mode_info["mode"],
        "mode_label": mode_info["mode_label"],
        "data_dir": str(st.cfg.data_dir),
        "base_data_dir": mode_info["base_data_dir"],
        "demo_data_dir": mode_info["demo_data_dir"],
        "demo_seeded": mode_info["demo_seeded"],
        "host": st.cfg.host,
        "port": st.cfg.port,
        "instance_id": st.cfg.instance_id,
        "uptime_sec": round(time.monotonic() - st.start_time, 1),
        "schema_version": schema_version,
        "data_usage_bytes": usage.get("total_bytes", 0),
        "disk_usage": usage,
        "backups_count": len(backups),
        "latest_backup": backups[0] if backups else None,
        "startup_backup": getattr(st, "startup_backup", {}),
        "running_periodic": 0,
        "running_plans": len(st.schedule.running_state().get("running") or []),
        "monitor_running": st.monitor.running_targets,
        "plans_count": len(plans.get("items") or []),
        "schedule_start": getattr(st, "schedule_start", {}),
    }


@router.get("/system/backups")
async def system_backups(request: Request):
    return {"items": await asyncio.to_thread(list_backups, _st(request).cfg)}


@router.post("/system/backup")
async def system_backup(request: Request):
    st = _st(request)
    created = await manual_backup(st.cfg, "manual")
    items = await asyncio.to_thread(list_backups, st.cfg)
    return {"ok": True, "backup": created, "items": items}


@router.get("/system/time")
async def system_time(request: Request):
    return await _st(request).calendar.now_info()


@router.get("/system/usage")
async def system_usage(request: Request):
    return await _st(request).maintenance.disk_usage()


@router.get("/system/export")
async def system_export(request: Request, include_images: bool = Query(True)):
    st = _st(request)
    info = await st.maintenance.export_archive(include_images=include_images)
    # 导出属于对外带出数据的操作，留痕便于事后确认「什么时候导出过什么」
    await st.audit.record(
        "system.export",
        "system",
        str(info.get("name") or ""),
        after={"include_images": bool(include_images), "size_bytes": info.get("size_bytes")},
    )
    return FileResponse(info["path"], media_type="application/zip", filename=info["name"])


@router.post("/system/restore")
async def system_restore(request: Request, file: UploadFile = File(...)):
    st = _st(request)
    data = await _read_upload_limited(file, MAX_RESTORE_UPLOAD_BYTES, "BACKUP_TOO_LARGE", "备份文件")
    result = await st.maintenance.restore_archive(data)
    await st.audit.record(
        "system.restore",
        "system",
        str(file.filename or ""),
        after={
            "restored_from_version": result.get("restored_from_version"),
            "images_restored": result.get("images_restored"),
            "pre_restore_backup": (result.get("pre_restore_backup") or {}).get("name"),
        },
    )
    return result


@router.post("/system/cleanup")
async def system_cleanup(request: Request, payload: dict = Body(...)):
    st = _st(request)
    days = payload.get("days")
    scopes = payload.get("scopes")
    if scopes is not None and not isinstance(scopes, list):
        raise bad_request("scopes 应为数组", "INVALID_CLEANUP")
    result = await st.maintenance.cleanup(days=days, scopes=scopes)
    # 清理会物理删除历史数据，必须留痕：删了哪些表、各删多少、清理前备份叫什么
    await st.audit.record(
        "system.cleanup",
        "system",
        "",
        before={"days": result.get("days"), "scopes": result.get("scopes")},
        after={
            "deleted": result.get("deleted"),
            "pre_clean_backup": (result.get("pre_clean_backup") or {}).get("name"),
        },
    )
    return result


# ---------------- 压测策略（原任务模板，接口兼容 /api/templates） ----------------
@router.get("/templates")
async def templates_list(request: Request):
    return await _st(request).templates.list()


@router.get("/templates/{template_id}")
async def templates_get(request: Request, template_id: str):
    return await _st(request).templates.get(template_id)


@router.post("/templates")
async def templates_save(request: Request, payload: dict = Body(...)):
    return await _st(request).templates.save(payload)


@router.put("/templates/{template_id}")
async def templates_update(request: Request, template_id: str, payload: dict = Body(...)):
    return await _st(request).templates.update(template_id, payload)


@router.delete("/templates/{template_id}")
async def templates_delete(request: Request, template_id: str):
    return await _st(request).templates.delete(template_id)


# ---------------- 模型体验（M4） ----------------
@router.get("/chat/sessions")
async def chat_sessions(request: Request, limit: int = 50, offset: int = 0):
    return await _st(request).chat.list_sessions(limit=min(max(1, limit), 200), offset=max(0, offset))


@router.get("/chat/sessions/{session_id}")
async def chat_session_get(request: Request, session_id: str):
    return await _st(request).chat.get_session(session_id)


@router.put("/chat/sessions/{session_id}")
async def chat_session_rename(request: Request, session_id: str, payload: dict = Body(...)):
    return await _st(request).chat.rename_session(session_id, str(payload.get("title") or ""))


@router.delete("/chat/sessions/{session_id}")
async def chat_session_delete(request: Request, session_id: str):
    return await _st(request).chat.delete_session(session_id)


@router.post("/chat/stream")
async def chat_stream(request: Request, payload: dict = Body(...)):
    st = _st(request)

    async def event_stream():
        try:
            async for event in st.chat.stream(payload):
                yield f"data: {json.dumps(event, ensure_ascii=False)}\n\n"
        except AppError as exc:
            yield f"data: {json.dumps({'type': 'error', 'code': exc.code, 'message': exc.message}, ensure_ascii=False)}\n\n"
        except Exception as exc:  # 流式响应内部异常不打断连接
            yield f"data: {json.dumps({'type': 'error', 'code': 'INTERNAL_ERROR', 'message': str(exc)[:300]}, ensure_ascii=False)}\n\n"

    return StreamingResponse(
        event_stream(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )


# ---------------- 设置 ----------------
@router.get("/settings")
async def get_settings(request: Request):
    return await _st(request).settings.all()


@router.put("/settings")
async def put_settings(request: Request, payload: dict = Body(...)):
    st = _st(request)
    before = await st.settings.all()
    result = await st.settings.update(payload)
    if getattr(st, "monitor", None):
        await st.monitor.refresh_config()
    # 配置变更留痕：只记真正变化的键（敏感值由 AuditService 统一脱敏）
    if isinstance(result, dict):
        changed = [k for k in result if before.get(k) != result.get(k)]
        if changed:
            await st.audit.record(
                "settings.update",
                "settings",
                "",
                before={k: before.get(k) for k in changed},
                after={k: result.get(k) for k in changed},
            )
    return result


# ---------------- 图片库 ----------------
@router.get("/images")
async def list_images(request: Request):
    return {"items": await _st(request).images.list()}


@router.post("/images")
async def upload_image(request: Request, file: UploadFile = File(...)):
    st = _st(request)
    settings = await st.settings.all()
    max_mb = max(1, int(settings.get("max_image_size_mb", 10)))
    data = await _read_upload_limited(file, max_mb * 1024 * 1024, "IMAGE_TOO_LARGE", "图片")
    meta = await st.images.upload(file.filename or "image", data)
    return meta


@router.get("/images/{image_id}/file")
async def get_image_file(request: Request, image_id: str):
    st = _st(request)
    meta, data = await st.images.get_bytes(image_id)
    return Response(content=data, media_type=meta.get("mime") or "application/octet-stream")


@router.delete("/images/{image_id}")
async def delete_image(request: Request, image_id: str):
    ok = await _st(request).images.delete(image_id)
    if not ok:
        raise not_found("图片不存在")
    return {"ok": True}


# ---------------- 目标 ----------------
@router.get("/targets")
async def list_targets(request: Request):
    st = _st(request)
    items = await st.target_service.list_masked(st.dials)
    return {"items": items}


@router.post("/targets")
async def create_target(request: Request, payload: dict = Body(...)):
    return await _st(request).target_service.create(payload)


@router.post("/targets/export")
async def export_targets(request: Request, payload: dict = Body(default={})):
    st = _st(request)
    include_key = bool(payload.get("include_api_key"))
    fmt = str(payload.get("format") or "json").lower()
    stamp = now_local().strftime("%Y%m%d-%H%M%S")
    suffix = "-with-keys" if include_key else ""
    if fmt in ("xlsx", "csv"):
        content, media_type, ext = await st.target_service.export_table(include_key, fmt)
        filename = f"targets-{stamp}{suffix}.{ext}"
        return Response(
            content=content,
            media_type=media_type,
            headers={"Content-Disposition": f'attachment; filename="{filename}"'},
        )
    if fmt != "json":
        raise bad_request("导出格式仅支持 json / xlsx / csv", "INVALID_EXPORT_FORMAT")
    data = await st.target_service.export_targets(include_key)
    filename = f"targets-{stamp}{suffix}.json"
    return JSONResponse(
        content=data,
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@router.get("/targets/import/template")
async def import_template(request: Request, fmt: str = Query(default="json", alias="format")):
    st = _st(request)
    fmt_norm = str(fmt or "json").lower()
    if fmt_norm in ("xlsx", "csv"):
        content, media_type, ext = await st.target_service.table_template(fmt_norm)
        filename = f"targets-template.{ext}"
        return Response(
            content=content,
            media_type=media_type,
            headers={"Content-Disposition": f'attachment; filename="{filename}"'},
        )
    if fmt_norm != "json":
        raise bad_request("模板格式仅支持 json / xlsx / csv", "INVALID_EXPORT_FORMAT")
    data = st.target_service.template()
    return JSONResponse(
        content=data,
        headers={"Content-Disposition": 'attachment; filename="targets-template.json"'},
    )


@router.post("/targets/import/preview")
async def import_preview(request: Request, payload: dict = Body(...)):
    svc = _st(request).target_service
    if isinstance(payload, dict) and "content_base64" in payload:
        table_payload = await svc.parse_table_payload(payload)
        preview = await svc.preview_import(table_payload)
        preview["payload"] = table_payload
        return preview
    return await svc.preview_import(payload)


@router.post("/targets/import/commit")
async def import_commit(request: Request, payload: dict = Body(...)):
    strategy = str(payload.get("conflict_strategy") or "skip")
    return await _st(request).target_service.commit_import(payload, strategy)


@router.get("/targets/{target_id}")
async def get_target(request: Request, target_id: str):
    st = _st(request)
    target = await st.targets.get(target_id)
    if target is None:
        raise not_found("目标不存在")
    masked = st.target_service.mask(target)
    masked["latest_dial"] = await st.dials.latest_for_target(target_id)
    return masked


@router.put("/targets/{target_id}")
async def update_target(request: Request, target_id: str, payload: dict = Body(...)):
    return await _st(request).target_service.update(target_id, payload)


@router.delete("/targets/{target_id}")
async def delete_target(request: Request, target_id: str):
    return await _st(request).target_service.delete(target_id)


@router.post("/targets/{target_id}/clone")
async def clone_target(request: Request, target_id: str):
    return await _st(request).target_service.clone(target_id)


@router.post("/targets/{target_id}/probe")
async def probe_target(request: Request, target_id: str):
    return await _st(request).target_service.probe(target_id)


@router.post("/targets/{target_id}/test-vision")
async def test_vision(request: Request, target_id: str, payload: dict = Body(default={})):
    return await _st(request).target_service.test_vision(target_id, payload.get("image_id"))


@router.get("/targets/{target_id}/diagnostics")
async def target_diagnostics(request: Request, target_id: str):
    data = await _st(request).target_service.diagnostics_package(target_id)
    filename = f"diagnostics-{target_id[:8]}.json"
    return JSONResponse(
        content=data,
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


# ---------------- 拨测 ----------------
@router.post("/dials")
async def create_dial(request: Request, payload: dict = Body(...)):
    st = _st(request)
    target_id = str(payload.get("target_id") or "")
    if not target_id:
        raise bad_request("缺少 target_id", "MISSING_TARGET")
    params = {k: v for k, v in payload.items() if k not in ("target_id", "trigger_source")}
    trigger = str(payload.get("trigger_source") or "manual")
    return await st.dialer.run(target_id, params, trigger_source=trigger)


@router.get("/dials/trend")
async def dials_trend(
    request: Request,
    target_id: str | None = None,
    time_slot: str | None = None,
    status: str | None = None,
    keyword: str | None = None,
    range_: str = Query("24h", alias="range"),
    limit: int = 500,
):
    st = _st(request)
    range_key = str(range_ or "24h").strip().lower()
    if range_key not in _DIAL_TREND_HOURS:
        raise bad_request("range 仅支持 1h、24h、7d 或 all", "INVALID_RANGE")
    now = now_local()
    hours = _DIAL_TREND_HOURS[range_key]
    since = None if hours is None else (now - timedelta(hours=hours)).isoformat(timespec="seconds")
    points = await st.dials.trend(
        target_id,
        since,
        min(max(1, limit), 2000),
        time_slot=time_slot,
        status=status,
        keyword=(keyword or "")[:64] or None,
    )
    return {"items": points, "range": range_key}


@router.get("/dials")
async def list_dials(
    request: Request,
    target_id: str | None = None,
    time_slot: str | None = None,
    status: str | None = None,
    keyword: str | None = None,
    limit: int = 50,
    offset: int = 0,
    view: str = "full",
):
    st = _st(request)
    items, total = await st.dials.list(
        target_id=target_id,
        time_slot=time_slot,
        status=status,
        keyword=(keyword or "")[:64] or None,
        limit=min(max(1, limit), 200),
        offset=max(0, offset),
        include_requests=False,
        summary=view == "summary",
    )
    return {"items": items, "total": total, "limit": limit, "offset": offset, "view": "summary" if view == "summary" else "full"}


@router.get("/dials.csv")
async def dials_csv(
    request: Request,
    target_id: str | None = None,
    time_slot: str | None = None,
    status: str | None = None,
    keyword: str | None = None,
):
    """按当前筛选导出拨测记录（UTF-8 BOM，最多 5000 条）。"""
    items, _ = await _st(request).dials.list(
        target_id=target_id,
        time_slot=time_slot,
        status=status,
        keyword=(keyword or "")[:64] or None,
        limit=5000,
        offset=0,
        include_requests=False,
        summary=True,
    )
    rows = [
        [
            _cell(it.get("id")), _cell(it.get("target_name")), _cell(it.get("model_name")),
            _cell(it.get("time_slot")), _cell(it.get("status")), _cell(it.get("trigger_source")),
            _cell(it.get("concurrency")), _cell(it.get("success_rate")),
            _cell(it.get("ttft_p95_ms")), _cell(it.get("tpot_p95_ms")), _cell(it.get("e2e_p95_ms")),
            _cell(it.get("per_gpu_gen_tps")), _cell(it.get("created_at")),
        ]
        for it in items
    ]
    return _csv_export(
        ["记录编号", "目标", "模型", "时间标签", "状态", "触发来源", "并发", "成功率(%)",
         "TTFT P95(ms)", "TPOT P95(ms)", "E2E P95(ms)", "每卡生成吞吐(token/s)", "创建时间"],
        rows,
        "dial-records",
    )


@router.get("/dials/{record_id}")
async def get_dial(request: Request, record_id: str):
    record = await _st(request).dials.get(record_id)
    if record is None:
        raise not_found("拨测记录不存在")
    return record


@router.delete("/dials/{record_id}")
async def delete_dial(request: Request, record_id: str):
    ok = await _st(request).dials.delete(record_id)
    if not ok:
        raise not_found("拨测记录不存在")
    return {"ok": True}


# ---------------- 压测与任务组（M2） ----------------
@router.get("/running")
async def running_state(request: Request):
    st = _st(request)
    stress = st.stress.running_state()
    monitor = st.monitor.status() if getattr(st, "monitor", None) else None
    plans = st.schedule.running_state() if getattr(st, "schedule", None) else None
    return {
        "time": now_iso(),
        "stress": stress,
        "periodic": [],  # 周期拨测已融合到日历与计划模块，保留字段兼容旧页面
        "monitor": monitor,
        "plans": plans,
    }


@router.post("/stress/estimate")
async def stress_estimate(request: Request, payload: dict = Body(...)):
    return await _st(request).stress.preview_group(payload)


@router.post("/stress/tasks")
async def stress_start(request: Request, payload: dict = Body(...)):
    return await _st(request).stress.start_single(payload)


@router.get("/stress/tasks")
async def stress_list(
    request: Request,
    kind: str | None = None,
    status: str | None = None,
    target_id: str | None = None,
    keyword: str | None = None,
    limit: int = 50,
    offset: int = 0,
):
    return await _st(request).stress.list_tasks(
        kind=kind,
        status=status,
        target_id=target_id,
        keyword=keyword,
        limit=min(max(1, limit), 200),
        offset=max(0, offset),
    )


async def _compare_thresholds(st) -> dict:
    """对比结论阈值从设置读取（compare_diff_pct / compare_success_pp / compare_hit_pp），缺省回退默认值。"""
    cfg = await st.settings.all()
    return {
        "diff_pct": cfg.get("compare_diff_pct"),
        "success_pp": cfg.get("compare_success_pp"),
        "hit_pp": cfg.get("compare_hit_pp"),
    }


@router.get("/stress/compare.csv")
async def stress_compare_csv(request: Request, ids: str = Query(...)):
    """压测对比结果导出 CSV：首列为指标名，其后每列一个任务，便于贴进评审材料。"""
    st = _st(request)
    id_list = [x.strip() for x in str(ids).split(",") if x.strip()]
    if len(id_list) < 2 or len(id_list) > 4:
        raise bad_request("请选择 2–4 个任务进行对比", "INVALID_COMPARE")
    tasks = []
    for task_id in id_list:
        task = await st.stress.repo.get(task_id)
        if task is None:
            raise not_found(f"压测任务不存在：{task_id}")
        tasks.append(task)
    data = build_comparison(tasks, thresholds=await _compare_thresholds(st))
    columns = ["指标"]
    for idx, task in enumerate(data.get("tasks") or []):
        name = task.get("name") or task.get("id") or ""
        short_id = str(task.get("id") or "")[:8]
        columns.append(f"#{idx + 1} {name}（{short_id}）")
    rows = []
    for metric in (data.get("metrics") or []) + (data.get("server_metrics") or []):
        rows.append([metric.get("label") or metric.get("key") or ""] + [_cell(v) for v in (metric.get("values") or [])])
    for diff in data.get("config_diffs") or []:
        rows.append([f"配置差异 · {diff.get('key')}"] + [_cell(v) for v in (diff.get("values") or [])])
    # 各任务诊断要点（严重/警告优先，最多 3 条），让导出文件自带诊断依据
    point_lists = [compare_diagnostic_points(t, 3) for t in tasks]
    for idx in range(3):
        values = [pl[idx] if idx < len(pl) else "" for pl in point_lists]
        if any(values):
            rows.append([f"诊断要点 {idx + 1}"] + [_cell(v) for v in values])
    # 对比结论与归因：首列写明结论，其余列留空，便于评审材料直接读到判读依据
    verdict = data.get("verdict") or {}
    pad = [""] * max(0, len(columns) - 1)
    th = verdict.get("thresholds") or {}
    if th:
        rows.append([
            f"判定阈值 · 相对差异 ≥ {th.get('diff_pct')}%、成功率 ≥ {th.get('success_pp')} 个百分点、命中率 ≥ {th.get('hit_pp')} 个百分点"
        ] + pad)
    if verdict.get("headline"):
        rows.append(["结论 · " + str(verdict["headline"])] + pad)
    for note in verdict.get("notes") or []:
        rows.append(["归因 · " + str(note.get("text") or "")] + pad)
    return _csv_export(columns, rows, "stress-compare")


@router.get("/stress/tasks.csv")
async def stress_tasks_csv(
    request: Request,
    kind: str | None = None,
    status: str | None = None,
    target_id: str | None = None,
    keyword: str | None = None,
):
    """按当前筛选导出压测任务（UTF-8 BOM，最多 5000 条）。"""
    data = await _st(request).stress.list_tasks(
        kind=kind, status=status, target_id=target_id, keyword=keyword, limit=5000, offset=0
    )
    rows = []
    for task in data.get("items") or []:
        summary = task.get("summary") or {}
        rows.append([
            _cell(task.get("id")), _cell(task.get("name")),
            "单任务" if task.get("kind") == "single" else "任务组",
            _cell(task.get("target_name")), _cell(task.get("model_name")), _cell(task.get("status")),
            _cell(task.get("concurrency")),
            _cell(summary.get("total_count")), _cell(summary.get("success_count")),
            _cell(summary.get("success_rate")), _cell(summary.get("qps")),
            _cell(summary.get("ttft_p95_ms")), _cell(summary.get("tpot_p95_ms")), _cell(summary.get("e2e_p95_ms")),
            _cell(task.get("started_at")), _cell(task.get("finished_at")),
        ])
    return _csv_export(
        ["任务编号", "名称", "类型", "目标", "模型", "状态", "并发", "总请求", "成功",
         "成功率(%)", "QPS", "TTFT P95(ms)", "TPOT P95(ms)", "E2E P95(ms)", "开始时间", "结束时间"],
        rows,
        "stress-tasks",
    )


@router.get("/stress/tasks/{task_id}")
async def stress_get(request: Request, task_id: str):
    return await _st(request).stress.get_task(task_id)


@router.get("/stress/tasks/{task_id}/similar")
async def stress_similar(request: Request, task_id: str):
    """找同目标、同类型、配置最接近的另一个已完成任务，供报告页一键对比。"""
    return await _st(request).stress.find_compare_peer(task_id)


@router.post("/stress/tasks/{task_id}/cancel")
async def stress_cancel(request: Request, task_id: str):
    return await _st(request).stress.cancel(task_id)


@router.delete("/stress/tasks/{task_id}")
async def stress_delete(request: Request, task_id: str):
    st = _st(request)
    active = st.stress.running_state().get("active") or {}
    if active.get("id") == task_id:
        raise bad_request("任务仍在运行，请先取消后再删除", "TASK_RUNNING")
    ok = await st.stress.repo.delete(task_id)
    if not ok:
        raise not_found("压测任务不存在")
    return {"ok": True}


@router.post("/stress/tasks/{task_id}/rerun")
async def stress_rerun(request: Request, task_id: str):
    st = _st(request)
    task = await st.stress.repo.get(task_id)
    if task is None:
        raise not_found("压测任务不存在")
    if task.get("kind") == "group":
        config = task.get("config") or {}
        payload = {
            "target_id": task.get("target_id"),
            "name": task.get("name"),
            "matrix": config.get("matrix") or {},
            "duration_sec": (config.get("matrix") or {}).get("duration_sec"),
            "cooldown_sec": config.get("cooldown_sec"),
            "fail_strategy": config.get("fail_strategy"),
            "stream": config.get("stream"),
            "temperature": config.get("temperature"),
            "warmup_count": config.get("warmup_count"),
            "block_size": config.get("block_size"),
            "image_ids": config.get("image_ids"),
        }
        return await st.stress.start_group(payload)
    payload = {**(task.get("config") or {}), "target_id": task.get("target_id"), "name": task.get("name")}
    return await st.stress.start_single(payload)


@router.post("/stress/groups/preview")
async def stress_group_preview(request: Request, payload: dict = Body(...)):
    return await _st(request).stress.preview_group(payload)


@router.post("/stress/groups")
async def stress_group_start(request: Request, payload: dict = Body(...)):
    return await _st(request).stress.start_group(payload)


@router.get("/stress/compare")
async def stress_compare(request: Request, ids: str = Query(...)):
    st = _st(request)
    id_list = [x.strip() for x in str(ids).split(",") if x.strip()]
    if len(id_list) < 2 or len(id_list) > 4:
        raise bad_request("请选择 2–4 个任务进行对比", "INVALID_COMPARE")
    tasks = []
    for task_id in id_list:
        task = await st.stress.repo.get(task_id)
        if task is None:
            raise not_found(f"压测任务不存在：{task_id}")
        tasks.append(task)
    return build_comparison(tasks, thresholds=await _compare_thresholds(st))


def _report_file_paths(cfg, task: dict) -> tuple[Path, Path]:
    """与 write_stress_report 一致的命名规则，用于在 GET 时命中已留存的报告文件。"""
    stamp = (task.get("finished_at") or task.get("created_at") or now_iso()).replace("-", "").replace(":", "").replace("T", "-")
    base = sanitize_filename(f"{task.get('name') or '压测报告'}-{task.get('id', '')[:8]}-{stamp}")
    return cfg.reports_dir / f"{base}.html", cfg.reports_dir / f"{base}.csv"


async def _load_stress_task(st, task_id: str) -> dict:
    task = await st.stress.get_task(task_id)
    if task.get("kind") == "group":
        children, _ = await st.stress.repo.list(parent_id=task_id, limit=500)
        task["children"] = sorted(children, key=lambda c: c.get("queue_index") or 0)
    return task


async def _stress_report_info(st, task: dict) -> dict:
    """优先复用已存在的报告文件，仅在缺失时生成；GET 不更新数据库中的报告路径字段。"""
    stored_html = str(task.get("report_html_path") or "")
    stored_csv = str(task.get("report_csv_path") or "")
    if stored_html and stored_csv:
        html_path, csv_path = Path(stored_html), Path(stored_csv)
    else:
        html_path, csv_path = _report_file_paths(st.cfg, task)

    def _existing() -> dict | None:
        if html_path.is_file() and csv_path.is_file():
            return {
                "html_path": str(html_path),
                "csv_path": str(csv_path),
                "html_name": html_path.name,
                "csv_name": csv_path.name,
            }
        return None

    info = await asyncio.to_thread(_existing)
    if info is None:
        info = await asyncio.to_thread(write_stress_report, st.cfg, task)
    return info


@router.get("/stress/tasks/{task_id}/report")
async def stress_report(request: Request, task_id: str, format: str = Query("html")):
    st = _st(request)
    task = await _load_stress_task(st, task_id)
    info = await _stress_report_info(st, task)
    fmt = (format or "html").lower()
    path = info["html_path"] if fmt == "html" else info["csv_path"]
    media = "text/html; charset=utf-8" if fmt == "html" else "text/csv; charset=utf-8"
    return FileResponse(path, media_type=media, filename=info["html_name"] if fmt == "html" else info["csv_name"])


@router.get("/stress/tasks/{task_id}/report/info")
async def stress_report_info(request: Request, task_id: str):
    st = _st(request)
    task = await _load_stress_task(st, task_id)
    info = await _stress_report_info(st, task)
    info["reports_dir"] = str(st.cfg.reports_dir)
    return info


# ---------------- 日历（M3） ----------------
@router.get("/calendar")
async def calendar_info(request: Request, year: int | None = None, month: int | None = None):
    cal = _st(request).calendar
    if year and month:
        return await cal.month_view(year, month)
    return {"now": await cal.now_info(), "upcoming": await cal.upcoming(14)}


@router.post("/calendar/day")
async def calendar_set_day(request: Request, payload: dict = Body(...)):
    return await _st(request).calendar.set_day_type(
        str(payload.get("date") or ""), str(payload.get("day_type") or "")
    )


# ---------------- 常态监测（M3） ----------------
@router.get("/monitor/status")
async def monitor_status(request: Request):
    return _st(request).monitor.status()


@router.put("/monitor/config")
async def monitor_config(request: Request, payload: dict = Body(...)):
    st = _st(request)
    allowed = {
        "monitoring_interval_sec",
        "monitor_inference_probe_sec",
        "monitor_learning_samples",
        "monitor_active_start",
        "monitor_active_end",
        "monitor_auto_start",
        "monitor_targets",
    }
    patch = {k: v for k, v in payload.items() if k in allowed}
    if not patch:
        raise bad_request("没有可更新的监测配置项", "INVALID_SETTINGS")
    await st.settings.update(patch)
    await st.monitor.refresh_config()
    return st.monitor.status()


@router.post("/monitor/start")
async def monitor_start(request: Request, payload: dict = Body(default={})):
    target_ids = payload.get("target_ids")
    return await _st(request).monitor.start(target_ids if isinstance(target_ids, list) else None)


@router.post("/monitor/stop")
async def monitor_stop(request: Request, payload: dict = Body(default={})):
    target_ids = payload.get("target_ids")
    return await _st(request).monitor.stop(target_ids if isinstance(target_ids, list) else None)


@router.get("/monitor/overview")
async def monitor_overview(request: Request, target_id: str | None = None):
    return await _st(request).monitor.health_overview(target_id)


@router.get("/monitor/history")
async def monitor_history(
    request: Request,
    target_id: str = Query(...),
    range_: str = Query("24h", alias="range"),
    downsample: str | None = None,
):
    return await _st(request).monitor.history(target_id, range_=range_, downsample=downsample)


@router.get("/monitor/events")
async def monitor_events(
    request: Request,
    target_id: str | None = None,
    status: str | None = None,
    kind: str | None = None,
    severity: str | None = None,
    limit: int = 100,
    offset: int = 0,
):
    return await _st(request).monitor.list_events(
        target_id=target_id, status=status, kind=kind, severity=severity,
        limit=min(max(1, limit), 500), offset=max(0, offset)
    )


@router.get("/monitor/events.csv")
async def monitor_events_csv(
    request: Request,
    target_id: str | None = None,
    status: str | None = None,
    kind: str | None = None,
    severity: str | None = None,
):
    """按当前筛选导出事件时间线（UTF-8 BOM，Excel 可直接打开）。"""
    data = await _st(request).monitor.list_events(
        target_id=target_id, status=status, kind=kind, severity=severity, limit=5000, offset=0
    )
    rows = [
        [
            ev.get("id") or "",
            ev.get("target_name") or ev.get("target_id") or "",
            ev.get("kind") or "",
            ev.get("severity") or "",
            "进行中" if ev.get("status") == "open" else "已恢复",
            ev.get("title") or "",
            ev.get("started_at") or "",
            ev.get("ended_at") or "",
            "" if ev.get("duration_sec") is None else ev.get("duration_sec"),
            ev.get("incident_id") or "",
        ]
        for ev in (data.get("items") or [])
    ]
    return _csv_export(
        ["事件编号", "目标", "类型", "级别", "状态", "标题", "开始时间", "结束时间", "持续秒数", "处置单"],
        rows,
        "monitor-events",
    )


@router.get("/monitor/events/{event_id}")
async def monitor_event_detail(request: Request, event_id: str):
    return await _st(request).monitor.get_event(event_id)


@router.get("/monitor/thresholds/{target_id}")
async def monitor_thresholds(request: Request, target_id: str):
    return await _st(request).monitor.threshold_snapshot(target_id)


@router.post("/monitor/sample/{target_id}")
async def monitor_sample(request: Request, target_id: str):
    return await _st(request).monitor.sample_now(target_id)


# ---------------- 拨测策略 ----------------
@router.get("/strategies")
async def strategies_list(request: Request):
    return await _st(request).schedule.list_strategies()


@router.post("/strategies")
async def strategies_create(request: Request, payload: dict = Body(...)):
    st = _st(request)
    result = await st.schedule.create_strategy(payload)
    await st.audit.record("strategy.create", "strategy", str((result or {}).get("id") or ""), after=result)
    return result


@router.get("/strategies/{strategy_id}")
async def strategies_get(request: Request, strategy_id: str):
    return await _st(request).schedule.get_strategy(strategy_id)


@router.put("/strategies/{strategy_id}")
async def strategies_update(request: Request, strategy_id: str, payload: dict = Body(...)):
    st = _st(request)
    before = await st.schedule.get_strategy(strategy_id)
    result = await st.schedule.update_strategy(strategy_id, payload)
    await st.audit.record("strategy.update", "strategy", strategy_id, before=before, after=result)
    return result


@router.delete("/strategies/{strategy_id}")
async def strategies_delete(request: Request, strategy_id: str):
    st = _st(request)
    before = await st.schedule.get_strategy(strategy_id)
    result = await st.schedule.delete_strategy(strategy_id)
    await st.audit.record("strategy.delete", "strategy", strategy_id, before=before, after={"deleted": True})
    return result


# ---------------- 拨测计划（M3） ----------------
@router.get("/plans")
async def plans_list(request: Request):
    return await _st(request).schedule.list()


@router.post("/plans")
async def plans_create(request: Request, payload: dict = Body(...)):
    st = _st(request)
    result = await st.schedule.create(payload)
    await st.audit.record("plan.create", "plan", str((result or {}).get("id") or ""), after=result)
    return result


@router.get("/plans/{plan_id}")
async def plans_get(request: Request, plan_id: str):
    return await _st(request).schedule.get(plan_id)


@router.put("/plans/{plan_id}")
async def plans_update(request: Request, plan_id: str, payload: dict = Body(...)):
    st = _st(request)
    before = await st.schedule.get(plan_id)
    result = await st.schedule.update(plan_id, payload)
    await st.audit.record("plan.update", "plan", plan_id, before=before, after=result)
    return result


@router.delete("/plans/{plan_id}")
async def plans_delete(request: Request, plan_id: str):
    st = _st(request)
    before = await st.schedule.get(plan_id)
    result = await st.schedule.delete(plan_id)
    await st.audit.record("plan.delete", "plan", plan_id, before=before, after={"deleted": True})
    return result


@router.post("/plans/{plan_id}/pause")
async def plans_pause(request: Request, plan_id: str):
    st = _st(request)
    result = await st.schedule.pause(plan_id)
    await st.audit.record("plan.pause", "plan", plan_id, after={"enabled": (result or {}).get("enabled")})
    return result


@router.post("/plans/{plan_id}/resume")
async def plans_resume(request: Request, plan_id: str):
    st = _st(request)
    result = await st.schedule.resume(plan_id)
    await st.audit.record("plan.resume", "plan", plan_id, after={"enabled": (result or {}).get("enabled")})
    return result


@router.post("/plans/{plan_id}/run-now")
async def plans_run_now(request: Request, plan_id: str):
    st = _st(request)
    result = await st.schedule.run_now(plan_id)
    await st.audit.record("plan.run_now", "plan", plan_id, after={"status": (result or {}).get("status")})
    return result


@router.post("/plans/{plan_id}/cancel")
async def plans_cancel(request: Request, plan_id: str, payload: dict = Body(default={})):
    st = _st(request)
    result = await st.schedule.cancel(plan_id, payload)
    await st.audit.record(
        "plan.cancel",
        "plan",
        plan_id,
        after={"mode": (payload or {}).get("mode"), "status": (result or {}).get("last_status")},
    )
    return result


@router.get("/plans/{plan_id}/runs")
async def plans_runs(request: Request, plan_id: str, limit: int = 50, offset: int = 0):
    return await _st(request).schedule.runs(plan_id, limit=min(max(1, limit), 200), offset=max(0, offset))


@router.websocket("/ws")
async def websocket_endpoint(ws: WebSocket):
    host = (ws.headers.get("host") or "").split(":")[0].lower()
    st = ws.app.state
    cfg = getattr(st, "cfg", None)
    port = getattr(cfg, "port", 8765)
    if host not in ("127.0.0.1", "localhost"):
        await ws.close(code=1008)
        return
    # 浏览器任意网页都可能发起 WebSocket 握手：必须校验同源与本机令牌，防止跨站劫持
    if not origin_allowed(ws.headers.get("origin"), port):
        await ws.close(code=1008)
        return
    expected = getattr(st, "local_token", None) or getattr(cfg, "local_token", None)
    supplied = ws.query_params.get("token") or ws.headers.get("x-local-token") or ""
    if not expected or not supplied or not secrets.compare_digest(supplied, expected):
        await ws.close(code=1008)
        return
    hub = st.hub
    chat_tasks: dict[str, asyncio.Task] = {}

    async def run_chat(request_id: str, payload: dict) -> None:
        try:
            async for event in st.chat.stream(payload):
                await hub.send(
                    ws, {"type": "chat_event", "request_id": request_id, "event": event}
                )
        except asyncio.CancelledError:
            await hub.send(
                ws, {"type": "chat_event", "request_id": request_id, "event": {"type": "aborted"}}
            )
            raise
        except AppError as exc:
            await hub.send(
                ws,
                {
                    "type": "chat_event",
                    "request_id": request_id,
                    "event": {"type": "error", "code": exc.code, "message": exc.message},
                },
            )
        except Exception as exc:
            await hub.send(
                ws,
                {
                    "type": "chat_event",
                    "request_id": request_id,
                    "event": {"type": "error", "code": "INTERNAL_ERROR", "message": str(exc)[:300]},
                },
            )
        finally:
            chat_tasks.pop(request_id, None)

    await hub.connect(ws)
    try:
        await hub.send(
            ws,
            {
                "type": "hello",
                "time": now_iso(),
                "running": {
                    "stress": st.stress.running_state(),
                    "monitor": st.monitor.status() if getattr(st, "monitor", None) else None,
                },
            },
        )
        while True:
            text = await ws.receive_text()
            try:
                message = json.loads(text)
            except Exception:
                continue
            if not isinstance(message, dict):
                continue
            msg_type = message.get("type")
            if msg_type == "subscribe":
                channels = message.get("channels") or []
                if isinstance(channels, list):
                    hub.subscribe(ws, [str(c) for c in channels])
                await hub.send(ws, {"type": "subscribed", "channels": channels})
            elif msg_type == "ping":
                await hub.send(ws, {"type": "pong", "time": now_iso()})
            elif msg_type == "chat_start":
                request_id = str(message.get("request_id") or uuid.uuid4().hex)
                payload = message.get("payload") or {}
                if not isinstance(payload, dict):
                    payload = {}
                old = chat_tasks.pop(request_id, None)
                if old is not None:
                    old.cancel()
                chat_tasks[request_id] = asyncio.create_task(run_chat(request_id, payload))
            elif msg_type == "chat_cancel":
                request_id = str(message.get("request_id") or "")
                task = chat_tasks.pop(request_id, None)
                if task is not None:
                    task.cancel()
    except WebSocketDisconnect:
        pass
    except Exception:
        pass
    finally:
        for task in list(chat_tasks.values()):
            task.cancel()
        chat_tasks.clear()
        await hub.disconnect(ws)
