from __future__ import annotations

import sqlite3
import time
from datetime import datetime, timedelta

from conftest import base_target_payload
from app.mock_vllm import MockConfig


def _target(client, auth, url: str, name: str, **overrides) -> dict:
    payload = base_target_payload()
    payload.update(
        {
            "name": name,
            "base_url": url.rstrip("/") + "/v1",
            "model": "mock-vllm-model",
            "max_model_len": 4096,
            "timeout_sec": 5,
            "metrics_enabled": True,
            "gpu_count": 1,
        }
    )
    payload.update(overrides)
    res = client.post("/api/targets", json=payload, headers=auth)
    assert res.status_code == 200, res.text
    return res.json()


def _strategy(client, auth, name: str) -> dict:
    res = client.post(
        "/api/strategies",
        json={
            "name": name,
            "params": {"input_tokens": 128, "max_tokens": 4, "warmup_count": 0, "concurrency": 1},
        },
        headers=auth,
    )
    assert res.status_code == 200, res.text
    return res.json()


def _plan(client, auth, **payload) -> dict:
    res = client.post("/api/plans", json=payload, headers=auth)
    assert res.status_code == 200, res.text
    return res.json()


def _set_next_run_at(client, plan_id: str, moment: datetime) -> None:
    conn = sqlite3.connect(str(client.app.state.cfg.db_path))
    try:
        conn.execute(
            "UPDATE dial_plans SET next_run_at=? WHERE id=?",
            (moment.isoformat(timespec="seconds"), plan_id),
        )
        conn.commit()
    finally:
        conn.close()


def _wait_runs(client, auth, plan_id: str, predicate, timeout: float = 30.0) -> dict:
    deadline = time.time() + timeout
    runs = {"items": [], "total": 0}
    while time.time() < deadline:
        runs = client.get(f"/api/plans/{plan_id}/runs").json()
        if predicate(runs["items"]):
            return runs
        time.sleep(0.3)
    return runs


# ---------------- 模式：daily / weekly / once ----------------
def test_plan_modes_daily_weekly_once(client, auth, mock_server):
    target = _target(client, auth, mock_server()["url"], "模式目标")
    target_b = _target(client, auth, mock_server()["url"], "模式目标B")
    target_c = _target(client, auth, mock_server()["url"], "模式目标C")
    strategy = _strategy(client, auth, "模式策略")
    base = {"strategy_id": strategy["id"], "target_ids": [target["id"]]}

    # 非法模式 / 参数
    bad_mode = client.post("/api/plans", json={**base, "mode": "hourly", "interval_sec": 10}, headers=auth)
    assert bad_mode.status_code == 400 and bad_mode.json()["error"]["code"] == "INVALID_PLAN"
    bad_daily = client.post("/api/plans", json={**base, "mode": "daily", "daily_times": []}, headers=auth)
    assert bad_daily.status_code == 400 and bad_daily.json()["error"]["code"] == "INVALID_PLAN"
    bad_weekly = client.post(
        "/api/plans", json={**base, "mode": "weekly", "weekly_days": [8], "daily_times": ["09:00"]}, headers=auth
    )
    assert bad_weekly.status_code == 400 and bad_weekly.json()["error"]["code"] == "INVALID_PLAN"
    bad_once = client.post("/api/plans", json={**base, "mode": "once"}, headers=auth)
    assert bad_once.status_code == 400 and bad_once.json()["error"]["code"] == "INVALID_PLAN"

    daily = _plan(client, auth, **base, mode="daily", daily_times=["09:00", "21:30"])
    assert daily["mode"] == "daily"
    assert daily["daily_times"] == ["09:00", "21:30"]
    assert daily["next_run_at"]
    assert daily["interval_sec"] is None

    weekly = _plan(
        client,
        auth,
        strategy_id=strategy["id"],
        target_ids=[target_b["id"]],
        mode="weekly",
        weekly_days=[1, 3],
        daily_times=["08:00"],
    )
    assert weekly["mode"] == "weekly" and weekly["weekly_days"] == [1, 3]
    assert datetime.fromisoformat(weekly["next_run_at"]).isoweekday() in (1, 3)

    future = datetime.now().replace(microsecond=0) + timedelta(days=1)
    once = _plan(
        client,
        auth,
        strategy_id=strategy["id"],
        target_ids=[target_c["id"]],
        mode="once",
        one_shot_at=future.isoformat(timespec="seconds"),
    )
    assert once["mode"] == "once"
    assert once["next_run_at"] == future.isoformat(timespec="seconds")

    # 纯函数校验：下一次触发时间
    sched = client.app.state.schedule
    after = datetime(2026, 3, 2, 10, 0, 0)  # 周一
    assert sched._compute_next({"mode": "daily", "daily_times": ["09:00", "21:30"]}, after) == datetime(
        2026, 3, 2, 21, 30
    )
    assert sched._compute_next({"mode": "daily", "daily_times": ["09:00"]}, after) == datetime(2026, 3, 3, 9, 0)
    assert sched._compute_next(
        {"mode": "weekly", "weekly_days": [3], "daily_times": ["08:00"]}, after
    ) == datetime(2026, 3, 4, 8, 0)
    assert sched._compute_next(
        {"mode": "once", "one_shot_at": "2026-03-05T10:00:00"}, after
    ) == datetime(2026, 3, 5, 10, 0)
    # 一次性计划过期后不再触发
    assert sched._compute_next({"mode": "once", "one_shot_at": "2026-03-01T10:00:00"}, after) is None


