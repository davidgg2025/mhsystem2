"""告警推送（P1-1 子集）：Webhook 渠道配置、测试发送与投递记录。

边界：
- 只做 Webhook 型（企业微信/钉钉/飞书/通用），不引入账号体系或外网服务。
- 状态变更推送由 API 层显式调用；监测新开异常由 `IncidentService.create()` 在 `actor="monitor"`
  时推送一次（合并与启动回填不推送，避免刷屏），失败静默不影响异常创建。
- 超时升级：`/api/notify/escalation` 保存配置（默认关闭）；后台每分钟检查一次未认领的开放异常，
  超过设定时长后再次推送 `escalate`（沿用 open 订阅），次数与间隔受配置约束，已认领/静默不升级。
- URL 含机器人密钥，对外一律脱敏；投递失败不抛出、不阻塞主流程，且错误文本不回显 URL。
"""

from __future__ import annotations

import uuid

import httpx

from ..core.logging import mask_secret
from ..core.timeutil import now_iso

CHANNELS_KEY = "notify_channels"
DELIVERIES_KEY = "notify_deliveries"
ESCALATION_KEY = "notify_escalation"
MAX_DELIVERIES = 50
MASK = "••••"
TYPES = ("wecom", "dingtalk", "feishu", "generic")
SEVERITIES = ("critical", "warning", "info")
ESCALATION_DEFAULTS = {
    "enabled": False,
    "after_minutes": 15,
    "repeat_max": 2,
    "severities": ["critical"],
    "second_after_minutes": 30,
    "second_channel_ids": [],
}


def _build_payload(kind: str, text: str) -> dict:
    if kind == "feishu":
        return {"msg_type": "text", "content": {"text": text}}
    return {"msgtype": "text", "text": {"content": text}}


def _clean_url(value) -> str:
    url = str(value or "").strip()
    if not url:
        return ""
    if not (url.startswith("https://") or url.startswith("http://")):
        raise ValueError("Webhook 地址必须以 http:// 或 https:// 开头")
    return url


