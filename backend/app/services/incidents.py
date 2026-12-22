from __future__ import annotations

from typing import Any

from ..core.errors import AppError, bad_request, not_found
from ..core.timeutil import now_iso, now_local, parse_iso
from ..repositories.incidents import SEVERITY_BUCKETS, IncidentRepository
from .recommendations import RULE_VERSION, build_recommendations

SLO_KIND = "slo"
STATUS_OPEN = "open"
STATUS_ACKNOWLEDGED = "acknowledged"
STATUS_IN_PROGRESS = "in_progress"
STATUS_RESOLVED = "resolved"
STATUS_IGNORED = "ignored"
STATUS_FALSE_POSITIVE = "false_positive"

STATUSES = (
    STATUS_OPEN,
    STATUS_ACKNOWLEDGED,
    STATUS_IN_PROGRESS,
    STATUS_RESOLVED,
    STATUS_IGNORED,
    STATUS_FALSE_POSITIVE,
)

CLOSE_STATUSES = (STATUS_RESOLVED, STATUS_IGNORED, STATUS_FALSE_POSITIVE)

TRANSITIONS: dict[str, set[str]] = {
    STATUS_OPEN: {STATUS_ACKNOWLEDGED, STATUS_IN_PROGRESS, *CLOSE_STATUSES},
    STATUS_ACKNOWLEDGED: {STATUS_OPEN, STATUS_IN_PROGRESS, *CLOSE_STATUSES},
    STATUS_IN_PROGRESS: {STATUS_ACKNOWLEDGED, *CLOSE_STATUSES},
    STATUS_RESOLVED: {STATUS_OPEN},
    STATUS_IGNORED: {STATUS_OPEN},
    STATUS_FALSE_POSITIVE: {STATUS_OPEN},
}

SEVERITY_ORDER = {"info": 0, "warning": 1, "critical": 2}


def _is_silenced(incident: dict | None) -> bool:
    until = (incident or {}).get("silenced_until")
    if not until:
        return False
    try:
        return parse_iso(until) > now_local()
    except Exception:
        return False


