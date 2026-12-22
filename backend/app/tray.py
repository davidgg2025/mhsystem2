from __future__ import annotations

import os
import sys
import threading
import time
import webbrowser
from dataclasses import dataclass
from pathlib import Path
from typing import Callable, Iterable

from .core.config import APP_NAME, AppConfig
from .core.timeutil import parse_iso

POLL_INTERVAL_SEC = 5.0
ALERT_COOLDOWN_SEC = 600.0
ALERT_ACTIVE_WINDOW_SEC = 1800.0
DEFAULT_SCORE_THRESHOLD = 70.0
MISSED_ALERT_THRESHOLD = 3
CONFIRM_WINDOW_SEC = 15.0

STATE_OK = "ok"
STATE_DEGRADED = "degraded"
STATE_ABNORMAL = "abnormal"
STATE_DOWN = "down"

STATE_LABELS = {
    STATE_OK: "正常",
    STATE_DEGRADED: "亚健康",
    STATE_ABNORMAL: "异常",
    STATE_DOWN: "服务不可用",
}

STATE_COLORS = {
    STATE_OK: (46, 204, 113, 255),
    STATE_DEGRADED: (241, 196, 15, 255),
    STATE_ABNORMAL: (231, 76, 60, 255),
    STATE_DOWN: (149, 165, 166, 255),
}

ICON_SIZES = (16, 32, 64)

PAGE_ROUTES = {
    "dashboard": "总览",
    "monitor": "健康监测",
    "stress": "压测与任务组",
    "calendar": "拨测计划",
}


@dataclass(frozen=True)
class AlertEvent:
    key: str
    title: str
    message: str


# ---------------- 纯函数：状态映射 ----------------
def _overview_items(overview: dict | None) -> list[dict]:
    if not isinstance(overview, dict):
        return []
    items = overview.get("items")
    return [i for i in items if isinstance(i, dict)] if isinstance(items, list) else []


def worst_score(overview: dict | None) -> float | None:
    """取所有目标中最低的健康分（最保守口径）；无样本时返回 None。"""
    scores = []
    for item in _overview_items(overview):
        score = item.get("score")
        if isinstance(score, (int, float)):
            scores.append(float(score))
    return min(scores) if scores else None


def count_running(running: dict | None) -> int:
    """运行中单元数：压测任务 + 任务组 + 运行中的计划拨测。"""
    if not isinstance(running, dict):
        return 0
    total = 0
    stress = running.get("stress")
    if isinstance(stress, dict):
        items = stress.get("stress")
        if isinstance(items, list):
            total += len(items)
        if stress.get("group"):
            total += 1
    plans = running.get("plans")
    if isinstance(plans, dict):
        items = plans.get("running")
        if isinstance(items, list):
            total += len(items)
    return total


def count_monitored(overview: dict | None) -> int:
    return sum(1 for item in _overview_items(overview) if item.get("monitoring"))


def map_state(
    health: dict | None,
    running: dict | None,
    overview: dict | None,
    *,
    score_threshold: float = DEFAULT_SCORE_THRESHOLD,
) -> str:
    """把轮询结果映射为图标状态；health 缺失视为服务不可用。"""
    if not isinstance(health, dict) or health.get("app") != "mhsystem":
        return STATE_DOWN
    state = STATE_OK
    for item in _overview_items(overview):
        status = item.get("status")
        if status in ("offline", "abnormal"):
            return STATE_ABNORMAL
        if status == "degraded":
            state = STATE_DEGRADED
        score = item.get("score")
        if isinstance(score, (int, float)) and float(score) < score_threshold:
            state = STATE_DEGRADED
    return state


def build_tooltip(state: str, score: float | None, running_count: int, monitored_count: int) -> str:
    score_text = "健康分 --" if score is None else f"健康分 {int(round(score))}"
    return f"{APP_NAME} · {score_text} · 运行中 {running_count} · 监测 {monitored_count}"


# ---------------- 纯函数：告警判定 ----------------
def _is_recent(value: object, now, window_sec: float) -> bool:
    if not value:
        return False
    try:
        dt = parse_iso(str(value))
    except Exception:
        return False
    if now is None:
        return True
    return 0 <= (now - dt).total_seconds() <= window_sec