class NotifyService:
    def __init__(self, settings_repo, audit=None):
        self.settings = settings_repo
        self.audit = audit

    async def _store(self) -> dict:
        return await self.settings.get_all()

    async def channels(self, *, masked: bool = True) -> list[dict]:
        store = await self._store()
        raw = store.get(CHANNELS_KEY) or []
        if not isinstance(raw, list):
            return []
        out = []
        for item in raw:
            if not isinstance(item, dict):
                continue
            row = dict(item)
            if masked:
                row["url"] = mask_secret(row.get("url", ""))
            out.append(row)
        return out

    async def save_channels(self, channels) -> list[dict]:
        if not isinstance(channels, list):
            raise ValueError("渠道配置应为列表")
        current = await self.channels(masked=False)
        by_id = {str(c.get("id") or ""): c for c in current}
        result = []
        for item in channels:
            if not isinstance(item, dict):
                raise ValueError("渠道配置应为对象")
            kind = str(item.get("type") or "generic")
            if kind not in TYPES:
                raise ValueError(f"不支持的渠道类型：{kind}")
            name = str(item.get("name") or "").strip()
            if not name:
                raise ValueError("渠道名称不能为空")
            raw_url = str(item.get("url") or "").strip()
            ident = str(item.get("id") or "").strip() or uuid.uuid4().hex
            if MASK in raw_url:
                previous = by_id.get(ident)
                if not previous:
                    raise ValueError("掩码地址无法匹配已有渠道，请重新填写完整地址")
                raw_url = str(previous.get("url") or "")
            url = _clean_url(raw_url)
            result.append(
                {
                    "id": ident,
                    "name": name,
                    "type": kind,
                    "url": url,
                    "enabled": bool(item.get("enabled", True)),
                    "events": [str(e) for e in (item.get("events") or [])],
                }
            )
        await self.settings.set_many({CHANNELS_KEY: result})
        await self._record_audit("notify_channels.save", after=result)
        return await self.channels(masked=True)

    async def deliveries(self) -> list[dict]:
        store = await self._store()
        rows = store.get(DELIVERIES_KEY) or []
        return rows if isinstance(rows, list) else []

    async def escalation(self) -> dict:
        """告警升级配置：启用后，未认领的异常超过设定时长会再次推送。"""
        store = await self._store()
        raw = store.get(ESCALATION_KEY) or {}
        if not isinstance(raw, dict):
            raw = {}
        severities = [str(s) for s in (raw.get("severities") or ESCALATION_DEFAULTS["severities"])]
        return {
            "enabled": bool(raw.get("enabled", ESCALATION_DEFAULTS["enabled"])),
            "after_minutes": int(raw.get("after_minutes") or ESCALATION_DEFAULTS["after_minutes"]),
            "repeat_max": int(raw.get("repeat_max") if raw.get("repeat_max") is not None else ESCALATION_DEFAULTS["repeat_max"]),
            "severities": severities,
            "second_after_minutes": int(
                raw.get("second_after_minutes") or ESCALATION_DEFAULTS["second_after_minutes"]
            ),
            "second_channel_ids": [str(item) for item in (raw.get("second_channel_ids") or [])],
        }

    async def save_escalation(self, payload: dict) -> dict:
        if not isinstance(payload, dict):
            raise ValueError("升级配置应为对象")
        try:
            after = int(payload.get("after_minutes") or ESCALATION_DEFAULTS["after_minutes"])
            repeats = int(payload.get("repeat_max") if payload.get("repeat_max") is not None else ESCALATION_DEFAULTS["repeat_max"])
        except (TypeError, ValueError) as exc:
            raise ValueError("超时时长与最多升级次数应为整数") from exc
        if not 5 <= after <= 1440:
            raise ValueError("超时时长应在 5–1440 分钟之间")
        if not 0 <= repeats <= 5:
            raise ValueError("最多升级次数应在 0–5 之间")
        severities = [str(s) for s in (payload.get("severities") or [])]
        unknown = [s for s in severities if s not in SEVERITIES]
        if unknown:
            raise ValueError(f"不支持的严重度：{'、'.join(unknown)}")
        try:
            second_after = int(
                payload.get("second_after_minutes") or max(after, ESCALATION_DEFAULTS["second_after_minutes"])
            )
        except (TypeError, ValueError) as exc:
            raise ValueError("第二级等待时长应为整数") from exc
        if not 5 <= second_after <= 2880:
            raise ValueError("第二级等待时长应在 5–2880 分钟之间")
        if second_after < after:
            raise ValueError("第二级等待时长不能小于一级超时时长")
        second_ids = [str(item) for item in (payload.get("second_channel_ids") or [])]
        if second_ids:
            known_ids = {str(row.get("id") or "") for row in await self.channels(masked=False)}
            missing = [item for item in second_ids if item not in known_ids]
            if missing:
                raise ValueError("第二级渠道不存在或已被删除，请重新选择")
        config = {
            "enabled": bool(payload.get("enabled")),
            "after_minutes": after,
            "repeat_max": repeats,
            "severities": severities or list(ESCALATION_DEFAULTS["severities"]),
            "second_after_minutes": second_after,
            "second_channel_ids": second_ids,
        }
        await self.settings.set_many({ESCALATION_KEY: config})
        await self._record_audit("notify_escalation.save", after=config)
        return config

    async def test(self, channel_id: str) -> dict:
        rows = await self.channels(masked=False)
        target = next((c for c in rows if str(c.get("id")) == str(channel_id)), None)
        if target is None:
            return {"ok": False, "error": "渠道不存在"}
        result = await self._deliver(
            target,
            "模型运营组件 测试通知",
            "这是一条来自模型运营组件的测试消息。收到即表示渠道配置正确。",
            "test",
        )
        return result

    async def notify_brief(self, text: str) -> list[dict]:
        """推送每日运营简报纯文本摘要；只投递给订阅 brief 或全部事件的启用渠道。"""
        title = "模型运营组件 每日运营简报"
        body = f"[模型运营组件/brief] {title}\n{text}"
        rows = await self.channels(masked=False)
        results = []
        for channel in rows:
            if not channel.get("enabled"):
                continue
            events = channel.get("events") or []
            if events and "brief" not in events and "*" not in events:
                continue
            results.append(await self._deliver(channel, title, body, "brief"))
        return results

    async def notify_event(self, event: str, title: str, body: str) -> list[dict]:
        """通用业务事件推送（如压测熔断、拨测计划失败）；按渠道订阅过滤。"""
        text = f"[模型运营组件/{event}] {title}\n{body}"
        rows = await self.channels(masked=False)
        results = []
        for channel in rows:
            if not channel.get("enabled"):
                continue
            events = channel.get("events") or []
            if events and event not in events and "*" not in events:
                continue
            results.append(await self._deliver(channel, title, text, event))
        return results

    async def notify_incident(
        self, incident: dict, action: str = "open", *, channel_ids: list[str] | None = None
    ) -> list[dict]:
        """由 API 层在异常状态变更后显式调用；失败不影响异常处置结果。

        `channel_ids` 非空时只投递给指定渠道（用于第二级升级）。
        """
        title = str(incident.get("title") or incident.get("summary") or "异常告警")
        target = str(incident.get("target_name") or incident.get("target_id") or "未指定目标")
        severity = str(incident.get("severity") or "warning")
        status = str(incident.get("status") or "")
        incident_id = str(incident.get("id") or "")
        text = (
            f"[模型运营组件/{action}] {title}\n"
            f"目标：{target}\n级别：{severity}　状态：{status}\n"
            f"异常编号：{incident_id[:8]}\n时间：{now_iso()}"
        )
        rows = await self.channels(masked=False)
        if channel_ids:
            wanted = {str(item) for item in channel_ids}
            rows = [row for row in rows if str(row.get("id") or "") in wanted]
        results = []
        for channel in rows:
            if not channel.get("enabled"):
                continue
            events = channel.get("events") or []
            # 升级沿用「open」订阅：只订阅新开告警的渠道也应收到升级提醒
            subscribed = (
                not events
                or action in events
                or "*" in events
                or (action in ("escalate", "escalate2") and "open" in events)
            )
            if not subscribed:
                continue
            results.append(await self._deliver(channel, title, text, action, incident_id=incident_id))
        return results

    async def _deliver(self, channel: dict, title: str, text: str, event: str, *, incident_id: str = "") -> dict:
        name = str(channel.get("name") or "未命名渠道")
        entry = {
            "at": now_iso(),
            "channel_id": str(channel.get("id") or ""),
            "channel_name": name,
            "event": event,
            "incident_id": incident_id,
            "ok": False,
            "error": "",
        }
        try:
            async with httpx.AsyncClient(timeout=5.0, trust_env=False) as client:
                response = await client.post(
                    str(channel.get("url") or ""),
                    json=_build_payload(str(channel.get("type") or "generic"), text),
                )
            entry["ok"] = 200 <= response.status_code < 300
            if not entry["ok"]:
                entry["error"] = f"HTTP {response.status_code}"
        except Exception as exc:
            entry["error"] = type(exc).__name__
        await self._append_delivery(entry)
        return entry

    async def _append_delivery(self, entry: dict) -> None:
        rows = await self.deliveries()
        rows.insert(0, entry)
        await self.settings.set_many({DELIVERIES_KEY: rows[:MAX_DELIVERIES]})

    async def _record_audit(self, action: str, *, after) -> None:
        if self.audit is None:
            return
        await self.audit.record(action, "notify_channel", actor="local", after=after)
