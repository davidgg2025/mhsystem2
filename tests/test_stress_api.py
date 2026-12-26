from __future__ import annotations

import time

from app.mock_vllm import MockConfig
from conftest import base_target_payload


def _create_target(client, auth, url: str, **overrides) -> dict:
    payload = base_target_payload()
    payload.update(
        {
            "name": f"测试目标-{time.time_ns() % 1000000}",
            "base_url": url.rstrip("/") + "/v1",
            "model": "mock-vllm-model",
            "max_model_len": 8192,
            "timeout_sec": 30,
            "metrics_enabled": True,
            "gpu_count": 1,
            "gpu_count_confirmed": True,
        }
    )
    payload.update(overrides)
    res = client.post("/api/targets", json=payload, headers=auth)
    assert res.status_code == 200, res.text
    target = res.json()
    probe = client.post(f"/api/targets/{target['id']}/probe", headers=auth)
    assert probe.status_code == 200, probe.text
    return target


def _wait(client, task_id: str, statuses=("success", "partial", "failed", "cancelled", "circuit_open"), timeout=45):
    deadline = time.time() + timeout
    last = None
    while time.time() < deadline:
        last = client.get(f"/api/stress/tasks/{task_id}").json()
        if last.get("status") in statuses and last.get("finished_at"):
            return last
        time.sleep(0.4)
    raise AssertionError(f"任务未在 {timeout}s 内结束：{last}")


def test_single_stress_flow_and_report(client, auth, mock_server):
    target = _create_target(client, auth, mock_server()["url"])
    start = client.post(
        "/api/stress/tasks",
        json={
            "target_id": target["id"],
            "name": "单任务冒烟",
            "concurrency": 2,
            "duration_sec": 3,
            "input_tokens": 256,
            "max_tokens": 8,
            "stream": True,
            "cache_scenario": "target",
            "hit_rate": 50,
            "warmup_count": 0,
            "circuit_breaker": {"enabled": False},
        },
        headers=auth,
    )
    assert start.status_code == 200, start.text
    task = start.json()
    assert task["status"] == "running"
    done = _wait(client, task["id"])
    summary = done.get("summary") or {}
    assert done["status"] in ("success", "partial"), done
    assert summary["total_count"] >= 1
    assert summary["success_count"] >= 1
    assert summary["ttft_p95_ms"] is not None
    assert summary["per_gpu_gen_tps"] is not None
    assert isinstance(done.get("diagnostics"), list) and done["diagnostics"]
    assert isinstance(done.get("timeseries"), list) and done["timeseries"]
    assert done.get("server_metrics", {}).get("after", {}).get("available") is True

    info = client.get(f"/api/stress/tasks/{task['id']}/report/info")
    assert info.status_code == 200, info.text
    body = info.json()
    assert body["html_path"].endswith(".html")
    html = client.get(f"/api/stress/tasks/{task['id']}/report?format=html")
    assert html.status_code == 200
    assert "诊断结论" in html.text
    csv = client.get(f"/api/stress/tasks/{task['id']}/report?format=csv")
    assert csv.status_code == 200
    assert csv.content.startswith("\ufeff".encode("utf-8"))

    # 运行 3 秒的样本量足以达到默认最小样本量
    assert done["sample_sufficient"] is True
    listing = client.get("/api/stress/tasks?limit=10").json()
    assert listing["total"] >= 1

    # 名称检索是服务端模糊查询：命中目标名，且 total 是筛选后的总数
    keyword_hit = client.get("/api/stress/tasks?keyword=测试目标").json()
    assert 0 < keyword_hit["total"] <= listing["total"]
    miss = client.get("/api/stress/tasks?keyword=绝不可能匹配的串").json()
    assert miss["total"] == 0 and miss["items"] == []


