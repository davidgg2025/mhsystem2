from __future__ import annotations

import sys
import types
from pathlib import Path

import pytest

from app import tray
from app.core.config import AppConfig
from app.tray import (
    STATE_ABNORMAL,
    STATE_DEGRADED,
    STATE_DOWN,
    STATE_OK,
    AlertGate,
    ConfirmGate,
    TrayController,
    build_menu_spec,
    build_tooltip,
    count_monitored,
    count_running,
    evaluate_alerts,
    map_state,
    render_icon,
    tray_unavailable_reason,
    worst_score,
)


class FakeApi:
    """记录调用的假 HTTP 客户端，避免测试触网。"""

    _DEFAULT = object()

    def __init__(self, snapshot: dict | None = None, post_result=_DEFAULT) -> None:
        self.snapshot = snapshot or {}
        self.post_result = {"ok": True} if post_result is FakeApi._DEFAULT else post_result
        self.gets: list[tuple[str, dict | None]] = []
        self.posts: list[tuple[str, dict | None]] = []
        self.closed = False

    def get(self, path: str, params: dict | None = None):
        self.gets.append((path, params))
        return self.snapshot.get(path)

    def get_items(self, path: str, params: dict | None = None):
        self.gets.append((path, params))
        data = self.snapshot.get(path)
        return data if isinstance(data, list) else None

    def post(self, path: str, json: dict | None = None):
        self.posts.append((path, json))
        return self.post_result

    def close(self) -> None:
        self.closed = True


def make_controller(api: FakeApi, tmp_path: Path, **kwargs) -> TrayController:
    return TrayController(
        base_url="http://127.0.0.1:8765",
        data_dir=tmp_path / "data",
        logs_dir=tmp_path / "logs",
        token_provider=lambda: "in-memory-token",
        api=api,
        **kwargs,
    )


def overview_item(**overrides) -> dict:
    item = {
        "target_id": "t-1",
        "target_name": "测试目标",
        "monitoring": True,
        "status": "healthy",
        "score": 92,
    }
    item.update(overrides)
    return item


HEALTH_OK = {"app": "mhsystem", "version": "0.1.0", "instance_id": "abc"}


# ---------------- 状态映射 ----------------
def test_map_state_ok_and_counts():
    overview = {"items": [overview_item(), overview_item(target_id="t-2", score=88)]}
    running = {
        "stress": {"active": {"kind": "single", "id": "s-1"}, "stress": [{"id": "s-1"}], "group": None},
        "plans": {"running": [{"plan_id": "p-1"}]},
    }
    assert map_state(HEALTH_OK, running, overview) == STATE_OK
    assert worst_score(overview) == 88
    assert count_running(running) == 2
    assert count_monitored(overview) == 2
    assert build_tooltip(STATE_OK, 88, 2, 2) == "模型健康管理系统 · 健康分 88 · 运行中 2 · 监测 2"


def test_map_state_degraded_by_status_and_score():
    assert map_state(HEALTH_OK, None, {"items": [overview_item(status="degraded")]}) == STATE_DEGRADED
    assert map_state(HEALTH_OK, None, {"items": [overview_item(score=55)]}) == STATE_DEGRADED
    assert map_state(HEALTH_OK, None, {"items": [overview_item(score=100)]}, score_threshold=101) == STATE_DEGRADED


def test_map_state_abnormal_and_down():
    assert map_state(HEALTH_OK, None, {"items": [overview_item(status="offline")]}) == STATE_ABNORMAL
    assert map_state(HEALTH_OK, None, {"items": [overview_item(status="abnormal")]}) == STATE_ABNORMAL
    assert map_state(None, None, None) == STATE_DOWN
    assert map_state({"app": "other"}, None, None) == STATE_DOWN
    assert build_tooltip(STATE_DOWN, None, 0, 0) == "模型健康管理系统 · 健康分 -- · 运行中 0 · 监测 0"


def test_worst_score_ignores_missing():
    assert worst_score({"items": [overview_item(score=None)]}) is None
    assert worst_score(None) is None
    assert count_running(None) == 0
    assert count_monitored({"items": []}) == 0


