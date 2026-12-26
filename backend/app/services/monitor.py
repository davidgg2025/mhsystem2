from __future__ import annotations

import asyncio
import logging
import math
import statistics
import time
import uuid
from datetime import datetime, timedelta

from ..clients.openai_client import LLMClient
from ..clients.providers import target_profile
from ..clients.vllm_metrics import extract_vllm_snapshot
from ..core.errors import AppError, bad_request, not_found
from ..core.timeutil import now_iso, now_local, parse_hhmm
from ..repositories.monitor import MonitorRepository
from ..repositories.targets import TargetRepository
from .calendar_service import CalendarService
from .metrics import effective_slo
from .settings_service import SettingsService
from .ws import WsHub

log = logging.getLogger(__name__)

STATUS_HEALTHY = "healthy"
STATUS_DEGRADED = "degraded"
STATUS_ABNORMAL = "abnormal"
STATUS_OFFLINE = "offline"
STATUS_LEARNING = "learning"

STATUS_LABELS = {
    STATUS_HEALTHY: "健康",
    STATUS_DEGRADED: "亚健康",
    STATUS_ABNORMAL: "异常",
    STATUS_OFFLINE: "离线",
    STATUS_LEARNING: "学习中",
}


def _clamp(value: float, low: float = 0.0, high: float = 1.0) -> float:
    return max(low, min(high, value))


def _counter_delta(prev: dict, cur: dict, key: str) -> float | None:
    b, a = prev.get(key), cur.get(key)
    if b is None or a is None:
        return None
    try:
        b, a = float(b), float(a)
    except Exception:
        return None
    if not (math.isfinite(b) and math.isfinite(a)) or a < b:
        return None  # 计数器回退（vLLM 重启等）时跳过该窗口
    return a - b


def derive_load_metrics(prev_metrics: dict | None, prev_ts: str | None, metrics: dict, ts: str) -> dict:
    """用相邻样本的 /metrics 计数器增量派生实例调用量与吞吐，用于填补不存在的吞吐 gauge 并标注空闲。"""
    out: dict = {
        "window_sec": None,
        "prompt_tokens_delta": None,
        "generation_tokens_delta": None,
        "request_success_delta": None,
        "http_requests_delta": None,
        "prompt_tps": None,
        "generation_tps": None,
        "request_qps": None,
        "http_qps": None,
        "load_state": "unknown",
        "note": "",
    }
    if not prev_metrics or not prev_ts:
        out["note"] = "首次采样，暂无窗口增量"
        return out
    try:
        dt = (datetime.fromisoformat(ts) - datetime.fromisoformat(prev_ts)).total_seconds()
    except Exception:
        dt = None
    if not dt or dt <= 0:
        out["note"] = "时间窗口无效，跳过增量派生"
        return out
    out["window_sec"] = round(dt, 2)
    prompt_d = _counter_delta(prev_metrics, metrics, "prompt_tokens_total")
    gen_d = _counter_delta(prev_metrics, metrics, "generation_tokens_total")
    req_d = _counter_delta(prev_metrics, metrics, "request_success_total")
    http_d = _counter_delta(prev_metrics, metrics, "http_requests_total")
    out.update(
        {
            "prompt_tokens_delta": prompt_d,
            "generation_tokens_delta": gen_d,
            "request_success_delta": req_d,
            "http_requests_delta": http_d,
        }
    )
    if prompt_d is not None:
        out["prompt_tps"] = round(prompt_d / dt, 3)
    if gen_d is not None:
        out["generation_tps"] = round(gen_d / dt, 3)
    if req_d is not None:
        out["request_qps"] = round(req_d / dt, 4)
    if http_d is not None:
        out["http_qps"] = round(http_d / dt, 4)
    signals = [d for d in (prompt_d, gen_d, req_d, http_d) if d is not None]
    if not signals:
        out["note"] = "计数器回退或未提供（可能 vLLM 重启），本窗口不判定负载"
    elif any(d > 0 for d in signals):
        out["load_state"] = "active"
    else:
        out["load_state"] = "idle"
        out["note"] = "窗口内无新增调用"
    return out