async def test_stress_task_keyword_search_covers_name_target_model(db):
    """关键字同时匹配 名称 / 目标名 / 模型名，并转义 LIKE 通配符。"""
    from app.core.timeutil import now_iso
    from app.repositories.stress import StressRepository

    repo = StressRepository(db)
    rows = [
        ("k1", "夜间基线", "本机模型-01", "qwen2-vl-2b-awq"),
        ("k2", "并发扫描", "本机模型-02", "llama-3-8b"),
        ("k3", "warmup", "本机模型-01", "qwen2-vl-2b-awq"),
    ]
    for task_id, name, target_name, model_name in rows:
        await repo.create(
            {
                "id": task_id,
                "kind": "single",
                "name": name,
                "target_name": target_name,
                "model_name": model_name,
                "status": "success",
                "created_at": now_iso(),
            }
        )

    by_name, total = await repo.list(keyword="扫描")
    assert total == 1 and [r["id"] for r in by_name] == ["k2"]

    by_target, total = await repo.list(keyword="本机模型-01")
    assert total == 2 and {r["id"] for r in by_target} == {"k1", "k3"}

    # 分页只影响返回条数，total 必须是筛选后的全量命中数（证明检索覆盖全部历史而非当前页）
    paged, total = await repo.list(keyword="本机模型-01", limit=1)
    assert total == 2 and len(paged) == 1

    by_model, total = await repo.list(keyword="qwen2-vl")
    assert total == 2

    # 通配符按字面量处理，不能变成「匹配所有」
    wildcard, total = await repo.list(keyword="%")
    assert total == 0 and wildcard == []

    none, total = await repo.list(keyword="不存在")
    assert total == 0 and none == []


def test_context_limit_rejected(client, auth, mock_server):
    target = _create_target(client, auth, mock_server()["url"], max_model_len=1024)
    res = client.post(
        "/api/stress/tasks",
        json={
            "target_id": target["id"],
            "concurrency": 1,
            "duration_sec": 1,
            "input_tokens": 1000,
            "max_tokens": 128,
        },
        headers=auth,
    )
    assert res.status_code == 400, res.text
    assert res.json()["error"]["code"] == "CONTEXT_LENGTH_EXCEEDED"


def test_circuit_breaker_and_cancel(client, auth, mock_server):
    mock = mock_server()
    cfg = mock_server(MockConfig(prefill_ms=2, decode_ms_per_token=0.2, error_rate=1.0))
    target = _create_target(client, auth, cfg["url"])
    res = client.post(
        "/api/stress/tasks",
        json={
            "target_id": target["id"],
            "concurrency": 4,
            "duration_sec": 20,
            "input_tokens": 128,
            "max_tokens": 4,
            "warmup_count": 0,
            "circuit_breaker": {
                "enabled": True,
                "window_sec": 3,
                "success_rate_threshold": 90,
                "error_ratio_threshold": 20,
                "consecutive_connection_failures": 5,
                "min_samples": 5,
            },
        },
        headers=auth,
    )
    assert res.status_code == 200, res.text
    task_id = res.json()["id"]
    done = _wait(client, task_id, statuses=("circuit_open", "failed", "cancelled"), timeout=30)
    assert done["status"] == "circuit_open"
    assert done["circuit_breaker"]["triggered"] is True
    assert "熔断" in done["circuit_breaker"]["reason"]

    # 正常运行中的任务可取消
    target2 = _create_target(client, auth, mock["url"])
    start = client.post(
        "/api/stress/tasks",
        json={
            "target_id": target2["id"],
            "concurrency": 1,
            "duration_sec": 30,
            "input_tokens": 256,
            "max_tokens": 32,
            "warmup_count": 0,
            "circuit_breaker": {"enabled": False},
        },
        headers=auth,
    )
    task2 = start.json()["id"]
    time.sleep(1.0)
    cancel = client.post(f"/api/stress/tasks/{task2}/cancel", headers=auth)
    assert cancel.status_code == 200
    done2 = _wait(client, task2, statuses=("cancelled", "partial", "success"), timeout=15)
    assert done2["status"] == "cancelled"
    assert (done2.get("summary") or {}).get("total_count", 0) >= 1