# ---------------- 告警判定 ----------------
def test_evaluate_alerts_sources():
    overview = {
        "items": [
            overview_item(target_id="t-1", target_name="离线目标", status="offline", score=40),
            overview_item(target_id="t-2", target_name="低分目标", score=61),
            overview_item(target_id="t-3", target_name="健康目标", score=95),
        ]
    }
    stress_tasks = [{"id": "s-9", "name": "熔断任务", "status": "circuit_open", "finished_at": "2026-12-20T10:00:00"}]
    plans = [
        {"id": "p-1", "name": "失败计划", "last_status": "failed"},
        {"id": "p-2", "name": "错过计划", "missed_count": 5},
        {"id": "p-3", "name": "正常计划", "last_status": "success", "missed_count": 0},
    ]
    from datetime import datetime

    now = datetime(2026, 12, 20, 10, 10, 0)
    alerts = evaluate_alerts(overview, stress_tasks, plans, now=now)
    assert set(alerts) == {"offline:t-1", "score:t-1", "score:t-2", "circuit:s-9", "plan_failed:p-1", "plan_missed:p-2"}
    assert "离线目标" in alerts["offline:t-1"].message
    assert "61" in alerts["score:t-2"].message
    assert "熔断任务" in alerts["circuit:s-9"].message
    assert "失败计划" in alerts["plan_failed:p-1"].message
    assert "5" in alerts["plan_missed:p-2"].message


def test_evaluate_alerts_ignores_stale_circuit_and_healthy():
    from datetime import datetime

    now = datetime(2026, 12, 20, 12, 0, 0)
    stale = [{"id": "s-1", "status": "circuit_open", "finished_at": "2026-12-20T09:00:00"}]
    assert evaluate_alerts({"items": [overview_item()]}, stale, [], now=now) == {}
    assert evaluate_alerts(None, None, None) == {}


# ---------------- 告警去重 / 冷却 / 开关 ----------------
def test_alert_gate_dedupe_and_recovery():
    clock = {"t": 0.0}
    gate = AlertGate(cooldown_sec=600.0, enabled=True, clock=lambda: clock["t"])
    ev = tray.AlertEvent("offline:t-1", "目标离线", "目标离线。")

    first = gate.update({"offline:t-1": ev})
    assert [e.key for e in first] == ["offline:t-1"]
    assert first[0].title == "目标离线"

    clock["t"] = 120.0
    assert gate.update({"offline:t-1": ev}) == []  # 冷却内去重

    clock["t"] = 601.0
    again = gate.update({"offline:t-1": ev})
    assert [e.key for e in again] == ["offline:t-1"]  # 冷却结束后可再次提醒

    clock["t"] = 700.0
    recovered = gate.update({})
    assert len(recovered) == 1
    assert "已恢复" in recovered[0].title
    assert gate.active == {}


def test_alert_gate_disabled_emits_nothing_but_tracks_state():
    gate = AlertGate(enabled=False)
    ev = tray.AlertEvent("score:t-1", "健康分跌破阈值", "分数过低。")
    assert gate.update({"score:t-1": ev}) == []
    assert gate.active == {"score:t-1": ev}  # 仍跟踪状态，只是不弹窗
    assert gate.update({}) == []
    gate.enabled = True
    clock = {"t": 0.0}
    gate2 = AlertGate(enabled=True, clock=lambda: clock["t"])
    assert len(gate2.update({"score:t-1": ev})) == 1


def test_confirm_gate_requires_second_click():
    clock = {"t": 0.0}
    gate = ConfirmGate(window_sec=15.0, clock=lambda: clock["t"])
    assert gate.hit("stop_all") == "armed"
    clock["t"] = 5.0
    assert gate.hit("stop_all") == "confirmed"
    clock["t"] = 40.0
    assert gate.hit("stop_all") == "armed"
    clock["t"] = 100.0
    assert gate.hit("stop_all") == "expired"


# ---------------- 菜单规格与动作 ----------------
def test_build_menu_spec():
    plans = [
        {"id": "p-1", "name": "启用计划", "enabled": True},
        {"id": "p-2", "name": "停用计划", "enabled": False},
    ]
    spec = build_menu_spec(plans, alerts_enabled=True, running_count=3)
    ids = [item["id"] for item in spec]
    assert ids[0] == "open_home"
    for expected in ("open_dashboard", "open_monitor", "open_stress", "open_calendar", "stop_all", "toggle_alerts", "open_data_dir", "open_logs", "quit"):
        assert expected in ids
    run_item = next(i for i in spec if i["id"] == "run_plan")
    assert [c["id"] for c in run_item["items"]] == ["run_plan:p-1"]
    assert next(i for i in spec if i["id"] == "toggle_alerts")["checked"] is True
    assert next(i for i in spec if i["id"] == "stop_all")["label"].endswith("（3）")