def compute_health_score(
    *,
    health_ok: bool | None,
    health_latency_ms: float | None,
    metrics: dict,
    slo: dict,
    inference_ok: bool | None = None,
    throughput_history: list[float] | None = None,
    learning: bool = False,
    load: dict | None = None,
) -> dict:
    """健康评分：可用性 25 / 延迟 25 / 服务端压力 20 / 错误 15 / 吞吐稳定性 15。

    缺失维度不臆断，按可用维度权重归一化并标注「数据不足」；学习期不评分。
    """
    dimensions: list[dict] = []

    def add_dim(key: str, label: str, weight: float, score: float | None, value, note: str = "") -> None:
        dimensions.append(
            {
                "key": key,
                "label": label,
                "weight": weight,
                "score": None if score is None else round(score, 2),
                "value": value,
                "note": note or ("数据不足" if score is None else ""),
            }
        )

    add_dim(
        "availability",
        "可用性",
        25,
        None if health_ok is None else (25.0 if health_ok else 0.0),
        health_ok,
        "" if health_ok is not None else "未获取到 /health 探活结果",
    )
    if health_ok is False:
        # 探活失败时耗时只反映失败多快，不代表服务延迟，不能拿来给延迟维度打分
        add_dim("latency", "延迟", 25, None, None, "探活失败，延迟不计分")
    elif health_latency_ms is None:
        add_dim("latency", "延迟", 25, None, None, "未获取到探活/推理延迟")
    else:
        ratio = _clamp((float(health_latency_ms) - 200.0) / (2000.0 - 200.0))
        add_dim("latency", "延迟", 25, 25.0 * (1 - ratio), round(float(health_latency_ms), 2), f"探活延迟 {float(health_latency_ms):.1f}ms")

    kv = metrics.get("kv_cache_usage_perc")
    waiting = metrics.get("num_requests_waiting")
    kv_max = float(slo.get("kv_cache_usage_max", 0.9)) or 0.9
    queue_max = float(slo.get("queue_max", 10)) or 10
    pressure_parts = []
    if kv is not None:
        pressure_parts.append(float(kv) / kv_max)
    if waiting is not None:
        pressure_parts.append(float(waiting) / queue_max)
    if not pressure_parts:
        add_dim("pressure", "服务端压力", 20, None, None, "未提供 KV Cache / 排队指标")
    else:
        worst = max(pressure_parts)
        add_dim(
            "pressure",
            "服务端压力",
            20,
            20.0 * (1 - _clamp(worst)),
            {"kv_cache_usage_perc": kv, "num_requests_waiting": waiting},
            f"KV Cache {kv if kv is None else round(float(kv), 4)} / 排队 {waiting}",
        )

    if inference_ok is None:
        add_dim("errors", "错误", 15, None, None, "未进行推理探活，无法获取错误样本")
    else:
        add_dim("errors", "错误", 15, 15.0 if inference_ok else 0.0, inference_ok, "推理探活成功" if inference_ok else "推理探活失败")

    history = [float(x) for x in (throughput_history or []) if x is not None]
    if len(history) < 3:
        add_dim("stability", "吞吐稳定性", 15, None, None, "吞吐样本不足（至少 3 个）")
    else:
        mean = statistics.fmean(history)
        if mean <= 0:
            add_dim("stability", "吞吐稳定性", 15, None, None, "服务端未提供生成吞吐")
        else:
            cv = statistics.pstdev(history) / mean
            add_dim(
                "stability",
                "吞吐稳定性",
                15,
                15.0 * (1 - _clamp((cv - 0.05) / 0.45)),
                round(cv, 4),
                f"吞吐变异系数 {cv * 100:.1f}%",
            )

    available = [d for d in dimensions if d["score"] is not None]
    total_weight = sum(d["weight"] for d in available)
    score = None
    if available and total_weight > 0:
        raw = sum((d["score"] or 0) for d in available)
        score = round(raw / total_weight * 100.0, 2)
        score = max(0.0, min(100.0, score))
    missing = [d["label"] for d in dimensions if d["score"] is None]
    notes = []
    if missing:
        notes.append("数据不足的维度已从评分中剔除并归一化：" + "、".join(missing))
    if learning:
        notes.append("冷启动学习期：样本积累中，暂不评分、不生成劣化事件。")
    if load and load.get("load_state") == "idle":
        notes.append("实例空闲：采样窗口内无新增调用，吞吐稳定性维度不参与评分（避免空载误判）。")
    return {
        "score": None if learning else score,
        "dimensions": dimensions,
        "weights": {
            "availability": 25,
            "latency": 25,
            "pressure": 20,
            "errors": 15,
            "stability": 15,
        },
        "missing": missing,
        "learning": learning,
        "load": load or {},
        "notes": notes,
    }


def decide_status(*, score: float | None, health_ok: bool | None, consecutive_failures: int, learning: bool) -> str:
    if learning:
        return STATUS_LEARNING
    if consecutive_failures >= 3 or health_ok is False:
        return STATUS_OFFLINE
    if score is None:
        return STATUS_LEARNING
    if score < 60:
        return STATUS_ABNORMAL
    if score < 80:
        return STATUS_DEGRADED
    return STATUS_HEALTHY


# 新增监测健康阈值只在「监测设置」中维护（目标 SLO 表单未暴露这些字段），始终以全局设置为准
MONITOR_GLOBAL_THRESHOLD_KEYS = (
    "running_max",
    "ttft_avg_max_ms",
    "itl_avg_max_ms",
    "e2e_avg_max_ms",
    "prefix_cache_hit_min_pct",
)


def monitor_slo(default: dict | None, target_slo: dict | None = None) -> dict:
    """监测用有效阈值：KV/排队沿用目标级 SLO 覆盖；新增健康阈值取全局监测设置。"""
    default = default or {}
    merged = effective_slo(default, target_slo or {})
    for key in MONITOR_GLOBAL_THRESHOLD_KEYS:
        value = default.get(key)
        merged[key] = value if value is not None else 0
    return merged


CHART_METRIC_KEYS = (
    "num_requests_running",
    "num_requests_waiting",
    "kv_cache_usage_perc",
    "avg_generation_throughput_toks_per_s",
    "generation_tps",
    "request_qps",
    "ttft_avg_s",
    "ttft_p95_s",
    "itl_avg_s",
    "itl_p95_s",
    "e2e_latency_avg_s",
    "e2e_p95_s",
    "tpot_avg_s",
    "prompt_tokens_avg",
    "generation_tokens_avg",
    "iteration_tokens_avg",
    "prefix_cache_hit_rate_pct",
    "request_success_total",
    "preemptions_total",
    "external_cache_hits_total",
    "mm_cache_hits_total",
    "http_requests_total",
    "http_duration_avg_s",
    "process_rss_bytes",
    "open_fds",
    "engine_sleep_state",
    "cache_block_size",
)


def _metric_num(value) -> float | None:
    if value is None or isinstance(value, bool):
        return None
    try:
        num = float(value)
    except (TypeError, ValueError):
        return None
    return num if math.isfinite(num) else None


def _first_num(*values):
    for value in values:
        num = _metric_num(value)
        if num is not None:
            return num
    return None


