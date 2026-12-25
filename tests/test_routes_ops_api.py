from __future__ import annotations

from conftest import base_target_payload


def _create_target(client, auth, name: str = "运维接口目标") -> dict:
    payload = base_target_payload(name=name, extra_headers={})
    res = client.post("/api/targets", json=payload, headers=auth)
    assert res.status_code == 200, res.text
    return res.json()


def test_readonly_ops_query_validation_and_clamping(client, auth):
    # 列表 limit/offset 越界时钳制，返回体回显钳制后的值
    audit = client.get("/api/audit?limit=999&offset=-5")
    assert audit.status_code == 200
    body = audit.json()
    assert body == {"items": [], "total": 0, "limit": 200, "offset": 0}

    incidents = client.get("/api/incidents?limit=999&offset=-3")
    assert incidents.status_code == 200
    body = incidents.json()
    assert body["limit"] == 200 and body["offset"] == 0
    assert body["items"] == [] and body["total"] == 0

    # 参数类型/范围校验失败统一走 422 VALIDATION_ERROR 结构
    for path in (
        "/api/audit?limit=abc",
        "/api/reports?limit=0",
        "/api/reports?limit=201",
        "/api/incidents?limit=abc",
    ):
        res = client.get(path)
        assert res.status_code == 422, (path, res.status_code, res.text)
        err = res.json()["error"]
        assert err["code"] == "VALIDATION_ERROR" and err["message"]

    reports = client.get("/api/reports?limit=200")
    assert reports.status_code == 200
    assert reports.json() == {"items": [], "total": 0}

    # 模型版本对比：窗口钳制到 1–90 天，target_id 去空白
    versions = client.get("/api/reports/model-versions")
    assert versions.status_code == 200
    data = versions.json()
    assert data["days"] == 30 and data["target_id"] is None
    assert data["truncated"] is False
    assert data["summary"] == {"targets": 0, "changed_targets": 0}
    assert data["items"] == [] and data["notes"]

    clamped = client.get("/api/reports/model-versions?days=999&target_id=%20t-x%20")
    assert clamped.status_code == 200
    assert clamped.json()["days"] == 90 and clamped.json()["target_id"] == "t-x"
    # days=0 视为未提供回落到默认 30 天；负数窗口钳制到 1 天
    assert client.get("/api/reports/model-versions?days=0").json()["days"] == 30
    assert client.get("/api/reports/model-versions?days=-5").json()["days"] == 1
    assert client.get("/api/reports/model-versions?days=abc").status_code == 422


def test_target_changes_and_baseline_endpoints(client, auth):
    target = _create_target(client, auth)
    tid = target["id"]

    changes = client.get(f"/api/targets/{tid}/changes")
    assert changes.status_code == 200
    body = changes.json()
    assert body["total"] >= 1
    assert body["limit"] == 50 and body["offset"] == 0
    assert any(item["field"] == "name" for item in body["items"])

    limited = client.get(f"/api/targets/{tid}/changes?limit=1").json()
    assert len(limited["items"]) == 1
    assert limited["total"] == body["total"]

    huge = client.get(f"/api/targets/{tid}/changes?limit=500").json()
    assert len(huge["items"]) <= 200
    assert huge["limit"] == 200
    assert client.get(f"/api/targets/{tid}/changes?limit=-5&offset=-3").json()["offset"] == 0

    beyond = client.get(f"/api/targets/{tid}/changes?offset=1000").json()
    assert beyond["items"] == [] and beyond["total"] == body["total"]

    # 基线 days 钳制到 1–90（days=0 回落默认 7 天），min_days 由查询参数校验 0–90
    baseline = client.get(f"/api/targets/{tid}/baseline?days=-5").json()
    assert baseline["target_id"] == tid
    assert baseline["days"] == 1
    assert baseline["building"] is True and baseline["sample_count"] == 0
    assert client.get(f"/api/targets/{tid}/baseline?days=0").json()["days"] == 7
    assert client.get(f"/api/targets/{tid}/baseline?days=999").json()["days"] == 90
    assert client.get(f"/api/targets/{tid}/baseline?days=7&min_days=3").json()["min_days"] == 3

    for bad in ("min_days=91", "min_days=-1", "days=abc"):
        res = client.get(f"/api/targets/{tid}/baseline?{bad}")
        assert res.status_code == 422, bad
        assert res.json()["error"]["code"] == "VALIDATION_ERROR"


