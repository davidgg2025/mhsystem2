from __future__ import annotations

import asyncio
import logging
import uuid
from datetime import datetime, time as dtime, timedelta

from ..core.errors import bad_request, conflict, not_found
from ..core.timeutil import (
    SLOT_HOLIDAY,
    SLOT_NON_WORK_TIME,
    SLOT_SPECIAL_WORKDAY,
    SLOT_WORK_TIME,
    now_iso,
    now_local,
    parse_hhmm,
    parse_iso,
)
from ..repositories.plans import PlanRepository, StrategyRepository
from ..repositories.targets import TargetRepository
from .calendar_service import CalendarService
from .dialer import Dialer
from .settings_service import SettingsService

log = logging.getLogger(__name__)

MAX_MISSED_RECORDS = 50
VALID_SLOTS = (SLOT_WORK_TIME, SLOT_NON_WORK_TIME, SLOT_HOLIDAY, SLOT_SPECIAL_WORKDAY)
VALID_SCENARIOS = ("cold", "hot", "target")
VALID_MODES = ("interval", "daily", "weekly", "once")
MAX_RETRY = 10
DISPATCH_INTERVAL_SEC = 1.0
CANCEL_MODES = ("stop_round", "pause", "disable")


class ScheduleManager:
    """拨测策略与拨测计划：策略保存可复用参数（不含模型）；计划按固定间隔调度策略，关联多个模型并限定生效时段。"""

    def __init__(
        self,
        *,
        repo: PlanRepository,
        strategies: StrategyRepository,
        targets: TargetRepository,
        dialer: Dialer,
        settings: SettingsService,
        calendar: CalendarService,
        hub=None,
        notify=None,
    ):
        self.repo = repo
        self.strategies = strategies
        self.targets = targets
        self.dialer = dialer
        self.settings = settings
        self.calendar = calendar
        self.hub = hub
        self.notify = notify
        self._failed_notified: set[str] = set()
        self._loops: dict[str, asyncio.Task] = {}
        self._busy: set[str] = set()
        self._current: dict[str, str] = {}
        self._current_meta: dict[str, dict] = {}
        self._run_tasks: dict[str, asyncio.Task] = {}
        self._cancel_info: dict[str, dict] = {}
        self._dispatcher: asyncio.Task | None = None
        self._started = False

    # ---------------- 策略校验与参数 ----------------
    def _normalize_params(self, raw: dict, settings: dict) -> dict:
        if not isinstance(raw, dict):
            raise bad_request("拨测参数应为对象", "INVALID_STRATEGY")
        max_concurrency = int(settings.get("max_dial_concurrency", 50))
        max_images = int(settings.get("max_images_per_request", 4))

        def _int(value, default: int, message: str) -> int:
            if value is None or value == "":
                return default
            try:
                return int(value)
            except Exception as exc:
                raise bad_request(message, "INVALID_STRATEGY") from exc

        stream = bool(raw.get("stream", True))
        scenario = str(raw.get("cache_scenario") or "cold")
        if scenario not in VALID_SCENARIOS:
            raise bad_request("缓存命中率场景应为 cold / hot / target", "INVALID_STRATEGY")
        input_tokens = _int(raw.get("input_tokens"), 512, "输入长度必须为正整数")
        block_size = _int(raw.get("block_size"), int(settings.get("default_block_size", 16)), "block 大小必须为正整数")
        max_tokens = _int(
            raw.get("max_tokens"), int(settings.get("default_dial_max_tokens", 32)), "max_tokens 必须为正整数"
        )
        concurrency = _int(
            raw.get("concurrency"), int(settings.get("default_dial_concurrency", 1)), "单轮并发必须为正整数"
        )
        warmup_count = _int(raw.get("warmup_count"), 0, "预热请求数应为整数")
        raw_temp = raw.get("temperature")
        try:
            temperature = float(raw_temp) if raw_temp is not None and raw_temp != "" else 0.0
        except Exception as exc:
            raise bad_request("temperature 应为数字", "INVALID_STRATEGY") from exc
        ignore_eos = bool(raw.get("ignore_eos", True))

        if input_tokens < 1:
            raise bad_request("输入长度必须为正整数", "INVALID_STRATEGY")
        if not (1 <= max_tokens <= 8192):
            raise bad_request("max_tokens 应在 1–8192 之间", "INVALID_STRATEGY")
        if not (1 <= block_size <= 256):
            raise bad_request("block 大小应在 1–256 之间", "INVALID_STRATEGY")
        if not (1 <= concurrency <= max_concurrency):
            raise bad_request(f"单轮并发应在 1–{max_concurrency} 之间", "INVALID_STRATEGY")
        if not (0 <= warmup_count <= 20):
            raise bad_request("预热请求数应在 0–20 之间", "INVALID_STRATEGY")
        if not (0.0 <= temperature <= 2.0):
            raise bad_request("temperature 应在 0–2 之间", "INVALID_STRATEGY")
        if scenario != "cold" and input_tokens < block_size:
            raise bad_request("命中率场景要求输入长度不小于 block 大小", "INVALID_STRATEGY")

        params: dict = {
            "stream": stream,
            "cache_scenario": scenario,
            "input_tokens": input_tokens,
            "block_size": block_size,
            "warmup_count": warmup_count,
            "max_tokens": max_tokens,
            "temperature": temperature,
            "concurrency": concurrency,
            "ignore_eos": ignore_eos,
        }
        if scenario == "target":
            raw_hit = raw.get("hit_rate")
            try:
                hit_rate = float(raw_hit) if raw_hit is not None and raw_hit != "" else 50.0
            except Exception as exc:
                raise bad_request("理论命中率应为数字", "INVALID_STRATEGY") from exc
            if not (0.0 <= hit_rate <= 100.0):
                raise bad_request("理论命中率应在 0–100 之间", "INVALID_STRATEGY")
            params["hit_rate"] = hit_rate
        image_ids = raw.get("image_ids") or []
        if not isinstance(image_ids, list):
            raise bad_request("image_ids 应为数组", "INVALID_STRATEGY")
        cleaned = [str(x) for x in image_ids if str(x)]
        if len(cleaned) > max_images:
            raise bad_request(f"单请求最多支持 {max_images} 张图片", "INVALID_STRATEGY")
        if cleaned:
            params["image_ids"] = cleaned
        return params

    async def _validate_strategy(self, payload: dict, *, strategy_id: str | None = None) -> dict:
        if not isinstance(payload, dict):
            raise bad_request("拨测策略配置应为对象", "INVALID_STRATEGY")
        name = str(payload.get("name") or "").strip()
        if not name:
            raise bad_request("策略名称不能为空", "INVALID_STRATEGY")
        if len(name) > 80:
            raise bad_request("策略名称不能超过 80 个字符", "INVALID_STRATEGY")
        other = await self.strategies.get_by_name(name)
        if other is not None and other["id"] != strategy_id:
            raise conflict(f"已存在同名拨测策略「{name}」，请更换名称。", "STRATEGY_EXISTS")
        description = str(payload.get("description") or "").strip()[:500]
        settings = await self.settings.all()
        raw_params = payload.get("params") if isinstance(payload.get("params"), dict) else payload
        params = self._normalize_params(raw_params, settings)
        return {"name": name, "description": description, "params": params}

    # ---------------- 策略 CRUD ----------------
    async def list_strategies(self) -> dict:
        return {"items": await self.strategies.list()}

    async def get_strategy(self, strategy_id: str) -> dict:
        strategy = await self.strategies.get(strategy_id)
        if strategy is None:
            raise not_found("拨测策略不存在")
        return strategy

    async def create_strategy(self, payload: dict) -> dict:
        data = await self._validate_strategy(payload)
        return await self.strategies.create({**data, "id": uuid.uuid4().hex})

    async def update_strategy(self, strategy_id: str, payload: dict) -> dict:
        existing = await self.strategies.get(strategy_id)
        if existing is None:
            raise not_found("拨测策略不存在")
        merged = {**existing, **payload}
        if "params" not in payload and any(
            key in payload
            for key in (
                "stream",
                "cache_scenario",
                "input_tokens",
                "block_size",
                "warmup_count",
                "max_tokens",
                "temperature",
                "concurrency",
                "ignore_eos",
                "hit_rate",
                "image_ids",
            )
        ):
            merged["params"] = {**existing.get("params", {}), **payload}
        data = await self._validate_strategy(merged, strategy_id=strategy_id)
        updated = await self.strategies.update(strategy_id, data)
        return updated or (await self.get_strategy(strategy_id))

    async def delete_strategy(self, strategy_id: str) -> dict:
        existing = await self.strategies.get(strategy_id)
        if existing is None:
            raise not_found("拨测策略不存在")
        plans = await self.repo.list()
        using = [p for p in plans if p.get("strategy_id") == strategy_id]
        if using:
            raise conflict(
                f"有 {len(using)} 个拨测计划正在使用该策略，请先调整或删除相关计划后再删除策略。",
                "STRATEGY_IN_USE",
            )
        await self.strategies.delete(strategy_id)
        return {"ok": True}

    # ---------------- 计划校验 ----------------
    async def _validate(self, payload: dict, *, plan_id: str | None = None) -> dict:
        if not isinstance(payload, dict):
            raise bad_request("计划配置应为对象", "INVALID_PLAN")
        settings = await self.settings.all()
        mode = str(payload.get("mode") or "interval")
        if mode not in VALID_MODES:
            raise bad_request("拨测计划模式仅支持 interval / daily / weekly / once", "INVALID_PLAN")

        interval_sec: int | None = None
        daily_times: list[str] = []
        weekly_days: list[int] = []
        one_shot_at: str | None = None

        if mode == "interval":
            try:
                interval_sec = int(payload.get("interval_sec"))
            except Exception as exc:
                raise bad_request("周期计划需填写间隔秒数", "INVALID_PLAN") from exc
            min_interval = max(5, int(settings.get("dial_interval_min_sec", 5)))
            if interval_sec < min_interval:
                raise bad_request(f"周期间隔最小为 {min_interval} 秒", "INVALID_INTERVAL")
        elif mode in ("daily", "weekly"):
            raw_times = payload.get("daily_times") or []
            if not isinstance(raw_times, list):
                raise bad_request("每日执行时间应为数组", "INVALID_PLAN")
            for item in raw_times:
                text = str(item or "").strip()
                try:
                    parse_hhmm(text)
                except Exception as exc:
                    raise bad_request(f"每日执行时间格式应为 HH:MM，当前为 {item!r}", "INVALID_PLAN") from exc
                if text not in daily_times:
                    daily_times.append(text)
            daily_times.sort()
            if mode == "daily" and not daily_times:
                raise bad_request("每日计划至少需要一个执行时间", "INVALID_PLAN")
            if mode == "weekly":
                raw_days = payload.get("weekly_days") or []
                if not isinstance(raw_days, list):
                    raise bad_request("每周执行日应为数组", "INVALID_PLAN")
                for item in raw_days:
                    try:
                        day = int(item)
                    except Exception as exc:
                        raise bad_request("每周执行日应为 1–7 的整数", "INVALID_PLAN") from exc
                    if not (1 <= day <= 7):
                        raise bad_request("每周执行日应为 1–7 的整数", "INVALID_PLAN")
                    if day not in weekly_days:
                        weekly_days.append(day)
                weekly_days.sort()
                if not weekly_days:
                    raise bad_request("每周计划至少需要一个执行日", "INVALID_PLAN")
                if not daily_times:
                    daily_times = ["00:00"]
        else:  # once
            raw_once = payload.get("one_shot_at")
            if not raw_once:
                raise bad_request("一次性计划需填写执行时间", "INVALID_PLAN")
            try:
                parse_iso(str(raw_once))
            except Exception as exc:
                raise bad_request("一次性计划执行时间格式应为 ISO 时间", "INVALID_PLAN") from exc
            one_shot_at = str(raw_once)

        try:
            retry_max = int(payload.get("retry_max") or 0)
        except Exception as exc:
            raise bad_request("重试次数必须为整数", "INVALID_PLAN") from exc
        if not (0 <= retry_max <= MAX_RETRY):
            raise bad_request(f"重试次数应在 0–{MAX_RETRY} 之间", "INVALID_PLAN")
        try:
            retry_interval_sec = int(
                payload.get("retry_interval_sec") if payload.get("retry_interval_sec") is not None else 60
            )
        except Exception as exc:
            raise bad_request("重试间隔必须为整数秒", "INVALID_PLAN") from exc
        if not (0 <= retry_interval_sec <= 86400):
            raise bad_request("重试间隔应在 0–86400 秒之间", "INVALID_PLAN")
        try:
            priority = int(payload.get("priority") or 0)
        except Exception as exc:
            raise bad_request("优先级必须为整数", "INVALID_PLAN") from exc
        if not (-100 <= priority <= 100):
            raise bad_request("优先级应在 -100–100 之间", "INVALID_PLAN")

        raw_window = payload.get("maintenance_window") or {}
        if raw_window in ({}, None, ""):
            maintenance_window: dict = {}
        else:
            if not isinstance(raw_window, dict):
                raise bad_request("维护窗口应为对象", "INVALID_PLAN")
            start = str(raw_window.get("start") or "").strip()
            end = str(raw_window.get("end") or "").strip()
            if not start or not end:
                raise bad_request("维护窗口需填写开始与结束时间", "INVALID_PLAN")
            try:
                parse_hhmm(start)
                parse_hhmm(end)
            except Exception as exc:
                raise bad_request("维护窗口时间格式应为 HH:MM", "INVALID_PLAN") from exc
            maintenance_window = {
                "start": start,
                "end": end,
                "reason": str(raw_window.get("reason") or "")[:200],
            }

        strategy_id = str(payload.get("strategy_id") or "")
        if not strategy_id:
            raise bad_request("请选择拨测策略", "INVALID_STRATEGY")
        strategy = await self.strategies.get(strategy_id)
        if strategy is None:
            raise not_found("拨测策略不存在")

        raw_target_ids = payload.get("target_ids")
        if raw_target_ids is None and payload.get("target_id"):
            raw_target_ids = [payload.get("target_id")]
        if not isinstance(raw_target_ids, list) or not raw_target_ids:
            raise bad_request("请至少选择一个模型目标", "INVALID_TARGETS")
        target_ids: list[str] = []
        target_map: dict[str, dict] = {}
        for raw_id in raw_target_ids:
            tid = str(raw_id or "")
            if not tid or tid in target_ids:
                continue
            target = await self.targets.get(tid)
            if target is None:
                raise not_found("目标不存在")
            target_ids.append(tid)
            target_map[tid] = target
        if not target_ids:
            raise bad_request("请至少选择一个模型目标", "INVALID_TARGETS")

        raw_slots = payload.get("active_slots") or []
        if not isinstance(raw_slots, list):
            raise bad_request("生效时段应为数组", "INVALID_SLOT")
        slots: list[str] = []
        for item in raw_slots:
            slot = str(item or "")
            if slot not in VALID_SLOTS:
                raise bad_request(
                    "生效时段仅支持：工作时段 / 非工作时段 / 节假日 / 特殊工作日", "INVALID_SLOT"
                )
            if slot not in slots:
                slots.append(slot)
        slots = [s for s in VALID_SLOTS if s in slots]

        enabled = bool(payload.get("enabled", True))
        if enabled:
            for other in await self.repo.list_enabled():
                if other["id"] == plan_id:
                    continue
                other_targets = other.get("target_ids") or ([other.get("target_id")] if other.get("target_id") else [])
                overlap = [tid for tid in target_ids if tid in other_targets]
                if overlap:
                    names = "、".join(target_map[tid].get("name") or tid for tid in overlap)
                    raise conflict(
                        f"模型目标「{names}」已有启用中的计划「{other.get('name') or other['id'][:8]}」，"
                        "同一模型目标最多出现在一个启用中的计划内。",
                        "PLAN_EXISTS",
                    )

        strategy_params = dict(strategy.get("params") or {})
        concurrency = int(strategy_params.get("concurrency") or 1)
        strategy_params["concurrency"] = concurrency
        name = str(payload.get("name") or "").strip()
        if not name:
            first_name = target_map[target_ids[0]].get("name") or ""
            if len(target_ids) > 1:
                name = f"{first_name} 等 {len(target_ids)} 个模型 · {strategy.get('name') or '计划'}"
            else:
                name = f"{first_name} 计划"
            name = name[:80]
        return {
            "target_id": target_ids[0],
            "target_name": target_map[target_ids[0]].get("name") or "",
            "target_ids": target_ids,
            "name": name[:80],
            "mode": mode,
            "interval_sec": interval_sec,
            "daily_times": daily_times,
            "weekly_days": weekly_days,
            "one_shot_at": one_shot_at,
            "concurrency": concurrency,
            "params": strategy_params,
            "strategy_id": strategy_id,
            "active_slots": slots,
            "maintenance_window": maintenance_window,
            "retry_max": retry_max,
            "retry_interval_sec": retry_interval_sec,
            "priority": priority,
            "enabled": enabled,
        }

    def _compute_next(self, plan: dict, after: datetime) -> datetime | None:
        """按计划模式计算 after 之后的下一次触发时间；无后续触发返回 None。"""
        mode = str(plan.get("mode") or "interval")
        if mode == "once":
            raw = plan.get("one_shot_at")
            if not raw:
                return None
            try:
                moment = parse_iso(str(raw))
            except Exception:
                return None
            return moment if moment > after else None
        if mode in ("daily", "weekly"):
            times = [str(t) for t in (plan.get("daily_times") or []) if str(t)]
            if not times:
                return None
            days = [int(d) for d in (plan.get("weekly_days") or []) if str(d).strip() != ""]
            if mode == "weekly" and not days:
                return None
            for offset in range(0, 9):
                day = after.date() + timedelta(days=offset)
                if mode == "weekly" and day.isoweekday() not in days:
                    continue
                for item in sorted(times):
                    try:
                        moment = datetime.combine(day, parse_hhmm(item))
                    except Exception:
                        continue
                    if moment > after:
                        return moment
            return None
        interval = int(plan.get("interval_sec") or 0)
        if interval <= 0:
            return None
        return after + timedelta(seconds=interval)

    @staticmethod
    def _in_maintenance_window(plan: dict, moment: datetime) -> str | None:
        """若 moment 落在维护窗口内，返回跳过原因；否则返回 None。"""
        window = plan.get("maintenance_window") or {}
        if not isinstance(window, dict):
            return None
        start = str(window.get("start") or "").strip()
        end = str(window.get("end") or "").strip()
        if not start or not end:
            return None
        try:
            start_t = parse_hhmm(start)
            end_t = parse_hhmm(end)
        except Exception:
            return None
        current = moment.time()
        if start_t <= end_t:
            inside = start_t <= current < end_t
        else:  # 跨零点窗口
            inside = current >= start_t or current < end_t
        if not inside:
            return None
        reason = str(window.get("reason") or "").strip()
        detail = f"维护窗口 {start}–{end} 内，本轮跳过"
        return f"{detail}：{reason}" if reason else detail

    # ---------------- 生命周期 ----------------
    async def _plan_target_ids(self, plan: dict) -> list[str]:
        ids = list(plan.get("target_ids") or [])
        if not ids and plan.get("target_id"):
            ids = [plan["target_id"]]
        return ids

    async def _target_name(self, target_id: str) -> str:
        target = await self.targets.get(target_id) if target_id else None
        return (target or {}).get("name") or ""

    async def start(self) -> dict:
        self._started = True
        plans = await self.repo.list_enabled()
        restored = []
        missed = 0
        now = now_local()
        for plan in plans:
            next_dt = None
            stored = plan.get("next_run_at")
            if stored:
                try:
                    next_dt = parse_iso(stored)
                except Exception:
                    next_dt = None
            if next_dt is None or next_dt < now:
                if next_dt is not None and next_dt < now:
                    await self._record_missed(plan, next_dt.isoformat(timespec="seconds"), "服务停止期间错过触发，不补跑")
                    missed += 1
                    plan["missed_count"] = int(plan.get("missed_count") or 0) + 1
                next_dt = self._compute_next(plan, now)
            if next_dt is None:
                continue
            await self.repo.update(
                plan["id"],
                {"next_run_at": next_dt.isoformat(timespec="seconds"), "missed_count": plan.get("missed_count") or 0},
            )
            self._start_loop(plan["id"])
            restored.append(plan["id"])
        return {"restored": restored, "missed": missed}

    def _start_loop(self, plan_id: str) -> None:
        if plan_id in self._loops:
            return
        if self._dispatcher is None or self._dispatcher.done():
            self._dispatcher = asyncio.create_task(self._dispatch_loop())
        self._loops[plan_id] = self._dispatcher

    async def _due_plans(self, now: datetime) -> list[tuple[datetime, dict]]:
        """返回已到期的启用计划，按 priority DESC、next_run_at ASC 排序。"""
        due: list[tuple[datetime, dict]] = []
        for plan in await self.repo.list_enabled():
            if plan["id"] not in self._loops:
                continue
            if plan["id"] in self._busy:
                continue
            existing = self._run_tasks.get(plan["id"])
            if existing is not None and not existing.done():
                continue
            raw = plan.get("next_run_at")
            if not raw:
                continue
            try:
                next_dt = parse_iso(raw)
            except Exception:
                continue
            if next_dt <= now:
                due.append((next_dt, plan))
        due.sort(key=lambda item: (-int(item[1].get("priority") or 0), item[0], item[1]["id"]))
        return due

    def _track_run_task(self, plan_id: str, task: asyncio.Task) -> None:
        """登记运行中的计划任务，完成时清理引用并记录未捕获异常。"""
        self._run_tasks[plan_id] = task

        def _on_done(done: asyncio.Task) -> None:
            if self._run_tasks.get(plan_id) is done:
                self._run_tasks.pop(plan_id, None)
            if done.cancelled():
                return
            exc = done.exception()
            if exc is not None:
                log.warning(
                    "拨测计划任务异常（%s）：%s",
                    plan_id[:8],
                    exc,
                    exc_info=(type(exc), exc, exc.__traceback__),
                )

        task.add_done_callback(_on_done)

    async def _dispatch_loop(self) -> None:
        """单一调度循环：按优先级并发启动到期计划，同一计划不并发执行。"""
        try:
            while self._loops:
                try:
                    now = now_local()
                    for plan in await self.repo.list_enabled():
                        if plan["id"] not in self._loops:
                            continue
                        if not plan.get("next_run_at"):
                            next_dt = self._compute_next(plan, now)
                            await self.repo.update(
                                plan["id"],
                                {"next_run_at": next_dt.isoformat(timespec="seconds") if next_dt else None},
                            )
                    for scheduled_at, plan in await self._due_plans(now_local()):
                        fresh = await self.repo.get(plan["id"])
                        if fresh is None or not fresh.get("enabled"):
                            continue
                        if fresh["id"] in self._busy:
                            continue
                        if fresh["id"] not in self._loops:
                            continue
                        existing = self._run_tasks.get(fresh["id"])
                        if existing is not None and not existing.done():
                            continue
                        task = asyncio.create_task(self._trigger(fresh, scheduled_at))
                        self._track_run_task(fresh["id"], task)
                except asyncio.CancelledError:
                    raise
                except Exception as exc:
                    log.warning("拨测计划调度循环异常：%s", exc, exc_info=True)
                await asyncio.sleep(DISPATCH_INTERVAL_SEC)
        except asyncio.CancelledError:
            raise

    async def _safe_update_run(self, run_id: str, patch: dict) -> None:
        """在取消上下文中也尽量落库（shield 避免被二次取消打断）。"""
        try:
            await asyncio.shield(self.repo.update_run(run_id, patch))
        except Exception:
            pass

    def _cancel_patch(self, plan_id: str, fallback_reason: str) -> dict:
        info = self._cancel_info.get(plan_id) or {}
        reason = info.get("cancel_reason") or fallback_reason
        return {
            "status": "cancelled",
            "finished_at": now_iso(),
            "reason": reason,
            "cancelled_by": info.get("cancelled_by") or "system",
            "cancel_reason": reason,
            "operator": info.get("operator") or "local",
        }

    async def _retry_wait(self, plan_id: str, run_id: str, seconds: int) -> None:
        """重试前的可取消等待；被取消时把该次尝试标记为 cancelled。"""
        try:
            if seconds:
                await asyncio.sleep(seconds)
        except asyncio.CancelledError:
            await self._safe_update_run(run_id, self._cancel_patch(plan_id, "重试等待期间被取消"))
            raise

    async def _trigger(self, plan: dict, scheduled_at: datetime, *, force: bool = False) -> None:
        plan_id = plan["id"]
        scheduled_iso = scheduled_at.isoformat(timespec="seconds")
        if plan_id in self._busy:
            await self._record_skip(plan, scheduled_iso, "上一轮计划尚未结束，本轮重叠跳过")
            await self._advance(plan, scheduled_at)
            return

        window_reason = self._in_maintenance_window(plan, now_local())
        if window_reason:
            await self._record_skip(plan, scheduled_iso, window_reason)
            await self._advance(plan, scheduled_at)
            return

        if not force:
            active_slots = plan.get("active_slots") or []
            if active_slots:
                slot = await self.calendar.now_slot()
                if slot not in active_slots:
                    reason = f"当前时段「{slot}」不在生效时段（{'、'.join(active_slots)}）内，本轮跳过"
                    await self.repo.update(plan_id, {"last_status": "skipped", "last_error": reason})
                    await self._advance(plan, scheduled_at)
                    return

        target_ids = await self._plan_target_ids(plan)
        if not target_ids:
            await self._record_skip(plan, scheduled_iso, "计划未关联模型目标")
            await self._advance(plan, scheduled_at)
            return

        self._busy.add(plan_id)
        statuses: list[str] = []
        errors: list[str] = []
        executed_count = 0
        try:
            strategy = await self.strategies.get(plan.get("strategy_id") or "")
            if strategy is None:
                reason = "关联的拨测策略不存在或已删除"
                ts = now_iso()
                for tid in target_ids:
                    await self.repo.add_run(
                        {
                            "plan_id": plan_id,
                            "target_id": tid,
                            "target_name": await self._target_name(tid),
                            "scheduled_at": scheduled_iso,
                            "started_at": ts,
                            "finished_at": ts,
                            "status": "failed",
                            "reason": reason,
                            "concurrency": int(plan.get("concurrency") or 1),
                            "time_slot": await self.calendar.now_slot(),
                        }
                    )
                await self.repo.update(
                    plan_id,
                    {
                        "last_run_at": ts,
                        "last_status": "failed",
                        "last_error": reason,
                    },
                )
                await self._notify_plan_failed(plan, reason)
            else:
                params = dict(strategy.get("params") or {})
                concurrency = int(params.get("concurrency") or plan.get("concurrency") or 1)
                params["concurrency"] = concurrency
                retry_max = max(0, int(plan.get("retry_max") or 0))
                retry_interval = max(0, int(plan.get("retry_interval_sec") or 0))
                for tid in target_ids:
                    target = await self.targets.get(tid)
                    if target is None:
                        ts = now_iso()
                        await self.repo.add_run(
                            {
                                "plan_id": plan_id,
                                "target_id": tid,
                                "target_name": "已删除目标",
                                "scheduled_at": scheduled_iso,
                                "started_at": ts,
                                "finished_at": ts,
                                "status": "skipped",
                                "reason": "模型目标不存在或已删除",
                                "concurrency": concurrency,
                                "time_slot": await self.calendar.now_slot(),
                            }
                        )
                        statuses.append("skipped")
                        continue

                    attempt = 0
                    while True:
                        attempt += 1
                        run = await self.repo.add_run(
                            {
                                "plan_id": plan_id,
                                "target_id": tid,
                                "target_name": target.get("name") or "",
                                "scheduled_at": scheduled_iso,
                                "started_at": now_iso(),
                                "status": "running",
                                "concurrency": concurrency,
                                "time_slot": await self.calendar.now_slot(),
                                "attempt": attempt,
                            }
                        )
                        self._current[plan_id] = run["id"]
                        self._current_meta[plan_id] = {
                            "plan_name": plan.get("name") or "",
                            "target_id": tid,
                            "target_name": target.get("name") or "",
                        }
                        try:
                            record = await self.dialer.run(tid, params, trigger_source="scheduled")
                            status = "success" if record.get("status") == "success" else record.get("status", "failed")
                            if status != "success" and attempt <= retry_max:
                                await self.repo.update_run(
                                    run["id"],
                                    {
                                        "status": status,
                                        "finished_at": now_iso(),
                                        "dial_record_id": record.get("id"),
                                        "time_slot": record.get("time_slot") or "",
                                        "reason": f"第 {attempt} 次尝试失败（{status}）",
                                    },
                                )
                                executed_count += 1
                                await self._retry_wait(plan_id, run["id"], retry_interval)
                                continue
                            await self.repo.update_run(
                                run["id"],
                                {
                                    "status": status,
                                    "finished_at": now_iso(),
                                    "dial_record_id": record.get("id"),
                                    "time_slot": record.get("time_slot") or "",
                                },
                            )
                            statuses.append(status)
                            executed_count += 1
                            break
                        except asyncio.CancelledError:
                            await self._safe_update_run(run["id"], self._cancel_patch(plan_id, "服务关闭或计划暂停"))
                            raise
                        except Exception as exc:
                            await self.repo.update_run(
                                run["id"],
                                {"status": "failed", "finished_at": now_iso(), "reason": str(exc)[:300]},
                            )
                            executed_count += 1
                            if attempt <= retry_max:
                                await self._retry_wait(plan_id, run["id"], retry_interval)
                                continue
                            statuses.append("failed")
                            errors.append(str(exc)[:300])
                            break

                executed = [s for s in statuses if s != "skipped"]
                if not executed:
                    aggregate = "skipped"
                elif all(s == "success" for s in executed):
                    aggregate = "success"
                elif any(s == "success" for s in executed):
                    aggregate = "partial"
                else:
                    aggregate = "failed"
                await self.repo.update(
                    plan_id,
                    {
                        "last_run_at": now_iso(),
                        "last_status": aggregate,
                        "last_error": errors[0] if errors else "",
                        "run_count": int(plan.get("run_count") or 0) + executed_count,
                    },
                )
                if aggregate == "failed":
                    await self._notify_plan_failed(plan, errors[0] if errors else "计划内全部目标执行失败")
                elif aggregate in ("success", "partial"):
                    self._failed_notified.discard(plan_id)
        except asyncio.CancelledError:
            try:
                await asyncio.shield(
                    self.repo.update(
                        plan_id,
                        {
                            "last_status": "cancelled",
                            "last_error": (self._cancel_info.get(plan_id) or {}).get("cancel_reason")
                            or "计划执行被取消",
                            "last_run_at": now_iso(),
                        },
                    )
                )
            except Exception:
                pass
            raise
        finally:
            self._busy.discard(plan_id)
            self._current.pop(plan_id, None)
            self._current_meta.pop(plan_id, None)
        fresh = await self.repo.get(plan_id)
        if fresh is not None:
            await self._advance(fresh, scheduled_at)

    async def _notify_plan_failed(self, plan: dict, reason: str) -> None:
        """计划执行失败主动通知（Webhook）；同一计划恢复或手动重跑成功前只推一次。"""
        if self.notify is None:
            return
        plan_id = str(plan.get("id") or "")
        if not plan_id or plan_id in self._failed_notified:
            return
        self._failed_notified.add(plan_id)
        if len(self._failed_notified) > 500:
            self._failed_notified = set(list(self._failed_notified)[-200:])
        body = (
            f"计划：{plan.get('name') or plan_id}\n"
            f"原因：{reason or '—'}\n"
            f"计划编号：{plan_id[:8]}\n"
            f"时间：{now_iso()}"
        )
        try:
            await self.notify.notify_event("plan", "拨测计划执行失败", body)
        except Exception as exc:
            log.warning("拨测计划失败通知异常：%s", exc)

    async def _record_skip(self, plan: dict, scheduled_iso: str, reason: str) -> None:
        target_ids = await self._plan_target_ids(plan)
        if not target_ids:
            target_ids = [plan.get("target_id") or ""]
        for tid in target_ids:
            await self.repo.add_run(
                {
                    "plan_id": plan["id"],
                    "target_id": tid,
                    "target_name": await self._target_name(tid),
                    "scheduled_at": scheduled_iso,
                    "status": "skipped",
                    "reason": reason,
                    "concurrency": int(plan.get("concurrency") or 1),
                }
            )
        await self.repo.update(
            plan["id"],
            {
                "last_status": "skipped",
                "last_error": reason,
                "skipped_count": int(plan.get("skipped_count") or 0) + 1,
            },
        )

    async def _record_missed(self, plan: dict, scheduled_iso: str, reason: str) -> None:
        target_ids = await self._plan_target_ids(plan)
        if not target_ids:
            target_ids = [plan.get("target_id") or ""]
        for tid in target_ids:
            await self.repo.add_run(
                {
                    "plan_id": plan["id"],
                    "target_id": tid,
                    "target_name": await self._target_name(tid),
                    "scheduled_at": scheduled_iso,
                    "status": "missed",
                    "reason": reason,
                    "concurrency": int(plan.get("concurrency") or 1),
                }
            )

    async def _advance(self, plan: dict, scheduled_at: datetime) -> None:
        """计算下一次触发；若已错过多个周期，记录 missed 并跳过（不补跑）。"""
        now = now_local()
        next_dt = self._compute_next(plan, max(scheduled_at, now))
        missed = 0
        while next_dt is not None and next_dt <= now and missed < MAX_MISSED_RECORDS:
            await self._record_missed(plan, next_dt.isoformat(timespec="seconds"), "执行耗时超过间隔或服务停止，错过触发不补跑")
            missed += 1
            next_dt = self._compute_next(plan, next_dt)
        update = {"next_run_at": next_dt.isoformat(timespec="seconds") if next_dt else None}
        if missed:
            update["missed_count"] = int(plan.get("missed_count") or 0) + missed
        await self.repo.update(plan["id"], update)
        if next_dt is None:
            await self.repo.update(plan["id"], {"enabled": False})

    # ---------------- 计划 CRUD ----------------
    async def create(self, payload: dict) -> dict:
        data = await self._validate(payload)
        plan = await self.repo.create(
            {
                **data,
                "id": uuid.uuid4().hex,
                "created_at": now_iso(),
                "updated_at": now_iso(),
            }
        )
        next_dt = self._compute_next(plan, now_local()) if plan.get("enabled") else None
        plan = await self.repo.update(
            plan["id"], {"next_run_at": next_dt.isoformat(timespec="seconds") if next_dt else None}
        )
        if plan and plan.get("enabled"):
            self._start_loop(plan["id"])
        return await self._public(plan or {})

    async def update(self, plan_id: str, payload: dict) -> dict:
        existing = await self.repo.get(plan_id)
        if existing is None:
            raise not_found("计划不存在")
        incoming = dict(payload)
        if "target_id" in incoming and not incoming.get("target_ids"):
            incoming["target_ids"] = [incoming["target_id"]]
        merged = {**existing, **incoming}
        data = await self._validate(merged, plan_id=plan_id)
        plan = await self.repo.update(plan_id, data)
        await self._stop_loop(plan_id)
        next_dt = self._compute_next(plan, now_local()) if plan and plan.get("enabled") else None
        plan = await self.repo.update(
            plan_id, {"next_run_at": next_dt.isoformat(timespec="seconds") if next_dt else None}
        )
        if plan and plan.get("enabled"):
            self._start_loop(plan_id)
        return await self._public(plan or {})

    async def delete(self, plan_id: str) -> dict:
        await self._stop_loop(plan_id)
        ok = await self.repo.delete(plan_id)
        if not ok:
            raise not_found("计划不存在")
        return {"ok": True}

    async def pause(self, plan_id: str) -> dict:
        plan = await self.repo.get(plan_id)
        if plan is None:
            raise not_found("计划不存在")
        await self._stop_loop(plan_id)
        plan = await self.repo.update(plan_id, {"enabled": False, "next_run_at": None, "last_status": "paused"})
        return await self._public(plan or {})

    async def resume(self, plan_id: str) -> dict:
        plan = await self.repo.get(plan_id)
        if plan is None:
            raise not_found("计划不存在")
        target_ids = plan.get("target_ids") or ([plan["target_id"]] if plan.get("target_id") else [])
        for other in await self.repo.list_enabled():
            if other["id"] == plan_id:
                continue
            other_targets = other.get("target_ids") or ([other.get("target_id")] if other.get("target_id") else [])
            if any(tid in other_targets for tid in target_ids):
                raise conflict(
                    f"该计划的模型目标已有其他启用中的计划「{other.get('name') or other['id'][:8]}」，请先暂停该计划。",
                    "PLAN_EXISTS",
                )
        next_dt = self._compute_next(plan, now_local())
        plan = await self.repo.update(
            plan_id,
            {
                "enabled": True,
                "next_run_at": next_dt.isoformat(timespec="seconds") if next_dt else None,
                "last_status": "resumed",
                "last_error": "",
            },
        )
        if plan:
            self._start_loop(plan_id)
        return await self._public(plan or {})

    async def run_now(self, plan_id: str) -> dict:
        plan = await self.repo.get(plan_id)
        if plan is None:
            raise not_found("计划不存在")
        existing = self._run_tasks.get(plan_id)
        if plan_id in self._busy or (existing is not None and not existing.done()):
            raise conflict("该计划正在执行中", "PLAN_BUSY")
        task = asyncio.create_task(self._trigger(plan, now_local(), force=True))
        self._track_run_task(plan_id, task)
        return {"ok": True, "plan_id": plan_id, "message": "已触发执行"}

    async def _cancel_running_round(self, plan_id: str) -> None:
        """取消该计划正在执行的轮次（仅影响该计划）。"""
        task = self._run_tasks.pop(plan_id, None)
        if task is None or task.done():
            return
        task.cancel()
        try:
            await asyncio.wait_for(asyncio.shield(task), timeout=2.0)
        except (asyncio.CancelledError, asyncio.TimeoutError, Exception):
            pass

    async def cancel(self, plan_id: str, payload: dict | None = None) -> dict:
        """停止当前运行轮次 / 暂停计划 / 停止并禁用。"""
        payload = payload if isinstance(payload, dict) else {}
        plan = await self.repo.get(plan_id)
        if plan is None:
            raise not_found("计划不存在")
        mode = str(payload.get("mode") or "stop_round")
        if mode not in CANCEL_MODES:
            raise bad_request("取消模式仅支持 stop_round / pause / disable", "INVALID_CANCEL_MODE")
        reason = str(payload.get("reason") or "")[:300]
        operator = str(payload.get("operator") or "local")[:64]
        cancelled_by = str(payload.get("cancelled_by") or "user")[:64]

        self._cancel_info[plan_id] = {
            "cancelled_by": cancelled_by,
            "cancel_reason": reason,
            "operator": operator,
        }
        try:
            await self._cancel_running_round(plan_id)

            patch: dict = {
                "cancel_reason": reason,
                "last_cancelled_at": now_iso(),
            }
            # 仅回写该计划自身未收尾/已被取消的运行记录，不影响其他计划
            rows, _ = await self.repo.list_runs(plan_id, limit=20, offset=0)
            for row in rows:
                status = row.get("status")
                if status == "running" or (status == "cancelled" and not row.get("cancelled_by")):
                    run_patch = {
                        "cancelled_by": cancelled_by,
                        "cancel_reason": reason,
                        "operator": operator,
                        "reason": reason or row.get("reason") or "",
                    }
                    if status == "running":
                        run_patch["status"] = "cancelled"
                        run_patch["finished_at"] = now_iso()
                    await self.repo.update_run(row["id"], run_patch)

            if mode == "pause":
                await self._stop_loop(plan_id)
                patch.update({"enabled": False, "next_run_at": None, "last_status": "paused"})
            elif mode == "disable":
                await self._stop_loop(plan_id)
                patch.update(
                    {
                        "enabled": False,
                        "next_run_at": None,
                        "last_status": "disabled",
                        "last_error": reason or "计划已停止并禁用",
                    }
                )
            else:
                patch["last_status"] = "cancelled"
                patch["last_error"] = reason or "计划执行被取消"
            plan = await self.repo.update(plan_id, patch)
        finally:
            self._cancel_info.pop(plan_id, None)
        out = await self._public(plan or {})
        out["cancel"] = {"mode": mode, "reason": reason, "operator": operator, "cancelled_by": cancelled_by}
        return out

    async def _stop_loop(self, plan_id: str) -> None:
        self._loops.pop(plan_id, None)
        await self._cancel_running_round(plan_id)
        if self._loops:
            return
        dispatcher = self._dispatcher
        self._dispatcher = None
        if dispatcher is None:
            return
        dispatcher.cancel()
        try:
            await dispatcher
        except (asyncio.CancelledError, Exception):
            pass

    # ---------------- 查询 ----------------
    async def _public(self, plan: dict, *, strategies_map: dict | None = None, targets_map: dict | None = None) -> dict:
        if not plan:
            return {}
        if targets_map is None:
            targets_map = {t["id"]: t for t in await self.targets.list()}
        if strategies_map is None:
            strategies_map = {s["id"]: s for s in await self.strategies.list()}
        out = dict(plan)
        target_ids = list(plan.get("target_ids") or [])
        if not target_ids and plan.get("target_id"):
            target_ids = [plan["target_id"]]
        out["target_ids"] = target_ids
        targets_out = []
        for tid in target_ids:
            target = targets_map.get(tid)
            targets_out.append(
                {
                    "id": tid,
                    "name": (target or {}).get("name") or "已删除目标",
                    "model": (target or {}).get("model") or "",
                    "missing": target is None,
                }
            )
        out["targets"] = targets_out
        strategy = strategies_map.get(plan.get("strategy_id") or "")
        if strategy is not None:
            out["strategy_name"] = strategy.get("name") or ""
            out["strategy"] = {
                "id": strategy["id"],
                "name": strategy.get("name") or "",
                "description": strategy.get("description") or "",
            }
            out["params"] = dict(strategy.get("params") or {})
        else:
            out["strategy_name"] = ""
            out["strategy"] = None
        params = out.get("params") or {}
        out["concurrency"] = int(params.get("concurrency") or plan.get("concurrency") or 1)
        out["active_slots"] = list(plan.get("active_slots") or [])
        out["daily_times"] = list(plan.get("daily_times") or [])
        out["weekly_days"] = [int(d) for d in (plan.get("weekly_days") or []) if str(d).strip() != ""]
        window = plan.get("maintenance_window") or {}
        out["maintenance_window"] = window if isinstance(window, dict) else {}
        out["retry_max"] = int(plan.get("retry_max") or 0)
        out["retry_interval_sec"] = int(
            plan.get("retry_interval_sec") if plan.get("retry_interval_sec") is not None else 60
        )
        out["priority"] = int(plan.get("priority") or 0)
        out["cancel_reason"] = plan.get("cancel_reason") or ""
        out["last_cancelled_at"] = plan.get("last_cancelled_at")
        out["running"] = plan["id"] in self._busy
        out["current_run_id"] = self._current.get(plan["id"])
        return out

    async def list(self) -> dict:
        plans = await self.repo.list()
        targets_map = {t["id"]: t for t in await self.targets.list()}
        strategies_map = {s["id"]: s for s in await self.strategies.list()}
        items = [
            await self._public(p, strategies_map=strategies_map, targets_map=targets_map)
            for p in plans
        ]
        return {"items": items, "time": await self.calendar.now_info()}

    async def get(self, plan_id: str) -> dict:
        plan = await self.repo.get(plan_id)
        if plan is None:
            raise not_found("计划不存在")
        return await self._public(plan)

    async def runs(self, plan_id: str, limit: int = 50, offset: int = 0) -> dict:
        plan = await self.repo.get(plan_id)
        if plan is None:
            raise not_found("计划不存在")
        items, total = await self.repo.list_runs(plan_id, limit=limit, offset=offset)
        return {"items": items, "total": total, "limit": limit, "offset": offset}

    def running_state(self) -> dict:
        running = []
        for plan_id, run_id in self._current.items():
            item = {"plan_id": plan_id, "run_id": run_id}
            item.update(self._current_meta.get(plan_id) or {})
            running.append(item)
        return {
            "plans": [plan_id for plan_id in self._loops.keys()],
            "running": running,
        }

    async def shutdown(self) -> None:
        dispatcher = self._dispatcher
        self._dispatcher = None
        self._loops.clear()
        run_tasks = list(self._run_tasks.values())
        self._run_tasks.clear()
        for task in run_tasks:
            task.cancel()
        if dispatcher is not None:
            dispatcher.cancel()
            try:
                await dispatcher
            except (asyncio.CancelledError, Exception):
                pass
        for task in run_tasks:
            try:
                await task
            except (asyncio.CancelledError, Exception):
                pass
