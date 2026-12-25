from __future__ import annotations

from types import SimpleNamespace

import pytest

from app.repositories.incidents import IncidentRepository
from app.repositories.monitor import MonitorRepository
from app.repositories.settings import SettingsRepository
from app.services.incidents import IncidentService
from app.services.notify import NotifyService


class _FakeClient:
    calls: list = []

    def __init__(self, *, status_code=200, raise_on_post=False, **kwargs):
        self.status_code = status_code
        self.raise_on_post = raise_on_post

    async def __aenter__(self):
        return self

    async def __aexit__(self, *args):
        return False

    async def post(self, url, json=None):
        _FakeClient.calls.append((url, json))
        if self.raise_on_post:
            raise OSError("connection refused")
        return SimpleNamespace(status_code=self.status_code)


def _service(db, monkeypatch, *, status_code=200, raise_on_post=False):
    _FakeClient.calls = []
    monkeypatch.setattr(
        "app.services.notify.httpx.AsyncClient",
        lambda **kw: _FakeClient(status_code=status_code, raise_on_post=raise_on_post, **kw),
    )
    return NotifyService(SettingsRepository(db))


_URL = "https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=abcdefghijklmnop"


async def test_channels_mask_secret_on_read(db, monkeypatch):
    svc = _service(db, monkeypatch)
    saved = await svc.save_channels(
        [{"name": "值班群", "type": "wecom", "url": _URL, "enabled": True}]
    )
    assert "••••" in saved[0]["url"]
    assert _URL not in saved[0]["url"]
    raw = await svc.channels(masked=False)
    assert raw[0]["url"] == _URL


async def test_save_channels_rejects_bad_url(db, monkeypatch):
    svc = _service(db, monkeypatch)
    try:
        await svc.save_channels([{"name": "坏地址", "type": "wecom", "url": "ftp://x"}])
    except ValueError as exc:
        assert "http" in str(exc)
    else:
        raise AssertionError("非法地址应被拒绝")


async def test_masked_url_keeps_previous_value(db, monkeypatch):
    svc = _service(db, monkeypatch)
    await svc.save_channels([{"name": "值班群", "type": "wecom", "url": _URL}])
    channel = (await svc.channels())[0]
    await svc.save_channels([{**channel, "name": "值班群（改名）"}])
    assert (await svc.channels(masked=False))[0]["url"] == _URL


async def test_notify_brief_only_sends_to_subscribed_channels(db, monkeypatch):
    svc = _service(db, monkeypatch)
    await svc.save_channels([
        {"name": "简报群", "type": "wecom", "url": _URL, "enabled": True, "events": ["brief"]},
        {"name": "仅告警群", "type": "wecom", "url": _URL, "enabled": True, "events": ["open"]},
    ])
    results = await svc.notify_brief("日期：2026-12-24\n可用性：99.5%")
    assert len(results) == 1
    assert results[0]["ok"] is True
    assert len(_FakeClient.calls) == 1
    payload = _FakeClient.calls[0][1]
    assert "每日运营简报" in str(payload.get("text", "")) or "每日运营简报" in str(payload)


async def test_test_send_records_delivery_without_url(db, monkeypatch):
    svc = _service(db, monkeypatch)
    await svc.save_channels([{"name": "值班群", "type": "wecom", "url": _URL}])
    channel = (await svc.channels(masked=False))[0]
    result = await svc.test(channel["id"])
    assert result["ok"] is True
    assert _FakeClient.calls[0][0] == _URL
    deliveries = await svc.deliveries()
    assert deliveries[0]["event"] == "test"
    assert "key=" not in str(deliveries)


async def test_send_failure_is_silent_and_recorded(db, monkeypatch):
    svc = _service(db, monkeypatch, raise_on_post=True)
    await svc.save_channels([{"name": "值班群", "type": "generic", "url": _URL}])
    result = await svc.notify_incident(
        {"id": "i-1", "title": "TTFT 升高", "target_name": "目标一", "severity": "critical"},
        "open",
    )
    assert result[0]["ok"] is False
    assert result[0]["error"] == "OSError"
    assert _URL not in str(result)