def test_incident_ops_error_contracts(client, auth):
    # 不存在的异常统一返回 404 INCIDENT_NOT_FOUND
    detail = client.get("/api/incidents/missing")
    assert detail.status_code == 404 and detail.json()["error"]["code"] == "INCIDENT_NOT_FOUND"
    events = client.get("/api/incidents/missing/events")
    assert events.status_code == 404 and events.json()["error"]["code"] == "INCIDENT_NOT_FOUND"

    writes = [
        ("/api/incidents/missing/ack", {"owner": "张三"}),
        ("/api/incidents/missing/status", {"status": "resolved", "close_reason": "已恢复"}),
        ("/api/incidents/missing/silence", {"until": "2099-01-01T00:00:00"}),
        ("/api/incidents/missing/verify", None),
        ("/api/incidents/missing/notify", {"action": "manual"}),
    ]
    for path, payload in writes:
        res = client.post(path, json=payload, headers=auth) if payload is not None else client.post(path, headers=auth)
        assert res.status_code == 404, (path, res.status_code, res.text)
        assert res.json()["error"]["code"] == "INCIDENT_NOT_FOUND"

    # 请求体不是 JSON 对象时由校验层统一返回 422
    res = client.post("/api/incidents/missing/ack", json=["bad"], headers=auth)
    assert res.status_code == 422
    assert res.json()["error"]["code"] == "VALIDATION_ERROR"

    # 列表筛选非法值返回 400 INVALID_STATUS / INVALID_SEVERITY
    bad_status = client.get("/api/incidents?status=bogus")
    assert bad_status.status_code == 400 and bad_status.json()["error"]["code"] == "INVALID_STATUS"
    bad_severity = client.get("/api/incidents?severity=bogus")
    assert bad_severity.status_code == 400 and bad_severity.json()["error"]["code"] == "INVALID_SEVERITY"


def test_notify_ops_validation_and_test_endpoint(client, auth):
    assert client.get("/api/notify/channels").json() == {"items": []}
    assert client.get("/api/notify/deliveries").json() == {"items": []}

    # 测试推送缺少 channel_id → 400；不存在的渠道返回 ok=False 且不发起网络请求
    missing = client.post("/api/notify/test", json={}, headers=auth)
    assert missing.status_code == 400 and missing.json()["error"]["code"] == "INVALID_CHANNEL"
    unknown = client.post("/api/notify/test", json={"channel_id": "not-exist"}, headers=auth)
    assert unknown.status_code == 200
    assert unknown.json() == {"ok": False, "error": "渠道不存在"}

    # 渠道保存校验：channels 非数组、名称为空、未知类型都拒绝
    invalid_channels = [
        {"channels": "not-a-list"},
        {"channels": [{"name": "  ", "type": "generic", "url": "https://example.com/hook"}]},
        {"channels": [{"name": "邮件渠道", "type": "email", "url": "https://example.com/hook"}]},
        {"channels": ["not-a-dict"]},
    ]
    for payload in invalid_channels:
        res = client.put("/api/notify/channels", json=payload, headers=auth)
        assert res.status_code == 400, payload
        assert res.json()["error"]["code"] == "INVALID_CHANNEL"

    bad_escalation = client.put("/api/notify/escalation", json={"after_minutes": 1}, headers=auth)
    assert bad_escalation.status_code == 400
    assert bad_escalation.json()["error"]["code"] == "INVALID_ESCALATION"

    non_object = client.put("/api/notify/escalation", json=["bad"], headers=auth)
    assert non_object.status_code == 422
    assert non_object.json()["error"]["code"] == "VALIDATION_ERROR"


def test_ops_write_routes_require_local_token(client, auth):
    writes = [
        ("POST", "/api/incidents/x/ack", {"owner": "张三"}),
        ("POST", "/api/incidents/x/status", {"status": "resolved", "close_reason": "ok"}),
        ("POST", "/api/incidents/x/silence", {"until": "2099-01-01T00:00:00"}),
        ("POST", "/api/incidents/x/verify", None),
        ("POST", "/api/incidents/x/notify", {"action": "manual"}),
        ("PUT", "/api/notify/channels", {"channels": []}),
        ("PUT", "/api/notify/escalation", {}),
        ("POST", "/api/notify/test", {"channel_id": "x"}),
        ("POST", "/api/reports/operations/brief", {"push": False}),
    ]
    for method, path, payload in writes:
        kwargs = {"json": payload} if payload is not None else {}
        res = client.request(method, path, **kwargs)
        assert res.status_code == 403, (method, path, res.status_code, res.text)
        assert res.json()["error"]["code"] == "FORBIDDEN_TOKEN"
        wrong = client.request(method, path, headers={"X-Local-Token": "wrong"}, **kwargs)
        assert wrong.status_code == 403 and wrong.json()["error"]["code"] == "FORBIDDEN_TOKEN"

    # 只读 GET 无需令牌
    for path in (
        "/api/audit",
        "/api/incidents",
        "/api/reports",
        "/api/reports/operations",
        "/api/reports/model-versions",
        "/api/notify/channels",
        "/api/notify/deliveries",
        "/api/notify/escalation",
    ):
        assert client.get(path).status_code == 200, path

    # 携带正确令牌后通过守卫，进入业务层（不存在资源 → 404）
    allowed = client.post("/api/incidents/x/ack", json={"owner": "张三"}, headers=auth)
    assert allowed.status_code == 404
    assert allowed.json()["error"]["code"] == "INCIDENT_NOT_FOUND"