def chart_metrics(sample: dict) -> dict:
    """把一次采样整理成可绘制趋势的统一扁平指标（缺失为 None，不冒充 0）。"""
    metrics = sample.get("metrics") or {}
    derived = sample.get("derived") or {}
    server = derived.get("server") or {}
    hist = server.get("histograms") or {}
    proc = server.get("process") or {}
    http = server.get("http") or {}

    def h(name: str, stat: str):
        return _metric_num((hist.get(name) or {}).get(stat))

    return {
        "num_requests_running": _metric_num(metrics.get("num_requests_running")),
        "num_requests_waiting": _metric_num(metrics.get("num_requests_waiting")),
        "kv_cache_usage_perc": _metric_num(metrics.get("kv_cache_usage_perc")),
        "avg_generation_throughput_toks_per_s": _metric_num(metrics.get("avg_generation_throughput_toks_per_s")),
        "generation_tps": _first_num(derived.get("generation_tps"), metrics.get("avg_generation_throughput_toks_per_s")),
        "request_qps": _metric_num(derived.get("request_qps")),
        "ttft_avg_s": _first_num(metrics.get("ttft_avg_s"), h("time_to_first_token_seconds", "avg")),
        "ttft_p95_s": h("time_to_first_token_seconds", "p95"),
        "itl_avg_s": _first_num(metrics.get("itl_avg_s"), h("inter_token_latency_seconds", "avg")),
        "itl_p95_s": h("inter_token_latency_seconds", "p95"),
        "e2e_latency_avg_s": _first_num(metrics.get("e2e_latency_avg_s"), h("e2e_request_latency_seconds", "avg")),
        "e2e_p95_s": h("e2e_request_latency_seconds", "p95"),
        "tpot_avg_s": _first_num(
            metrics.get("time_per_output_token_avg_s"),
            metrics.get("request_time_per_output_token_avg_s"),
            h("time_per_output_token_seconds", "avg"),
        ),
        "prompt_tokens_avg": _metric_num(metrics.get("request_prompt_tokens_avg")),
        "generation_tokens_avg": _metric_num(metrics.get("request_generation_tokens_avg")),
        "iteration_tokens_avg": _metric_num(metrics.get("iteration_tokens_avg")),
        "prefix_cache_hit_rate_pct": _metric_num(metrics.get("prefix_cache_hit_rate_pct")),
        "request_success_total": _metric_num(metrics.get("request_success_total")),
        "preemptions_total": _metric_num(metrics.get("num_preemptions_total")),
        "external_cache_hits_total": _metric_num(metrics.get("external_prefix_cache_hits_total")),
        "mm_cache_hits_total": _metric_num(metrics.get("mm_cache_hits_total")),
        "http_requests_total": _metric_num(metrics.get("http_requests_total")),
        "http_duration_avg_s": _first_num(
            http.get("request_duration_avg_s"),
            metrics.get("http_request_duration_avg_s"),
        ),
        "process_rss_bytes": _first_num(
            proc.get("resident_memory_bytes"),
            metrics.get("process_resident_memory_bytes"),
        ),
        "open_fds": _first_num(proc.get("open_fds"), metrics.get("process_open_fds")),
        "engine_sleep_state": _metric_num(metrics.get("engine_sleep_state")),
        "cache_block_size": _metric_num(metrics.get("cache_block_size")),
    }


def sample_point(sample: dict) -> dict:
    """采样行 → 前端使用的扁平要点（历史曲线与事件触发现场共用同一口径）。"""
    metrics = sample.get("metrics") or {}
    derived = sample.get("derived") or {}
    point = {
        "ts": sample.get("ts"),
        "score": sample.get("score"),
        "status": sample.get("status"),
        "health_ok": sample.get("health_ok"),
        "health_latency_ms": sample.get("health_latency_ms"),
        "during_stress": sample.get("during_stress"),
        "time_slot": sample.get("time_slot"),
        "queue_time_avg_s": derived.get("queue_time_avg_s", metrics.get("request_queue_time_avg_s")),
        "load_state": derived.get("load_state"),
    }
    point.update(chart_metrics(sample))
    return point


def rollup_point(row: dict) -> dict:
    """分钟聚合行（monitor_rollups）→ 与 sample_point 对齐的趋势点。"""
    metrics = row.get("metrics") or {}
    point = {
        "ts": row.get("bucket") or row.get("ts"),
        "score": row.get("avg_score"),
        "min_score": row.get("min_score"),
        "max_score": row.get("max_score"),
        "sample_count": row.get("sample_count"),
        "health_ok_ratio": row.get("health_ok_ratio"),
        "health_latency_ms": row.get("health_latency_ms"),
        "during_stress": bool(row.get("during_stress")),
        "status": None,
    }
    for key in CHART_METRIC_KEYS:
        point[key] = _metric_num(metrics.get(key))
    return point