async def test_new_monitor_incident_pushes_webhook_once(db, monkeypatch):
    """监测新开异常推送一次；合并与启动回填不重复推送。"""
    notify = _service(db, monkeypatch)
    await notify.save_channels([{"name": "值班群", "type": "generic", "url": _URL}])
    service = IncidentService(IncidentRepository(db), notify=notify)

    await service.create(
        target_id="t-1",
        target_name="目标一",
        kind="offline",
        title="目标离线",
        severity="critical",
        actor="monitor",
    )
    assert len(_FakeClient.calls) == 1
    deliveries = await notify.deliveries()
    assert deliveries[0]["event"] == "open"
    assert _URL not in str(deliveries)

    # 同一异常再次出现只做合并，不重复推送
    await service.open_or_merge(target_id="t-1", kind="offline", title="目标离线", actor="monitor")
    assert len(_FakeClient.calls) == 1

    # 启动回填历史开放事件不推送
    monitor_repo = MonitorRepository(db)
    event = await monitor_repo.create_event(
        {
            "target_id": "t-1",
            "target_name": "目标一",
            "kind": "status",
            "severity": "warning",
            "status": "open",
            "title": "健康状态异常",
            "detail": {},
            "started_at": "2026-12-22T10:00:00",
        }
    )
    synced = await service.backfill_open_monitor_events([event], {"t-1": {"id": "t-1", "name": "目标一"}})
    assert synced == 1
    assert len(_FakeClient.calls) == 1


async def test_monitor_recovery_pushes_webhook(db, monkeypatch):
    """监测自动恢复推送 recovered；普通创建（非 monitor）不推送。"""
    notify = _service(db, monkeypatch)
    await notify.save_channels([{"name": "值班群", "type": "generic", "url": _URL}])
    service = IncidentService(IncidentRepository(db), notify=notify)
    await service.create(
        target_id="t-1",
        target_name="目标一",
        kind="offline",
        title="目标离线",
        severity="critical",
        source_event_id="ev-1",
        actor="system",
    )
    assert _FakeClient.calls == []

    await service.note_monitor_event_closed("ev-1", "探活恢复")
    deliveries = await notify.deliveries()
    assert deliveries[0]["event"] == "recovered"


async def test_notify_api_endpoints(client, auth):
    response = client.get("/api/notify/channels", headers=auth)
    assert response.status_code == 200
    assert response.json()["items"] == []
    saved = client.put(
        "/api/notify/channels",
        headers=auth,
        json={"channels": [{"name": "值班群", "type": "feishu", "url": "https://example.com/hook"}]},
    )
    assert saved.status_code == 200
    assert "••••" in saved.json()["items"][0]["url"]
    assert client.get("/api/notify/deliveries", headers=auth).status_code == 200
    bad = client.put(
        "/api/notify/channels",
        headers=auth,
        json={"channels": [{"name": "坏地址", "type": "feishu", "url": "ftp://x"}]},
    )
    assert bad.status_code == 400


async def test_escalation_config_validation(db, monkeypatch):
    svc = _service(db, monkeypatch)
    cfg = await svc.escalation()
    assert cfg["enabled"] is False
    assert cfg["after_minutes"] == 15

    saved = await svc.save_escalation(
        {"enabled": True, "after_minutes": 10, "repeat_max": 1, "severities": ["critical"]}
    )
    assert saved["enabled"] is True
    assert (await svc.escalation())["repeat_max"] == 1

    for bad_cfg in (
        {"after_minutes": 1},
        {"after_minutes": 5000},
        {"repeat_max": 9},
        {"severities": ["fatal"]},
        {"second_after_minutes": 1},
        {"second_after_minutes": 5},
        {"second_channel_ids": ["missing-channel"]},
    ):
        with pytest.raises(ValueError):
            await svc.save_escalation(bad_cfg)