def evaluate_alerts(
    overview: dict | None,
    stress_tasks: list[dict] | None,
    plans: list[dict] | None,
    *,
    score_threshold: float = DEFAULT_SCORE_THRESHOLD,
    now=None,
    active_window_sec: float = ALERT_ACTIVE_WINDOW_SEC,
) -> dict[str, AlertEvent]:
    """告警判定纯函数：返回当前仍然成立的告警（事件键 -> 事件）。"""
    alerts: dict[str, AlertEvent] = {}

    for item in _overview_items(overview):
        target_id = item.get("target_id") or item.get("id") or ""
        name = item.get("target_name") or target_id or "未命名目标"
        if item.get("status") == "offline":
            alerts[f"offline:{target_id}"] = AlertEvent(
                f"offline:{target_id}", "目标离线", f"{name} 探活失败，当前处于离线状态。"
            )
        score = item.get("score")
        if isinstance(score, (int, float)) and float(score) < score_threshold:
            alerts[f"score:{target_id}"] = AlertEvent(
                f"score:{target_id}",
                "健康分跌破阈值",
                f"{name} 健康分 {int(round(float(score)))}，低于阈值 {int(round(score_threshold))}。",
            )

    for task in stress_tasks or []:
        if not isinstance(task, dict) or task.get("status") != "circuit_open":
            continue
        if not _is_recent(task.get("finished_at") or task.get("updated_at"), now, active_window_sec):
            continue
        task_id = task.get("id") or ""
        name = task.get("name") or task_id or "压测任务"
        alerts[f"circuit:{task_id}"] = AlertEvent(
            f"circuit:{task_id}", "压测熔断", f"压测任务「{name}」触发自动熔断。"
        )

    for plan in plans or []:
        if not isinstance(plan, dict):
            continue
        plan_id = plan.get("id") or ""
        name = plan.get("name") or plan_id or "拨测计划"
        if plan.get("last_status") == "failed":
            alerts[f"plan_failed:{plan_id}"] = AlertEvent(
                f"plan_failed:{plan_id}", "计划执行失败", f"计划「{name}」最近一轮执行失败。"
            )
        missed = plan.get("missed_count")
        if isinstance(missed, (int, float)) and int(missed) >= MISSED_ALERT_THRESHOLD:
            alerts[f"plan_missed:{plan_id}"] = AlertEvent(
                f"plan_missed:{plan_id}",
                "计划连续错过",
                f"计划「{name}」累计错过 {int(missed)} 次触发。",
            )

    return alerts


class AlertGate:
    """告警去重与冷却：同一事件键 cooldown_sec 内只通知一次；恢复时补发「已恢复」。"""

    def __init__(
        self,
        *,
        cooldown_sec: float = ALERT_COOLDOWN_SEC,
        enabled: bool = True,
        clock: Callable[[], float] = time.monotonic,
    ) -> None:
        self._cooldown = float(cooldown_sec)
        self._enabled = bool(enabled)
        self._clock = clock
        self._active: dict[str, AlertEvent] = {}
        self._last_sent: dict[str, float] = {}

    @property
    def enabled(self) -> bool:
        return self._enabled

    @enabled.setter
    def enabled(self, value: bool) -> None:
        self._enabled = bool(value)

    @property
    def active(self) -> dict[str, AlertEvent]:
        return dict(self._active)

    def update(self, current: dict[str, AlertEvent]) -> list[AlertEvent]:
        """接收当前告警集合，返回本轮需要弹窗的事件（关闭告警时返回空列表）。"""
        now = self._clock()
        out: list[AlertEvent] = []
        for key, event in current.items():
            last = self._last_sent.get(key)
            if last is None or now - last >= self._cooldown:
                self._last_sent[key] = now
                out.append(event)
        for key, event in list(self._active.items()):
            if key not in current:
                self._last_sent.pop(key, None)
                out.append(
                    AlertEvent(key, f"{event.title}（已恢复）", f"{event.title}已恢复：{event.message}")
                )
        self._active = dict(current)
        return out if self._enabled else []


class ConfirmGate:
    """二次确认：窗口内第二次点击才真正执行。"""

    def __init__(
        self,
        *,
        window_sec: float = CONFIRM_WINDOW_SEC,
        clock: Callable[[], float] = time.monotonic,
    ) -> None:
        self._window = float(window_sec)
        self._clock = clock
        self._armed_at: dict[str, float] = {}

    def hit(self, action: str) -> str:
        """返回 'armed'（首次点击）、'confirmed'（窗口内再次点击）或 'expired'（重新计时）。"""
        now = self._clock()
        armed = self._armed_at.get(action)
        if armed is not None and now - armed <= self._window:
            self._armed_at.pop(action, None)
            return "confirmed"
        self._armed_at[action] = now
        return "armed" if armed is None else "expired"

    def reset(self, action: str) -> None:
        self._armed_at.pop(action, None)