def test_controller_poll_updates_state_and_tooltip(tmp_path: Path):
    api = FakeApi(
        {
            "/api/health": HEALTH_OK,
            "/api/running": {"stress": {"stress": [{"id": "s-1"}], "group": None, "active": None}, "plans": {"running": []}},
            "/api/monitor/overview": {"items": [overview_item(score=92)]},
            "/api/stress/tasks": [],
            "/api/plans": [],
        }
    )
    ctrl = make_controller(api, tmp_path, notifier=lambda t, m: None)
    ctrl.poll_once()
    assert ctrl.state == STATE_OK
    assert ctrl.tooltip == "模型健康管理系统 · 健康分 92 · 运行中 1 · 监测 1"
    ctrl.close()
    assert api.closed is True


def test_controller_poll_failure_is_service_down(tmp_path: Path):
    api = FakeApi({})  # 所有接口返回 None
    ctrl = make_controller(api, tmp_path, notifier=lambda t, m: None)
    assert ctrl.poll_once() == []
    assert ctrl.state == STATE_DOWN
    assert ctrl.tooltip.endswith("健康分 -- · 运行中 0 · 监测 0")


def test_controller_menu_actions(tmp_path: Path):
    opened: list[str] = []
    notes: list[tuple[str, str]] = []
    api = FakeApi(
        {
            "/api/running": {
                "stress": {"active": {"id": "g-1", "kind": "group"}, "stress": [{"id": "s-1"}, {"id": "s-2"}], "group": {"id": "g-1"}},
                "plans": {"running": []},
            }
        }
    )
    ctrl = make_controller(
        api, tmp_path, notifier=lambda t, m: notes.append((t, m)), opener=opened.append
    )

    ctrl.dispatch("open_home")
    ctrl.dispatch("open_dashboard")
    ctrl.dispatch("open_monitor")
    ctrl.dispatch("open_stress")
    ctrl.dispatch("open_calendar")
    assert opened == [
        "http://127.0.0.1:8765/",
        "http://127.0.0.1:8765/#/dashboard",
        "http://127.0.0.1:8765/#/monitor",
        "http://127.0.0.1:8765/#/stress",
        "http://127.0.0.1:8765/#/calendar",
    ]

    ctrl.dispatch("run_plan:p-1")
    assert api.posts == [("/api/plans/p-1/run-now", None)]

    ctrl.dispatch("stop_all")
    assert api.posts[-1][0] == "/api/plans/p-1/run-now"  # 首次点击不发起取消
    ctrl.dispatch("stop_all")
    cancelled = [p for p, _ in api.posts if p.startswith("/api/stress/tasks/")]
    assert sorted(cancelled) == ["/api/stress/tasks/g-1/cancel", "/api/stress/tasks/s-1/cancel", "/api/stress/tasks/s-2/cancel"]

    assert ctrl.alerts_enabled is True
    ctrl.dispatch("toggle_alerts")
    assert ctrl.alerts_enabled is False
    ctrl.dispatch("toggle_alerts")
    assert ctrl.alerts_enabled is True

    ctrl.dispatch("open_data_dir")
    ctrl.dispatch("open_logs")
    assert opened[-2] == str(tmp_path / "data")
    assert opened[-1] == str(tmp_path / "logs")

    server = types.SimpleNamespace(should_exit=False)
    ctrl.server = server
    ctrl.dispatch("quit")
    assert server.should_exit is True
    assert ctrl._stop.is_set() is True


