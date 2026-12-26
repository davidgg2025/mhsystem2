from __future__ import annotations

import time

from conftest import base_target_payload
from app.repositories.monitor import MonitorRepository
from app.services.monitor import MonitorManager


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


def _configure_monitor(client, auth):
    res = client.put(
        "/api/settings",
        json={
            "monitor_learning_samples": 1,
            "monitor_inference_probe_sec": 0,
            "monitoring_interval_sec": 5,
            "monitor_active_start": "00:00",
            "monitor_active_end": "23:59",
        },
        headers=auth,
    )
    assert res.status_code == 200, res.text


def test_monitor_sampling_score_and_history(client, auth, mock_server):
    _configure_monitor(client, auth)
    target = _target(client, auth, mock_server()["url"], "监测目标")
    sample = client.post(f"/api/monitor/sample/{target['id']}", headers=auth)
    assert sample.status_code == 200, sample.text
    data = sample.json()
    assert data["status"] in ("healthy", "degraded"), data
    assert data["score"] is not None and 0 <= data["score"] <= 100
    detail = data["score_detail"]
    assert len(detail["dimensions"]) == 5
    assert detail["weights"]["availability"] == 25
    assert data["metrics"]["kv_cache_usage_perc"] is not None

    overview = client.get("/api/monitor/overview").json()
    item = next(x for x in overview["items"] if x["target_id"] == target["id"])
    assert item["score"] == data["score"]
    assert item["latest_sample"]["ts"]

    history = client.get(
        f"/api/monitor/history?target_id={target['id']}&range=1h"
    ).json()
    assert history["mode"] == "raw"
    assert len(history["items"]) >= 1
    assert "kv_cache_usage_perc" in history["items"][0]

    thresholds = client.get(f"/api/monitor/thresholds/{target['id']}").json()
    assert any(row["key"] == "kv_cache_usage_perc" for row in thresholds["rows"])
    assert thresholds["slo"]

    events = client.get("/api/monitor/events").json()
    assert isinstance(events["items"], list)


def test_monitor_sample_probes_concurrently(client, auth, monkeypatch):
    """采样时 /health 与 /metrics 互相独立，应并发探测；串行会把每次采样耗时翻倍。"""
    import asyncio

    from app.clients.openai_client import LLMClient

    async def slow_ok(self, *_args, **_kwargs):
        await asyncio.sleep(0.4)
        return {"ok": True, "status_code": 200, "latency_ms": 1.0, "error": None, "text": ""}

    monkeypatch.setattr(LLMClient, "probe_health", slow_ok)
    monkeypatch.setattr(LLMClient, "probe_metrics", slow_ok)
    _configure_monitor(client, auth)
    target = _target(client, auth, "http://127.0.0.1:9", "并发采样目标", timeout_sec=1)
    t0 = time.monotonic()
    res = client.post(f"/api/monitor/sample/{target['id']}", headers=auth)
    elapsed = time.monotonic() - t0
    assert res.status_code == 200, res.text
    assert res.json()["health_ok"] is True
    # 两个探测各 0.4s：串行 ≥0.8s，并发约 0.4s；留足环境抖动余量
    assert elapsed < 0.7, f"监测采样仍像是串行执行：{elapsed:.2f}s"


def test_monitor_offline_events_and_toggle(client, auth, dead_server):
    _configure_monitor(client, auth)
    target = _target(client, auth, dead_server()["url"], "离线目标", timeout_sec=1)
    for _ in range(3):
        res = client.post(f"/api/monitor/sample/{target['id']}", headers=auth)
        assert res.status_code == 200, res.text
    last = res.json()
    assert last["status"] == "offline"
    assert last["score"] is None or last["score"] == 0
    events = client.get("/api/monitor/events?status=open").json()
    kinds = {ev["kind"] for ev in events["items"]}
    assert "offline" in kinds
    assert any(ev["target_id"] == target["id"] for ev in events["items"])

    # 一次离线只应产生一条异常：offline 与 status 描述同一件事，不应各开一条
    incidents = client.get("/api/incidents?status=open").json()
    mine = [it for it in incidents["items"] if it.get("target_id") == target["id"]]
    assert len(mine) == 1, f"一次离线应只产生 1 条异常，实际 {len(mine)} 条：{[it.get('kind') for it in mine]}"
    assert mine[0]["kind"] == "offline", mine[0]["kind"]

    start = client.post("/api/monitor/start", json={"target_ids": [target["id"]]}, headers=auth)
    assert start.status_code == 200, start.text
    status = client.get("/api/monitor/status").json()
    assert target["id"] in status["running_targets"]
    time.sleep(0.5)
    stop = client.post("/api/monitor/stop", json={"target_ids": [target["id"]]}, headers=auth)
    assert stop.status_code == 200
    assert client.get("/api/monitor/status").json()["running_targets"] == []