def test_group_matrix_recommendation(client, auth, mock_server):
    client.put(
        "/api/settings",
        json={"stress_min_group_requests": 1, "stress_min_group_sec": 1, "stress_min_sample": 1},
        headers=auth,
    )
    target = _create_target(client, auth, mock_server()["url"])
    preview = client.post(
        "/api/stress/groups/preview",
        json={
            "target_id": target["id"],
            "matrix": {
                "concurrency": [1, 2],
                "input_tokens": [128],
                "max_tokens": [4],
                "hit_rates": [0],
                "duration_sec": 2,
            },
            "cooldown_sec": 0,
        },
        headers=auth,
    )
    assert preview.status_code == 200, preview.text
    assert preview.json()["count"] == 2
    res = client.post(
        "/api/stress/groups",
        json={
            "target_id": target["id"],
            "name": "矩阵冒烟",
            "matrix": {
                "concurrency": [1, 2],
                "input_tokens": [128],
                "max_tokens": [4],
                "hit_rates": [0],
                "duration_sec": 2,
            },
            "cooldown_sec": 0,
            "fail_strategy": "continue",
            "warmup_count": 0,
        },
        headers=auth,
    )
    assert res.status_code == 200, res.text
    group_id = res.json()["id"]
    done = _wait(client, group_id, statuses=("success", "partial", "failed", "cancelled"), timeout=60)
    summary = done.get("summary") or {}
    assert len(summary.get("rows") or []) == 2
    assert "recommendation" in summary
    recommendation = summary["recommendation"]
    for key in ("best_concurrency", "max_safe_concurrency", "per_gpu", "reasons", "suggestions"):
        assert key in recommendation
    assert recommendation["per_gpu"]["gpu_count"] == 1
    assert done["status"] in ("success", "partial")

    compare = client.get(f"/api/stress/compare?ids={group_id},{group_id}")
    assert compare.status_code == 200
    compare_body = compare.json()
    assert len(compare_body["metrics"]) > 0
    verdict = compare_body["verdict"]
    assert verdict["headline"] and isinstance(verdict["notes"], list) and verdict["notes"]

    compare_csv = client.get(f"/api/stress/compare.csv?ids={group_id},{group_id}")
    assert compare_csv.status_code == 200
    assert compare_csv.headers["content-type"].startswith("text/csv")
    assert "attachment" in compare_csv.headers["content-disposition"]
    compare_text = compare_csv.content.decode("utf-8")
    assert compare_text.startswith("\ufeff")
    header = compare_text.splitlines()[0]
    assert "指标" in header and "#1 " in header and "#2 " in header
    assert "成功率(%)" in compare_text and "服务端生成吞吐" in compare_text
    assert "结论 · " in compare_text and "归因 · " in compare_text
    assert "判定阈值 · 相对差异 ≥ 5.0%、成功率 ≥ 0.5 个百分点、命中率 ≥ 1.0 个百分点" in compare_text
    assert "诊断要点 1" in compare_text
    assert compare_body["verdict"]["thresholds"] == {"diff_pct": 5.0, "success_pp": 0.5, "hit_pp": 1.0}
    assert client.get("/api/stress/compare.csv?ids=onlyone").status_code == 400

    # 同配置对比：该用例只有这一个任务组，找不到可比任务时返回 peer=null + 原因；不存在任务 404
    similar = client.get(f"/api/stress/tasks/{group_id}/similar")
    assert similar.status_code == 200, similar.text
    similar_body = similar.json()
    assert similar_body["task_id"] == group_id and similar_body["peer"] is None
    assert similar_body["reason"]
    assert client.get("/api/stress/tasks/no-such-task/similar").status_code == 404

    csv = client.get(f"/api/stress/tasks/{group_id}/report?format=csv")
    assert csv.status_code == 200
    assert "任务组子任务对比" in csv.content.decode("utf-8-sig")


