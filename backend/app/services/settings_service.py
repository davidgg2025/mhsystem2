from __future__ import annotations

from ..core.errors import bad_request
from ..core.timeutil import parse_hhmm
from ..repositories.settings import SettingsRepository

DEFAULT_SLO = {
    "success_rate_min": 95.0,
    "ttft_p95_ms": 3000.0,
    "tpot_p95_ms": 120.0,
    "e2e_p95_ms": 15000.0,
    "kv_cache_usage_max": 0.9,
    "queue_max": 10,
    "consecutive_fail_threshold": 3,
    # 监测服务端指标健康阈值（0 表示不启用；延迟单位为 ms，命中率单位为 %）
    "running_max": 0,
    "ttft_avg_max_ms": 3000.0,
    "itl_avg_max_ms": 0.0,
    "e2e_avg_max_ms": 15000.0,
    "prefix_cache_hit_min_pct": 0.0,
}

DEFAULT_SETTINGS: dict = {
    "default_dial_max_tokens": 32,
    "dial_interval_min_sec": 5,
    "default_dial_concurrency": 1,
    "max_dial_concurrency": 50,
    "default_ignore_eos": True,
    "default_block_size": 16,
    "default_warmup_requests": 1,
    "monitoring_interval_sec": 15,
    "raw_retention_days": 7,
    "rollup_retention_days": 90,
    "default_slo": DEFAULT_SLO,
    "work_start": "09:00",
    "work_end": "18:00",
    "workdays": [0, 1, 2, 3, 4],
    "holidays": [],
    "special_workdays": [],
    "max_stress_concurrency": 200,
    "max_stress_requests": 100000,
    "min_dial_sample": 30,
    "max_inmemory_samples": 200000,
    "max_image_size_mb": 10,
    "max_images_per_request": 4,
    # M2：压测与任务组
    "stress_min_sample": 30,
    "stress_group_max_children": 50,
    "stress_min_group_requests": 100,
    "stress_min_group_sec": 30,
    "stress_default_duration_sec": 30,
    # 压测对比结论阈值：相对差异（%）与百分比指标百分点
    "compare_diff_pct": 5.0,
    "compare_success_pp": 0.5,
    "compare_hit_pp": 1.0,
    # M3：监测与计划
    "monitor_targets": [],
    "monitor_auto_start": False,
    "monitor_inference_probe_sec": 30,
    "monitor_learning_samples": 10,
    "monitor_active_start": "00:00",
    "monitor_active_end": "23:59",
    # M4：清理与模板
    "dial_retention_days": 180,
    "report_retention_days": 90,
    "custom_templates": [],
}

SLO_NUMERIC_RULES = {
    "success_rate_min": (0.0, 100.0),
    "ttft_p95_ms": (0.001, 10_000_000.0),
    "tpot_p95_ms": (0.001, 10_000_000.0),
    "e2e_p95_ms": (0.001, 10_000_000.0),
    "kv_cache_usage_max": (0.0, 1.0),
    "queue_max": (0, 100_000),
    "consecutive_fail_threshold": (1, 1000),
    "running_max": (0, 100_000),
    "ttft_avg_max_ms": (0.0, 10_000_000.0),
    "itl_avg_max_ms": (0.0, 10_000_000.0),
    "e2e_avg_max_ms": (0.0, 10_000_000.0),
    "prefix_cache_hit_min_pct": (0.0, 100.0),
}

FLOAT_RULES = {
    "compare_diff_pct": (0.5, 100.0),
    "compare_success_pp": (0.1, 100.0),
    "compare_hit_pp": (0.1, 100.0),
}

INT_RULES = {
    "default_dial_max_tokens": (1, 8192),
    "dial_interval_min_sec": (5, 86400),
    "default_dial_concurrency": (1, 50),
    "max_dial_concurrency": (1, 50),
    "default_block_size": (1, 256),
    "default_warmup_requests": (0, 20),
    "monitoring_interval_sec": (5, 3600),
    "raw_retention_days": (1, 3650),
    "rollup_retention_days": (1, 3650),
    "max_stress_concurrency": (1, 200),
    "max_stress_requests": (1, 100000),
    "min_dial_sample": (1, 10000),
    "max_inmemory_samples": (100, 5_000_000),
    "max_image_size_mb": (1, 100),
    "max_images_per_request": (1, 4),
    "stress_min_sample": (1, 10000),
    "stress_group_max_children": (1, 200),
    "stress_min_group_requests": (1, 100000),
    "stress_min_group_sec": (1, 86400),
    "stress_default_duration_sec": (1, 86400),
    "monitor_inference_probe_sec": (0, 86400),
    "monitor_learning_samples": (1, 1000),
    "dial_retention_days": (1, 3650),
    "report_retention_days": (1, 3650),
}


def validate_slo(slo: dict, base: dict | None = None) -> dict:
    merged = {**DEFAULT_SLO, **(base or {})}
    if not isinstance(slo, dict):
        raise bad_request("SLO 配置应为对象", "INVALID_SLO")
    for key, value in slo.items():
        if key not in SLO_NUMERIC_RULES:
            raise bad_request(f"未知的 SLO 字段：{key}", "INVALID_SLO")
        lo, hi = SLO_NUMERIC_RULES[key]
        try:
            num = float(value)
        except Exception as exc:
            raise bad_request(f"SLO 字段 {key} 应为数值", "INVALID_SLO") from exc
        if not (lo <= num <= hi):
            raise bad_request(f"SLO 字段 {key} 超出允许范围 {lo}–{hi}", "INVALID_SLO")
        merged[key] = int(num) if key in ("queue_max", "consecutive_fail_threshold", "running_max") else num
    return merged