# ---------------- 菜单规格（纯数据，便于单测） ----------------
def enabled_plans(plans: list[dict] | None) -> list[dict]:
    out = []
    for plan in plans or []:
        if isinstance(plan, dict) and plan.get("enabled"):
            out.append(plan)
    return out


def build_menu_spec(plans: list[dict] | None, *, alerts_enabled: bool, running_count: int) -> list[dict]:
    """构造右键菜单的纯数据描述；执行逻辑由 TrayController 按 id 分发。"""
    spec: list[dict] = [
        {"id": "open_home", "label": "打开平台"},
        {"id": "open_dashboard", "label": f"打开{PAGE_ROUTES['dashboard']}"},
        {"id": "open_monitor", "label": f"打开{PAGE_ROUTES['monitor']}"},
        {"id": "open_stress", "label": f"打开{PAGE_ROUTES['stress']}"},
        {"id": "open_calendar", "label": f"打开{PAGE_ROUTES['calendar']}"},
        {"id": "sep1", "kind": "separator"},
        {
            "id": "run_plan",
            "label": "立即执行计划",
            "items": [
                {"id": f"run_plan:{p.get('id')}", "label": str(p.get("name") or p.get("id"))}
                for p in enabled_plans(plans)
            ],
        },
        {"id": "stop_all", "label": f"停止全部运行任务（{running_count}）"},
        {"id": "sep2", "kind": "separator"},
        {"id": "toggle_alerts", "label": "告警通知", "checked": bool(alerts_enabled)},
        {"id": "open_data_dir", "label": "打开数据目录"},
        {"id": "open_logs", "label": "打开日志"},
        {"id": "sep3", "kind": "separator"},
        {"id": "quit", "label": "退出平台"},
    ]
    return spec


# ---------------- 图标绘制 ----------------
def render_icon(state: str, size: int = 64):
    """Pillow 动态绘制：同一脉冲图形 + 右上角状态色点。"""
    from PIL import Image, ImageDraw

    scale = 4
    side = int(size) * scale
    image = Image.new("RGBA", (side, side), (0, 0, 0, 0))
    draw = ImageDraw.Draw(image)
    pad = side * 0.06
    draw.rounded_rectangle(
        [pad, pad, side - pad, side - pad], radius=side * 0.22, fill=(36, 52, 71, 255)
    )
    points = [(0.16, 0.52), (0.32, 0.52), (0.42, 0.30), (0.55, 0.72), (0.66, 0.52), (0.84, 0.52)]
    draw.line(
        [(x * side, y * side) for x, y in points],
        fill=(255, 255, 255, 255),
        width=max(2, int(side * 0.08)),
        joint="curve",
    )
    color = STATE_COLORS.get(state, STATE_COLORS[STATE_DOWN])
    radius = side * 0.15
    cx, cy = side * 0.78, side * 0.24
    draw.ellipse(
        [cx - radius, cy - radius, cx + radius, cy + radius],
        fill=color,
        outline=(255, 255, 255, 255),
        width=max(1, int(side * 0.035)),
    )
    return image.resize((int(size), int(size)), Image.LANCZOS)


def render_icons(state: str) -> dict:
    return {size: render_icon(state, size) for size in ICON_SIZES}


# ---------------- 环境与降级 ----------------
def _env_flag(name: str) -> bool:
    raw = os.environ.get(name)
    return raw is not None and raw.strip().lower() in {"1", "true", "yes", "on"}


def _has_desktop() -> bool:
    if sys.platform != "win32":
        return False
    try:
        import ctypes

        return bool(ctypes.windll.user32.GetDesktopWindow())
    except Exception:
        return False


def _missing_dependencies() -> list[str]:
    missing: list[str] = []
    for name in ("pystray", "PIL"):
        try:
            __import__(name)
        except Exception:
            missing.append(name)
    return missing


def tray_unavailable_reason(platform: str | None = None) -> str | None:
    """返回不可启动托盘的原因；None 表示可以启动。"""
    if _env_flag("PLATFORM_NO_TRAY"):
        return "已通过环境变量 PLATFORM_NO_TRAY=1 禁用托盘"
    if (platform or sys.platform) != "win32":
        return "当前不是 Windows 平台"
    missing = _missing_dependencies()
    if missing:
        return "托盘依赖缺失：" + "、".join(missing)
    if not _has_desktop():
        return "当前会话没有可用桌面环境"
    return None


