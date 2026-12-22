from __future__ import annotations

from datetime import datetime, time as dtime, timedelta

from .errors import AppError

SLOT_WORK_TIME = "工作时段"
SLOT_NON_WORK_TIME = "非工作时段"
SLOT_HOLIDAY = "节假日"
SLOT_SPECIAL_WORKDAY = "特殊工作日"


def now_local() -> datetime:
    """本地时间（naive）；全系统时间戳统一使用该格式。"""
    return datetime.now().replace(microsecond=0)


def now_iso() -> str:
    return now_local().isoformat(timespec="seconds")


def parse_hhmm(value: str) -> dtime:
    try:
        hh, mm = str(value).strip().split(":")
        return dtime(int(hh), int(mm))
    except Exception as exc:
        raise AppError("INVALID_TIME", f"时间格式应为 HH:MM，当前为 {value!r}") from exc


def parse_iso(value: str) -> datetime:
    return datetime.fromisoformat(str(value).replace("Z", ""))


def time_slot_for(
    dt: datetime,
    work_start: str = "09:00",
    work_end: str = "18:00",
    workdays: list[int] | None = None,
    holidays: set[str] | None = None,
    special_workdays: set[str] | None = None,
) -> str:
    """时间标签判定：节假日 → 特殊工作日/调休 → 工作日+工作时段 → 非工作时段。"""
    day = dt.date().isoformat()
    if holidays and day in holidays:
        return SLOT_HOLIDAY
    if special_workdays and day in special_workdays:
        return SLOT_SPECIAL_WORKDAY
    days = set(workdays if workdays is not None else [0, 1, 2, 3, 4])
    if dt.weekday() not in days:
        return SLOT_NON_WORK_TIME
    start = parse_hhmm(work_start)
    end = parse_hhmm(work_end)
    t = dt.time()
    return SLOT_WORK_TIME if start <= t < end else SLOT_NON_WORK_TIME


def _day_slots(
    day,
    work_start: str,
    work_end: str,
    workdays: set[int],
    holidays: set[str],
    special_workdays: set[str],
) -> list[tuple[datetime, str]]:
    """返回某一天内的时段起点列表（含 00:00），用于计算下一次时段切换。"""
    key = day.isoformat()
    start_dt = datetime.combine(day, parse_hhmm(work_start))
    end_dt = datetime.combine(day, parse_hhmm(work_end))
    midnight = datetime.combine(day, dtime(0, 0))
    if key in holidays:
        return [(midnight, SLOT_HOLIDAY)]
    if key in special_workdays:
        return [(midnight, SLOT_SPECIAL_WORKDAY)]
    if day.weekday() in workdays:
        return [(midnight, SLOT_NON_WORK_TIME), (start_dt, SLOT_WORK_TIME), (end_dt, SLOT_NON_WORK_TIME)]
    return [(midnight, SLOT_NON_WORK_TIME)]


def next_switch(
    dt: datetime,
    work_start: str = "09:00",
    work_end: str = "18:00",
    workdays: list[int] | None = None,
    holidays: set[str] | None = None,
    special_workdays: set[str] | None = None,
) -> tuple[datetime, str]:
    """计算下一次时段切换时间（含节假日与调休），返回 (时间, 说明)。"""
    days = set(workdays if workdays is not None else [0, 1, 2, 3, 4])
    holidays = holidays or set()
    special_workdays = special_workdays or set()
    current = time_slot_for(dt, work_start, work_end, sorted(days), holidays, special_workdays)
    labels = {
        SLOT_WORK_TIME: "进入工作时段",
        SLOT_NON_WORK_TIME: "进入非工作时段",
        SLOT_HOLIDAY: "进入节假日",
        SLOT_SPECIAL_WORKDAY: "进入特殊工作日",
    }
    for offset in range(0, 40):
        day = dt.date() + timedelta(days=offset)
        for moment, slot in _day_slots(day, work_start, work_end, days, holidays, special_workdays):
            if moment <= dt:
                continue
            if slot != current:
                return moment, labels.get(slot, "时段切换")
    return dt + timedelta(hours=1), "时段切换"
