from __future__ import annotations

import logging
from typing import Any

from ..core.logging import is_sensitive_key, mask_secret, redact_text
from ..repositories.audit import AuditRepository

log = logging.getLogger("app")


def sanitize(value: Any, key: str = "") -> Any:
    """递归脱敏：敏感键名（api_key / authorization / token …）统一掩码，自由文本走正则脱敏。"""
    if isinstance(value, dict):
        out: dict = {}
        for k, v in value.items():
            name = str(k)
            if is_sensitive_key(name):
                out[name] = mask_secret(v) if not isinstance(v, (dict, list)) else sanitize(v)
            else:
                out[name] = sanitize(v, name)
        return out
    if isinstance(value, list):
        return [sanitize(v, key) for v in value]
    if isinstance(value, str):
        return redact_text(value)
    return value


class AuditService:
    """统一审计入口：任何写操作都可以用 record 记录前后快照，失败不影响业务。"""

    def __init__(self, repo: AuditRepository):
        self.repo = repo

    async def record(
        self,
        action: str,
        object_type: str,
        object_id: str = "",
        *,
        actor: str = "local",
        before: Any = None,
        after: Any = None,
    ) -> dict | None:
        try:
            return await self.repo.record(
                action=action,
                object_type=object_type,
                object_id=object_id,
                actor=actor,
                before=sanitize(before if before is not None else {}),
                after=sanitize(after if after is not None else {}),
            )
        except Exception as exc:  # 审计失败不阻断业务
            log.warning("审计写入失败（%s/%s）：%s", object_type, action, exc)
            return None

    async def list(
        self,
        *,
        object_type: str | None = None,
        object_id: str | None = None,
        limit: int = 50,
        offset: int = 0,
    ) -> dict:
        items, total = await self.repo.list(
            object_type=object_type, object_id=object_id, limit=limit, offset=offset
        )
        return {"items": items, "total": total, "limit": limit, "offset": offset}