# ---------------- 旧 interval 数据兼容 ----------------
def test_legacy_interval_plan_compatible(client, auth, mock_server):
    target = _target(client, auth, mock_server()["url"], "旧间隔目标")
    strategy = _strategy(client, auth, "旧间隔策略")
    plan = _plan(
        client,
        auth,
        strategy_id=strategy["id"],
        target_ids=[target["id"]],
        name="旧间隔计划",
        interval_sec=60,
    )
    assert plan["mode"] == "interval" and plan["interval_sec"] == 60
    # 新增字段默认值
    assert plan["weekly_days"] == []
    assert plan["maintenance_window"] == {}
    assert plan["retry_max"] == 0
    assert plan["retry_interval_sec"] == 60
    assert plan["priority"] == 0
    assert plan["cancel_reason"] == ""
    assert plan["last_cancelled_at"] is None

    sched = client.app.state.schedule
    after = datetime(2026, 3, 2, 10, 0, 0)
    assert sched._compute_next({"mode": "interval", "interval_sec": 60}, after) == datetime(2026, 3, 2, 10, 1)

    # 旧行（缺省新列）解码后仍可用
    listed = client.get(f"/api/plans/{plan['id']}").json()
    assert listed["enabled"] is True and listed["next_run_at"]


# ---------------- 维护窗口 ----------------
def test_maintenance_window_skips_round(client, auth, mock_server):
    target = _target(client, auth, mock_server()["url"], "维护窗口目标")
    strategy = _strategy(client, auth, "维护窗口策略")
    now = datetime.now()
    window = {
        "start": (now - timedelta(minutes=10)).strftime("%H:%M"),
        "end": (now + timedelta(minutes=10)).strftime("%H:%M"),
        "reason": "机房割接",
    }
    plan = _plan(
        client,
        auth,
        strategy_id=strategy["id"],
        target_ids=[target["id"]],
        interval_sec=60,
        maintenance_window=window,
    )
    assert plan["maintenance_window"] == window

    assert client.post(f"/api/plans/{plan['id']}/run-now", headers=auth).status_code == 200
    runs = _wait_runs(client, auth, plan["id"], lambda items: bool(items))
    assert runs["items"], runs
    first = runs["items"][0]
    assert first["status"] == "skipped"
    assert "维护窗口" in first["reason"] and "机房割接" in first["reason"]
    assert not first.get("dial_record_id")
    after = client.get(f"/api/plans/{plan['id']}").json()
    assert after["last_status"] == "skipped" and after["skipped_count"] >= 1


# ---------------- 失败重试（有上限） ----------------
def test_retry_is_bounded_and_records_attempt(client, auth, dead_server):
    target = _target(client, auth, dead_server()["url"], "不可达目标", timeout_sec=1)
    strategy = _strategy(client, auth, "重试策略")
    plan = _plan(
        client,
        auth,
        strategy_id=strategy["id"],
        target_ids=[target["id"]],
        interval_sec=60,
        retry_max=2,
        retry_interval_sec=0,
    )
    assert plan["retry_max"] == 2 and plan["retry_interval_sec"] == 0

    assert client.post(f"/api/plans/{plan['id']}/run-now", headers=auth).status_code == 200
    runs = _wait_runs(
        client,
        auth,
        plan["id"],
        lambda items: len([r for r in items if r["status"] in ("success", "failed")]) >= 3,
        timeout=60,
    )
    finished = sorted(
        [r for r in runs["items"] if r["status"] in ("success", "failed")], key=lambda r: r["attempt"]
    )
    assert len(finished) == 3, runs
    assert [r["attempt"] for r in finished] == [1, 2, 3]
    assert all(r["status"] == "failed" for r in finished)
    # 不会无限重试
    time.sleep(1.0)
    again = client.get(f"/api/plans/{plan['id']}/runs").json()
    assert len([r for r in again["items"] if r["status"] in ("success", "failed")]) == 3


