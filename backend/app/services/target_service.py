from __future__ import annotations

import asyncio
import time
from urllib.parse import urlparse

from ..clients.openai_client import LLMClient
from ..clients.providers import detect_provider, get_profile, normalize_provider
from ..clients.vllm_metrics import extract_vllm_snapshot
from ..core.config import AppConfig
from ..core.errors import AppError, bad_request, conflict, not_found
from ..core.logging import is_sensitive_key, mask_headers, mask_secret, redact_text
from ..core.timeutil import now_iso
from ..repositories.targets import TargetRepository
from .audit import sanitize
from .image_service import ImageService
from .prompts import build_messages
from .settings_service import SettingsService, validate_slo
from . import target_table

FORMAT_VERSION = 1
REDACTED = "<REDACTED>"
CONFIG_FIELDS = [
    "name",
    "base_url",
    "api_key",
    "model",
    "gpu_count",
    "gpu_count_confirmed",
    "gpu_model",
    "vram_per_gpu_gb",
    "tensor_parallel",
    "quantization",
    "max_model_len",
    "max_model_len_source",
    "timeout_sec",
    "metrics_url",
    "metrics_enabled",
    "extra_headers",
    "tls_verify",
    "ca_cert_path",
    "vision_supported",
    "slo",
    "notes",
    "provider",
]


def _is_masked_value(value) -> bool:
    if value is None:
        return True
    s = str(value)
    return s == "" or s == REDACTED or "••••" in s or s.lower() in {"redacted", "******", "<masked>"}


def validate_base_url(value: str) -> str:
    url = (value or "").strip().rstrip("/")
    if not url:
        raise bad_request("Base URL 不能为空", "INVALID_URL")
    parsed = urlparse(url)
    if parsed.scheme not in ("http", "https") or not parsed.netloc:
        raise bad_request("Base URL 必须是以 http:// 或 https:// 开头且包含主机名的合法地址", "INVALID_URL")
    return url


def _mask_field(field: str, value):
    """字段级脱敏：敏感字段（如 api_key）掩码，请求头按敏感头名掩码。"""
    if value is None:
        return None
    if is_sensitive_key(field) and not isinstance(value, (dict, list)):
        return mask_secret(value)
    return sanitize(value)