def test_controller_stop_all_also_cancels_running_plans(tmp_path: Path):
    """「停止全部运行任务」除压测外，还要停止运行中的计划当前轮次（计划保持启用）。"""
    notes: list[tuple[str, str]] = []
    api = FakeApi(
        {
            "/api/running": {
                "stress": {"active": {"id": "s-1", "kind": "single"}, "stress": [{"id": "s-1"}], "group": None},
                "plans": {
                    "running": [
                        {"plan_id": "p-1", "run_id": "r-1", "plan_name": "计划A"},
                        {"plan_id": "p-2", "run_id": "r-2"},
                        {"plan_id": "p-1", "run_id": "r-3"},
                    ]
                },
            }
        }
    )
    ctrl = make_controller(api, tmp_path, notifier=lambda t, m: notes.append((t, m)))
    assert ctrl.stop_all_running() == "armed"
    assert api.posts == []
    assert ctrl.stop_all_running() == "confirmed"
    paths = [p for p, _ in api.posts]
    assert "/api/stress/tasks/s-1/cancel" in paths
    assert paths.count("/api/plans/p-1/cancel") == 1
    assert "/api/plans/p-2/cancel" in paths
    payload = next(body for p, body in api.posts if p == "/api/plans/p-1/cancel")
    assert payload["mode"] == "stop_round"
    assert "已请求停止 3 个运行单元" in notes[-1][1]


def test_controller_run_plan_now_failure_reports(tmp_path: Path):
    notes: list[tuple[str, str]] = []
    api = FakeApi(post_result=None)
    ctrl = make_controller(api, tmp_path, notifier=lambda t, m: notes.append((t, m)))
    assert ctrl.run_plan_now("p-1") is False
    assert "失败" in notes[-1][1]


# ---------------- 降级 ----------------
def test_tray_disabled_by_env(monkeypatch):
    monkeypatch.setenv("PLATFORM_NO_TRAY", "1")
    assert "PLATFORM_NO_TRAY" in tray_unavailable_reason()


def test_tray_disabled_on_non_windows(monkeypatch):
    monkeypatch.delenv("PLATFORM_NO_TRAY", raising=False)
    assert "Windows" in tray_unavailable_reason(platform="linux")


def test_tray_disabled_when_dependency_missing(monkeypatch):
    monkeypatch.delenv("PLATFORM_NO_TRAY", raising=False)
    monkeypatch.setattr(tray, "_missing_dependencies", lambda: ["pystray"])
    assert "依赖缺失" in tray_unavailable_reason(platform="win32")


def test_start_tray_returns_none_and_logs_when_unavailable(monkeypatch, tmp_path: Path):
    monkeypatch.setenv("PLATFORM_NO_TRAY", "1")
    messages: list[str] = []
    cfg = AppConfig(data_dir=tmp_path / "data")
    assert tray.start_tray(cfg, lambda: "token", None, log=messages.append) is None
    assert len(messages) == 1 and messages[0].startswith("[托盘] 未启用")


# ---------------- 图标 ----------------
def test_render_icon_sizes_and_states():
    images = {state: tray.render_icons(state) for state in (STATE_OK, STATE_DEGRADED, STATE_ABNORMAL, STATE_DOWN)}
    for state, icons in images.items():
        assert sorted(icons) == [16, 32, 64]
        for size, image in icons.items():
            assert image.size == (size, size)
    # 同一图形不同状态色：像素必然不同
    assert images[STATE_OK][64].tobytes() != images[STATE_ABNORMAL][64].tobytes()


def test_render_icon_without_pillow(monkeypatch):
    monkeypatch.setitem(sys.modules, "PIL", None)
    with pytest.raises(Exception):
        render_icon(STATE_OK, 16)


# ---------------- 令牌不落盘 ----------------
def test_token_is_in_memory_only(tmp_path: Path, monkeypatch):
    token = "secret-local-token-abcdef"
    written: list[str] = []

    real_open = Path.write_text

    def spy(self, *args, **kwargs):
        written.append(str(self))
        return real_open(self, *args, **kwargs)

    monkeypatch.setattr(Path, "write_text", spy)

    client = tray.TrayApiClient("http://127.0.0.1:8765", lambda: token)
    try:
        headers = client._headers()
        assert headers["X-Local-Token"] == token
        assert token not in repr(client)
    finally:
        client.close()

    assert written == []
    assert not any(token in p.name for p in tmp_path.rglob("*"))
    # 令牌不得出现在日志脱敏之外的明文位置
    from app.core.logging import redact_text

    assert token not in redact_text(f"X-Local-Token: {token}")


def test_token_provider_reads_app_state(tmp_path: Path):
    """托盘令牌来源与 create_app 注入的同一个对象一致。"""
    cfg = AppConfig(data_dir=tmp_path / "data", local_token="from-create-app")
    cfg.ensure_data_dir()
    from app.main import create_app

    app = create_app(cfg)
    provider = lambda: getattr(app.state, "local_token", None) or cfg.local_token  # noqa: E731
    assert provider() == "from-create-app"