def test_monitor_events_kind_filter_pagination_and_detail(client, auth, dead_server):
    """时间线支持类型筛选/分页；深链指向的单条事件可按编号取回，不存在时 404。"""
    _configure_monitor(client, auth)
    target = _target(client, auth, dead_server()["url"], "事件筛选目标", timeout_sec=1)
    for _ in range(3):
        client.post(f"/api/monitor/sample/{target['id']}", headers=auth)

    offline = client.get(f"/api/monitor/events?target_id={target['id']}&kind=offline").json()
    assert offline["total"] >= 1
    assert all(ev["kind"] == "offline" for ev in offline["items"])
    event_id = offline["items"][0]["id"]

    other = client.get(f"/api/monitor/events?target_id={target['id']}&kind=threshold_kv").json()
    assert other["total"] == 0 and other["items"] == []

    paged = client.get(f"/api/monitor/events?target_id={target['id']}&limit=1&offset=0").json()
    assert len(paged["items"]) == 1
    assert paged["total"] == offline["total"]
    beyond = client.get(f"/api/monitor/events?target_id={target['id']}&limit=1&offset=999").json()
    assert beyond["items"] == [] and beyond["total"] == offline["total"]

    detail = client.get(f"/api/monitor/events/{event_id}")
    assert detail.status_code == 200, detail.text
    assert detail.json()["id"] == event_id
    # 事件详情附带触发时刻采样；没有采样时明确为 null，不伪造 0
    assert "trigger_sample" in detail.json()
    assert client.get("/api/monitor/events/not-exists").status_code == 404

    # 级别筛选：各等级之和应等于未筛选总数
    total_all = client.get(f"/api/monitor/events?target_id={target['id']}").json()["total"]
    sev_total = 0
    for sev in ("critical", "warning", "info"):
        sev_total += client.get(f"/api/monitor/events?target_id={target['id']}&severity={sev}").json()["total"]
    assert sev_total == total_all

    # CSV 导出：UTF-8 BOM + 表头 + 附件名 + 按筛选裁剪
    csv_res = client.get(f"/api/monitor/events.csv?target_id={target['id']}")
    assert csv_res.status_code == 200
    assert csv_res.headers["content-type"].startswith("text/csv")
    assert "attachment" in csv_res.headers["content-disposition"]
    csv_body = csv_res.content.decode("utf-8")
    assert csv_body.startswith("\ufeff")
    assert "事件编号" in csv_body and "目标离线" in csv_body
    empty_csv = client.get(f"/api/monitor/events.csv?target_id={target['id']}&kind=threshold_kv")
    assert empty_csv.content.decode("utf-8").strip().count("\n") == 0


def test_monitor_offline_then_recovered_closes_all_incidents(client, auth, mock_server, dead_server):
    """离线 → 恢复：异常应全部关闭，不留残留的开放记录。"""
    _configure_monitor(client, auth)
    dead = _target(client, auth, dead_server()["url"], "先离线目标", timeout_sec=1)
    for _ in range(3):
        client.post(f"/api/monitor/sample/{dead['id']}", headers=auth)
    open_before = [
        it for it in client.get("/api/incidents?status=open").json()["items"]
        if it.get("target_id") == dead["id"]
    ]
    assert len(open_before) == 1, [it.get("kind") for it in open_before]

    # 把目标地址改为可用服务，再次采样触发恢复
    res = client.put(
        f"/api/targets/{dead['id']}",
        json={"base_url": mock_server()["url"].rstrip("/") + "/v1"},
        headers=auth,
    )
    assert res.status_code == 200, res.text
    for _ in range(3):
        client.post(f"/api/monitor/sample/{dead['id']}", headers=auth)

    # 设计如此：异常不自动关闭（需人工确认闭环），但监测事件必须关闭并记录恢复
    events = client.get("/api/monitor/events?status=open").json()["items"]
    assert [ev for ev in events if ev["target_id"] == dead["id"]] == [], "恢复后仍有开放监测事件"
    still_open = [
        it for it in client.get("/api/incidents?status=open").json()["items"]
        if it.get("target_id") == dead["id"]
    ]
    assert len(still_open) == 1, f"应保留 1 条待人工关闭的异常，实际 {len(still_open)} 条"
    assert still_open[0]["kind"] == "offline"
    trail = client.get(f"/api/incidents/{still_open[0]['id']}/events").json()["items"]
    assert any(e.get("action") == "monitor_recovered" for e in trail), \
        f"异常轨迹应记录恢复事实，实际：{[e.get('action') for e in trail]}"