async def test_escalate_due_pushes_once_and_records_event(db, monkeypatch):
    notify = _service(db, monkeypatch)
    await notify.save_channels([{"name": "值班群", "type": "generic", "url": _URL}])
    await notify.save_escalation(
        {"enabled": True, "after_minutes": 5, "repeat_max": 1, "severities": ["critical"]}
    )
    service = IncidentService(IncidentRepository(db), notify=notify)
    incident = await service.create(
        target_id="t-9",
        target_name="目标九",
        kind="latency",
        title="TTFT 升高",
        severity="critical",
        actor="system",
    )

    # 刚创建，未超过 5 分钟：不升级
    assert await service.escalate_due() == []
    assert _FakeClient.calls == []

    await db.execute(
        "UPDATE incidents SET first_seen_at=? WHERE id=?",
        ("2020-01-01T00:00:00", incident["id"]),
    )
    out = await service.escalate_due()
    assert len(out) == 1 and out[0]["round"] == 1
    assert [call[0] for call in _FakeClient.calls] == [_URL]

    deliveries = await notify.deliveries()
    assert deliveries[0]["event"] == "escalate"
    assert deliveries[0]["incident_id"] == incident["id"]
    assert _URL not in str(deliveries)

    # repeat_max=1：已经推送过一次后不再升级
    assert await service.escalate_due() == []
    assert len(_FakeClient.calls) == 1

    events = await service.events(incident["id"])
    assert any(item["action"] == "escalated" for item in events["items"])


async def test_escalate_due_skips_acknowledged_silenced_and_warning(db, monkeypatch):
    notify = _service(db, monkeypatch)
    await notify.save_channels([{"name": "值班群", "type": "generic", "url": _URL}])
    await notify.save_escalation(
        {"enabled": True, "after_minutes": 5, "repeat_max": 3, "severities": ["critical"]}
    )
    service = IncidentService(IncidentRepository(db), notify=notify)

    acknowledged = await service.create(
        target_id="t-a", kind="latency", title="已认领", severity="critical", actor="system"
    )
    silenced = await service.create(
        target_id="t-b", kind="offline", title="已静默", severity="critical", actor="system"
    )
    warning = await service.create(
        target_id="t-c", kind="kv", title="警告级", severity="warning", actor="system"
    )
    await db.execute(
        "UPDATE incidents SET first_seen_at=? WHERE id IN (?,?,?)",
        ("2020-01-01T00:00:00", acknowledged["id"], silenced["id"], warning["id"]),
    )
    await service.ack(acknowledged["id"], owner="值班员")
    await service.silence(silenced["id"], until="2099-01-01T00:00:00", note="维护窗口")

    assert await service.escalate_due() == []
    assert await notify.deliveries() == []


async def test_escalate_due_without_channels_does_not_record_event(db, monkeypatch):
    """没有可用渠道时不记录升级事件，避免事件流被空推送刷屏。"""
    notify = _service(db, monkeypatch)
    await notify.save_escalation(
        {"enabled": True, "after_minutes": 5, "repeat_max": 1, "severities": ["critical"]}
    )
    service = IncidentService(IncidentRepository(db), notify=notify)
    incident = await service.create(
        target_id="t-empty", kind="latency", title="无渠道", severity="critical", actor="system"
    )
    await db.execute(
        "UPDATE incidents SET first_seen_at=? WHERE id=?",
        ("2020-01-01T00:00:00", incident["id"]),
    )

    assert await service.escalate_due() == []
    assert _FakeClient.calls == []
    events = await service.events(incident["id"])
    assert not any(item["action"] == "escalated" for item in events["items"])


