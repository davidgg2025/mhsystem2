from __future__ import annotations

import asyncio
import time
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import HTMLResponse, JSONResponse
from fastapi.staticfiles import StaticFiles

from .api.routes import router
from .api.routes_ops import router as ops_router
from .core.config import APP_ID, APP_NAME, MODE_DEMO, AppConfig, load_config, mode_label
from .core.errors import AppError
from .core.logging import redact_text, setup_logging
from .core.security import install_local_guard, make_local_token
from .db.database import Database
from .db.migrations import current_schema_version, run_migrations
from .repositories import DialRepository, ImageRepository, SettingsRepository, TargetRepository
from .repositories.audit import AuditRepository
from .repositories.chat import ChatRepository
from .repositories.incidents import IncidentRepository
from .repositories.monitor import MonitorRepository
from .repositories.plans import PlanRepository, StrategyRepository
from .repositories.stress import StressRepository
from .repositories.target_changes import TargetChangeRepository
from .services.audit import AuditService
from .services.daily_brief import maybe_generate_daily_brief
from .services.demo_data import demo_has_data, seed_demo_data
from .services.mode_service import ModeService

# Vite 构建产物位于 /assets/，文件名带内容哈希，可长期缓存；入口 index.html 保持 no-store，
# 因此更新后自然引用新哈希文件，不会留旧模块。
# 其他散落的脚本/样式（非哈希路径）仍每次取完整文件，避免浏览器缓存旧内容。
FRESH_SUFFIXES = (".js", ".mjs", ".css")
HASHED_ASSETS_PREFIX = "/assets/"
CONDITIONAL_HEADERS = (b"if-none-match", b"if-modified-since")


class FreshScriptMiddleware:
    """对非哈希脚本/样式去掉条件请求头并加 no-store。

    只设置 Cache-Control 不够：浏览器带上 If-None-Match 时静态服务仍会回 304，
    页面继续用旧文件。这里在进入路由前丢弃条件头，保证每次都返回完整体。
    """

    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        path = scope.get("path", "")
        if (
            scope["type"] != "http"
            or not path.lower().endswith(FRESH_SUFFIXES)
            or path.startswith(HASHED_ASSETS_PREFIX)
        ):
            await self.app(scope, receive, send)
            return

        headers = [(k, v) for k, v in scope.get("headers", []) if k.lower() not in CONDITIONAL_HEADERS]

        async def send_fresh(message):
            if message["type"] == "http.response.start":
                kept = [(k, v) for k, v in message.get("headers", []) if k.lower() != b"cache-control"]
                message = {**message, "headers": [*kept, (b"cache-control", b"no-store")]}
            await send(message)

        await self.app({**scope, "headers": headers}, receive, send_fresh)
from .services.backup import startup_backup
from .services.baseline import BaselineService
from .services.calendar_service import CalendarService
from .services.chat import ChatService
from .services.dialer import Dialer
from .services.image_service import ImageService
from .services.incidents import IncidentService
from .services.maintenance import AUTO_CLEANUP_INTERVAL_SEC, MaintenanceService
from .services.monitor import MonitorManager
from .services.notify import NotifyService
from .services.operations import OperationsService
from .services.schedule import ScheduleManager
from .services.settings_service import SettingsService
from .services.slo_watch import SloWatchService
from .services.stressor import StressManager
from .services.target_service import TargetService
from .services.templates import TemplateService
from .services.version_compare import ModelVersionService
from .services.ws import WsHub


def _escalation_label(item: dict) -> str:
    """升级结果的日志标签。

    一级每轮都会推送（带次数），二级只推一次；这里统一用 get 取值，
    避免某一级少字段时把整条日志语句变成 KeyError（曾在运行日志里刷
    「告警升级检查失败：'round'」，看不出真实原因）。
    """
    ident = str(item.get("incident_id") or "")[:8]
    if int(item.get("level") or 1) >= 2:
        return f"{ident} 二级"
    return f"{ident} 一级第{int(item.get('round') or 1)}次"


