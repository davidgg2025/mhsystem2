from __future__ import annotations

import json
import uuid

from ..core.timeutil import now_iso
from ..db.database import Database

JSON_FIELDS = ("extra_headers_json", "slo_json", "capabilities_json")


def _decode(row: dict | None) -> dict | None:
    if row is None:
        return None
    out = dict(row)
    for f in JSON_FIELDS:
        key = f[:-5]
        try:
            out[key] = json.loads(out.get(f) or "{}")
        except Exception:
            out[key] = {}
        out.pop(f, None)
    out["gpu_count_confirmed"] = bool(out.get("gpu_count_confirmed"))
    out["metrics_enabled"] = bool(out.get("metrics_enabled"))
    out["tls_verify"] = bool(out.get("tls_verify"))
    if out.get("vision_supported") is not None:
        out["vision_supported"] = bool(out["vision_supported"])
    return out


class TargetRepository:
    def __init__(self, db: Database):
        self.db = db

    async def list(self) -> list[dict]:
        rows = await self.db.fetchall("SELECT * FROM targets ORDER BY created_at ASC")
        return [_decode(r) for r in rows]

    async def get(self, target_id: str) -> dict | None:
        return _decode(await self.db.fetchone("SELECT * FROM targets WHERE id=?", (target_id,)))

    async def get_by_name(self, name: str) -> dict | None:
        return _decode(await self.db.fetchone("SELECT * FROM targets WHERE name=?", (name,)))

    async def find_by_identity(self, name: str, base_url: str, model: str) -> dict | None:
        # 优先精确匹配名称；名称不存在时再按 Base URL + 模型名匹配，避免误更新同地址的其他目标
        by_name = await self.get_by_name(name)
        if by_name is not None:
            return by_name
        return _decode(
            await self.db.fetchone(
                "SELECT * FROM targets WHERE base_url=? AND model=? LIMIT 1",
                (base_url, model),
            )
        )

    async def create(self, data: dict) -> dict:
        tid = data.get("id") or uuid.uuid4().hex
        ts = now_iso()
        await self.db.execute(
            """INSERT INTO targets (
                id, name, base_url, api_key, model, gpu_count, gpu_count_confirmed,
                gpu_model, vram_per_gpu_gb, tensor_parallel, quantization, max_model_len,
                max_model_len_source, timeout_sec, metrics_url, metrics_enabled,
                extra_headers_json, tls_verify, ca_cert_path, vision_supported,
                slo_json, capabilities_json, notes, last_probe_at, created_at, updated_at
            ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)""",
            (
                tid,
                data["name"],
                data["base_url"],
                data.get("api_key", "") or "",
                data["model"],
                int(data.get("gpu_count") or 1),
                1 if data.get("gpu_count_confirmed") else 0,
                data.get("gpu_model", "") or "",
                data.get("vram_per_gpu_gb"),
                int(data.get("tensor_parallel") or 1),
                data.get("quantization", "") or "",
                data.get("max_model_len"),
                data.get("max_model_len_source", "") or "",
                float(data.get("timeout_sec") or 60),
                data.get("metrics_url", "") or "",
                1 if data.get("metrics_enabled", True) else 0,
                json.dumps(data.get("extra_headers") or {}, ensure_ascii=False),
                1 if data.get("tls_verify", True) else 0,
                data.get("ca_cert_path", "") or "",
                None if data.get("vision_supported") is None else (1 if data["vision_supported"] else 0),
                json.dumps(data.get("slo") or {}, ensure_ascii=False),
                json.dumps(data.get("capabilities") or {}, ensure_ascii=False),
                data.get("notes", "") or "",
                data.get("last_probe_at"),
                ts,
                ts,
            ),
        )
        result = await self.get(tid)
        assert result is not None
        return result

    async def update(self, target_id: str, data: dict) -> dict | None:
        existing = await self.get(target_id)
        if existing is None:
            return None
        merged = {**existing, **{k: v for k, v in data.items() if v is not None}}
        ts = now_iso()
        await self.db.execute(
            """UPDATE targets SET
                name=?, base_url=?, api_key=?, model=?, gpu_count=?, gpu_count_confirmed=?,
                gpu_model=?, vram_per_gpu_gb=?, tensor_parallel=?, quantization=?, max_model_len=?,
                max_model_len_source=?, timeout_sec=?, metrics_url=?, metrics_enabled=?,
                extra_headers_json=?, tls_verify=?, ca_cert_path=?, vision_supported=?,
                slo_json=?, capabilities_json=?, notes=?, last_probe_at=?, updated_at=?
               WHERE id=?""",
            (
                merged["name"],
                merged["base_url"],
                merged.get("api_key", "") or "",
                merged["model"],
                int(merged.get("gpu_count") or 1),
                1 if merged.get("gpu_count_confirmed") else 0,
                merged.get("gpu_model", "") or "",
                merged.get("vram_per_gpu_gb"),
                int(merged.get("tensor_parallel") or 1),
                merged.get("quantization", "") or "",
                merged.get("max_model_len"),
                merged.get("max_model_len_source", "") or "",
                float(merged.get("timeout_sec") or 60),
                merged.get("metrics_url", "") or "",
                1 if merged.get("metrics_enabled", True) else 0,
                json.dumps(merged.get("extra_headers") or {}, ensure_ascii=False),
                1 if merged.get("tls_verify", True) else 0,
                merged.get("ca_cert_path", "") or "",
                None
                if merged.get("vision_supported") is None
                else (1 if merged["vision_supported"] else 0),
                json.dumps(merged.get("slo") or {}, ensure_ascii=False),
                json.dumps(merged.get("capabilities") or {}, ensure_ascii=False),
                merged.get("notes", "") or "",
                merged.get("last_probe_at"),
                ts,
                target_id,
            ),
        )
        return await self.get(target_id)

    async def set_capabilities(self, target_id: str, capabilities: dict, **extra) -> dict | None:
        existing = await self.get(target_id)
        if existing is None:
            return None
        updates = {"capabilities": capabilities, **extra}
        return await self.update(target_id, updates)

    async def delete(self, target_id: str) -> bool:
        existing = await self.get(target_id)
        if existing is None:
            return False
        await self.db.execute("DELETE FROM targets WHERE id=?", (target_id,))
        return True