class IncidentService:
    """异常闭环：创建/合并、状态机、事件流、负责人、静默与关闭原因。"""

    def __init__(self, repo: IncidentRepository, *, audit=None, baseline=None, notify=None):
        self.repo = repo
        self.audit = audit
        self.baseline = baseline
        self.notify = notify

    # ---------------- 内部 ----------------
    async def _audit(self, action: str, incident: dict, before: Any = None, after: Any = None, actor: str = "local"):
        if self.audit is None:
            return None
        return await self.audit.record(
            action,
            "incident",
            (incident or {}).get("id", ""),
            actor=actor,
            before=before,
            after=after,
        )

    async def _recommendations(self, target_id: str, status: str, evidence: dict) -> tuple[list[dict], str]:
        baseline_metrics: dict | None = None
        if self.baseline is not None and target_id:
            try:
                data = await self.baseline.build(target_id)
                baseline_metrics = data.get("metrics")
            except Exception:
                baseline_metrics = None
        return build_recommendations(status=status, evidence=evidence, baseline=baseline_metrics), RULE_VERSION

    # ---------------- 创建与合并 ----------------
    async def create(
        self,
        *,
        target_id: str,
        kind: str,
        title: str,
        target_name: str = "",
        severity: str = "warning",
        summary: str = "",
        evidence: dict | None = None,
        source_event_id: str = "",
        actor: str = "local",
        notify_push: bool = True,
    ) -> dict:
        ev = evidence or {}
        recurrence = await self._recurrence_info(target_id, kind)
        for key, value in recurrence.items():
            ev.setdefault(key, value)
        recommendations, rule_version = await self._recommendations(target_id, STATUS_OPEN, ev)
        incident = await self.repo.create(
            {
                "target_id": target_id,
                "target_name": target_name,
                "kind": kind,
                "severity": severity,
                "status": STATUS_OPEN,
                "title": title,
                "summary": summary,
                "evidence": ev,
                "recommendations": recommendations,
                "rule_version": rule_version,
                "source_event_id": source_event_id,
            }
        )
        await self.repo.add_event(
            incident_id=incident["id"],
            action="created",
            actor=actor,
            from_status="",
            to_status=STATUS_OPEN,
            note=summary or title,
            detail={"kind": kind, "severity": severity, "rule_version": rule_version, **({"recurrence": recurrence} if recurrence else {})},
        )
        await self._audit("incident.create", incident, before=None, after=incident, actor=actor)
        # 监测新开异常时推送一次 Webhook；合并到已有异常不重复推送（避免每个采样周期都发）
        if notify_push and self.notify is not None and actor in ("monitor", "dialer"):
            try:
                await self.notify.notify_incident(incident, "open")
            except Exception:
                pass
        return incident

    async def _recurrence_info(self, target_id: str, kind: str) -> dict:
        """同一目标同一类型此前被人工关闭过，则本条异常标记为「复发」并保留来源。"""
        if not target_id or not kind:
            return {}
        previous = await self.repo.last_closed(target_id, kind)
        if previous is None:
            return {}
        return {
            "previous_incident_id": previous.get("id", ""),
            "previous_close_reason": previous.get("close_reason", ""),
            "previous_resolved_at": previous.get("resolved_at") or previous.get("updated_at"),
            "recurrence_count": await self.repo.count_closed(target_id, kind),
        }

    async def open_or_merge(
        self,
        *,
        target_id: str,
        kind: str,
        title: str,
        target_name: str = "",
        severity: str = "warning",
        summary: str = "",
        evidence: dict | None = None,
        source_event_id: str = "",
        actor: str = "system",
        notify_push: bool = True,
    ) -> dict | None:
        """同一目标同一类型已有未关闭异常时合并（累计次数、刷新证据与建议），否则新建。"""
        existing = await self.repo.find_active(target_id, kind)
        if existing is not None:
            if _is_silenced(existing):
                return None
            return await self.merge(existing, severity=severity, title=title, summary=summary, evidence=evidence, actor=actor)
        return await self.create(
            target_id=target_id,
            target_name=target_name,
            kind=kind,
            title=title,
            severity=severity,
            summary=summary,
            evidence=evidence,
            source_event_id=source_event_id,
            actor=actor,
            notify_push=notify_push,
        )

    async def merge(
        self,
        incident: dict,
        *,
        severity: str | None = None,
        title: str | None = None,
        summary: str | None = None,
        evidence: dict | None = None,
        actor: str = "system",
    ) -> dict:
        merged_evidence = {**(incident.get("evidence") or {}), **(evidence or {})}
        new_severity = incident.get("severity", "warning")
        if severity and SEVERITY_ORDER.get(severity, 1) > SEVERITY_ORDER.get(new_severity, 1):
            new_severity = severity
        recommendations, rule_version = await self._recommendations(
            incident.get("target_id", ""), incident.get("status", STATUS_OPEN), merged_evidence
        )
        updated = await self.repo.update(
            incident["id"],
            {
                "severity": new_severity,
                "title": title or incident.get("title", ""),
                "summary": summary or incident.get("summary", ""),
                "evidence": merged_evidence,
                "recommendations": recommendations,
                "rule_version": rule_version,
                "last_seen_at": now_iso(),
                "occurrence_count": int(incident.get("occurrence_count") or 1) + 1,
            },
        )
        updated = updated or incident
        await self.repo.add_event(
            incident_id=incident["id"],
            action="reoccurred",
            actor=actor,
            from_status=incident.get("status", ""),
            to_status=updated.get("status", ""),
            note="同类事件再次出现，已合并到当前异常。",
            detail={"occurrence_count": updated.get("occurrence_count")},
        )
        return updated

    # ---------------- 监测事件接入 ----------------
    async def ingest_monitor_event(
        self,
        *,
        event: dict,
        target: dict | None = None,
        sample: dict | None = None,
        detail: dict | None = None,
        notify_push: bool = True,
    ) -> dict | None:
        target_id = event.get("target_id") or (target or {}).get("id", "")
        kind = event.get("kind") or ""
        if not target_id or not kind:
            return None
        existing = await self.repo.find_active(target_id, kind)
        if existing is not None and _is_silenced(existing):
            return None
        evidence = self.build_evidence(event=event, sample=sample, detail=detail)
        incident = await self.open_or_merge(
            target_id=target_id,
            target_name=event.get("target_name") or (target or {}).get("name", ""),
            kind=kind,
            title=event.get("title", "") or kind,
            severity=event.get("severity", "warning"),
            summary=event.get("title", ""),
            evidence=evidence,
            source_event_id=event.get("id", ""),
            actor="monitor",
            notify_push=notify_push,
        )
        if incident is None:
            return None
        event_id = event.get("id", "")
        try:
            occurrence = await self.repo.bump_monitor_event(event_id, now_iso()) if existing is not None else None
        except Exception:
            occurrence = None
        await self.repo.link_monitor_event(
            event_id,
            incident["id"],
            last_seen_at=now_iso(),
            occurrence_count=occurrence,
        )
        return incident

    async def backfill_open_monitor_events(
        self, events: list[dict], targets: dict[str, dict]
    ) -> int:
        """启动时补齐历史开放监测事件；已关联或已处置的事件保持幂等。"""
        synced = 0
        for event in events:
            if event.get("status") != "open" or event.get("incident_id"):
                continue
            if await self.repo.find_by_source_event(event.get("id", "")):
                continue
            incident = await self.ingest_monitor_event(
                event=event,
                target=targets.get(event.get("target_id", "")),
                detail=event.get("detail") or {},
                notify_push=False,
            )
            if incident is not None:
                synced += 1
        return synced

    async def note_monitor_event_closed(self, event_id: str, reason: str) -> None:
        if not event_id:
            return
        incident = await self.repo.find_by_source_event(event_id)
        if incident is None:
            return
        await self.repo.add_event(
            incident_id=incident["id"],
            action="monitor_recovered",
            actor="monitor",
            from_status=incident.get("status", ""),
            to_status=incident.get("status", ""),
            note=reason,
            detail={"source_event_id": event_id},
        )
        if self.notify is not None:
            try:
                await self.notify.notify_incident(incident, "recovered")
            except Exception:
                pass

    @staticmethod
    def build_evidence(*, event: dict, sample: dict | None = None, detail: dict | None = None) -> dict:
        evidence: dict = {}
        if detail:
            evidence.update(detail)
        if sample:
            metrics = sample.get("metrics") or {}
            derived = sample.get("derived") or {}
            evidence.setdefault("status", sample.get("status"))
            evidence.setdefault("health_ok", sample.get("health_ok"))
            evidence.setdefault("score", sample.get("score"))
            evidence.setdefault("health_latency_ms", sample.get("health_latency_ms"))
            evidence.setdefault("ttft_ms", (lambda v: None if v is None else round(float(v) * 1000, 2))(metrics.get("ttft_avg_s")))
            evidence.setdefault("kv_cache_usage_perc", metrics.get("kv_cache_usage_perc"))
            evidence.setdefault("num_requests_waiting", metrics.get("num_requests_waiting"))
            throughput = metrics.get("avg_generation_throughput_toks_per_s")
            if throughput is None:
                throughput = derived.get("generation_tps")
            evidence.setdefault("throughput_tps", throughput)
            evidence.setdefault("load_state", derived.get("load_state"))
        if event:
            evidence.setdefault("event_id", event.get("id"))
            evidence.setdefault("event_status", event.get("status"))
            evidence.setdefault("started_at", event.get("started_at"))
        return evidence

    # ---------------- 查询 ----------------
    async def get(self, incident_id: str) -> dict:
        incident = await self.repo.get(incident_id)
        if incident is None:
            raise not_found("异常不存在", "INCIDENT_NOT_FOUND")
        return incident

    async def detail(self, incident_id: str) -> dict:
        incident = await self.get(incident_id)
        events, _ = await self.repo.list_events(incident_id, limit=200)
        return {
            **incident,
            "incident": incident,
            "events": events,
            "evidence": incident.get("evidence") or {},
            "recommendations": incident.get("recommendations") or [],
        }

    async def list(
        self,
        *,
        status: str | None = None,
        target_id: str | None = None,
        severity: str | None = None,
        source: str | None = None,
        limit: int = 50,
        offset: int = 0,
    ) -> dict:
        if status and status not in STATUSES:
            raise bad_request(f"不支持的状态筛选：{status}", "INVALID_STATUS")
        kind: str | None = None
        exclude_kind: str | None = None
        if source:
            src = str(source).strip().lower()
            if src == "dial":
                kind = SLO_KIND
            elif src == "monitor":
                exclude_kind = SLO_KIND
            else:
                raise bad_request("告警来源仅支持 monitor 或 dial", "INVALID_SOURCE")
        severity_in: list[str] | None = None
        severity_unknown = False
        if severity:
            key = severity.strip().lower()
            if key not in SEVERITY_BUCKETS:
                raise bad_request(f"不支持的级别筛选：{severity}", "INVALID_SEVERITY")
            raws = list(SEVERITY_BUCKETS[key])
            if raws:
                severity_in = raws
            else:
                severity_unknown = True
        items, total = await self.repo.list(
            status=status,
            target_id=target_id,
            severity_in=severity_in,
            severity_unknown=severity_unknown,
            kind=kind,
            exclude_kind=exclude_kind,
            limit=limit,
            offset=offset,
        )
        return {"items": items, "total": total, "limit": limit, "offset": offset}

    async def events(self, incident_id: str, *, limit: int = 100, offset: int = 0) -> dict:
        await self.get(incident_id)
        items, total = await self.repo.list_events(incident_id, limit=limit, offset=offset)
        return {"items": items, "total": total, "limit": limit, "offset": offset}

    async def push(self, incident: dict, action: str) -> None:
        """按渠道推送一次异常状态（失败静默），供内部服务在自动处置后调用。"""
        if self.notify is None:
            return
        try:
            await self.notify.notify_incident(incident, action)
        except Exception:
            pass

    async def escalate_due(self) -> list[dict]:
        """把超时未认领的开放异常再推送一次；次数与间隔由通知升级配置控制。

        已认领/进行中/已关闭/静默中的异常不升级，避免打扰正在处置的人。
        """
        if self.notify is None:
            return []
        try:
            cfg = await self.notify.escalation()
        except Exception:
            return []
        if not cfg.get("enabled"):
            return []
        repeats = int(cfg.get("repeat_max") or 0)
        second_ids = [str(item) for item in (cfg.get("second_channel_ids") or [])]
        if repeats <= 0 and not second_ids:
            return []
        items, _ = await self.repo.list(status=STATUS_OPEN, limit=200)
        if not items:
            return []
        deliveries = await self.notify.deliveries()
        now = now_local()
        after_sec = int(cfg.get("after_minutes") or 15) * 60
        second_after_sec = int(cfg.get("second_after_minutes") or cfg.get("after_minutes") or 15) * 60
        severities = set(cfg.get("severities") or [])
        out: list[dict] = []
        for incident in items:
            if severities and str(incident.get("severity") or "") not in severities:
                continue
            if _is_silenced(incident):
                continue
            try:
                first = parse_iso(incident.get("first_seen_at") or incident.get("created_at") or "")
            except Exception:
                continue
            incident_deliveries = [
                row
                for row in deliveries
                if str(row.get("incident_id") or "") == str(incident.get("id") or "")
            ]
            sent = [row for row in incident_deliveries if row.get("event") == "escalate"]
            sent_second = [row for row in incident_deliveries if row.get("event") == "escalate2"]
            age_sec = (now - first).total_seconds()

            # 二级升级：达到第二级等待时长后推送到指定渠道，只推一次
            if second_ids and not sent_second and age_sec >= second_after_sec:
                try:
                    results = await self.notify.notify_incident(
                        incident, "escalate2", channel_ids=second_ids
                    )
                except Exception:
                    results = []
                if results:
                    await self.repo.add_event(
                        incident_id=incident["id"],
                        action="escalated",
                        actor="system",
                        from_status=STATUS_OPEN,
                        to_status=STATUS_OPEN,
                        note=f"超过 {cfg['second_after_minutes']} 分钟仍未认领，已升级至第二级通知渠道",
                        detail={
                            "level": 2,
                            "after_minutes": cfg["second_after_minutes"],
                            "attempted": len(results),
                            "delivered": sum(1 for row in results if row.get("ok")),
                        },
                    )
                    out.append(
                        {
                            "incident_id": incident["id"],
                            "title": incident.get("title") or "",
                            "level": 2,
                        }
                    )
                    continue
            if sent_second:
                # 已升级到第二级，不再做一级重复提醒
                continue
            if repeats <= 0 or age_sec < after_sec:
                continue
            if len(sent) >= repeats:
                continue
            if sent:
                try:
                    last_at = parse_iso(sent[0].get("at") or "")
                except Exception:
                    last_at = first
                if (now - last_at).total_seconds() < after_sec:
                    continue
            try:
                results = await self.notify.notify_incident(incident, "escalate")
            except Exception:
                continue
            if not results:
                # 没有可用渠道时不记录升级，避免事件流被空推送刷屏；配置渠道后下一轮自动重试
                continue
            round_no = len(sent) + 1
            await self.repo.add_event(
                incident_id=incident["id"],
                action="escalated",
                actor="system",
                from_status=STATUS_OPEN,
                to_status=STATUS_OPEN,
                note=f"超过 {cfg['after_minutes']} 分钟未认领，已第 {round_no} 次升级推送",
                detail={
                    "level": 1,
                    "round": round_no,
                    "after_minutes": cfg["after_minutes"],
                    "attempted": len(results),
                    "delivered": sum(1 for row in results if row.get("ok")),
                },
            )
            out.append(
                {
                    "incident_id": incident["id"],
                    "title": incident.get("title") or "",
                    "level": 1,
                    "round": round_no,
                }
            )
        return out

    # ---------------- 状态机 ----------------
    async def ack(self, incident_id: str, *, owner: str = "", note: str = "", actor: str = "local") -> dict:
        incident = await self.get(incident_id)
        owner = str(owner or "").strip()
        if not owner:
            raise bad_request("认领人不能为空", "OWNER_REQUIRED")
        status = incident.get("status", STATUS_OPEN)
        if status in CLOSE_STATUSES:
            raise AppError("INVALID_TRANSITION", f"异常已关闭（{status}），无法认领。", 400)
        updated = await self.repo.update(
            incident_id,
            {
                "owner": owner,
                "status": STATUS_ACKNOWLEDGED,
                "acknowledged_at": now_iso(),
                "note": note or incident.get("note", ""),
            },
        )
        updated = updated or incident
        await self.repo.add_event(
            incident_id=incident_id,
            action="ack",
            actor=actor,
            from_status=status,
            to_status=STATUS_ACKNOWLEDGED,
            note=note,
            detail={"owner": owner},
        )
        await self._audit("incident.ack", updated, before=incident, after=updated, actor=actor)
        return updated

    async def set_status(
        self,
        incident_id: str,
        *,
        status: str,
        note: str = "",
        close_reason: str = "",
        actor: str = "local",
    ) -> dict:
        if status not in STATUSES:
            raise bad_request(f"不支持的状态：{status}", "INVALID_STATUS")
        incident = await self.get(incident_id)
        current = incident.get("status", STATUS_OPEN)
        close_reason = str(close_reason or "").strip()
        if status in CLOSE_STATUSES and not close_reason:
            raise bad_request(
                f"状态 {status} 必须提供关闭原因 close_reason", "CLOSE_REASON_REQUIRED"
            )
        if status == current:
            raise bad_request(f"异常已处于 {status} 状态", "INVALID_TRANSITION")
        allowed = TRANSITIONS.get(current, set())
        if status not in allowed:
            raise bad_request(f"不允许从 {current} 变更为 {status}", "INVALID_TRANSITION")

        patch: dict = {"status": status}
        if note:
            patch["note"] = note
        if status in CLOSE_STATUSES:
            patch["close_reason"] = close_reason
            patch["resolved_at"] = now_iso()
            patch["closed_by"] = actor or "local"
        elif status == STATUS_OPEN:
            patch["close_reason"] = ""
            patch["resolved_at"] = None
            patch["closed_by"] = ""
        updated = await self.repo.update(incident_id, patch) or incident
        await self.repo.add_event(
            incident_id=incident_id,
            action="status",
            actor=actor,
            from_status=current,
            to_status=status,
            note=note or close_reason,
            detail={"close_reason": close_reason} if close_reason else {},
        )
        if status in CLOSE_STATUSES:
            await self._close_monitor_events(incident, reason=close_reason or note, actor=actor)
        await self._audit("incident.status", updated, before=incident, after=updated, actor=actor)
        return updated

    async def _close_monitor_events(self, incident: dict, *, reason: str, actor: str) -> int:
        """人工关闭异常时同步关闭对应的开放监测事件。

        否则监测的 open_event 会继续命中库里未关闭的事件，下一轮采样立刻重新上报，
        让「已解决」在用户看来像是没生效（架构问题②）。
        """
        target_id = incident.get("target_id", "")
        kind = incident.get("kind", "")
        if not target_id or not kind:
            return 0
        events = await self.repo.open_monitor_events(target_id, kind)
        if not events:
            return 0
        ended_at = now_iso()
        close_reason = f"人工处置关闭：{reason}" if reason else "人工处置关闭"
        for event in events:
            duration = None
            try:
                duration = max(0, int((parse_iso(ended_at) - parse_iso(event.get("started_at") or ended_at)).total_seconds()))
            except Exception:
                duration = None
            await self.repo.close_monitor_event(
                event.get("id", ""),
                ended_at=ended_at,
                duration_sec=duration,
                close_reason=close_reason,
            )
        await self.repo.add_event(
            incident_id=incident["id"],
            action="monitor_event_closed",
            actor=actor,
            from_status=incident.get("status", ""),
            to_status=incident.get("status", ""),
            note="同步关闭关联监测事件；若问题仍然存在，下一轮采样会作为「复发」重新上报。",
            detail={"closed_events": len(events), "close_reason": close_reason},
        )
        return len(events)

    # ---------------- 关闭后验证 ----------------
    async def record_verification(self, incident_id: str, *, sample: dict, actor: str = "local") -> dict:
        """把关闭后的一次采样结果写回异常：事件流留痕，evidence 记录最近一次验证。

        验证采样由调用方（路由）触发，便于在界面显示"验证中"，也便于测试复现。
        """
        incident = await self.get(incident_id)
        status = str(sample.get("status") or "unknown")
        score = sample.get("score")
        latency = sample.get("health_latency_ms")
        verified_at = sample.get("ts") or now_iso()
        recovered = status in ("healthy", "degraded")
        label = {"healthy": "健康", "degraded": "亚健康", "abnormal": "异常", "offline": "离线"}.get(status, status)
        note = f"关闭后验证采样：{label}"
        if score is not None:
            note += f"，健康分 {score}"
        if not recovered:
            note += "；问题可能仍存在，下一轮监测会作为「复发」重新上报。"
        detail = {
            "status": status,
            "score": score,
            "health_ok": sample.get("health_ok"),
            "health_latency_ms": latency,
            "verified_at": verified_at,
            "recovered": recovered,
        }
        evidence = dict(incident.get("evidence") or {})
        evidence["verification"] = detail
        updated = await self.repo.update(incident_id, {"evidence": evidence}) or incident
        await self.repo.add_event(
            incident_id=incident_id,
            action="verified",
            actor=actor,
            from_status=incident.get("status", ""),
            to_status=incident.get("status", ""),
            note=note,
            detail=detail,
        )
        await self._audit("incident.verify", updated, before=incident, after=updated, actor=actor)
        return updated

    async def silence(self, incident_id: str, *, until: str, note: str = "", actor: str = "local") -> dict:
        incident = await self.get(incident_id)
        if str(incident.get("status") or "") in CLOSE_STATUSES:
            raise bad_request("已关闭的异常无需静默", "INCIDENT_CLOSED")
        until = str(until or "").strip()
        if not until:
            raise bad_request("静默截止时间 until 不能为空", "INVALID_UNTIL")
        try:
            parse_iso(until)
        except Exception as exc:
            raise bad_request("静默截止时间应为本地 ISO8601 时间，例如 2026-12-21T09:00:00", "INVALID_UNTIL") from exc
        updated = await self.repo.update(
            incident_id,
            {"silenced_until": until, "note": note or incident.get("note", "")},
        )
        updated = updated or incident
        await self.repo.add_event(
            incident_id=incident_id,
            action="silence",
            actor=actor,
            from_status=incident.get("status", ""),
            to_status=updated.get("status", ""),
            note=note,
            detail={"silenced_until": until},
        )
        await self._audit("incident.silence", updated, before=incident, after=updated, actor=actor)
        return updated