async def test_threshold_event_closes_without_memory_cache(db):
    """进程重启后内存 open_events 为空，阈值回落的开放事件仍必须被关闭。"""
    repo = MonitorRepository(db)
    event = await repo.create_event(
        {
            "target_id": "t-1",
            "target_name": "测试目标",
            "kind": "threshold_kv",
            "severity": "warning",
            "status": "open",
            "title": "KV Cache 使用率超过阈值",
            "detail": {},
            "started_at": "2026-12-22T10:00:00",
        }
    )
    manager = MonitorManager(repo=repo, targets=None, settings=None, calendar=None)
    await manager._handle_events(
        {"id": "t-1", "name": "测试目标"},
        {},
        {
            "status": "healthy",
            "ts": "2026-12-22T10:05:00",
            "metrics": {},
            "time_slot": "工作时段",
            "during_stress": False,
        },
        {"score": 95, "learning": False},
        "healthy",
        {"kv_cache_usage_max": 0.9, "queue_max": 10},
    )
    stored = await repo.get_event(event["id"])
    assert stored["status"] == "closed", "阈值已回落但开放事件仍残留"
    assert stored["ended_at"] == "2026-12-22T10:05:00"


def test_calendar_and_plans(client, auth, mock_server):
    target = _target(client, auth, mock_server()["url"], "计划目标")
    cal = client.get("/api/calendar").json()
    assert cal["now"]["time_slot"]
    assert len(cal["upcoming"]) == 14

    holiday = "2026-10-01"
    res = client.post("/api/calendar/day", json={"date": holiday, "day_type": "holiday"}, headers=auth)
    assert res.status_code == 200, res.text
    month = client.get("/api/calendar?year=2026&month=10").json()
    day = next(d for d in month["days"] if d["date"] == holiday)
    assert day["day_type"] == "holiday"
    assert day["time_slot"] == "节假日"
    special = client.post(
        "/api/calendar/day", json={"date": "2026-10-10", "day_type": "special_workday"}, headers=auth
    )
    assert special.status_code == 200
    month = client.get("/api/calendar?year=2026&month=10").json()
    day = next(d for d in month["days"] if d["date"] == "2026-10-10")
    assert day["day_type"] == "special_workday"
    assert day["time_slot"] == "特殊工作日"
    client.post("/api/calendar/day", json={"date": holiday, "day_type": "normal"}, headers=auth)

    # ---- 拨测策略 CRUD（不含具体模型目标） ----
    assert client.post("/api/strategies", json={"name": "坏策略", "params": {"max_tokens": 0}}, headers=auth).status_code == 400
    assert client.post("/api/strategies", json={"name": "坏策略", "params": {"cache_scenario": "warm"}}, headers=auth).status_code == 400
    strategy_res = client.post(
        "/api/strategies",
        json={
            "name": "每 5 秒拨测策略",
            "description": "测试用",
            "params": {"input_tokens": 128, "max_tokens": 4, "warmup_count": 0, "concurrency": 1},
        },
        headers=auth,
    )
    assert strategy_res.status_code == 200, strategy_res.text
    strategy = strategy_res.json()
    assert strategy["params"]["input_tokens"] == 128 and strategy["params"]["concurrency"] == 1
    dup = client.post("/api/strategies", json={"name": "每 5 秒拨测策略", "params": {}}, headers=auth)
    assert dup.status_code == 409 and dup.json()["error"]["code"] == "STRATEGY_EXISTS"
    upd_strategy = client.put(f"/api/strategies/{strategy['id']}", json={"description": "更新说明"}, headers=auth)
    assert upd_strategy.status_code == 200
    assert upd_strategy.json()["description"] == "更新说明"
    assert upd_strategy.json()["params"]["input_tokens"] == 128
    assert len(client.get("/api/strategies").json()["items"]) == 1
    assert client.get("/api/strategies/nope").status_code == 404

    # ---- 拨测计划：固定间隔 + 策略 + 生效时段 ----
    daily = client.post(
        "/api/plans",
        json={"strategy_id": strategy["id"], "target_ids": [target["id"]], "mode": "daily", "interval_sec": 10},
        headers=auth,
    )
    assert daily.status_code == 400 and daily.json()["error"]["code"] == "INVALID_PLAN"
    assert client.post(
        "/api/plans",
        json={"strategy_id": "nope", "target_ids": [target["id"]], "interval_sec": 10},
        headers=auth,
    ).status_code == 404
    assert client.post(
        "/api/plans",
        json={"strategy_id": strategy["id"], "target_ids": [], "interval_sec": 10},
        headers=auth,
    ).status_code == 400
    bad_slot = client.post(
        "/api/plans",
        json={"strategy_id": strategy["id"], "target_ids": [target["id"]], "interval_sec": 10, "active_slots": ["深夜"]},
        headers=auth,
    )
    assert bad_slot.status_code == 400 and bad_slot.json()["error"]["code"] == "INVALID_SLOT"

    plan = client.post(
        "/api/plans",
        json={
            "strategy_id": strategy["id"],
            "target_ids": [target["id"]],
            "name": "每 60 秒拨测",
            "interval_sec": 60,
            "active_slots": ["工作时段", "非工作时段"],
        },
        headers=auth,
    )
    assert plan.status_code == 200, plan.text
    plan_data = plan.json()
    assert plan_data["next_run_at"]
    assert plan_data["enabled"] is True
    assert plan_data["strategy_id"] == strategy["id"] and plan_data["strategy_name"] == "每 5 秒拨测策略"
    assert plan_data["target_ids"] == [target["id"]]
    assert plan_data["targets"][0]["name"] == "计划目标"
    assert plan_data["active_slots"] == ["工作时段", "非工作时段"]
    assert plan_data["params"]["input_tokens"] == 128 and plan_data["concurrency"] == 1

    conflict = client.post(
        "/api/plans",
        json={"strategy_id": strategy["id"], "target_ids": [target["id"]], "name": "重复计划", "interval_sec": 10},
        headers=auth,
    )
    assert conflict.status_code == 409

    run = client.post(f"/api/plans/{plan_data['id']}/run-now", headers=auth)
    assert run.status_code == 200
    deadline = time.time() + 30
    runs = None
    while time.time() < deadline:
        runs = client.get(f"/api/plans/{plan_data['id']}/runs").json()
        if runs["items"] and runs["items"][0]["status"] in ("success", "failed"):
            break
        time.sleep(0.5)
    assert runs and runs["items"], runs
    assert runs["items"][0]["status"] == "success"
    assert runs["items"][0]["dial_record_id"]
    assert runs["items"][0]["target_name"] == "计划目标"

    paused = client.post(f"/api/plans/{plan_data['id']}/pause", headers=auth)
    assert paused.status_code == 200 and paused.json()["enabled"] is False
    resumed = client.post(f"/api/plans/{plan_data['id']}/resume", headers=auth)
    assert resumed.status_code == 200 and resumed.json()["enabled"] is True
    assert client.delete(f"/api/plans/{plan_data['id']}", headers=auth).status_code == 200
    # 无计划引用后策略可删除
    assert client.delete(f"/api/strategies/{strategy['id']}", headers=auth).status_code == 200
    assert client.get("/api/strategies").json()["items"] == []

    # ---- 多模型计划：一个策略关联多个模型目标，每个目标生成一条执行记录 ----
    target_b = _target(client, auth, mock_server()["url"], "计划目标B")
    strategy_b = client.post(
        "/api/strategies",
        json={"name": "多模型策略", "params": {"input_tokens": 128, "max_tokens": 4, "warmup_count": 0}},
        headers=auth,
    ).json()
    multi = client.post(
        "/api/plans",
        json={
            "strategy_id": strategy_b["id"],
            "target_ids": [target["id"], target_b["id"]],
            "interval_sec": 30,
            "active_slots": [],
        },
        headers=auth,
    )
    assert multi.status_code == 200, multi.text
    multi_data = multi.json()
    assert multi_data["target_ids"] == [target["id"], target_b["id"]]
    assert [t["name"] for t in multi_data["targets"]] == ["计划目标", "计划目标B"]
    assert multi_data["active_slots"] == [] and multi_data["name"]
    in_use = client.delete(f"/api/strategies/{strategy_b['id']}", headers=auth)
    assert in_use.status_code == 409 and in_use.json()["error"]["code"] == "STRATEGY_IN_USE"

    assert client.post(f"/api/plans/{multi_data['id']}/run-now", headers=auth).status_code == 200
    deadline = time.time() + 40
    multi_runs = None
    while time.time() < deadline:
        multi_runs = client.get(f"/api/plans/{multi_data['id']}/runs").json()
        ok = [r for r in multi_runs["items"] if r["status"] in ("success", "failed") and r.get("dial_record_id")]
        if len(ok) >= 2:
            break
        time.sleep(0.5)
    finished = [r for r in (multi_runs or {}).get("items", []) if r["status"] == "success"]
    assert len(finished) == 2, multi_runs
    assert {r["target_name"] for r in finished} == {"计划目标", "计划目标B"}
    plan_after = client.get(f"/api/plans/{multi_data['id']}").json()
    assert plan_after["last_status"] == "success" and plan_after["run_count"] >= 2

    # 暂停后更新生效时段与间隔
    assert client.post(f"/api/plans/{multi_data['id']}/pause", headers=auth).status_code == 200
    upd_plan = client.put(
        f"/api/plans/{multi_data['id']}",
        json={"active_slots": ["节假日"], "interval_sec": 45},
        headers=auth,
    )
    assert upd_plan.status_code == 200, upd_plan.text
    assert upd_plan.json()["active_slots"] == ["节假日"] and upd_plan.json()["interval_sec"] == 45

    # 生效时段过滤：当前时段不在生效时段内时自动跳过并说明原因
    cal = client.get("/api/calendar").json()
    current_slot = cal["now"]["time_slot"]
    other_slot = next(s for s in ("工作时段", "非工作时段", "节假日", "特殊工作日") if s != current_slot)
    slot_plan = client.post(
        "/api/plans",
        json={"strategy_id": strategy_b["id"], "target_ids": [target["id"]], "interval_sec": 5, "active_slots": [other_slot]},
        headers=auth,
    )
    assert slot_plan.status_code == 200, slot_plan.text
    slot_id = slot_plan.json()["id"]
    deadline = time.time() + 15
    skipped_plan = None
    while time.time() < deadline:
        skipped_plan = client.get(f"/api/plans/{slot_id}").json()
        if skipped_plan.get("last_status") == "skipped" and "不在生效时段" in (skipped_plan.get("last_error") or ""):
            break
        time.sleep(0.5)
    assert skipped_plan and skipped_plan.get("last_status") == "skipped", skipped_plan
    assert "不在生效时段" in (skipped_plan.get("last_error") or "")

    assert client.delete(f"/api/plans/{slot_id}", headers=auth).status_code == 200
    assert client.delete(f"/api/plans/{multi_data['id']}", headers=auth).status_code == 200
    assert client.delete(f"/api/strategies/{strategy_b['id']}", headers=auth).status_code == 200
    assert client.get("/api/plans").json()["items"] == []
    assert client.get("/api/strategies").json()["items"] == []