class SettingsService:
    def __init__(self, repo: SettingsRepository):
        self.repo = repo

    async def all(self) -> dict:
        stored = await self.repo.get_all()
        merged = {**DEFAULT_SETTINGS, **stored}
        merged["default_slo"] = {**DEFAULT_SLO, **(stored.get("default_slo") or {})}
        return merged

    async def get(self, key: str):
        return (await self.all()).get(key)

    async def update(self, patch: dict) -> dict:
        if not isinstance(patch, dict):
            raise bad_request("设置应为 JSON 对象", "INVALID_SETTINGS")
        current = await self.all()
        cleaned: dict = {}
        for key, value in patch.items():
            if key not in DEFAULT_SETTINGS:
                raise bad_request(f"未知设置项：{key}", "INVALID_SETTINGS")
            if key in FLOAT_RULES:
                if isinstance(value, bool) or not isinstance(value, (int, float)):
                    raise bad_request(f"设置项 {key} 应为数值", "INVALID_SETTINGS")
                lo, hi = FLOAT_RULES[key]
                if not (lo <= float(value) <= hi):
                    raise bad_request(f"设置项 {key} 超出允许范围 {lo}–{hi}", "INVALID_SETTINGS")
                cleaned[key] = round(float(value), 2)
            elif key in INT_RULES:
                if isinstance(value, bool) or not isinstance(value, (int, float)):
                    raise bad_request(f"设置项 {key} 应为整数", "INVALID_SETTINGS")
                if int(value) != value:
                    raise bad_request(f"设置项 {key} 应为整数", "INVALID_SETTINGS")
                lo, hi = INT_RULES[key]
                if not (lo <= int(value) <= hi):
                    raise bad_request(f"设置项 {key} 超出允许范围 {lo}–{hi}", "INVALID_SETTINGS")
                cleaned[key] = int(value)
            elif key == "default_ignore_eos":
                if not isinstance(value, bool):
                    raise bad_request("default_ignore_eos 应为布尔值", "INVALID_SETTINGS")
                cleaned[key] = value
            elif key == "monitor_auto_start":
                if not isinstance(value, bool):
                    raise bad_request("monitor_auto_start 应为布尔值", "INVALID_SETTINGS")
                cleaned[key] = value
            elif key in ("work_start", "work_end", "monitor_active_start", "monitor_active_end"):
                parse_hhmm(value)
                cleaned[key] = str(value)
            elif key == "monitor_targets":
                if not isinstance(value, list) or not all(isinstance(x, str) for x in value):
                    raise bad_request("monitor_targets 应为目标 ID 字符串列表", "INVALID_SETTINGS")
                cleaned[key] = list(dict.fromkeys(value))
            elif key == "custom_templates":
                if not isinstance(value, list):
                    raise bad_request("custom_templates 应为列表", "INVALID_SETTINGS")
                templates = []
                for item in value:
                    if not isinstance(item, dict) or not str(item.get("name") or "").strip():
                        raise bad_request("自定义模板需包含名称", "INVALID_SETTINGS")
                    templates.append(
                        {
                            "id": str(item.get("id") or item["name"])[:60],
                            "name": str(item["name"]).strip()[:60],
                            "description": str(item.get("description") or "")[:200],
                            "kind": str(item.get("kind") or "single"),
                            "config": item.get("config") if isinstance(item.get("config"), dict) else {},
                        }
                    )
                cleaned[key] = templates
            elif key in ("workdays",):
                if not isinstance(value, list) or not value or not all(isinstance(x, int) and 0 <= x <= 6 for x in value):
                    raise bad_request("workdays 应为 0–6 的整数列表且非空", "INVALID_SETTINGS")
                cleaned[key] = sorted(set(value))
            elif key in ("holidays", "special_workdays"):
                if not isinstance(value, list) or not all(isinstance(x, str) and len(x) == 10 for x in value):
                    raise bad_request(f"{key} 应为 YYYY-MM-DD 字符串列表", "INVALID_SETTINGS")
                cleaned[key] = sorted(set(value))
            elif key == "default_slo":
                # 模块设置页按分区保存（拨测改延迟 SLO、监测改 KV/排队阈值），
                # 未提交的 SLO 字段沿用当前值而不是被重置为默认值
                cleaned[key] = validate_slo(value, base=current.get("default_slo"))
        merged = {**current, **cleaned}
        # 交叉校验
        if parse_hhmm(merged["work_start"]) >= parse_hhmm(merged["work_end"]):
            raise bad_request("工作时段开始时间必须早于结束时间", "INVALID_SETTINGS")
        if merged["default_dial_concurrency"] > merged["max_dial_concurrency"]:
            raise bad_request("默认拨测并发不能大于最大并发上限", "INVALID_SETTINGS")
        if merged["raw_retention_days"] > merged["rollup_retention_days"]:
            raise bad_request("原始样本保留天数不应大于降采样保留天数", "INVALID_SETTINGS")
        await self.repo.set_many(cleaned)
        return await self.all()