def test_group_requests_limit_and_rerun(client, auth, mock_server):
    client.put(
        "/api/settings",
        json={"stress_min_group_requests": 1, "stress_min_group_sec": 1, "stress_min_sample": 1},
        headers=auth,
    )
    target = _create_target(client, auth, mock_server()["url"])
    body = {
        "target_id": target["id"],
        "name": "按请求数矩阵",
        "matrix": {
            "concurrency": [1],
            "input_tokens": [64],
            "max_tokens": [4],
            "hit_rates": [0],
            "duration_sec": 30,
            "repeats": 2,
            "limit_mode": "requests",
            "total_requests": 2,
        },
        "limit_mode": "requests",
        "total_requests": 2,
        "cooldown_sec": 0,
        "fail_strategy": "continue",
        "stream": False,
        "warmup_count": 0,
        "circuit_breaker": {"enabled": False},
    }
    preview = client.post("/api/stress/groups/preview", json=body, headers=auth)
    assert preview.status_code == 200, preview.text
    pv = preview.json()
    assert pv["count"] == 2 and pv["limit_mode"] == "requests"
    assert pv["estimate"]["requests"] == 4
    assert pv["base_config"]["total_requests"] == 2

    bad = client.post(
        "/api/stress/groups/preview",
        json={**body, "matrix": {**body["matrix"], "total_requests": 0}, "total_requests": 0},
        headers=auth,
    )
    assert bad.status_code == 400

    res = client.post("/api/stress/groups", json=body, headers=auth)
    assert res.status_code == 200, res.text
    group_id = res.json()["id"]
    done = _wait(client, group_id, statuses=("success", "partial", "failed", "cancelled"), timeout=60)
    assert done["status"] == "success"
    children = done.get("children") or []
    assert len(children) == 2
    for child in children:
        assert (child.get("summary") or {}).get("total_count") == 2

    time.sleep(0.5)
    rerun = client.post(f"/api/stress/tasks/{group_id}/rerun", headers=auth)
    assert rerun.status_code == 200, rerun.text
    rerun_id = rerun.json()["id"]
    done2 = _wait(client, rerun_id, statuses=("success", "partial", "failed", "cancelled"), timeout=60)
    assert done2["status"] == "success"
    assert len(done2.get("children") or []) == 2


def test_rerun_and_delete(client, auth, mock_server):
    target = _create_target(client, auth, mock_server()["url"])
    res = client.post(
        "/api/stress/tasks",
        json={
            "target_id": target["id"],
            "concurrency": 1,
            "total_requests": 3,
            "duration_sec": 30,
            "input_tokens": 128,
            "max_tokens": 4,
            "warmup_count": 0,
            "circuit_breaker": {"enabled": False},
        },
        headers=auth,
    )
    task = res.json()
    _wait(client, task["id"])
    deadline = time.time() + 5
    rerun = None
    while time.time() < deadline:
        rerun = client.post(f"/api/stress/tasks/{task['id']}/rerun", headers=auth)
        if rerun.status_code == 200:
            break
        time.sleep(0.2)
    assert rerun is not None and rerun.status_code == 200, rerun.text if rerun else "no response"
    _wait(client, rerun.json()["id"])
    delete = client.delete(f"/api/stress/tasks/{task['id']}", headers=auth)
    assert delete.status_code == 200
    assert client.get(f"/api/stress/tasks/{task['id']}").status_code == 404


def test_csv_exports_for_dials_and_stress_tasks(client, auth, mock_server):
    """拨测记录与压测任务都支持按筛选导出 CSV：BOM、表头、附件名、筛选生效。"""
    target = _create_target(client, auth, mock_server()["url"])
    dial = client.post(
        "/api/dials",
        json={"target_id": target["id"], "stream": False, "input_tokens": 64, "max_tokens": 8, "warmup_count": 0},
        headers=auth,
    )
    assert dial.status_code == 200, dial.text

    dials_csv = client.get("/api/dials.csv", params={"target_id": target["id"]})
    assert dials_csv.status_code == 200
    assert dials_csv.headers["content-type"].startswith("text/csv")
    assert "attachment" in dials_csv.headers["content-disposition"]
    dials_text = dials_csv.content.decode("utf-8")
    assert dials_text.startswith("\ufeff")
    assert "记录编号" in dials_text and target["name"] in dials_text
    dials_empty = client.get("/api/dials.csv", params={"target_id": target["id"], "status": "failed"})
    assert dials_empty.content.decode("utf-8").strip().count("\n") == 0

    start = client.post(
        "/api/stress/tasks",
        json={
            "target_id": target["id"],
            "name": "导出冒烟",
            "concurrency": 1,
            "duration_sec": 2,
            "input_tokens": 64,
            "max_tokens": 8,
            "stream": False,
            "warmup_count": 0,
            "circuit_breaker": {"enabled": False},
        },
        headers=auth,
    )
    assert start.status_code == 200, start.text
    _wait(client, start.json()["id"])

    tasks_csv = client.get("/api/stress/tasks.csv", params={"keyword": target["name"]})
    assert tasks_csv.status_code == 200
    assert tasks_csv.headers["content-type"].startswith("text/csv")
    tasks_text = tasks_csv.content.decode("utf-8")
    assert tasks_text.startswith("\ufeff")
    assert "任务编号" in tasks_text and target["name"] in tasks_text and "导出冒烟" in tasks_text
    tasks_empty = client.get("/api/stress/tasks.csv", params={"keyword": "绝不可能匹配的串"})
    assert tasks_empty.content.decode("utf-8").strip().count("\n") == 0