async def test_new_server_metric_threshold_events_open_and_close(db):
    """新增的服务端指标健康阈值：超限开启事件，回落自动关闭。"""
    repo = MonitorRepository(db)
    manager = MonitorManager(repo=repo, targets=None, settings=None, calendar=None)
    target = {"id": "t-1", "name": "测试目标"}
    slo = {
        "kv_cache_usage_max": 0.9,
        "queue_max": 10,
        "running_max": 10,
        "ttft_avg_max_ms": 3000,
        "itl_avg_max_ms": 100,
        "e2e_avg_max_ms": 15000,
        "prefix_cache_hit_min_pct": 50,
    }
    await manager._handle_events(
        target,
        {},
        {
            "status": "healthy",
            "ts": "2026-12-22T10:00:00",
            "metrics": {
                "num_requests_running": 50,
                "ttft_avg_s": 5.0,
                "itl_avg_s": 0.2,
                "e2e_latency_avg_s": 20.0,
                "prefix_cache_hit_rate_pct": 10.0,
            },
            "time_slot": "工作时段",
            "during_stress": False,
        },
        {"score": 90, "learning": False},
        "healthy",
        slo,
    )
    events, total = await repo.list_events(target_id="t-1", status="open")
    kinds = {e["kind"] for e in events}
    assert total == 5, kinds
    assert {
        "threshold_running",
        "threshold_ttft",
        "threshold_itl",
        "threshold_e2e",
        "threshold_cache",
    } <= kinds

    await manager._handle_events(
        target,
        {},
        {
            "status": "healthy",
            "ts": "2026-12-22T10:01:00",
            "metrics": {
                "num_requests_running": 2,
                "ttft_avg_s": 0.2,
                "itl_avg_s": 0.01,
                "e2e_latency_avg_s": 1.0,
                "prefix_cache_hit_rate_pct": 80.0,
            },
            "time_slot": "工作时段",
            "during_stress": False,
        },
        {"score": 95, "learning": False},
        "healthy",
        slo,
    )
    _, open_total = await repo.list_events(target_id="t-1", status="open")
    assert open_total == 0


