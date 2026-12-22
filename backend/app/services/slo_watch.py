"""拨测 SLO 看守：连续未达标时开异常，重新达标时自动关闭。

与监测异常共用同一套异常闭环（合并、通知、升级、处置），
阈值取自「全局默认 SLO + 目标级 SLO」合并后的 `consecutive_fail_threshold`。
"""

from __future__ import annotations

from .metrics import effective_slo, slo_verdict

KIND = "slo"


def _values(record: dict) -> dict:
    """把拨测记录的指标映射成 SLO 规则键（成功率下限对应 success_rate_min）。"""
    return {
        "success_rate_min": record.get("success_rate"),
        "ttft_p95_ms": record.get("ttft_p95_ms"),
        "tpot_p95_ms": record.get("tpot_p95_ms"),
        "e2e_p95_ms": record.get("e2e_p95_ms"),
    }


class SloWatchService:
    def __init__(self, *, settings, dials, incidents):
        self.settings = settings
        self.dials = dials
        self.incidents = incidents

    async def evaluate(self, target: dict, record: dict) -> dict | None:
        try:
            default_slo = (await self.settings.get("default_slo")) or {}
        except Exception:
            default_slo = {}
        slo = effective_slo(default_slo, target.get("slo") or {})
        verdict = slo_verdict(_values(record), slo)
        if verdict["status"] == "unknown":
            return None
        threshold = max(1, int(slo.get("consecutive_fail_threshold") or 3))

        if verdict["status"] == "fail":
            items, _ = await self.dials.list(target_id=target["id"], limit=threshold, summary=True)
            streak = 0
            for item in items:
                if slo_verdict(_values(item), slo)["status"] == "fail":
                    streak += 1
                else:
                    break
            if streak < threshold:
                return None
            critical = record.get("status") == "failed" or any(
                check["key"] == "success_rate_min" for check in verdict["violations"]
            )
            incident = await self.incidents.open_or_merge(
                target_id=target["id"],
                target_name=target.get("name") or "",
                kind=KIND,
                title=f"SLO 连续 {streak} 次未达标",
                severity="critical" if critical else "warning",
                summary=verdict["text"],
                evidence={
                    "slo": verdict,
                    "record_id": record.get("id") or "",
                    "streak": streak,
                    "threshold": threshold,
                    "record_status": record.get("status") or "",
                },
                actor="dialer",
            )
            if incident is None:
                return None
            return {"action": "opened", "incident_id": incident.get("id"), "streak": streak}

        # 达标：若存在未关闭的 SLO 异常则自动关闭，避免手动收尾
        active = await self.incidents.repo.find_active(target["id"], KIND)
        if active is None:
            return None
        closed = await self.incidents.set_status(
            active["id"],
            status="resolved",
            note="最近一次拨测重新达标，已自动关闭",
            close_reason="拨测重新达标",
            actor="dialer",
        )
        await self.incidents.push(closed, "recovered")
        return {"action": "closed", "incident_id": closed.get("id")}