def _cmp_task(task_id: str, *, summary: dict | None = None, config: dict | None = None) -> dict:
    return {
        "id": task_id,
        "name": task_id,
        "target_name": "目标-01",
        "kind": "single",
        "status": "success",
        "summary": summary or {},
        "config": config or {},
    }


def test_compare_verdict_attributes_config_diffs():
    """配置不同导致的指标差异要标为「与配置差异相关」，并给出对应配置项。"""
    from app.services.report import build_comparison

    tasks = [
        _cmp_task(
            "a",
            summary={"success_rate": 100.0, "qps": 10.0, "per_gpu_gen_tps": 300.0, "ttft_p95_ms": 100.0, "tpot_p95_ms": 10.0},
            config={"concurrency": 2, "input_tokens": 256, "stream": True},
        ),
        _cmp_task(
            "b",
            summary={"success_rate": 100.0, "qps": 10.5, "per_gpu_gen_tps": 305.0, "ttft_p95_ms": 180.0, "tpot_p95_ms": 10.2},
            config={"concurrency": 2, "input_tokens": 1024, "stream": True},
        ),
    ]
    verdict = build_comparison(tasks)["verdict"]
    assert verdict["comparable"] is True
    assert "配置" in verdict["headline"]
    highlights = {h["key"]: h for h in verdict["highlights"]}
    assert "ttft_p95_ms" in highlights
    ttft = highlights["ttft_p95_ms"]
    assert ttft["attributable"] == ["input_tokens"]
    assert ttft["level"] == "warn"
    assert "输入长度" in ttft["note"]
    assert ttft["best_index"] == 0 and ttft["worst_index"] == 1
    assert abs(ttft["diff_pct"] - 44.4) < 0.2
    assert "100 ms" in ttft["text"] and "180 ms" in ttft["text"]
    # QPS 差异 4.8% 低于 5% 阈值，不进入关键差异
    assert "qps" not in highlights


def test_compare_verdict_same_config_and_stream_mismatch():
    """配置一致时指标差异归因为时段/环境；流式口径不一致时明确不可比较。"""
    from app.services.report import build_comparison

    same_cfg = [
        _cmp_task(
            "a",
            summary={"success_rate": 100.0, "qps": 12.0, "ttft_p95_ms": 100.0, "actual_hit_rate": 40.0},
            config={"concurrency": 4, "stream": True},
        ),
        _cmp_task(
            "b",
            summary={"success_rate": 100.0, "qps": 8.0, "ttft_p95_ms": 100.0, "actual_hit_rate": 41.0},
            config={"concurrency": 4, "stream": True},
        ),
    ]
    v_same = build_comparison(same_cfg)["verdict"]
    assert v_same["comparable"] is True
    keys = {h["key"]: h for h in v_same["highlights"]}
    assert "qps" in keys and keys["qps"]["level"] == "info"
    assert keys["qps"]["attributable"] == []
    assert any("配置一致" in n["text"] for n in v_same["notes"])
    assert "时段" in v_same["headline"] or "环境" in v_same["headline"]

    mismatch = [
        _cmp_task("a", summary={"ttft_p95_ms": 100.0}, config={"stream": True}),
        _cmp_task("b", summary={"ttft_p95_ms": 100.0}, config={"stream": False}),
    ]
    v_stream = build_comparison(mismatch)["verdict"]
    assert v_stream["comparable"] is False
    assert any(n["level"] == "bad" and "不可直接比较" in n["text"] for n in v_stream["notes"])
    assert "口径" in v_stream["headline"]
    assert v_stream["highlights"] == []