# ---------------- HTTP 客户端（仅回环，trust_env=False） ----------------
class TrayApiClient:
    """只通过本机回环地址访问平台；令牌仅在内存中按请求注入，不落盘、不打印。"""

    def __init__(self, base_url: str, token_provider: Callable[[], str | None], timeout: float = 3.0) -> None:
        import httpx

        self._base_url = base_url.rstrip("/")
        self._token_provider = token_provider
        self._client = httpx.Client(base_url=self._base_url, timeout=timeout, trust_env=False)

    def __repr__(self) -> str:  # 避免令牌随对象出现在日志或异常栈中
        return f"<TrayApiClient base_url={self._base_url!r}>"

    def _headers(self) -> dict:
        token = self._token_provider() or ""
        return {"X-Local-Token": token} if token else {}

    def get(self, path: str, params: dict | None = None) -> dict | None:
        try:
            resp = self._client.get(path, params=params)
            if resp.status_code != 200:
                return None
            data = resp.json()
            return data if isinstance(data, dict) else None
        except Exception:
            return None

    def get_items(self, path: str, params: dict | None = None) -> list[dict] | None:
        data = self.get(path, params=params)
        if not isinstance(data, dict):
            return None
        items = data.get("items")
        return [i for i in items if isinstance(i, dict)] if isinstance(items, list) else []

    def post(self, path: str, json: dict | None = None) -> dict | None:
        try:
            resp = self._client.post(path, json=json, headers=self._headers())
            if resp.status_code >= 400:
                return None
            data = resp.json()
            return data if isinstance(data, dict) else {"ok": True}
        except Exception:
            return None

    def close(self) -> None:
        try:
            self._client.close()
        except Exception:
            pass