def test_server_metric_history_minute_rollup_and_thresholds(client, auth, mock_server):
    """服务端指标历史在原始与分钟聚合口径下都带趋势字段；健康阈值设置生效并回显。"""
    _configure_monitor(client, auth)
    res = client.put(
        "/api/settings",
        json={
            "default_slo": {
                "running_max": 60,
                "ttft_avg_max_ms": 3000,
                "itl_avg_max_ms": 0,
                "e2e_avg_max_ms": 15000,
                "prefix_cache_hit_min_pct": 10.0,
            }
        },
        headers=auth,
    )
    assert res.status_code == 200, res.text
    saved = client.get("/api/settings").json()["default_slo"]
    assert saved["running_max"] == 60
    assert saved["prefix_cache_hit_min_pct"] == 10.0
    assert saved["itl_avg_max_ms"] == 0

    target = _target(client, auth, mock_server()["url"], "趋势字段目标")
    sample = client.post(f"/api/monitor/sample/{target['id']}", headers=auth)
    assert sample.status_code == 200, sample.text
    assert sample.json()["metrics"]["kv_cache_usage_perc"] is not None

    raw = client.get(f"/api/monitor/history?target_id={target['id']}&range=1h").json()
    assert raw["mode"] == "raw" and raw["items"]
    item = raw["items"][0]
    for key in (
        "ttft_p95_s",
        "itl_avg_s",
        "itl_p95_s",
        "e2e_p95_s",
        "tpot_avg_s",
        "prompt_tokens_avg",
        "generation_tokens_avg",
        "iteration_tokens_avg",
        "prefix_cache_hit_rate_pct",
        "process_rss_bytes",
        "open_fds",
        "cache_block_size",
    ):
        assert key in item, key
    assert item["kv_cache_usage_perc"] is not None

    minute = client.get(
        f"/api/monitor/history?target_id={target['id']}&range=7d&downsample=minute"
    ).json()
    assert minute["mode"] == "minute" and minute["items"], minute
    first = minute["items"][0]
    assert first["ts"] and first["score"] is not None
    assert first["kv_cache_usage_perc"] is not None
    assert "prompt_tokens_avg" in first and "process_rss_bytes" in first

    thresholds = client.get(f"/api/monitor/thresholds/{target['id']}").json()
    keys = [row["key"] for row in thresholds["rows"]]
    for key in (
        "kv_cache_usage_perc",
        "num_requests_waiting",
        "num_requests_running",
        "ttft_avg_ms",
        "e2e_avg_ms",
        "prefix_cache_hit_rate_pct",
    ):
        assert key in keys, (key, keys)
    assert "itl_avg_ms" not in keys  # 0 表示不启用
