from __future__ import annotations

from datetime import datetime

import pytest

from app.core.errors import AppError
from app.core.timeutil import (
    SLOT_HOLIDAY,
    SLOT_NON_WORK_TIME,
    SLOT_SPECIAL_WORKDAY,
    SLOT_WORK_TIME,
    next_switch,
    now_iso,
    parse_hhmm,
    time_slot_for,
)
from app.services.calendar_service import CalendarService
from app.services.settings_service import DEFAULT_SETTINGS


def test_parse_hhmm():
    assert parse_hhmm("09:30").hour == 9
    assert parse_hhmm("09:30").minute == 30
    with pytest.raises(AppError) as exc:
        parse_hhmm("25:00")
    assert exc.value.code == "INVALID_TIME"
    with pytest.raises(AppError):
        parse_hhmm("abc")
    with pytest.raises(AppError):
        parse_hhmm("")


def test_time_slot_for():
    # 2026-01-05 是周一，2026-01-03 是周六
    monday_work = datetime(2026, 1, 5, 10, 0)
    monday_early = datetime(2026, 1, 5, 8, 59)
    monday_after = datetime(2026, 1, 5, 18, 0)
    monday_start = datetime(2026, 1, 5, 9, 0)
    saturday = datetime(2026, 1, 3, 10, 0)
    sunday = datetime(2026, 1, 4, 10, 0)

    assert time_slot_for(monday_work) == SLOT_WORK_TIME
    assert time_slot_for(monday_start) == SLOT_WORK_TIME
    assert time_slot_for(monday_early) == SLOT_NON_WORK_TIME
    assert time_slot_for(monday_after) == SLOT_NON_WORK_TIME
    assert time_slot_for(saturday) == SLOT_NON_WORK_TIME
    assert time_slot_for(sunday) == SLOT_NON_WORK_TIME

    assert time_slot_for(monday_work, holidays={"2026-01-05"}) == SLOT_HOLIDAY
    # 节假日优先级高于特殊工作日
    assert (
        time_slot_for(monday_work, holidays={"2026-01-05"}, special_workdays={"2026-01-05"})
        == SLOT_HOLIDAY
    )
    assert time_slot_for(monday_work, special_workdays={"2026-01-05"}) == SLOT_SPECIAL_WORKDAY
    assert time_slot_for(saturday, special_workdays={"2026-01-03"}) == SLOT_SPECIAL_WORKDAY
    # 自定义工作时段
    assert time_slot_for(datetime(2026, 1, 5, 8, 0), work_start="08:00", work_end="12:00") == SLOT_WORK_TIME
    assert time_slot_for(datetime(2026, 1, 5, 13, 0), work_start="08:00", work_end="12:00") == SLOT_NON_WORK_TIME


def test_next_switch():
    nxt, label = next_switch(datetime(2026, 1, 5, 8, 0))
    assert nxt == datetime(2026, 1, 5, 9, 0) and label == "进入工作时段"

    nxt, label = next_switch(datetime(2026, 1, 5, 10, 0))
    assert nxt == datetime(2026, 1, 5, 18, 0) and label == "进入非工作时段"

    # 周五 19:00 → 下周一 09:00
    nxt, label = next_switch(datetime(2026, 1, 9, 19, 0))
    assert nxt == datetime(2026, 1, 12, 9, 0) and label == "进入工作时段"

    # 周六 10:00 → 周一 09:00
    nxt, label = next_switch(datetime(2026, 1, 3, 10, 0))
    assert nxt == datetime(2026, 1, 5, 9, 0) and label == "进入工作时段"


def test_now_iso_is_naive_local():
    iso = now_iso()
    assert "T" in iso and "+" not in iso and "Z" not in iso
    assert len(iso) == 19
    parsed = datetime.fromisoformat(iso)
    assert parsed.microsecond == 0


class FakeSettings:
    def __init__(self, values: dict | None = None):
        self.values = values or {}

    async def all(self) -> dict:
        return {**DEFAULT_SETTINGS, **self.values}


async def test_calendar_service():
    svc = CalendarService(FakeSettings({"holidays": ["2026-01-05"], "workdays": [0, 1, 2, 3, 4]}))
    assert await svc.slot_for(datetime(2026, 1, 5, 10, 0)) == SLOT_HOLIDAY
    info = await svc.now_info()
    assert set(info.keys()) >= {
        "now",
        "time_slot",
        "work_start",
        "work_end",
        "workdays",
        "next_switch_at",
        "next_switch_label",
        "next_switch_in_sec",
    }
    assert info["time_slot"] in {SLOT_WORK_TIME, SLOT_NON_WORK_TIME, SLOT_HOLIDAY, SLOT_SPECIAL_WORKDAY}
    assert info["next_switch_in_sec"] >= 0
    assert isinstance(info["workdays"], list)