# ---------------- 优先级 ----------------
def test_due_plans_processed_by_priority_desc(client, auth, mock_server):
    url = mock_server()["url"]
    low_target = _target(client, auth, url, "低优先级目标")
    high_target = _target(client, auth, url, "高优先级目标")
    strategy = _strategy(client, auth, "优先级策略")
    low = _plan(
        client, auth, strategy_id=strategy["id"], target_ids=[low_target["id"]], interval_sec=600, priority=1
    )
    high = _plan(
        client, auth, strategy_id=strategy["id"], target_ids=[high_target["id"]], interval_sec=600, priority=9
    )
    assert low["priority"] == 1 and high["priority"] == 9

    past = datetime.now().replace(microsecond=0) - timedelta(seconds=5)
    _set_next_run_at(client, low["id"], past)
    _set_next_run_at(client, high["id"], past)

    high_runs = _wait_runs(client, auth, high["id"], lambda items: bool(items), timeout=30)
    low_runs = _wait_runs(client, auth, low["id"], lambda items: bool(items), timeout=30)
    assert high_runs["items"] and low_runs["items"]
    high_started = min(r["started_at"] or r["created_at"] for r in high_runs["items"])
    low_started = min(r["started_at"] or r["created_at"] for r in low_runs["items"])
    assert high_started <= low_started


# ---------------- 取消 ----------------
def test_cancel_stop_round_pause_disable(client, auth, mock_server):
    slow = mock_server(MockConfig(prefill_ms=4000, decode_ms_per_token=1))
    target = _target(client, auth, slow["url"], "取消目标")
    other_target = _target(client, auth, mock_server()["url"], "无关目标")
    strategy = _strategy(client, auth, "取消策略")
    plan = _plan(
        client, auth, strategy_id=strategy["id"], target_ids=[target["id"]], interval_sec=600, name="被取消计划"
    )
    other = _plan(
        client,
        auth,
        strategy_id=strategy["id"],
        target_ids=[other_target["id"]],
        interval_sec=600,
        name="无关计划",
    )

    assert client.post(f"/api/plans/{plan['id']}/run-now", headers=auth).status_code == 200
    deadline = time.time() + 10
    while time.time() < deadline:
        state = client.get(f"/api/plans/{plan['id']}").json()
        if state.get("running"):
            break
        time.sleep(0.2)

    started = time.time()
    res = client.post(
        f"/api/plans/{plan['id']}/cancel",
        json={"mode": "stop_round", "reason": "人工中止", "operator": "tester"},
        headers=auth,
    )
    elapsed = time.time() - started
    assert res.status_code == 200, res.text
    assert elapsed < 2.0, elapsed
    body = res.json()
    assert body["cancel"]["mode"] == "stop_round"
    assert body["cancel_reason"] == "人工中止" and body["last_cancelled_at"]
    assert body["enabled"] is True  # 仅停止本轮

    runs = client.get(f"/api/plans/{plan['id']}/runs").json()["items"]
    cancelled = [r for r in runs if r["status"] == "cancelled"]
    assert cancelled, runs
    assert cancelled[0]["cancelled_by"] == "user"
    assert cancelled[0]["cancel_reason"] == "人工中止"
    assert cancelled[0]["operator"] == "tester"

    # 其他计划不受影响
    other_state = client.get(f"/api/plans/{other['id']}").json()
    assert other_state["enabled"] is True and other_state["cancel_reason"] == ""

    # pause 模式
    paused = client.post(
        f"/api/plans/{plan['id']}/cancel", json={"mode": "pause", "reason": "暂停一下"}, headers=auth
    )
    assert paused.status_code == 200, paused.text
    assert paused.json()["enabled"] is False and paused.json()["last_status"] == "paused"

    # disable 模式
    disabled = client.post(
        f"/api/plans/{other['id']}/cancel", json={"mode": "disable", "reason": "下线"}, headers=auth
    )
    assert disabled.status_code == 200, disabled.text
    data = disabled.json()
    assert data["enabled"] is False and data["last_status"] == "disabled"
    assert data["cancel_reason"] == "下线" and data["next_run_at"] is None

    bad = client.post(f"/api/plans/{plan['id']}/cancel", json={"mode": "explode"}, headers=auth)
    assert bad.status_code == 400 and bad.json()["error"]["code"] == "INVALID_CANCEL_MODE"
    assert client.post("/api/plans/nope/cancel", json={"mode": "pause"}, headers=auth).status_code == 404