def test_compare_verdict_close_metrics_has_no_highlights():
    """指标都在阈值内时不给关键差异，避免把噪声当结论。"""
    from app.services.report import build_comparison

    tasks = [
        _cmp_task("a", summary={"success_rate": 100.0, "qps": 5.0, "ttft_p95_ms": 100.0}, config={"concurrency": 2}),
        _cmp_task("b", summary={"success_rate": 100.0, "qps": 5.1, "ttft_p95_ms": 101.0}, config={"concurrency": 2}),
    ]
    verdict = build_comparison(tasks)["verdict"]
    assert verdict["highlights"] == []
    assert any("没有相对差异超过阈值" in n["text"] for n in verdict["notes"])
    assert "关键指标接近" in verdict["headline"]


def test_pick_compare_peer_prefers_exact_config_and_recent():
    """找同配置对比任务：排除自身/运行中/异目标/任务组子任务，精确同配置优先，其次差异最少。"""
    from app.services.stressor import pick_compare_peer

    cfg = {"concurrency": 4, "input_tokens": 512, "stream": True}
    cur = {
        "id": "cur", "kind": "single", "target_id": "T1", "parent_id": None, "status": "success",
        "config": cfg, "summary": {"qps": 3}, "created_at": "2026-12-22T10:00:00",
    }
    candidates = [
        dict(cur),  # 自身
        {**cur, "id": "running", "status": "running", "config": {"concurrency": 99}},
        {**cur, "id": "other-target", "target_id": "T2", "config": dict(cfg)},
        {**cur, "id": "child", "parent_id": "grp1", "config": dict(cfg)},
        {**cur, "id": "near", "config": {"concurrency": 8, "input_tokens": 512, "stream": True}, "summary": {"qps": 4}},
        {**cur, "id": "exact-old", "config": dict(cfg), "summary": {"qps": 5}},
    ]
    picked = pick_compare_peer(cur, candidates)
    assert picked["exact"] is True
    assert picked["peer"]["id"] == "exact-old"
    assert picked["config_diffs"] == []

    near_only = [c for c in candidates if c["id"] not in ("exact-old",)]
    picked_near = pick_compare_peer(cur, near_only)
    assert picked_near["exact"] is False
    assert picked_near["peer"]["id"] == "near"
    assert picked_near["config_diffs"] == ["concurrency"]

    # 布尔与数字不能误判相同：stream True 与 concurrency 1 不应视为同值
    bool_conflict = [
        {**cur, "id": "bool-diff", "config": {"concurrency": 4, "input_tokens": 512, "stream": 1}},
    ]
    picked_bool = pick_compare_peer(cur, bool_conflict)
    assert picked_bool["exact"] is False and picked_bool["config_diffs"] == ["stream"]

    none_left = [c for c in candidates if c["id"] in ("cur", "running", "other-target", "child")]
    assert pick_compare_peer(cur, none_left) is None