async def test_second_level_escalation_targets_selected_channels_only(db, monkeypatch):
    """第二级升级只投递给指定渠道，且同一异常只升级一次。"""
    notify = _service(db, monkeypatch)
    await notify.save_channels(
        [
            {"name": "值班群", "type": "generic", "url": _URL},
            {"name": "负责人", "type": "generic", "url": "https://example.com/hook-b"},
        ]
    )
    rows = await notify.channels(masked=True)
    second_id = next(row["id"] for row in rows if row["name"] == "负责人")
    await notify.save_escalation(
        {
            "enabled": True,
            "after_minutes": 5,
            "repeat_max": 1,
            "severities": ["critical"],
            "second_after_minutes": 10,
            "second_channel_ids": [second_id],
        }
    )
    service = IncidentService(IncidentRepository(db), notify=notify)
    incident = await service.create(
        target_id="t-l2", kind="latency", title="TTFT 升高", severity="critical", actor="system"
    )
    await db.execute(
        "UPDATE incidents SET first_seen_at=? WHERE id=?",
        ("2020-01-01T00:00:00", incident["id"]),
    )

    out = await service.escalate_due()
    assert len(out) == 1 and out[0]["level"] == 2
    assert [call[0] for call in _FakeClient.calls] == ["https://example.com/hook-b"]

    deliveries = await notify.deliveries()
    assert deliveries[0]["event"] == "escalate2"
    assert _URL not in str(deliveries)

    # 已升级到第二级后不再重复
    assert await service.escalate_due() == []
    assert len(_FakeClient.calls) == 1

    events = await service.events(incident["id"])
    assert any(
        item["action"] == "escalated" and item["detail"].get("level") == 2
        for item in events["items"]
    )


def test_escalation_log_labels_cover_both_levels():
    """回归：二级升级结果不带 round 字段，日志语句曾因此抛 KeyError('round')。

    那次异常被循环里的 except 吞成「告警升级检查失败：'round'」，看不出真实原因；
    标签函数改为全部用 get 取值，字段缺失也只影响文案。
    """
    from app.main import _escalation_label

    assert _escalation_label({"incident_id": "abcdef123456", "level": 1, "round": 2}) == "abcdef12 一级第2次"
    assert _escalation_label({"incident_id": "abcdef123456", "level": 2}) == "abcdef12 二级"
    assert _escalation_label({"incident_id": "abcdef123456"}) == "abcdef12 一级第1次"


def test_notify_escalation_api(client, auth):
    current = client.get("/api/notify/escalation", headers=auth)
    assert current.status_code == 200
    assert current.json()["enabled"] is False

    saved = client.put(
        "/api/notify/escalation",
        headers=auth,
        json={"enabled": True, "after_minutes": 10, "repeat_max": 2, "severities": ["critical", "warning"]},
    )
    assert saved.status_code == 200
    assert saved.json()["enabled"] is True
    assert saved.json()["repeat_max"] == 2

    bad = client.put("/api/notify/escalation", headers=auth, json={"after_minutes": 1})
    assert bad.status_code == 400
    assert bad.json()["error"]["code"] == "INVALID_ESCALATION"


async def test_notify_event_filters_by_subscription(db, monkeypatch):
    svc = _service(db, monkeypatch)
    await svc.save_channels(
        [
            {"name": "压测群", "type": "generic", "url": "https://example.com/a", "enabled": True, "events": ["stress"]},
            {"name": "计划群", "type": "generic", "url": "https://example.com/b", "enabled": True, "events": ["plan"]},
            {"name": "全部群", "type": "generic", "url": "https://example.com/c", "enabled": True, "events": []},
        ]
    )
    results = await svc.notify_event("stress", "压测任务已自动熔断", "任务：A")
    assert len(results) == 2
    assert all(item["ok"] for item in results)
    urls = [url for url, _ in _FakeClient.calls]
    assert "https://example.com/a" in urls and "https://example.com/c" in urls
    assert "https://example.com/b" not in urls