class MonitorManager:
    """常态健康监测：按配置间隔采样 /health 与 /metrics，计算健康分、记录异常事件。"""

    def __init__(
        self,
        *,
        repo: MonitorRepository,
        targets: TargetRepository,
        settings: SettingsService,
        calendar: CalendarService,
        hub: WsHub | None = None,
        incidents=None,
    ):
        self.repo = repo
        self.targets = targets
        self.settings = settings
        self.calendar = calendar
        self.hub = hub or WsHub()
        self.incidents = incidents
        self._loops: dict[str, asyncio.Task] = {}
        self._state: dict[str, dict] = {}
        self._config = {
            "interval_sec": 15,
            "inference_probe_sec": 30,
            "learning_samples": 10,
            "active_start": "00:00",
            "active_end": "23:59",
            "targets": [],
            "auto_start": False,
        }
        self._last_rollup: dict[str, str] = {}
        self._started_at: str | None = None
        # 同一目标的采样串行化：手动采样与后台循环并发时，避免“先查后建”产生重复开放事件
        self._sample_locks: dict[str, asyncio.Lock] = {}

    def _lock_for(self, target_id: str) -> asyncio.Lock:
        lock = self._sample_locks.get(target_id)
        if lock is None:
            lock = asyncio.Lock()
            self._sample_locks[target_id] = lock
        return lock

    # ---------------- 配置与状态 ----------------
    async def refresh_config(self) -> dict:
        s = await self.settings.all()
        self._config = {
            "interval_sec": max(5, int(s.get("monitoring_interval_sec", 15))),
            "inference_probe_sec": int(s.get("monitor_inference_probe_sec", 30)),
            "learning_samples": int(s.get("monitor_learning_samples", 10)),
            "active_start": s.get("monitor_active_start", "00:00"),
            "active_end": s.get("monitor_active_end", "23:59"),
            "targets": list(s.get("monitor_targets") or []),
            "auto_start": bool(s.get("monitor_auto_start", False)),
        }
        return self._config

    @property
    def running_targets(self) -> list[str]:
        return sorted(self._loops.keys())

    def status(self) -> dict:
        now = now_local()
        in_active = self._in_active_window(now)
        return {
            "running": bool(self._loops),
            "started_at": self._started_at,
            "interval_sec": self._config["interval_sec"],
            "inference_probe_sec": self._config["inference_probe_sec"],
            "learning_samples": self._config["learning_samples"],
            "active_window": f"{self._config['active_start']}–{self._config['active_end']}",
            "in_active_window": in_active,
            "configured_targets": self._config["targets"],
            "running_targets": self.running_targets,
            "auto_start": self._config["auto_start"],
            "targets": {
                target_id: {
                    "status": state.get("status"),
                    "score": state.get("score"),
                    "last_sample_at": state.get("last_sample_at"),
                    "consecutive_failures": state.get("consecutive_failures", 0),
                    "sample_count": state.get("sample_count", 0),
                }
                for target_id, state in self._state.items()
            },
        }

    def _in_active_window(self, now=None) -> bool:
        now = now or now_local()
        try:
            start = parse_hhmm(self._config["active_start"])
            end = parse_hhmm(self._config["active_end"])
        except Exception:
            return True
        current = now.time()
        if start <= end:
            return start <= current < end
        return current >= start or current < end

    async def auto_start(self) -> None:
        await self.refresh_config()
        if self._config["auto_start"] and self._config["targets"]:
            try:
                await self.start(self._config["targets"])
            except AppError as exc:
                log.warning("自动开启监测失败：%s", exc.message)
            except Exception as exc:
                log.warning("自动开启监测异常：%s", exc)

    async def start(self, target_ids: list[str] | None = None) -> dict:
        await self.refresh_config()
        ids = list(dict.fromkeys(str(x) for x in (target_ids if target_ids is not None else self._config["targets"])))
        if not ids:
            raise bad_request("请先选择需要监测的目标", "MONITOR_NO_TARGET")
        started = []
        missing: list[str] = []
        valid_ids: list[str] = []
        for target_id in ids:
            target = await self.targets.get(target_id)
            if target is None:
                missing.append(target_id)
                continue
            valid_ids.append(target_id)
            if target_id in self._loops:
                continue
            async with self._lock_for(target_id):
                await self._ensure_state(target)
            self._loops[target_id] = asyncio.create_task(self._loop(target_id))
            started.append(target_id)
        if not valid_ids:
            raise not_found(f"目标不存在：{'、'.join(missing)}")
        self._started_at = self._started_at or now_iso()
        self._config["targets"] = valid_ids
        await self.settings.update({"monitor_targets": valid_ids})
        return {"ok": True, "started": started, "running_targets": self.running_targets, "missing": missing}

    async def stop(self, target_ids: list[str] | None = None) -> dict:
        ids = [str(x) for x in (target_ids if target_ids is not None else list(self._loops.keys()))]
        stopped = []
        for target_id in ids:
            task = self._loops.pop(target_id, None)
            if task is None:
                continue
            task.cancel()
            try:
                await task
            except (asyncio.CancelledError, Exception):
                pass
            stopped.append(target_id)
        if not self._loops:
            self._started_at = None
            await self.settings.update({"monitor_targets": []})
            self._config["targets"] = []
        return {"ok": True, "stopped": stopped, "running_targets": self.running_targets}

    async def _ensure_state(self, target: dict) -> dict:
        target_id = target["id"]
        state = self._state.get(target_id)
        if state is None:
            recent = await self.repo.list_samples(target_id=target_id, limit=50, order="desc")
            history = []
            for sample in reversed(recent[-10:]):
                m = sample.get("metrics") or {}
                d = sample.get("derived") or {}
                value = m.get("avg_generation_throughput_toks_per_s")
                if value is None:
                    value = d.get("generation_tps")
                if value is not None:
                    history.append(float(value))
            latest = recent[0] if recent else None
            state = {
                "status": None,
                "score": None,
                "consecutive_failures": 0,
                "sample_count": await self.repo.count_samples(target_id),
                "throughput_history": history[-10:],
                "last_sample_at": None,
                "last_metrics": (latest or {}).get("metrics") or {},
                "last_ts": (latest or {}).get("ts"),
                "open_events": {},
                "last_inference_at": 0.0,
                "name": target.get("name", ""),
            }
            self._state[target_id] = state
        return state

    async def _loop(self, target_id: str) -> None:
        deleted = False
        try:
            while True:
                try:
                    target = await self.targets.get(target_id)
                except asyncio.CancelledError:
                    raise
                except Exception as exc:
                    log.warning("监测循环读取目标失败（%s）：%s", target_id, exc)
                    await asyncio.sleep(self._config["interval_sec"])
                    continue
                if target is None:
                    deleted = True
                    break
                async with self._lock_for(target_id):
                    state = await self._ensure_state(target)
                    if self._in_active_window():
                        try:
                            await self._sample(target, state)
                        except asyncio.CancelledError:
                            raise
                        except Exception as exc:
                            log.warning("监测采样失败（%s）：%s", target_id, exc)
                await asyncio.sleep(self._config["interval_sec"])
        except asyncio.CancelledError:
            raise
        finally:
            # 注册表里仍是本次任务时才移除，避免误删刚重启的新循环
            if self._loops.get(target_id) is asyncio.current_task():
                self._loops.pop(target_id, None)
            if deleted:
                self._state.pop(target_id, None)
                self._last_rollup.pop(target_id, None)
                remaining = [tid for tid in self._config.get("targets", []) if tid != target_id]
                self._config["targets"] = remaining
                if self.settings is not None:
                    try:
                        await self.settings.update({"monitor_targets": remaining})
                    except Exception as exc:
                        log.warning("清理已删除目标的监测配置失败：%s", exc)
            if not self._loops:
                self._started_at = None

    async def _sample(self, target: dict, state: dict) -> dict:
        target_id = target["id"]
        client = LLMClient(target, timeout_override=min(float(target.get("timeout_sec") or 30), 15.0))
        sample: dict = {"target_id": target_id, "ts": now_iso(), "during_stress": False}
        try:
            # /health 与 /metrics 互相独立：并发探测，避免一次采样串行等待两段超时
            profile = target_profile(target)
            use_health = bool(profile.get("supports_health"))
            metrics_on = bool(target.get("metrics_enabled", True))
            if use_health and metrics_on:
                health, probe = await asyncio.gather(
                    client.probe_health(), client.probe_metrics(timeout=2.0)
                )
            elif use_health:
                health = await client.probe_health()
                probe = None
            else:
                # 无 /health 的 OpenAI 兼容服务：用 /v1/models 作为存活探测
                if metrics_on:
                    models_probe, probe = await asyncio.gather(
                        client.probe_models(), client.probe_metrics(timeout=2.0)
                    )
                else:
                    models_probe = await client.probe_models()
                    probe = None
                health = {
                    "ok": bool(models_probe.get("ok")),
                    "latency_ms": models_probe.get("latency_ms"),
                    "error": models_probe.get("error"),
                }
            sample["health_ok"] = bool(health.get("ok"))
            sample["health_latency_ms"] = health.get("latency_ms")
            metrics: dict = {}
            snapshot: dict = {}
            if probe is not None and probe.get("ok"):
                snapshot = await asyncio.to_thread(
                    extract_vllm_snapshot,
                    probe.get("text") or "",
                    target.get("model"),
                    compact=True,
                )
                metrics = snapshot.get("metrics") or {}
            sample["metrics"] = metrics
            inference_due = (
                self._config["inference_probe_sec"] > 0
                and time.monotonic() - float(state.get("last_inference_at") or 0) >= self._config["inference_probe_sec"]
            )
            inference_ok = None
            if inference_due:
                t0 = time.monotonic()
                result = await client.chat(
                    [{"role": "user", "content": "健康探活：请回复 OK"}],
                    stream=False,
                    max_tokens=4,
                    temperature=0.0,
                    ignore_eos=True,
                )
                inference_ok = bool(result.get("success"))
                sample["inference_ok"] = inference_ok
                sample["inference_latency_ms"] = round((time.monotonic() - t0) * 1000, 2)
                state["last_inference_at"] = time.monotonic()
            load = derive_load_metrics(state.get("last_metrics"), state.get("last_ts"), metrics, sample["ts"])
            throughput = metrics.get("avg_generation_throughput_toks_per_s")
            if throughput is None and load.get("load_state") == "active":
                throughput = load.get("generation_tps")
            history = list(state.get("throughput_history") or [])
            if throughput is not None:
                history.append(float(throughput))
                history = history[-10:]
                state["throughput_history"] = history
            slo = monitor_slo((await self.settings.all()).get("default_slo") or {}, target.get("slo") or {})
            sample_count = int(state.get("sample_count") or 0) + 1
            learning = sample_count < self._config["learning_samples"]
            score_info = compute_health_score(
                health_ok=sample["health_ok"],
                health_latency_ms=sample.get("health_latency_ms"),
                metrics=metrics,
                slo=slo,
                inference_ok=inference_ok,
                throughput_history=history,
                learning=learning,
                load=load,
            )
            if sample["health_ok"]:
                state["consecutive_failures"] = 0
            else:
                state["consecutive_failures"] = int(state.get("consecutive_failures") or 0) + 1
            status = decide_status(
                score=score_info["score"],
                health_ok=sample["health_ok"],
                consecutive_failures=state["consecutive_failures"],
                learning=learning,
            )
            sample["score"] = score_info["score"]
            sample["score_detail"] = score_info
            sample["status"] = status
            sample["derived"] = {
                "kv_cache_usage_perc": metrics.get("kv_cache_usage_perc"),
                "num_requests_waiting": metrics.get("num_requests_waiting"),
                "num_requests_running": metrics.get("num_requests_running"),
                "avg_generation_throughput_toks_per_s": throughput,
                "load_state": load.get("load_state"),
                "window_sec": load.get("window_sec"),
                "prompt_tokens_delta": load.get("prompt_tokens_delta"),
                "generation_tokens_delta": load.get("generation_tokens_delta"),
                "request_success_delta": load.get("request_success_delta"),
                "http_requests_delta": load.get("http_requests_delta"),
                "prompt_tps": load.get("prompt_tps"),
                "generation_tps": load.get("generation_tps"),
                "request_qps": load.get("request_qps"),
                "http_qps": load.get("http_qps"),
                "load_note": load.get("note") or "",
                # 精简版 /metrics 全量快照（直方图分位数、分组、缓存配置、进程/HTTP、未识别族）
                "server": snapshot,
            }
            sample["time_slot"] = await self.calendar.now_slot()
            saved = await self.repo.add_sample(sample)
            state["sample_count"] = sample_count
            state["score"] = score_info["score"]
            state["last_sample_at"] = sample["ts"]
            state["last_metrics"] = metrics
            state["last_ts"] = sample["ts"]
            previous_status = state.get("status")
            state["status"] = status
            await self._handle_events(target, state, sample, score_info, previous_status, slo)
            await self._maybe_rollup(target_id, sample["ts"])
            if self.hub is not None:
                await self.hub.broadcast(
                    {
                        "type": "monitor",
                        "target_id": target_id,
                        "data": {
                            "sample": saved,
                            "status": status,
                            "score": score_info["score"],
                            "status_label": STATUS_LABELS.get(status, status),
                        },
                    },
                    channels=[f"target:{target_id}", "monitor"],
                )
            return saved
        finally:
            await client.close()

    # ---------------- 事件 ----------------
    async def _sync_incident(self, event: dict, target: dict, sample: dict, detail: dict) -> None:
        """把监测事件接入异常闭环；失败不影响监测主流程。"""
        if self.incidents is None:
            return
        try:
            await self.incidents.ingest_monitor_event(
                event=event, target=target, sample=sample, detail=detail
            )
        except Exception:
            pass

    async def _notify_incident_closed(self, event_id: str, reason: str) -> None:
        if self.incidents is None:
            return
        try:
            await self.incidents.note_monitor_event_closed(event_id, reason)
        except Exception:
            pass

    async def _handle_events(self, target: dict, state: dict, sample: dict, score_info: dict, previous_status: str | None, slo: dict) -> None:
        target_id = target["id"]
        open_events: dict = state.setdefault("open_events", {})
        status = sample["status"]
        learning = bool(score_info.get("learning"))
        now = sample["ts"]
        during_stress = bool(sample.get("during_stress"))

        async def open_event(kind: str, severity: str, title: str, detail: dict) -> None:
            # 去重改为以库中未关闭事件为准，内存字典仅作加速缓存（进程重启后仍可接续）
            event = None
            cached_id = open_events.get(kind)
            if cached_id:
                event = await self.repo.get_event(cached_id)
            if event is None:
                event = await self.repo.open_event(target_id, kind)
            if event is not None and event.get("status") == "open":
                open_events[kind] = event["id"]
                await self._sync_incident(event, target, sample, detail)
                return
            event = await self.repo.create_event(
                {
                    "target_id": target_id,
                    "target_name": target.get("name", ""),
                    "kind": kind,
                    "severity": severity,
                    "status": "open",
                    "title": title,
                    "detail": detail,
                    "started_at": now,
                    "during_stress": during_stress,
                    "time_slot": sample.get("time_slot", ""),
                }
            )
            open_events[kind] = event["id"]
            await self._sync_incident(event, target, sample, detail)

        async def close_event(kind: str, reason: str) -> None:
            event_id = open_events.pop(kind, None)
            if not event_id:
                existing_event = await self.repo.open_event(target_id, kind)
                event_id = (existing_event or {}).get("id")
            if not event_id:
                return
            event = await self.repo.get_event(event_id)
            if event is None:
                return
            if event.get("status") == "closed":
                # 已由人工处置关闭的事件不再重复收尾，避免改写关闭时间与重复记录恢复
                return
            started = event.get("started_at") or now
            try:
                from ..core.timeutil import parse_iso

                duration = max(0, int((parse_iso(now) - parse_iso(started)).total_seconds()))
            except Exception:
                duration = None
            await self.repo.update_event(
                event_id,
                {"status": "closed", "ended_at": now, "duration_sec": duration, "title": f"{event.get('title')}（已恢复）", "detail": {**event.get("detail", {}), "close_reason": reason}},
            )
            await self._notify_incident_closed(event_id, reason)

        if learning:
            return

        if status == STATUS_OFFLINE:
            # 离线是「健康状态异常」的最严重情形，两者不得各开一条，否则一次离线产生两条异常。
            # 若此前已有开放中的 status 异常（abnormal → offline 的升级路径），先收拢为离线异常。
            if "status" in open_events:
                await close_event("status", "状态升级为离线，已合并至「目标离线」异常")
            await open_event(
                "offline",
                "critical",
                "目标离线",
                {
                    "consecutive_failures": state.get("consecutive_failures"),
                    "score": score_info.get("score"),
                    "previous_status": previous_status,
                },
            )
        else:
            if "offline" in open_events:
                await close_event("offline", f"探活恢复，当前状态：{STATUS_LABELS.get(status, status)}")
                await self.repo.create_event(
                    {
                        "target_id": target_id,
                        "target_name": target.get("name", ""),
                        "kind": "recover",
                        "severity": "info",
                        "status": "closed",
                        "title": "目标已恢复在线",
                        "detail": {"status": status, "score": score_info.get("score")},
                        "started_at": now,
                        "ended_at": now,
                        "duration_sec": 0,
                        "during_stress": during_stress,
                        "time_slot": sample.get("time_slot", ""),
                    }
                )

        # 离线已由上面的 offline 异常表达，此处不再重复开 status 异常（一次离线只报一条）
        if status == STATUS_ABNORMAL:
            await open_event(
                "status",
                "warning",
                f"健康状态异常：{STATUS_LABELS.get(status, status)}",
                {"score": score_info.get("score"), "previous_status": previous_status},
            )
        elif status in (STATUS_HEALTHY, STATUS_DEGRADED):
            # 恢复到健康时必须收掉 status 异常；close_event 在无开放事件时会自行 return，
            # 这里不再用内存字典预判，避免历史遗留的开放 status 异常残留（如离线合并期间关闭遗漏）。
            if status == STATUS_HEALTHY:
                await close_event("status", "健康分恢复到正常范围")

        metrics = sample.get("metrics") or {}
        kv = metrics.get("kv_cache_usage_perc")
        kv_max = float(slo.get("kv_cache_usage_max", 0.9)) or 0.9
        if kv is not None and float(kv) >= kv_max:
            await open_event(
                "threshold_kv",
                "warning",
                "KV Cache 使用率超过阈值",
                {"kv_cache_usage_perc": kv, "threshold": kv_max},
            )
        else:
            # 不依赖内存缓存预判：进程重启后 open_events 为空，但库里可能仍有开放事件；
            # close_event 在无开放事件时会自行 return。
            await close_event("threshold_kv", "KV Cache 使用率回落到阈值以下")

        waiting = metrics.get("num_requests_waiting")
        queue_max = float(slo.get("queue_max", 10)) or 10
        if waiting is not None and float(waiting) > queue_max:
            await open_event(
                "threshold_queue",
                "warning",
                "排队请求数超过阈值",
                {"num_requests_waiting": waiting, "threshold": queue_max},
            )
        else:
            await close_event("threshold_queue", "排队请求数回落到阈值以下")

        # 其余服务端指标健康阈值：0 表示不启用，启用后超过阈值产生告警、回落自动关闭
        server = (sample.get("derived") or {}).get("server") or {}
        hist = server.get("histograms") or {}

        def hist_avg(name: str):
            return _metric_num((hist.get(name) or {}).get("avg"))

        async def check_max_threshold(kind: str, metric_key: str, title: str, value, limit, close_reason: str) -> None:
            if limit > 0 and value is not None and float(value) > limit:
                await open_event(kind, "warning", title, {metric_key: value, "threshold": limit})
            else:
                await close_event(kind, close_reason)

        running = _metric_num(metrics.get("num_requests_running"))
        await check_max_threshold(
            "threshold_running", "num_requests_running", "运行中请求数超过阈值", running,
            float(slo.get("running_max", 0) or 0), "运行中请求数回落到阈值以下",
        )

        ttft_s = _first_num(metrics.get("ttft_avg_s"), hist_avg("time_to_first_token_seconds"))
        ttft_ms = round(ttft_s * 1000, 2) if ttft_s is not None else None
        await check_max_threshold(
            "threshold_ttft", "ttft_avg_ms", "TTFT 均值超过阈值", ttft_ms,
            float(slo.get("ttft_avg_max_ms", 0) or 0), "TTFT 均值回落到阈值以下",
        )

        itl_s = _first_num(metrics.get("itl_avg_s"), hist_avg("inter_token_latency_seconds"))
        itl_ms = round(itl_s * 1000, 2) if itl_s is not None else None
        await check_max_threshold(
            "threshold_itl", "itl_avg_ms", "ITL 均值超过阈值", itl_ms,
            float(slo.get("itl_avg_max_ms", 0) or 0), "ITL 均值回落到阈值以下",
        )

        e2e_s = _first_num(metrics.get("e2e_latency_avg_s"), hist_avg("e2e_request_latency_seconds"))
        e2e_ms = round(e2e_s * 1000, 2) if e2e_s is not None else None
        await check_max_threshold(
            "threshold_e2e", "e2e_avg_ms", "E2E 均值超过阈值", e2e_ms,
            float(slo.get("e2e_avg_max_ms", 0) or 0), "E2E 均值回落到阈值以下",
        )

        hit_min = float(slo.get("prefix_cache_hit_min_pct", 0) or 0)
        hit = _metric_num(metrics.get("prefix_cache_hit_rate_pct"))
        if hit_min > 0 and hit is not None and hit < hit_min:
            await open_event(
                "threshold_cache",
                "warning",
                "前缀缓存命中率低于阈值",
                {"prefix_cache_hit_rate_pct": hit, "threshold": hit_min},
            )
        else:
            await close_event("threshold_cache", "前缀缓存命中率回升到阈值以上")

    async def _maybe_rollup(self, target_id: str, ts: str) -> None:
        """把上一分钟的原始样本聚合写入 rollups 表，供超过原始保留期后的趋势查询。"""
        minute = ts[:16]
        previous = self._last_rollup.get(target_id)
        self._last_rollup[target_id] = minute
        if previous is None or previous == minute:
            return
        rows = await self.repo.list_samples(target_id=target_id, since=f"{previous}:00", until=f"{previous}:59", limit=500)
        if not rows:
            return
        scores = [r["score"] for r in rows if r.get("score") is not None]
        ok_ratio = statistics.fmean([1.0 if r.get("health_ok") else 0.0 for r in rows])
        chart_rows = [chart_metrics(r) for r in rows]
        aggregate: dict = {}
        for key in CHART_METRIC_KEYS:
            values = [float(m[key]) for m in chart_rows if m.get(key) is not None]
            aggregate[key] = round(statistics.fmean(values), 6) if values else None
        active_rows = [r for r in rows if (r.get("derived") or {}).get("load_state") == "active"]
        await self.repo.upsert_rollup(
            target_id,
            previous,
            {
                "sample_count": len(rows),
                "avg_score": round(statistics.fmean(scores), 2) if scores else None,
                "min_score": round(min(scores), 2) if scores else None,
                "max_score": round(max(scores), 2) if scores else None,
                "health_ok_ratio": round(ok_ratio, 4),
                "metrics": {
                    **aggregate,
                    "active_ratio": round(len(active_rows) / len(rows), 4) if rows else None,
                },
            },
        )

    # ---------------- 查询 ----------------
    async def health_overview(self, target_id: str | None = None) -> dict:
        targets = await self.targets.list()
        items = []
        for target in targets:
            if target_id and target["id"] != target_id:
                continue
            latest = await self.repo.latest_sample(target["id"])
            events, _ = await self.repo.list_events(target_id=target["id"], status="open", limit=20)
            state = self._state.get(target["id"]) or {}
            items.append(
                {
                    "target_id": target["id"],
                    "target_name": target.get("name"),
                    "model": target.get("model"),
                    "gpu_count": target.get("gpu_count"),
                    "monitoring": target["id"] in self._loops,
                    "status": (latest or {}).get("status") or state.get("status"),
                    "status_label": STATUS_LABELS.get((latest or {}).get("status") or state.get("status"), "未监测"),
                    "score": (latest or {}).get("score"),
                    "score_detail": (latest or {}).get("score_detail") or {},
                    "latest_sample": latest,
                    "open_events": events,
                }
            )
        return {"items": items, "monitor": self.status(), "generated_at": now_iso()}

    async def history(
        self,
        target_id: str,
        *,
        range_: str = "24h",
        downsample: str | None = None,
    ) -> dict:
        target = await self.targets.get(target_id)
        if target is None:
            raise not_found("目标不存在")
        settings = await self.settings.all()
        raw_days = int(settings.get("raw_retention_days", 7))
        now = now_local()
        hours = {"1h": 1, "24h": 24, "7d": 24 * 7, "30d": 24 * 30, "90d": 24 * 90}.get(range_, 24)
        since = (now - timedelta(hours=hours)).isoformat(timespec="seconds")
        mode = downsample or ("raw" if hours <= 24 else "minute")
        if mode == "minute":
            raw_points = await self.repo.minute_rollup(target_id, since)
            merged = {str(p.get("ts") or "")[:16]: p for p in raw_points if p.get("ts")}
            for row in await self.repo.list_rollups(target_id, since):
                bucket = str(row.get("bucket") or "")[:16]
                if bucket and bucket not in merged:
                    merged[bucket] = rollup_point(row)
            points = [merged[key] for key in sorted(merged)]
        else:
            samples = await self.repo.list_samples(target_id=target_id, since=since, limit=5000)
            points = [sample_point(sample) for sample in samples]
        return {"target_id": target_id, "range": range_, "mode": mode, "items": points, "since": since}

    async def list_events(
        self, *, target_id: str | None = None, status: str | None = None, kind: str | None = None,
        severity: str | None = None, limit: int = 100, offset: int = 0,
    ) -> dict:
        items, total = await self.repo.list_events(
            target_id=target_id, status=status, kind=kind, severity=severity, limit=limit, offset=offset
        )
        return {"items": items, "total": total}

    async def get_event(self, event_id: str) -> dict:
        """按编号取单条监测事件：通知/深链指向的事件可能不在当前页，需要单独兜底查询。"""
        event = await self.repo.get_event(event_id)
        if event is None:
            raise not_found("监测事件不存在")
        event["trigger_sample"] = await self._event_trigger_sample(event)
        return event

    async def _event_trigger_sample(self, event: dict) -> dict | None:
        """事件触发时刻的最近一次采样：先取开始时间之前最近一条，没有再取之后最近一条。"""
        target_id = event.get("target_id")
        started = event.get("started_at")
        if not target_id or not started:
            return None
        try:
            rows = await self.repo.list_samples(target_id=target_id, until=started, limit=1, order="desc")
            if not rows:
                rows = await self.repo.list_samples(target_id=target_id, since=started, limit=1, order="asc")
        except Exception:
            return None
        if not rows:
            return None
        return sample_point(rows[0])

    async def threshold_snapshot(self, target_id: str) -> dict:
        target = await self.targets.get(target_id)
        if target is None:
            raise not_found("目标不存在")
        latest = await self.repo.latest_sample(target_id)
        cm = chart_metrics(latest or {})
        settings = await self.settings.all()
        slo = monitor_slo(settings.get("default_slo") or {}, target.get("slo") or {})

        def ms(value) -> float | None:
            return round(float(value) * 1000, 2) if value is not None else None

        rows: list[dict] = [
            {
                "key": "kv_cache_usage_perc",
                "label": "KV Cache 使用率",
                "value": cm.get("kv_cache_usage_perc"),
                "threshold": float(slo.get("kv_cache_usage_max", 0.9) or 0.9),
                "direction": "max",
            },
            {
                "key": "num_requests_waiting",
                "label": "排队请求数",
                "value": cm.get("num_requests_waiting"),
                "threshold": float(slo.get("queue_max", 10) if slo.get("queue_max") is not None else 10),
                "direction": "max",
            },
        ]
        running_max = float(slo.get("running_max", 0) or 0)
        if running_max > 0:
            rows.append({
                "key": "num_requests_running",
                "label": "运行中请求数",
                "value": cm.get("num_requests_running"),
                "threshold": running_max,
                "direction": "max",
            })
        ttft_max = float(slo.get("ttft_avg_max_ms", 0) or 0)
        if ttft_max > 0:
            rows.append({
                "key": "ttft_avg_ms",
                "label": "TTFT 均值",
                "value": ms(cm.get("ttft_avg_s")),
                "threshold": ttft_max,
                "direction": "max",
            })
        itl_max = float(slo.get("itl_avg_max_ms", 0) or 0)
        if itl_max > 0:
            rows.append({
                "key": "itl_avg_ms",
                "label": "ITL 均值",
                "value": ms(cm.get("itl_avg_s")),
                "threshold": itl_max,
                "direction": "max",
            })
        e2e_max = float(slo.get("e2e_avg_max_ms", 0) or 0)
        if e2e_max > 0:
            rows.append({
                "key": "e2e_avg_ms",
                "label": "E2E 均值",
                "value": ms(cm.get("e2e_latency_avg_s")),
                "threshold": e2e_max,
                "direction": "max",
            })
        hit_min = float(slo.get("prefix_cache_hit_min_pct", 0) or 0)
        if hit_min > 0:
            rows.append({
                "key": "prefix_cache_hit_rate_pct",
                "label": "前缀缓存命中率",
                "value": cm.get("prefix_cache_hit_rate_pct"),
                "threshold": hit_min,
                "direction": "min",
            })
        for row in rows:
            value = row["value"]
            if value is None:
                row["state"] = "missing"
                row["diff"] = None
            elif row["direction"] == "max":
                row["diff"] = round(float(value) - row["threshold"], 4)
                row["state"] = "exceeded" if float(value) > row["threshold"] else "ok"
            else:
                row["diff"] = round(float(value) - row["threshold"], 4)
                row["state"] = "exceeded" if float(value) < row["threshold"] else "ok"
        return {
            "target_id": target_id,
            "target_name": target.get("name"),
            "sample": latest,
            "rows": rows,
            "slo": slo,
            "note": "阈值为监测健康阈值（监测设置中配置，目标级 SLO 可覆盖全局默认值）；0 表示不启用。",
        }

    async def sample_now(self, target_id: str) -> dict:
        target = await self.targets.get(target_id)
        if target is None:
            raise not_found("目标不存在")
        async with self._lock_for(target_id):
            state = await self._ensure_state(target)
            return await self._sample(target, state)

    def reset_runtime(self) -> None:
        """清空内存监测态（切换数据作用域时调用，避免把上一作用域的目标状态带到新数据）。"""
        self._state.clear()
        self._last_rollup.clear()
        self._started_at = None

    async def shutdown(self) -> None:
        tasks = list(self._loops.values())
        self._loops.clear()
        for task in tasks:
            task.cancel()
        for task in tasks:
            try:
                await task
            except (asyncio.CancelledError, Exception):
                pass