def test_compare_verdict_thresholds_from_settings():
    """对比阈值可由设置覆盖：非法值回退默认，阈值调高后原本入选的关键差异不再出现。"""
    from app.services.report import DEFAULT_COMPARE_THRESHOLDS, build_comparison, normalize_compare_thresholds

    assert normalize_compare_thresholds(None) == DEFAULT_COMPARE_THRESHOLDS
    assert normalize_compare_thresholds({"diff_pct": -1, "success_pp": "x", "hit_pp": 0}) == DEFAULT_COMPARE_THRESHOLDS
    assert normalize_compare_thresholds({"diff_pct": 10, "success_pp": 2}) == {"diff_pct": 10.0, "success_pp": 2.0, "hit_pp": 1.0}

    tasks = [
        _cmp_task("a", summary={"ttft_p95_ms": 100.0, "qps": 10.0}, config={"concurrency": 2}),
        _cmp_task("b", summary={"ttft_p95_ms": 130.0, "qps": 10.2}, config={"concurrency": 2}),
    ]
    default_verdict = build_comparison(tasks)["verdict"]
    assert default_verdict["thresholds"]["diff_pct"] == 5.0
    assert any(h["key"] == "ttft_p95_ms" for h in default_verdict["highlights"])
    strict = build_comparison(tasks, thresholds={"diff_pct": 30, "success_pp": 0.5, "hit_pp": 1})["verdict"]
    assert strict["thresholds"]["diff_pct"] == 30.0
    assert strict["highlights"] == []
    assert "关键指标接近" in strict["headline"]


def test_compare_threshold_settings_roundtrip_and_validation(client, auth):
    """设置页可改对比阈值：越界拒绝，合法值落库并在 /api/settings 回读。"""
    cfg = client.get("/api/settings").json()
    assert cfg["compare_diff_pct"] == 5.0
    assert cfg["compare_success_pp"] == 0.5
    assert cfg["compare_hit_pp"] == 1.0

    bad = client.put("/api/settings", json={"compare_diff_pct": 0.1}, headers=auth)
    assert bad.status_code == 400 and bad.json()["error"]["code"] == "INVALID_SETTINGS"
    bad_text = client.put("/api/settings", json={"compare_success_pp": "abc"}, headers=auth)
    assert bad_text.status_code == 400 and bad_text.json()["error"]["code"] == "INVALID_SETTINGS"

    ok = client.put("/api/settings", json={"compare_diff_pct": 20, "compare_success_pp": 2, "compare_hit_pp": 3}, headers=auth)
    assert ok.status_code == 200, ok.text
    after = client.get("/api/settings").json()
    assert after["compare_diff_pct"] == 20.0
    assert after["compare_success_pp"] == 2.0
    assert after["compare_hit_pp"] == 3.0


def test_compare_diagnostic_points_prioritizes_warning_and_handles_legacy():
    """诊断要点：严重/警告优先于提示，最多取 N 条；兼容旧字符串诊断、空标题回退详情。"""
    from app.services.report import compare_diagnostic_points

    task = {
        "diagnostics": [
            {"severity": "info", "title": "KV Cache 状态正常", "detail": "使用率 0.0%"},
            "旧版纯字符串诊断",
            {"severity": "warning", "title": "TTFT 偏高", "detail": "P95 超过阈值"},
            {"severity": "critical", "title": "请求大量失败", "detail": "成功率 40%"},
            {"severity": "info", "title": "", "detail": "只有详情没有标题"},
            {"severity": "info", "title": "", "detail": ""},
            None,
        ]
    }
    points = compare_diagnostic_points(task, 3)
    assert points == [
        "[严重] 请求大量失败：成功率 40%",
        "[警告] TTFT 偏高：P95 超过阈值",
        "KV Cache 状态正常：使用率 0.0%",
    ]
    assert compare_diagnostic_points(task, 10)[3:] == ["旧版纯字符串诊断", "只有详情没有标题"]
    assert compare_diagnostic_points({"diagnostics": []}) == []
    assert compare_diagnostic_points({}) == []

    # 执行异常排最前；任务组没有逐任务诊断时用推荐理由/建议兜底
    failed = {
        "error_message": "目标连接超时",
        "diagnostics": [{"severity": "critical", "title": "请求大量失败", "detail": "成功率 40%"}],
    }
    assert compare_diagnostic_points(failed, 3) == ["[警告] 执行异常：目标连接超时", "[严重] 请求大量失败：成功率 40%"]

    group = {
        "diagnostics": [],
        "recommendation": {"reasons": ["并发 8 每卡生成吞吐最高（458.82 token/s/卡）。"], "suggestions": ["可尝试更高并发。"]},
    }
    assert compare_diagnostic_points(group, 3) == ["并发 8 每卡生成吞吐最高（458.82 token/s/卡）。", "可尝试更高并发。"]