def create_app(cfg: AppConfig | None = None) -> FastAPI:
    cfg = cfg or load_config()
    cfg.validate()
    cfg.ensure_data_dir()
    log = setup_logging(cfg.data_dir)
    token = cfg.local_token or make_local_token()
    cfg.local_token = token

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        await asyncio.to_thread(run_migrations, cfg.db_path, cfg.backups_dir)
        db = Database(cfg.db_path)
        await db.connect()
        targets_repo = TargetRepository(db)
        dials_repo = DialRepository(db)
        settings_repo = SettingsRepository(db)
        images_repo = ImageRepository(db)
        stress_repo = StressRepository(db)
        monitor_repo = MonitorRepository(db)
        plans_repo = PlanRepository(db)
        strategies_repo = StrategyRepository(db)
        chat_repo = ChatRepository(db)
        incidents_repo = IncidentRepository(db)
        audit_repo = AuditRepository(db)
        target_changes_repo = TargetChangeRepository(db)

        settings = SettingsService(settings_repo)
        calendar = CalendarService(settings)
        images = ImageService(images_repo, cfg, settings)
        audit = AuditService(audit_repo)
        baseline = BaselineService(monitor_repo, targets_repo)
        notify = NotifyService(settings_repo, audit=audit)
        incidents = IncidentService(incidents_repo, audit=audit, baseline=baseline, notify=notify)
        operations = OperationsService(incidents_repo, monitor_repo)
        model_versions = ModelVersionService(dials_repo)
        target_service = TargetService(
            targets_repo, cfg, settings, images, changes=target_changes_repo, audit=audit
        )
        dialer = Dialer(
            targets_repo,
            dials_repo,
            settings,
            calendar,
            images,
            slo_watch=SloWatchService(settings=settings, dials=dials_repo, incidents=incidents),
        )
        hub = WsHub()
        stress = StressManager(
            repo=stress_repo,
            targets=targets_repo,
            settings=settings,
            calendar=calendar,
            images=images,
            hub=hub,
            notify=notify,
        )
        monitor = MonitorManager(
            repo=monitor_repo,
            targets=targets_repo,
            settings=settings,
            calendar=calendar,
            hub=hub,
            incidents=incidents,
        )
        schedule = ScheduleManager(
            repo=plans_repo,
            strategies=strategies_repo,
            targets=targets_repo,
            dialer=dialer,
            settings=settings,
            calendar=calendar,
            hub=hub,
            notify=notify,
        )
        chat = ChatService(chat_repo, targets_repo, settings, images)
        templates = TemplateService(settings)
        maintenance = MaintenanceService(
            cfg=cfg,
            db=db,
            settings=settings,
            stress=stress,
            monitor=monitor,
            schedule=schedule,
        )
        mode_service = ModeService(
            cfg=cfg,
            db=db,
            settings=settings,
            monitor=monitor,
            schedule=schedule,
            maintenance=maintenance,
            audit=audit,
        )

        app.state.cfg = cfg
        app.state.db = db
        app.state.local_token = token
        app.state.start_time = time.monotonic()
        app.state.targets = targets_repo
        app.state.dials = dials_repo
        app.state.settings_repo = settings_repo
        app.state.images_repo = images_repo
        app.state.stress_repo = stress_repo
        app.state.monitor_repo = monitor_repo
        app.state.plans_repo = plans_repo
        app.state.strategies_repo = strategies_repo
        app.state.chat_repo = chat_repo
        app.state.incidents_repo = incidents_repo
        app.state.audit_repo = audit_repo
        app.state.target_changes_repo = target_changes_repo
        app.state.audit = audit
        app.state.baseline = baseline
        app.state.incidents = incidents
        app.state.operations = operations
        app.state.model_versions = model_versions
        app.state.notify = notify
        app.state.settings = settings
        app.state.calendar = calendar
        app.state.images = images
        app.state.target_service = target_service
        app.state.dialer = dialer
        app.state.hub = hub
        app.state.stress = stress
        app.state.monitor = monitor
        app.state.schedule = schedule
        app.state.chat = chat
        app.state.templates = templates
        app.state.maintenance = maintenance
        app.state.mode_service = mode_service

        if cfg.mode == MODE_DEMO:
            try:
                if not await demo_has_data(db):
                    await seed_demo_data(db, settings, cfg)
                    log.info("演示模式：已写入预置演示数据")
            except Exception as exc:
                log.warning("演示数据初始化失败：%s", exc)

        interrupted = await dials_repo.mark_running_interrupted()
        interrupted += await stress_repo.mark_running_interrupted()
        app.state.incident_backfill = {"synced": 0}
        try:
            targets_by_id = {target["id"]: target for target in await targets_repo.list()}
            offset = 0
            synced = 0
            while True:
                open_events, total = await monitor_repo.list_events(
                    status="open", limit=500, offset=offset
                )
                synced += await incidents.backfill_open_monitor_events(open_events, targets_by_id)
                offset += len(open_events)
                if not open_events or offset >= total:
                    break
            app.state.incident_backfill = {"synced": synced}
        except Exception as exc:
            log.warning("历史开放监测事件同步为异常失败：%s", exc)
            app.state.incident_backfill = {"synced": 0, "error": str(exc)}
        try:
            await monitor.auto_start()
        except Exception as exc:
            log.warning("监测自动启动失败：%s", exc)
        try:
            schedule_info = await schedule.start()
        except Exception as exc:
            log.warning("拨测计划恢复失败：%s", exc)
            schedule_info = {"error": str(exc)}
        app.state.schedule_start = schedule_info

        async def _escalation_loop() -> None:
            """每分钟检查一次：超时未认领的开放异常按配置再次推送（默认关闭）。"""
            while True:
                try:
                    await asyncio.sleep(60)
                    escalated = await incidents.escalate_due()
                    if escalated:
                        log.info("告警升级推送：%s", "、".join(_escalation_label(item) for item in escalated))
                except asyncio.CancelledError:
                    raise
                except Exception as exc:
                    log.warning("告警升级检查失败：%s", exc, exc_info=True)

        escalation_task = asyncio.create_task(_escalation_loop())

        async def _daily_brief_loop() -> None:
            """工作时段开始后每日自动生成一次运营简报（已归档则跳过）。"""
            await asyncio.sleep(20)
            while True:
                try:
                    await maybe_generate_daily_brief(app.state)
                except asyncio.CancelledError:
                    raise
                except Exception as exc:
                    log.warning("每日运营简报检查失败：%s", exc)
                await asyncio.sleep(300)

        brief_task = asyncio.create_task(_daily_brief_loop())
        try:
            app.state.startup_backup = await startup_backup(cfg)
        except Exception as exc:  # 备份失败不阻断启动，但要记录
            log.warning("启动自动备份失败：%s", exc)
            app.state.startup_backup = {"error": str(exc)}

        # 启动时执行一次自动清理；之后由后台循环每日执行，可取消且异常只记录日志
        try:
            startup_cleanup = await maintenance.auto_cleanup()
            app.state.startup_cleanup = startup_cleanup
            if any(int(value or 0) for value in (startup_cleanup.get("deleted") or {}).values()):
                log.info("启动自动清理完成：%s", startup_cleanup.get("deleted"))
        except Exception as exc:
            log.warning("启动自动清理失败：%s", exc, exc_info=True)
            app.state.startup_cleanup = {"error": str(exc)}

        async def _auto_cleanup_loop() -> None:
            """每日自动清理：保留策略见 maintenance 模块常量，异常记录日志不终止循环。"""
            while True:
                try:
                    await asyncio.sleep(AUTO_CLEANUP_INTERVAL_SEC)
                    result = await maintenance.auto_cleanup()
                    if any(int(value or 0) for value in (result.get("deleted") or {}).values()):
                        log.info("每日自动清理完成：%s", result.get("deleted"))
                except asyncio.CancelledError:
                    raise
                except Exception as exc:
                    log.warning("每日自动清理失败：%s", exc, exc_info=True)

        cleanup_task = asyncio.create_task(_auto_cleanup_loop())
        schema_version = await asyncio.to_thread(current_schema_version, cfg.db_path)
        log.info(
            "平台已启动：http://%s:%s（版本 %s，模式 %s，实例 %s，schema v%s，中断任务复位 %s）",
            cfg.host,
            cfg.port,
            cfg.version,
            mode_label(cfg.mode),
            cfg.instance_id[:8],
            schema_version,
            interrupted,
        )
        try:
            yield
        finally:
            escalation_task.cancel()
            brief_task.cancel()
            cleanup_task.cancel()
            for task in (escalation_task, brief_task, cleanup_task):
                try:
                    await task
                except (asyncio.CancelledError, Exception):
                    pass
            await monitor.shutdown()
            await schedule.shutdown()
            await stress.shutdown()
            await db.close()

    app = FastAPI(
        title=APP_NAME,
        version=cfg.version,
        lifespan=lifespan,
        docs_url="/api/docs",
        redoc_url=None,
        openapi_url="/api/openapi.json",
    )

    install_local_guard(app, token, cfg.port)

    @app.exception_handler(AppError)
    async def _app_error_handler(request: Request, exc: AppError):
        return JSONResponse(
            status_code=exc.status_code,
            content={"error": {"code": exc.code, "message": exc.message, "details": exc.details}},
        )

    @app.exception_handler(RequestValidationError)
    async def _validation_handler(request: Request, exc: RequestValidationError):
        return JSONResponse(
            status_code=422,
            content={
                "error": {
                    "code": "VALIDATION_ERROR",
                    "message": "请求参数校验失败，请检查输入格式。",
                    "details": exc.errors(),
                }
            },
        )

    @app.exception_handler(Exception)
    async def _unhandled_handler(request: Request, exc: Exception):
        log.exception("未处理异常：%s", redact_text(str(exc)))
        return JSONResponse(
            status_code=500,
            content={
                "error": {
                    "code": "INTERNAL_ERROR",
                    "message": "服务器内部错误，请查看服务日志。",
                    "details": redact_text(str(exc))[:300],
                }
            },
        )

    app.include_router(router)
    app.include_router(ops_router)

    @app.middleware("http")
    async def _static_revalidate(request: Request, call_next):
        """哈希产物长期缓存；其余静态资源（图片等）每次校验 ETag。"""
        response = await call_next(request)
        path = request.url.path.lower()
        if (
            not path.startswith("/api/")
            and "Cache-Control" not in response.headers
        ):
            if path.startswith(HASHED_ASSETS_PREFIX):
                response.headers["Cache-Control"] = "public, max-age=31536000, immutable"
            elif not path.endswith(FRESH_SUFFIXES):
                response.headers["Cache-Control"] = "no-cache"
        return response

    app.add_middleware(FreshScriptMiddleware)

    frontend_dist = Path(cfg.frontend_dist)
    index_file = frontend_dist / "index.html"

    @app.get("/", include_in_schema=False)
    @app.get("/index.html", include_in_schema=False)
    async def index():
        if not index_file.exists():
            return HTMLResponse(
                "<h1>前端构建产物缺失</h1><p>请确认 frontend/dist/index.html 存在。</p>",
                status_code=503,
            )
        html = await asyncio.to_thread(index_file.read_text, encoding="utf-8")
        html = html.replace("__LOCAL_TOKEN__", token)
        return HTMLResponse(html, headers={"Cache-Control": "no-store"})

    if frontend_dist.exists():
        app.mount("/", StaticFiles(directory=str(frontend_dist), html=False), name="static")

    return app