# ---------------- 控制器 ----------------
class TrayController:
    """托盘线程逻辑：只做 HTTP 调用与菜单动作，不触碰任何 asyncio 对象。"""

    def __init__(
        self,
        *,
        base_url: str,
        data_dir: Path,
        logs_dir: Path,
        token_provider: Callable[[], str | None],
        api: TrayApiClient | None = None,
        server=None,
        alerts_enabled: bool = True,
        score_threshold: float = DEFAULT_SCORE_THRESHOLD,
        poll_interval: float = POLL_INTERVAL_SEC,
        notifier: Callable[[str, str], None] | None = None,
        opener: Callable[[str], None] | None = None,
    ) -> None:
        self.base_url = base_url.rstrip("/")
        self.data_dir = Path(data_dir)
        self.logs_dir = Path(logs_dir)
        self.api = api if api is not None else TrayApiClient(base_url, token_provider)
        self.server = server
        self.score_threshold = score_threshold
        self.poll_interval = poll_interval
        self._notifier = notifier
        self._opener = opener or self._default_open
        self._gate = AlertGate(enabled=alerts_enabled)
        self._confirm = ConfirmGate()
        self._plans: list[dict] = []
        self._stop = threading.Event()
        self.state = STATE_DOWN
        self.tooltip = build_tooltip(STATE_DOWN, None, 0, 0)
        self.running_count = 0

    # ---- 轮询 ----
    def collect(self) -> dict:
        return {
            "health": self.api.get("/api/health"),
            "running": self.api.get("/api/running"),
            "overview": self.api.get("/api/monitor/overview"),
            "stress_tasks": self.api.get_items("/api/stress/tasks", {"status": "circuit_open", "limit": 10}),
            "plans": self.api.get_items("/api/plans"),
        }

    def poll_once(self) -> list[AlertEvent]:
        """执行一次轮询并更新状态；返回本轮需要弹窗的告警事件。"""
        snapshot = self.collect()
        health = snapshot.get("health")
        running = snapshot.get("running")
        overview = snapshot.get("overview")
        plans = snapshot.get("plans") or []
        self._plans = plans

        self.state = map_state(health, running, overview, score_threshold=self.score_threshold)
        self.running_count = count_running(running)
        self.tooltip = build_tooltip(
            self.state, worst_score(overview), self.running_count, count_monitored(overview)
        )

        if self.state == STATE_DOWN:
            return []

        from .core.timeutil import now_local

        current = evaluate_alerts(
            overview,
            snapshot.get("stress_tasks"),
            plans,
            score_threshold=self.score_threshold,
            now=now_local(),
        )
        events = self._gate.update(current)
        for event in events:
            self.notify(event.title, event.message)
        return events

    # ---- 动作 ----
    def notify(self, title: str, message: str) -> None:
        if self._notifier is not None:
            try:
                self._notifier(title, message)
            except Exception:
                pass

    @staticmethod
    def _default_open(url: str) -> None:
        try:
            webbrowser.open(url)
        except Exception:
            pass

    def open_page(self, route: str) -> None:
        self._opener(f"{self.base_url}/#/{route}")

    def run_plan_now(self, plan_id: str) -> bool:
        if not plan_id:
            return False
        result = self.api.post(f"/api/plans/{plan_id}/run-now")
        ok = result is not None
        self.notify("立即执行计划", "已触发执行。" if ok else "触发失败，请打开平台查看日志。")
        return ok

    def stop_all_running(self) -> str:
        """二次确认后取消全部运行中的压测任务/任务组与拨测计划当前轮次。"""
        verdict = self._confirm.hit("stop_all")
        if verdict != "confirmed":
            self.notify("停止全部运行任务", "请在 15 秒内再次点击以确认停止。")
            return verdict
        running = self.api.get("/api/running") or {}
        stress = running.get("stress") or {}
        ids: list[str] = []
        active = stress.get("active")
        if isinstance(active, dict) and active.get("id"):
            ids.append(str(active["id"]))
        for item in stress.get("stress") or []:
            if isinstance(item, dict) and item.get("id"):
                ids.append(str(item["id"]))
        ids = list(dict.fromkeys(ids))
        stopped = 0
        for task_id in ids:
            if self.api.post(f"/api/stress/tasks/{task_id}/cancel") is not None:
                stopped += 1
        plans = running.get("plans")
        running_plans = plans.get("running") if isinstance(plans, dict) else None
        plan_ids: list[str] = []
        for item in running_plans or []:
            if isinstance(item, dict) and item.get("plan_id"):
                plan_ids.append(str(item["plan_id"]))
        for plan_id in dict.fromkeys(plan_ids):
            result = self.api.post(
                f"/api/plans/{plan_id}/cancel",
                {"mode": "stop_round", "reason": "从系统托盘停止全部运行任务", "operator": "tray"},
            )
            if result is not None:
                stopped += 1
        self.notify("停止全部运行任务", f"已请求停止 {stopped} 个运行单元。")
        return "confirmed"

    def toggle_alerts(self) -> bool:
        self._gate.enabled = not self._gate.enabled
        self.notify("告警通知", "已开启告警通知。" if self._gate.enabled else "已关闭告警通知（仅更新图标）。")
        return self._gate.enabled

    def open_data_dir(self) -> None:
        self._opener(str(self.data_dir))

    def open_logs(self) -> None:
        log_file = self.logs_dir / "platform.log"
        self._opener(str(log_file if log_file.exists() else self.logs_dir))

    def quit_platform(self) -> None:
        """优雅关闭：仅设置 uvicorn.Server.should_exit 标志，不直接操作事件循环。"""
        server = self.server
        if server is not None:
            try:
                server.should_exit = True
            except Exception:
                pass
        self._stop.set()

    # ---- 菜单分发 ----
    @property
    def alerts_enabled(self) -> bool:
        return self._gate.enabled

    def plans_snapshot(self) -> list[dict]:
        return list(self._plans)

    def menu_spec(self) -> list[dict]:
        return build_menu_spec(self._plans, alerts_enabled=self._gate.enabled, running_count=self.running_count)

    def dispatch(self, action_id: str) -> None:
        if action_id.startswith("run_plan:"):
            self.run_plan_now(action_id.split(":", 1)[1])
            return
        handler = {
            "open_home": lambda: self._opener(f"{self.base_url}/"),
            "open_dashboard": lambda: self.open_page("dashboard"),
            "open_monitor": lambda: self.open_page("monitor"),
            "open_stress": lambda: self.open_page("stress"),
            "open_calendar": lambda: self.open_page("calendar"),
            "stop_all": self.stop_all_running,
            "toggle_alerts": self.toggle_alerts,
            "open_data_dir": self.open_data_dir,
            "open_logs": self.open_logs,
            "quit": self.quit_platform,
        }.get(action_id)
        if handler is not None:
            handler()

    def stop(self) -> None:
        self._stop.set()

    def run_poll_loop(self) -> None:
        while not self._stop.is_set():
            try:
                self.poll_once()
            except Exception:
                self.state = STATE_DOWN
            self._stop.wait(self.poll_interval)

    def close(self) -> None:
        self._stop.set()
        self.api.close()