class TargetService:
    def __init__(
        self,
        repo: TargetRepository,
        cfg: AppConfig,
        settings: SettingsService,
        images: ImageService,
        changes=None,
        audit=None,
    ):
        self.repo = repo
        self.cfg = cfg
        self.settings = settings
        self.images = images
        self.changes = changes
        self.audit = audit

    # ---------- 变更与审计 ----------
    async def _record_changes(
        self,
        *,
        change_type: str,
        target_id: str,
        target_name: str,
        before: dict | None,
        after: dict | None,
        source: str = "local",
    ) -> int:
        if self.changes is None or not target_id:
            return 0
        before = before or {}
        after = after or {}
        recorded = 0
        for field in CONFIG_FIELDS:
            old = before.get(field)
            new = after.get(field)
            if field == "provider":
                old = normalize_provider(old if old is not None else (before.get("capabilities") or {}).get("provider") or "auto")
                new = normalize_provider(new if new is not None else (after.get("capabilities") or {}).get("provider") or "auto")
            if old == new:
                continue
            await self.changes.record(
                target_id=target_id,
                target_name=target_name,
                change_type=change_type,
                field=field,
                old=_mask_field(field, old),
                new=_mask_field(field, new),
                source=source,
            )
            recorded += 1
        await self.changes.record(
            target_id=target_id,
            target_name=target_name,
            change_type=change_type,
            field="__record__",
            old=sanitize({k: before.get(k) for k in ("name", "base_url", "model")}) if before else None,
            new=sanitize({k: after.get(k) for k in ("name", "base_url", "model")}) if after else None,
            source=source,
        )
        return recorded + 1

    async def _record_audit(self, action: str, target_id: str, before: dict | None, after: dict | None) -> None:
        if self.audit is None:
            return
        await self.audit.record(
            action,
            "target",
            target_id,
            before=sanitize(before or {}),
            after=sanitize(after or {}),
        )

    # ---------- 序列化 ----------
    def mask(self, target: dict | None) -> dict | None:
        if target is None:
            return None
        out = dict(target)
        raw_key = out.pop("api_key", "") or ""
        out["has_api_key"] = bool(raw_key)
        out["api_key_masked"] = mask_secret(raw_key)
        caps = out.get("capabilities") or {}
        out["provider"] = normalize_provider(caps.get("provider") or "auto")
        out["provider_effective"] = normalize_provider(caps.get("provider_effective") or "") or ""
        out["provider_label"] = caps.get("provider_label") or get_profile(out["provider_effective"] or out["provider"])["label"]
        headers = out.get("extra_headers") or {}
        out["extra_headers"] = mask_headers(headers)
        out["extra_headers_masked"] = True
        return out

    async def list_masked(self, dial_repo) -> list[dict]:
        targets = await self.repo.list()
        out = []
        for t in targets:
            item = self.mask(t)
            latest = await dial_repo.latest_for_target(t["id"])
            item["latest_dial"] = latest
            out.append(item)
        return out

    # ---------- 校验 ----------
    async def _normalize(self, payload: dict, existing: dict | None = None, *, check_name: bool = True) -> dict:
        if not isinstance(payload, dict):
            raise bad_request("目标数据应为 JSON 对象", "INVALID_TARGET")
        name = str(payload.get("name", existing.get("name") if existing else "") or "").strip()
        if not name:
            raise bad_request("目标名称不能为空", "INVALID_NAME")
        if len(name) > 100:
            raise bad_request("目标名称不能超过 100 个字符", "INVALID_NAME")
        base_url = validate_base_url(payload.get("base_url", existing.get("base_url") if existing else ""))
        model = str(payload.get("model", existing.get("model") if existing else "") or "").strip()
        if not model:
            raise bad_request("模型名不能为空", "INVALID_MODEL")

        # API Key：None/空/掩码视为不修改；clear_api_key 显式清空
        api_key = existing.get("api_key", "") if existing else ""
        if payload.get("clear_api_key"):
            api_key = ""
        elif "api_key" in payload:
            raw = payload.get("api_key")
            if raw is not None and not _is_masked_value(raw):
                api_key = str(raw).strip()

        # GPU 卡数：缺省按 1 卡并标记未确认
        gpu_count_confirmed = bool(existing.get("gpu_count_confirmed")) if existing else False
        gpu_count = existing.get("gpu_count", 1) if existing else 1
        if "gpu_count" in payload and payload.get("gpu_count") not in (None, ""):
            raw_g = payload.get("gpu_count")
            if isinstance(raw_g, bool):
                raise bad_request("GPU 卡数必须为正整数", "INVALID_GPU_COUNT")
            try:
                num = float(raw_g)
            except Exception as exc:
                raise bad_request("GPU 卡数必须为正整数", "INVALID_GPU_COUNT") from exc
            if num != int(num) or int(num) < 1:
                raise bad_request("GPU 卡数必须为正整数", "INVALID_GPU_COUNT")
            gpu_count = int(num)
            gpu_count_confirmed = True
        elif "gpu_count" in payload and payload.get("gpu_count") in (None, ""):
            if existing is None:
                gpu_count = 1
                gpu_count_confirmed = False

        def _opt_float(key: str, default=None):
            val = payload.get(key, existing.get(key) if existing else default)
            if val in (None, ""):
                return None
            try:
                return float(val)
            except Exception as exc:
                raise bad_request(f"{key} 应为数值", "INVALID_TARGET") from exc

        vram = _opt_float("vram_per_gpu_gb")
        if vram is not None and vram < 0:
            raise bad_request("单卡显存不能为负数", "INVALID_TARGET")

        tp = payload.get("tensor_parallel", existing.get("tensor_parallel", 1) if existing else 1) or 1
        try:
            tp_num = float(tp)
        except Exception as exc:
            raise bad_request("张量并行度 TP 应为正整数", "INVALID_TP") from exc
        if tp_num != int(tp_num) or int(tp_num) < 1:
            raise bad_request("张量并行度 TP 应为正整数", "INVALID_TP")
        tp = int(tp_num)

        max_len = payload.get("max_model_len", existing.get("max_model_len") if existing else None)
        if max_len in (None, ""):
            max_len = None
            max_len_source = existing.get("max_model_len_source", "") if existing else ""
        else:
            try:
                ml = float(max_len)
                if ml != int(ml) or int(ml) < 1:
                    raise ValueError
                max_len = int(ml)
            except Exception as exc:
                raise bad_request("最大上下文长度应为正整数", "INVALID_MAX_MODEL_LEN") from exc
            if existing and "max_model_len" not in payload:
                max_len_source = existing.get("max_model_len_source", "manual")
            else:
                max_len_source = "manual"

        timeout = payload.get("timeout_sec", existing.get("timeout_sec", 60) if existing else 60)
        try:
            timeout = float(timeout if timeout not in (None, "") else 60)
        except Exception as exc:
            raise bad_request("请求超时应为数值（秒）", "INVALID_TIMEOUT") from exc
        if not (1 <= timeout <= 3600):
            raise bad_request("请求超时应在 1–3600 秒之间", "INVALID_TIMEOUT")

        existing_caps = (existing or {}).get("capabilities") or {}
        provider = normalize_provider(payload.get("provider", existing_caps.get("provider", "auto")))
        provider_defaults = get_profile(provider)
        metrics_default = bool(provider_defaults.get("metrics_enabled_default", True))
        metrics_fallback = existing.get("metrics_enabled", True) if existing else metrics_default
        metrics_enabled = payload.get("metrics_enabled", metrics_fallback)
        metrics_enabled = bool(metrics_enabled)
        metrics_url = str(payload.get("metrics_url", existing.get("metrics_url", "") if existing else "") or "").strip()
        if metrics_url:
            if not metrics_url.startswith("http://") and not metrics_url.startswith("https://"):
                raise bad_request("Metrics 地址必须是 http(s) 地址", "INVALID_METRICS_URL")

        old_headers = (existing or {}).get("extra_headers") or {}
        headers_in = payload.get("extra_headers") if "extra_headers" in payload else old_headers
        if headers_in is None:
            headers_in = {}
        if not isinstance(headers_in, dict):
            raise bad_request("自定义请求头应为键值对象", "INVALID_HEADERS")
        if len(headers_in) > 50:
            raise bad_request("自定义请求头数量过多（最多 50 个）", "INVALID_HEADERS")
        headers: dict[str, str] = {}
        for k, v in headers_in.items():
            key = str(k).strip()
            if not key:
                continue
            if "••••" in str(v) and key in old_headers:
                headers[key] = str(old_headers[key])
            elif str(v) == REDACTED and key in old_headers:
                headers[key] = str(old_headers[key])
            else:
                headers[key] = str(v)

        tls_verify = bool(payload.get("tls_verify", existing.get("tls_verify", True) if existing else True))
        ca_path = str(payload.get("ca_cert_path", existing.get("ca_cert_path", "") if existing else "") or "").strip()

        vision = payload.get("vision_supported", existing.get("vision_supported") if existing else None)
        if vision is not None:
            vision = bool(vision)

        slo_in = payload.get("slo")
        base_slo = (existing or {}).get("slo") or (await self.settings.get("default_slo"))
        slo = validate_slo(slo_in, base_slo) if slo_in is not None else validate_slo({}, base_slo)

        notes = str(payload.get("notes", existing.get("notes", "") if existing else "") or "")[:2000]

        if check_name:
            other = await self.repo.get_by_name(name)
            if other and (existing is None or other["id"] != existing["id"]):
                raise conflict(f"已存在同名目标「{name}」，请更换名称或直接编辑已有目标。", "DUPLICATE_NAME")

        return {
            "name": name,
            "base_url": base_url,
            "api_key": api_key,
            "model": model,
            "gpu_count": gpu_count,
            "gpu_count_confirmed": gpu_count_confirmed,
            "gpu_model": str(payload.get("gpu_model", existing.get("gpu_model", "") if existing else "") or "").strip(),
            "vram_per_gpu_gb": vram,
            "tensor_parallel": tp,
            "quantization": str(payload.get("quantization", existing.get("quantization", "") if existing else "") or "").strip(),
            "max_model_len": max_len,
            "max_model_len_source": max_len_source,
            "timeout_sec": timeout,
            "metrics_url": metrics_url,
            "metrics_enabled": metrics_enabled,
            "extra_headers": headers,
            "tls_verify": tls_verify,
            "ca_cert_path": ca_path,
            "vision_supported": vision,
            "slo": slo,
            "notes": notes,
            "capabilities": {**existing_caps, "provider": provider} if existing else {"provider": provider},
            "last_probe_at": existing.get("last_probe_at") if existing else None,
            "provider": provider,
        }

    # ---------- CRUD ----------
    async def create(self, payload: dict) -> dict:
        data = await self._normalize(payload, None)
        created = await self.repo.create(data)
        await self._record_changes(
            change_type="create",
            target_id=created["id"],
            target_name=created.get("name", ""),
            before={},
            after=data,
        )
        await self._record_audit("target.create", created["id"], None, data)
        return self.mask(created)  # type: ignore[return-value]

    async def update(self, target_id: str, payload: dict) -> dict:
        existing = await self.repo.get(target_id)
        if existing is None:
            raise not_found("目标不存在")
        data = await self._normalize(payload, existing)
        updated = await self.repo.update(target_id, data)
        await self._record_changes(
            change_type="update",
            target_id=target_id,
            target_name=(updated or existing).get("name", ""),
            before=existing,
            after=data,
        )
        await self._record_audit("target.update", target_id, existing, data)
        return self.mask(updated)  # type: ignore[return-value]

    async def delete(self, target_id: str) -> dict:
        existing = await self.repo.get(target_id)
        if existing is None:
            raise not_found("目标不存在")
        await self.repo.delete(target_id)
        await self._record_changes(
            change_type="delete",
            target_id=target_id,
            target_name=existing.get("name", ""),
            before=existing,
            after={},
        )
        await self._record_audit("target.delete", target_id, existing, None)
        return {"ok": True, "deleted_id": target_id, "name": existing["name"], "note": "历史拨测记录已保留快照"}

    async def clone(self, target_id: str) -> dict:
        existing = await self.repo.get(target_id)
        if existing is None:
            raise not_found("目标不存在")
        base_name = f"{existing['name']} (副本)"
        name = base_name
        idx = 2
        while await self.repo.get_by_name(name):
            name = f"{base_name} {idx}"
            idx += 1
        data = {k: existing.get(k) for k in CONFIG_FIELDS}
        data["name"] = name
        data["capabilities"] = existing.get("capabilities") or {}
        data["last_probe_at"] = existing.get("last_probe_at")
        data["api_key"] = existing.get("api_key", "")
        created = await self.repo.create(data)
        await self._record_changes(
            change_type="clone",
            target_id=created["id"],
            target_name=created.get("name", ""),
            before={},
            after=data,
            source=f"clone:{target_id}",
        )
        await self._record_audit("target.clone", created["id"], {"source_target_id": target_id}, data)
        return self.mask(created)  # type: ignore[return-value]

    # ---------- 探测 ----------
    async def probe(self, target_id: str) -> dict:
        target = await self.repo.get(target_id)
        if target is None:
            raise not_found("目标不存在")
        errors: list[str] = []
        client = LLMClient(target, timeout_override=min(max(float(target.get("timeout_sec") or 60), 5.0), 30.0))
        try:
            # 这些探测互相独立，并发发出：总耗时从「各项之和」降为「最慢一项」，
            # 目标离线或超时时最坏只等一个超时窗口，而不是把每个探测的超时累加。
            health, version, models, metrics_probe, tok, chat = await asyncio.gather(
                client.probe_health(),
                client.probe_version(),
                client.probe_models(),
                client.probe_metrics(timeout=2.0),
                client.tokenize(messages=[{"role": "user", "content": "你好"}]),
                client.chat(
                    [{"role": "user", "content": "你好"}], stream=True, max_tokens=2, temperature=0.0, ignore_eos=True
                ),
            )
            warnings: list[str] = []
            if health.get("skipped"):
                warnings.append("当前接入类型无 /health，已以模型列表或对话探测作为存活判断")
            elif not health["ok"]:
                # 无 /health 的 OpenAI 兼容服务（或反向代理屏蔽了 /health）：
                # 只要 /v1/models 或对话探测成功，就不应判定目标不可用
                if models.get("ok") and chat.get("success"):
                    warnings.append(" /health 不可用，但 /v1/models 与对话探测均正常".strip())
                else:
                    errors.append(f"/health 不可用：{health.get('error') or health.get('status_code')}")
            if not models["ok"]:
                errors.append(f"/v1/models 不可用：{models.get('error')}")
            elif not models.get("model_found"):
                errors.append(f"模型 {target['model']} 未出现在 /v1/models 列表中")
            metrics_snapshot = {"available": False, "metrics": {}}
            metrics_reason = ""
            if metrics_probe.get("ok"):
                metrics_snapshot = await asyncio.to_thread(
                    extract_vllm_snapshot, metrics_probe.get("text") or "", target.get("model")
                )
                if not metrics_snapshot.get("available"):
                    metrics_reason = str(metrics_snapshot.get("reason") or "")
            else:
                metrics_reason = str(metrics_probe.get("error") or "")
                if not metrics_probe.get("skipped"):
                    errors.append(f"/metrics 不可用：{metrics_probe.get('error')}")
                else:
                    warnings.append(f"未采集 /metrics：{metrics_probe.get('error')}")
            if not tok.get("ok") and not tok.get("skipped"):
                errors.append("/tokenize 不可用（将降级为估算）")
            if not chat.get("success"):
                errors.append(f"对话探测失败：{chat.get('error_message')}")
            # 缓存命中字段探测：同一前缀请求两次，第二次命中缓存时响应应带 cached_tokens
            cache_usage_supported = False
            cache_prefix = "前缀缓存能力探测：" + "国家电网大模型运营平台指标与拨测验证。" * 10
            if chat.get("success"):
                first = await client.chat(
                    [{"role": "user", "content": cache_prefix + " 第一次"}], stream=True, max_tokens=1, temperature=0.0
                )
                second = await client.chat(
                    [{"role": "user", "content": cache_prefix + " 第二次"}], stream=True, max_tokens=1, temperature=0.0
                )
                cache_usage_supported = any(
                    r.get("cached_tokens") is not None for r in (first, second)
                )
        finally:
            await client.close()

        version_str = version.get("version", "") if version.get("ok") else ""
        hints = {"version": version_str, "metrics_text": (metrics_probe.get("text") or "")[:50000]}
        provider_pref = normalize_provider(
            (target.get("capabilities") or {}).get("provider") or target.get("provider") or "auto"
        )
        effective = detect_provider(target, hints)
        profile = get_profile(effective)
        capabilities = {
            "provider": provider_pref,
            "provider_effective": effective,
            "provider_label": profile["label"],
            "engine_version": version_str,
            # 兼容旧版前端/接口字段
            "vllm_version": version_str if effective == "vllm" else "",
            "health_ok": bool(health.get("ok")),
            "models_supported": bool(models.get("ok")),
            "model_exists": bool(models.get("model_found")),
            "stream_supported": bool(chat.get("success") and chat.get("stream")),
            "usage_supported": bool(chat.get("usage_present")),
            "cache_usage_supported": cache_usage_supported,
            "metrics_supported": bool(metrics_snapshot.get("available")),
            "metrics_reason": "" if metrics_snapshot.get("available") else (
                metrics_reason or str(metrics_snapshot.get("reason") or "")
            ),
            "tokenize_supported": bool(tok.get("ok")),
            "roundtrip_ms": chat.get("ttft_ms") if chat.get("ttft_ms") is not None else chat.get("e2e_ms"),
            "chat_ok": bool(chat.get("success")),
            "error_type": chat.get("error_type"),
            "error_message": chat.get("error_message"),
            "errors": errors,
            "warnings": warnings,
            "probed_at": now_iso(),
            "probe_max_model_len": models.get("max_model_len"),
        }
        updates = {"capabilities": capabilities, "last_probe_at": now_iso()}
        if models.get("max_model_len") and not (
            target.get("max_model_len") and target.get("max_model_len_source") == "manual"
        ):
            updates["max_model_len"] = int(models["max_model_len"])
            updates["max_model_len_source"] = "auto"
        updated = await self.repo.update(target_id, updates)
        masked = self.mask(updated)
        masked["probe"] = capabilities  # type: ignore[index]
        return masked  # type: ignore[return-value]

    async def test_vision(self, target_id: str, image_id: str | None = None) -> dict:
        target = await self.repo.get(target_id)
        if target is None:
            raise not_found("目标不存在")
        if image_id:
            img = await self.images.data_url(image_id)
            filename = img["filename"]
            mime = img["mime"]
            data_url = img["data_url"]
        else:
            mime, data = await self.images.builtin_test_image()
            import base64

            filename = "内置测试图.png"
            data_url = f"data:{mime};base64,{base64.b64encode(data).decode()}"
        prompt = "请用一句话描述图片中的颜色和形状。"
        messages = build_messages(prompt, [{"data_url": data_url, "filename": filename, "mime": mime}])
        client = LLMClient(target, timeout_override=min(max(float(target.get("timeout_sec") or 60), 5.0), 60.0))
        t0 = time.monotonic()
        try:
            result = await client.chat(messages, stream=True, max_tokens=64, temperature=0.0, ignore_eos=False)
        finally:
            await client.close()
        elapsed = round((time.monotonic() - t0) * 1000, 2)
        ok = bool(result.get("success"))
        caps = dict(target.get("capabilities") or {})
        caps["vision_test"] = {
            "success": ok,
            "elapsed_ms": elapsed,
            "error_type": result.get("error_type"),
            "error_message": result.get("error_message"),
            "content_preview": (result.get("content") or "")[:200],
            "image_filename": filename,
            "tested_at": now_iso(),
        }
        updated = await self.repo.update(
            target_id, {"capabilities": caps, "vision_supported": ok, "last_probe_at": target.get("last_probe_at")}
        )
        return {
            "success": ok,
            "vision_supported": ok,
            "elapsed_ms": elapsed,
            "ttft_ms": result.get("ttft_ms"),
            "content_preview": (result.get("content") or "")[:300],
            "error_type": result.get("error_type"),
            "error_message": result.get("error_message"),
            "image_filename": filename,
            "tested_at": now_iso(),
            "target": self.mask(updated),
        }

    # ---------- 诊断包 ----------
    async def diagnostics_package(self, target_id: str) -> dict:
        target = await self.repo.get(target_id)
        if target is None:
            raise not_found("目标不存在")
        client = LLMClient(target, timeout_override=min(max(float(target.get("timeout_sec") or 60), 5.0), 30.0))
        try:
            health = await client.probe_health()
            version = await client.probe_version()
            status_m, models_text = await client._get_raw(client.models_url, timeout=5.0)
            status_v, version_text = await client._get_raw(client.root_url + "/version", timeout=5.0)
            metrics_probe = await client.probe_metrics(timeout=2.0)
            tok = await client.tokenize(messages=[{"role": "user", "content": "你好"}])
            raw_chat = await client.raw_chat(
                [{"role": "user", "content": "请用一句话介绍你自己。"}], stream=False, max_tokens=2
            )
        finally:
            await client.close()

        raw_key = target.get("api_key") or ""
        masked_key = mask_secret(raw_key)

        def _clean(text: str) -> str:
            out = redact_text(str(text or ""))
            if raw_key:
                out = out.replace(raw_key, masked_key)
            for k, v in (target.get("extra_headers") or {}).items():
                if str(v) and len(str(v)) >= 6:
                    out = out.replace(str(v), "••••")
            return out

        return {
            "format_version": 1,
            "generated_at": now_iso(),
            "target": self.mask(target),
            "probes": {
                "health": health,
                "version": version,
                "version_raw": _clean(version_text[:2000]),
                "models_status": status_m,
                "models_raw": _clean(models_text[:8000]),
                "metrics_status": metrics_probe.get("status_code"),
                "metrics_error": metrics_probe.get("error"),
                "metrics_text_head": _clean("\n".join((metrics_probe.get("text") or "").splitlines()[:200]))[:20000],
                "tokenize": tok,
                "raw_chat": {
                    "ok": raw_chat.get("ok"),
                    "status_code": raw_chat.get("status_code"),
                    "latency_ms": raw_chat.get("latency_ms"),
                    "body": _clean(raw_chat.get("body") or "")[:20000],
                },
            },
            "note": "API Key 与敏感请求头已脱敏；诊断包仅用于内网回传校准推理服务指标与 usage 口径。",
        }

    # ---------- 导入导出 ----------
    def _export_item(self, t: dict, include_api_key: bool) -> dict:
        item = {}
        for k in CONFIG_FIELDS:
            if k == "api_key":
                item[k] = (t.get("api_key") or "") if include_api_key else REDACTED
            elif k == "extra_headers":
                headers = t.get("extra_headers") or {}
                if include_api_key:
                    item[k] = headers
                else:
                    item[k] = mask_headers(headers)
            else:
                item[k] = t.get(k)
        item["gpu_count_confirmed"] = bool(t.get("gpu_count_confirmed"))
        item["metrics_enabled"] = bool(t.get("metrics_enabled"))
        item["tls_verify"] = bool(t.get("tls_verify"))
        item["slo"] = t.get("slo") or {}
        item["provider"] = normalize_provider((t.get("capabilities") or {}).get("provider") or "auto")
        return item

    async def export_targets(self, include_api_key: bool = False) -> dict:
        targets = await self.repo.list()
        return {
            "format_version": FORMAT_VERSION,
            "exported_at": now_iso(),
            "include_api_key": bool(include_api_key),
            "targets": [self._export_item(t, include_api_key) for t in targets],
        }

    def template(self) -> dict:
        return {
            "format_version": FORMAT_VERSION,
            "exported_at": now_iso(),
            "include_api_key": False,
            "targets": [
                {
                    "name": "示例推理服务目标",
                    "base_url": "http://127.0.0.1:8000/v1",
                    "api_key": REDACTED,
                    "model": "qwen2-vl-2b-awq",
                    "gpu_count": 1,
                    "gpu_model": "NVIDIA GeForce RTX 3060",
                    "vram_per_gpu_gb": 12,
                    "tensor_parallel": 1,
                    "quantization": "AWQ",
                    "max_model_len": 8192,
                    "timeout_sec": 60,
                    "metrics_url": "",
                    "metrics_enabled": True,
                    "extra_headers": {},
                    "tls_verify": True,
                    "ca_cert_path": "",
                    "vision_supported": True,
                    "slo": {},
                    "provider": "auto",
                    "notes": "请按实际环境修改后导入；api_key 可填明文或保留 <REDACTED> 占位",
                }
            ],
        }

    async def export_table(self, include_api_key: bool, fmt: str) -> tuple[bytes, str, str]:
        fmt = str(fmt or "").lower()
        if fmt not in ("xlsx", "csv"):
            raise bad_request("表格导出格式仅支持 xlsx 或 csv", "INVALID_EXPORT_FORMAT")
        data = await self.export_targets(include_api_key)

        def build() -> tuple[bytes, str, str]:
            rows = target_table.rows_from_targets(data["targets"])
            if fmt == "xlsx":
                return (
                    target_table.rows_to_xlsx_bytes(rows),
                    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                    "xlsx",
                )
            return target_table.rows_to_csv_bytes(rows), "text/csv; charset=utf-8", "csv"

        return await asyncio.to_thread(build)

    async def table_template(self, fmt: str) -> tuple[bytes, str, str]:
        fmt = str(fmt or "").lower()
        if fmt not in ("xlsx", "csv"):
            raise bad_request("模板格式仅支持 xlsx 或 csv", "INVALID_EXPORT_FORMAT")

        def build() -> tuple[bytes, str, str]:
            rows = target_table.rows_from_targets([target_table.template_target()])
            if fmt == "xlsx":
                return (
                    target_table.rows_to_xlsx_bytes(rows),
                    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                    "xlsx",
                )
            return target_table.rows_to_csv_bytes(rows), "text/csv; charset=utf-8", "csv"

        return await asyncio.to_thread(build)

    async def parse_table_payload(self, payload: dict) -> dict:
        return await asyncio.to_thread(
            target_table.decode_table_file,
            str(payload.get("file_name") or ""),
            payload.get("content_base64"),
        )

    def _check_format(self, payload: dict) -> list[dict]:
        if not isinstance(payload, dict):
            raise bad_request("导入文件应为 JSON 对象", "INVALID_IMPORT_FILE")
        if payload.get("format_version") != FORMAT_VERSION:
            raise AppError(
                "UNSUPPORTED_FORMAT_VERSION",
                f"导入文件缺少 format_version 或版本不受支持（当前仅支持 format_version={FORMAT_VERSION}），"
                "请下载模板对照。",
            )
        items = payload.get("targets")
        if not isinstance(items, list) or not items:
            raise bad_request("导入文件 targets 应为非空数组", "INVALID_IMPORT_FILE")
        if len(items) > 500:
            raise bad_request("单次导入目标数量过多（最多 500 个）", "INVALID_IMPORT_FILE")
        return items

    async def preview_import(self, payload: dict) -> dict:
        items = self._check_format(payload)
        out = []
        summary = {"create": 0, "duplicate": 0, "error": 0}
        seen_names: set[str] = set()
        seen_identities: set[tuple] = set()
        for idx, item in enumerate(items):
            name = str(item.get("name", "") if isinstance(item, dict) else "")
            try:
                normalized = await self._normalize(item, None, check_name=False)
                identity = (normalized["base_url"], normalized["model"])
                duplicate_in_file = normalized["name"] in seen_names or identity in seen_identities
                existing = await self.repo.find_by_identity(normalized["name"], normalized["base_url"], normalized["model"])
                seen_names.add(normalized["name"])
                seen_identities.add(identity)
                if duplicate_in_file:
                    raise bad_request("导入文件内存在重复目标（名称或 Base URL+模型名重复）", "DUPLICATE_IN_FILE")
                if existing:
                    summary["duplicate"] += 1
                    out.append(
                        {
                            "index": idx,
                            "name": normalized["name"],
                            "model": normalized["model"],
                            "base_url": normalized["base_url"],
                            "status": "duplicate",
                            "action": "duplicate",
                            "existing_id": existing["id"],
                            "existing_name": existing["name"],
                            "reason": "与已有目标重名或 Base URL+模型名相同，可选择跳过或覆盖",
                        }
                    )
                else:
                    summary["create"] += 1
                    out.append(
                        {
                            "index": idx,
                            "name": normalized["name"],
                            "model": normalized["model"],
                            "base_url": normalized["base_url"],
                            "status": "create",
                            "action": "create",
                            "reason": "",
                        }
                    )
            except AppError as exc:
                summary["error"] += 1
                out.append(
                    {
                        "index": idx,
                        "name": name,
                        "status": "error",
                        "action": "error",
                        "reason": exc.message,
                    }
                )
        return {"format_version": FORMAT_VERSION, "items": out, "summary": summary}

    async def commit_import(self, payload: dict, conflict_strategy: str = "skip") -> dict:
        items = self._check_format(payload)
        if conflict_strategy not in ("skip", "overwrite"):
            raise bad_request("冲突策略仅支持 skip（跳过）或 overwrite（覆盖）", "INVALID_CONFLICT_STRATEGY")
        normalized_items: list[tuple[dict, dict | None]] = []
        errors: list[dict] = []
        seen_names: set[str] = set()
        seen_identities: set[tuple] = set()
        for idx, item in enumerate(items):
            try:
                normalized = await self._normalize(item, None, check_name=False)
                if normalized["name"] in seen_names or (normalized["base_url"], normalized["model"]) in seen_identities:
                    raise bad_request("导入文件内存在重复目标（名称或 Base URL+模型名重复）", "DUPLICATE_IN_FILE")
                seen_names.add(normalized["name"])
                seen_identities.add((normalized["base_url"], normalized["model"]))
                existing = await self.repo.find_by_identity(
                    normalized["name"], normalized["base_url"], normalized["model"]
                )
                normalized_items.append((normalized, existing))
            except AppError as exc:
                errors.append({"index": idx, "name": str(item.get("name", "")) if isinstance(item, dict) else "", "reason": exc.message})
        if errors:
            raise AppError(
                "IMPORT_VALIDATION_FAILED",
                f"导入校验未通过：{len(errors)} 项存在问题，已整体取消（未写入任何数据）。",
                400,
                details={"items": errors},
            )
        created = updated = skipped = 0
        async with self.repo.db.transaction():
            for normalized, existing in normalized_items:
                old_headers = (existing or {}).get("extra_headers") or {}
                merged_headers: dict[str, str] = {}
                for hk, hv in (normalized.get("extra_headers") or {}).items():
                    if "••••" in str(hv) or str(hv) == REDACTED:
                        if hk in old_headers:
                            merged_headers[hk] = str(old_headers[hk])
                    else:
                        merged_headers[hk] = str(hv)
                if existing:
                    if conflict_strategy == "skip":
                        skipped += 1
                        continue
                    data = dict(normalized)
                    data["extra_headers"] = merged_headers
                    if _is_masked_value(data.get("api_key")):
                        data["api_key"] = existing.get("api_key", "")
                    data["capabilities"] = existing.get("capabilities") or {}
                    if not data.get("max_model_len_source") and existing.get("max_model_len_source"):
                        data["max_model_len_source"] = existing["max_model_len_source"]
                    await self.repo.update(existing["id"], data)
                    await self._record_changes(
                        change_type="update",
                        target_id=existing["id"],
                        target_name=data.get("name", ""),
                        before=existing,
                        after=data,
                        source="import",
                    )
                    await self._record_audit("target.import_update", existing["id"], existing, data)
                    updated += 1
                else:
                    data = dict(normalized)
                    data["extra_headers"] = merged_headers
                    if _is_masked_value(data.get("api_key")):
                        data["api_key"] = ""
                    new_target = await self.repo.create(data)
                    await self._record_changes(
                        change_type="create",
                        target_id=new_target["id"],
                        target_name=new_target.get("name", ""),
                        before={},
                        after=data,
                        source="import",
                    )
                    await self._record_audit("target.import_create", new_target["id"], None, data)
                    created += 1
        return {
            "ok": True,
            "created": created,
            "updated": updated,
            "skipped": skipped,
            "failed": 0,
            "total": len(normalized_items),
        }
