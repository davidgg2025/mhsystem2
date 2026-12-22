from __future__ import annotations

import uuid

from ..core.errors import bad_request, not_found
from .settings_service import SettingsService

BUILTIN_TEMPLATES = [
    {
        "id": "builtin-quick-check",
        "name": "快速体检",
        "description": "低并发短时压测，快速确认连通性、首 Token 延迟与输出吞吐。",
        "kind": "single",
        "builtin": True,
        "config": {
            "concurrency": 1,
            "input_tokens": 256,
            "max_tokens": 32,
            "cache_scenario": "cold",
            "duration_sec": 10,
            "stream": True,
            "warmup_count": 0,
            "qps_limit": 0,
        },
    },
    {
        "id": "builtin-capacity-matrix",
        "name": "容量评估矩阵",
        "description": "并发梯度 1/4/8/16/32，定位吞吐拐点与最佳并发。",
        "kind": "group",
        "builtin": True,
        "config": {
            "matrix": {
                "concurrency": [1, 4, 8, 16, 32],
                "input_tokens": [512],
                "max_tokens": [64],
                "hit_rates": [0],
                "duration_sec": 30,
            },
            "cooldown_sec": 2,
            "fail_strategy": "continue",
        },
    },
    {
        "id": "builtin-cache-verify",
        "name": "缓存命中率验证",
        "description": "构造 80% 共享前缀，验证响应口径 cached_tokens 与理论命中率偏差。",
        "kind": "single",
        "builtin": True,
        "config": {
            "concurrency": 2,
            "input_tokens": 1024,
            "max_tokens": 32,
            "cache_scenario": "target",
            "hit_rate": 80,
            "duration_sec": 15,
            "stream": True,
            "warmup_count": 1,
        },
    },
    {
        "id": "builtin-baseline-compare",
        "name": "基线对比",
        "description": "冷缓存与 80% 命中率两档对比，评估前缀缓存收益。",
        "kind": "group",
        "builtin": True,
        "config": {
            "matrix": {
                "concurrency": [1, 2],
                "input_tokens": [512],
                "max_tokens": [32],
                "hit_rates": [0, 80],
                "duration_sec": 20,
            },
            "cooldown_sec": 1,
            "fail_strategy": "continue",
        },
    },
]


class TemplateService:
    """任务模板与场景预设：内置模板 + 自定义模板（保存在设置中）。"""

    def __init__(self, settings: SettingsService):
        self.settings = settings

    async def list(self) -> dict:
        settings = await self.settings.all()
        custom = settings.get("custom_templates") or []
        items = [{**item, "builtin": True} for item in BUILTIN_TEMPLATES]
        items += [{**item, "builtin": False} for item in custom]
        return {"items": items}

    async def get(self, template_id: str) -> dict:
        for item in BUILTIN_TEMPLATES:
            if item["id"] == template_id:
                return {**item, "builtin": True}
        settings = await self.settings.all()
        for item in settings.get("custom_templates") or []:
            if item["id"] == template_id:
                return {**item, "builtin": False}
        raise not_found("模板不存在")

    async def save(self, payload: dict) -> dict:
        if not isinstance(payload, dict):
            raise bad_request("模板应为对象", "INVALID_TEMPLATE")
        name = str(payload.get("name") or "").strip()
        if not name:
            raise bad_request("模板名称不能为空", "INVALID_TEMPLATE")
        if len(name) > 60:
            raise bad_request("模板名称不能超过 60 个字符", "INVALID_TEMPLATE")
        kind = str(payload.get("kind") or "single")
        if kind not in ("single", "group"):
            raise bad_request("模板类型应为 single / group", "INVALID_TEMPLATE")
        config = payload.get("config")
        if not isinstance(config, dict):
            raise bad_request("模板配置应为对象", "INVALID_TEMPLATE")
        settings = await self.settings.all()
        custom = list(settings.get("custom_templates") or [])
        existing = next((x for x in custom if x["name"] == name), None)
        item = {
            "id": (existing or {}).get("id") or uuid.uuid4().hex[:12],
            "name": name,
            "description": str(payload.get("description") or "")[:200],
            "kind": kind,
            "config": config,
        }
        custom = [x for x in custom if x["name"] != name]
        custom.insert(0, item)
        await self.settings.update({"custom_templates": custom})
        return {**item, "builtin": False}

    async def delete(self, template_id: str) -> dict:
        if any(item["id"] == template_id for item in BUILTIN_TEMPLATES):
            raise bad_request("内置模板不可删除", "INVALID_TEMPLATE")
        settings = await self.settings.all()
        custom = list(settings.get("custom_templates") or [])
        remaining = [x for x in custom if x["id"] != template_id]
        if len(remaining) == len(custom):
            raise not_found("模板不存在")
        await self.settings.update({"custom_templates": remaining})
        return {"ok": True}