# ---------------- 启动 ----------------
class TrayHandle:
    def __init__(self, controller: TrayController, icon=None, threads: Iterable[threading.Thread] = ()) -> None:
        self.controller = controller
        self.icon = icon
        self.threads = list(threads)

    def stop(self) -> None:
        self.controller.stop()
        if self.icon is not None:
            try:
                self.icon.stop()
            except Exception:
                pass
        for thread in self.threads:
            if thread.is_alive():
                thread.join(timeout=3)


def _pystray_menu(controller: TrayController, pystray):
    def action(action_id: str):
        return lambda: controller.dispatch(action_id)

    def run_plan_items():
        plans = enabled_plans(controller.plans_snapshot())
        if not plans:
            return [pystray.MenuItem("（没有启用中的计划）", None, enabled=False)]
        return [
            pystray.MenuItem(str(p.get("name") or p.get("id")), action(f"run_plan:{p.get('id')}"))
            for p in plans
        ]

    return pystray.Menu(
        pystray.MenuItem("打开平台", action("open_home"), default=True),
        pystray.MenuItem(f"打开{PAGE_ROUTES['dashboard']}", action("open_dashboard")),
        pystray.MenuItem(f"打开{PAGE_ROUTES['monitor']}", action("open_monitor")),
        pystray.MenuItem(f"打开{PAGE_ROUTES['stress']}", action("open_stress")),
        pystray.MenuItem(f"打开{PAGE_ROUTES['calendar']}", action("open_calendar")),
        pystray.Menu.SEPARATOR,
        pystray.MenuItem("立即执行计划", pystray.Menu(run_plan_items)),
        pystray.MenuItem("停止全部运行任务", action("stop_all")),
        pystray.Menu.SEPARATOR,
        pystray.MenuItem(
            "告警通知",
            action("toggle_alerts"),
            checked=lambda item: controller.alerts_enabled,
        ),
        pystray.MenuItem("打开数据目录", action("open_data_dir")),
        pystray.MenuItem("打开日志", action("open_logs")),
        pystray.Menu.SEPARATOR,
        pystray.MenuItem("退出平台", action("quit")),
    )


def start_tray(
    cfg: AppConfig,
    token_provider: Callable[[], str | None],
    server=None,
    *,
    log: Callable[[str], None] | None = None,
) -> TrayHandle | None:
    """在可用时启动托盘线程；不可用时打印一行日志并返回 None，不影响启动流程。"""
    emit = log or (lambda message: print(message, file=sys.stderr))

    reason = tray_unavailable_reason()
    if reason is not None:
        emit(f"[托盘] 未启用：{reason}")
        return None

    try:
        import pystray
    except Exception as exc:  # 兜底：导入期异常同样降级
        emit(f"[托盘] 未启用：导入 pystray 失败（{exc}）")
        return None

    controller = TrayController(
        base_url=f"http://{cfg.host}:{cfg.port}",
        data_dir=cfg.data_dir,
        logs_dir=cfg.logs_dir,
        token_provider=token_provider,
        server=server,
        alerts_enabled=not _env_flag("PLATFORM_TRAY_NO_ALERTS"),
        score_threshold=float(os.environ.get("PLATFORM_TRAY_SCORE_THRESHOLD", DEFAULT_SCORE_THRESHOLD)),
    )

    def notifier(title: str, message: str) -> None:
        if icon is not None:
            try:
                icon.notify(message, title)
            except Exception:
                pass

    icon = None
    try:
        icon = pystray.Icon(
            "mhsystem",
            icon=render_icon(STATE_DOWN, 64),
            title=controller.tooltip,
            menu=_pystray_menu(controller, pystray),
        )
    except Exception as exc:
        emit(f"[托盘] 未启用：创建系统托盘图标失败（{exc}）")
        controller.close()
        return None

    controller._notifier = notifier

    def refresh_loop() -> None:
        while not controller._stop.is_set():
            try:
                controller.poll_once()
            except Exception:
                controller.state = STATE_DOWN
            try:
                icon.icon = render_icon(controller.state, 64)
                icon.title = controller.tooltip
                icon.update_menu()
            except Exception:
                pass
            controller._stop.wait(controller.poll_interval)

    poller = threading.Thread(target=refresh_loop, name="tray-poller", daemon=True)
    runner = threading.Thread(target=icon.run, name="tray-icon", daemon=True)
    poller.start()
    runner.start()
    emit("[托盘] 已启动系统托盘（右键查看菜单）")
    return TrayHandle(controller, icon, [poller, runner])
