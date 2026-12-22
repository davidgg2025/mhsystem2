from __future__ import annotations

import calendar as _calendar
from datetime import date, datetime, timedelta

from ..core.errors import bad_request
from ..core.timeutil import now_local, next_switch, parse_hhmm, time_slot_for
from .settings_service import SettingsService

DAY_TYPE_NORMAL = "normal"
DAY_TYPE_HOLIDAY = "holiday"
DAY_TYPE_SPECIAL = "special_workday"


def _parse_date(value: str) -> date:
    try:
        return date.fromisoformat(str(value))
    except Exception as exc:
        raise bad_request(f"日期格式应为 YYYY-MM-DD，当前为 {value!r}", "INVALID_DATE") from exc


class CalendarService:
    """本地时间日历：工作日、工作时段、节假日与特殊工作日（调休）单日维护。"""

    def __init__(self, settings: SettingsService):
        self.settings = settings

    async def _params(self) -> dict:
        s = await self.settings.all()
        return {
            "work_start": s.get("work_start", "09:00"),
            "work_end": s.get("work_end", "18:00"),
            "workdays": s.get("workdays") or [0, 1, 2, 3, 4],
            "holidays": set(s.get("holidays") or []),
            "special_workdays": set(s.get("special_workdays") or []),
        }

    async def slot_for(self, dt: datetime | None = None) -> str:
        p = await self._params()
        return time_slot_for(dt or now_local(), **p)

    async def now_slot(self) -> str:
        return await self.slot_for()

    async def now_info(self) -> dict:
        p = await self._params()
        now = now_local()
        slot = time_slot_for(now, **p)
        nxt, label = next_switch(
            now,
            p["work_start"],
            p["work_end"],
            p["workdays"],
            p["holidays"],
            p["special_workdays"],
        )
        return {
            "now": now.isoformat(timespec="seconds"),
            "time_slot": slot,
            "work_start": p["work_start"],
            "work_end": p["work_end"],
            "workdays": sorted(p["workdays"]),
            "holidays": sorted(p["holidays"]),
            "special_workdays": sorted(p["special_workdays"]),
            "next_switch_at": nxt.isoformat(timespec="seconds"),
            "next_switch_label": label,
            "next_switch_in_sec": max(0, int((nxt - now).total_seconds())),
        }

    async def month_view(self, year: int, month: int) -> dict:
        p = await self._params()
        if not (1 <= int(month) <= 12):
            raise bad_request("月份应在 1–12 之间", "INVALID_DATE")
        if not (2000 <= int(year) <= 2100):
            raise bad_request("年份应在 2000–2100 之间", "INVALID_DATE")
        weeks = _calendar.Calendar(firstweekday=0).monthdayscalendar(int(year), int(month))
        days = []
        for week in weeks:
            for day_num in week:
                if day_num == 0:
                    continue
                day = date(int(year), int(month), day_num)
                slot = time_slot_for(
                    datetime.combine(day, datetime.min.time().replace(hour=10)),
                    p["work_start"],
                    p["work_end"],
                    p["workdays"],
                    p["holidays"],
                    p["special_workdays"],
                )
                key = day.isoformat()
                day_type = (
                    DAY_TYPE_HOLIDAY
                    if key in p["holidays"]
                    else DAY_TYPE_SPECIAL
                    if key in p["special_workdays"]
                    else DAY_TYPE_NORMAL
                )
                days.append(
                    {
                        "date": key,
                        "day": day_num,
                        "weekday": day.weekday(),
                        "is_weekend": day.weekday() >= 5,
                        "day_type": day_type,
                        "time_slot": slot,
                    }
                )
        return {
            "year": int(year),
            "month": int(month),
            "work_start": p["work_start"],
            "work_end": p["work_end"],
            "workdays": sorted(p["workdays"]),
            "days": days,
        }

    async def set_day_type(self, day: str, day_type: str) -> dict:
        value = _parse_date(day).isoformat()
        if day_type not in (DAY_TYPE_NORMAL, DAY_TYPE_HOLIDAY, DAY_TYPE_SPECIAL):
            raise bad_request("日期类型应为 normal / holiday / special_workday", "INVALID_DATE_TYPE")
        p = await self._params()
        holidays = set(p["holidays"])
        specials = set(p["special_workdays"])
        holidays.discard(value)
        specials.discard(value)
        if day_type == DAY_TYPE_HOLIDAY:
            holidays.add(value)
        elif day_type == DAY_TYPE_SPECIAL:
            specials.add(value)
        await self.settings.update(
            {"holidays": sorted(holidays), "special_workdays": sorted(specials)}
        )
        return {"ok": True, "date": value, "day_type": day_type}

    async def upcoming(self, days: int = 14) -> list[dict]:
        """未来若干天的时段标签（含节假日与调休），用于计划与页面提示。"""
        p = await self._params()
        out = []
        today = now_local().date()
        for offset in range(max(1, int(days))):
            day = today + timedelta(days=offset)
            slot = time_slot_for(
                datetime.combine(day, datetime.min.time().replace(hour=10)),
                p["work_start"],
                p["work_end"],
                p["workdays"],
                p["holidays"],
                p["special_workdays"],
            )
            out.append({"date": day.isoformat(), "weekday": day.weekday(), "time_slot": slot})
        return out
