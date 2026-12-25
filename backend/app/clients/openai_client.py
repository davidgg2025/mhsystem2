from __future__ import annotations

import asyncio
import json
import ssl
import time
from typing import Any

import httpx

from ..core.errors import AppError
from .providers import get_profile, resolve_provider

MAX_RESPONSE_BYTES = 2 * 1024 * 1024
MAX_STREAM_CHUNKS = 100_000
_STREAM_USAGE_FIELD = "prompt_tokens_details"
# 严格实现（OpenAI 官方等）对未知参数返回 400，命中这些关键字时去掉扩展参数重试一次
_RETRYABLE_PARAMS = ("ignore_eos", "stream_options", "include_usage")


def estimate_tokens(text: str) -> int:
    """粗略估算 token：CJK 字符按 1，其余按 4 字符 1 token。"""
    if not text:
        return 0
    cjk = sum(1 for ch in text if "\u4e00" <= ch <= "\u9fff")
    other = len(text) - cjk
    return max(1, cjk + round(other / 4))


def _extract_usage(usage: dict | None) -> dict[str, Any]:
    if not isinstance(usage, dict):
        return {"prompt_tokens": None, "completion_tokens": None, "cached_tokens": None, "usage_present": False}
    prompt = usage.get("prompt_tokens")
    completion = usage.get("completion_tokens")
    cached = None
    # 兼容多种缓存命中口径：OpenAI / vLLM / SGLang（prompt_tokens_details.cached_tokens）、
    # DeepSeek（prompt_cache_hit_tokens）、部分网关顶层 cached_tokens
    details = usage.get("prompt_tokens_details")
    candidates = [
        details.get("cached_tokens") if isinstance(details, dict) else None,
        usage.get("prompt_cache_hit_tokens"),
        usage.get("cached_tokens"),
    ]
    for raw in candidates:
        if raw is None:
            continue
        try:
            cached = int(raw)
            break
        except Exception:
            continue
    return {
        "prompt_tokens": int(prompt) if prompt is not None else None,
        "completion_tokens": int(completion) if completion is not None else None,
        "cached_tokens": cached,
        "usage_present": True,
    }


def _classify_http_error(status: int, body_text: str) -> tuple[str, str]:
    body = (body_text or "").strip()
    short = body[:400].replace("\n", " ")
    lowered = body.lower()
    if status == 401:
        return "http_401", f"鉴权失败（401）：请检查 API Key。{short}"
    if status == 403:
        return "http_403", f"无权限（403）：{short}"
    if status == 404:
        return "http_404", f"接口或模型不存在（404）：{short}"
    if status == 429:
        return "http_429", f"请求过多被限流（429）：{short}"
    if status == 400 and any(k in lowered for k in ("context", "maximum", "max_model_len", "too long")):
        return "context_length", f"上下文长度超限（400）：{short}"
    if 400 <= status < 500:
        return "http_4xx", f"请求错误（{status}）：{short}"
    if status >= 500:
        return "http_5xx", f"服务端错误（{status}）：{short}"
    return "http_error", f"HTTP 错误（{status}）：{short}"


def _retry_payload(payload: dict, body: str) -> dict | None:
    """400 且提示存在未知扩展参数时，剥离 ignore_eos / stream_options 后重试。"""
    lowered = (body or "").lower()
    if not any(k in lowered for k in _RETRYABLE_PARAMS):
        return None
    new_payload = dict(payload)
    changed = False
    if "ignore_eos" in new_payload and "ignore_eos" in lowered:
        new_payload.pop("ignore_eos", None)
        changed = True
    if "stream_options" in new_payload and ("stream_options" in lowered or "include_usage" in lowered):
        new_payload.pop("stream_options", None)
        changed = True
    return new_payload if changed else None


def _error_result(error_type: str, message: str, start: float, stream: bool, http_status: int | None = None) -> dict:
    return {
        "success": False,
        "error_type": error_type,
        "error_message": message[:500],
        "http_status": http_status,
        "stream": stream,
        "content": "",
        "finish_reason": None,
        "ttft_ms": None,
        "e2e_ms": round((time.monotonic() - start) * 1000, 3),
        "prompt_tokens": None,
        "completion_tokens": None,
        "cached_tokens": None,
        "usage_present": False,
        "token_source": None,
        "output_preview": "",
    }


class LLMClient:
    """OpenAI 兼容 HTTP 客户端（对接 vLLM / SGLang / Ollama / 云 API 等）；trust_env=False，默认单响应 2MB 上限。"""

    def __init__(self, target: dict, timeout_override: float | None = None):
        self.target = target
        self.provider = resolve_provider(target)
        self.profile = get_profile(self.provider)
        base = str(target["base_url"]).rstrip("/")
        self.base_url = base
        self.chat_url = base + "/chat/completions"
        self.models_url = base + "/models"
        self.root_url = base[:-3] if base.endswith("/v1") else base
        self.metrics_explicit = bool((target.get("metrics_url") or "").strip())
        self.metrics_url = (target.get("metrics_url") or "").strip() or (self.root_url + "/metrics")
        self.timeout_sec = float(timeout_override or target.get("timeout_sec") or 60.0)
        headers = {"Content-Type": "application/json", "Accept": "application/json"}
        if target.get("api_key"):
            headers["Authorization"] = f"Bearer {target['api_key']}"
        for k, v in (target.get("extra_headers") or {}).items():
            headers[str(k)] = str(v)
        verify: bool | ssl.SSLContext = True
        if not target.get("tls_verify", True):
            verify = False
        elif target.get("ca_cert_path"):
            # 自定义 CA 加载失败必须显式报错：静默降级为 verify=False 会绕过证书校验
            try:
                verify = ssl.create_default_context(cafile=target["ca_cert_path"])
            except Exception as exc:
                raise AppError(
                    "INVALID_CA_CERT",
                    f"无法加载自定义 CA 证书（{target['ca_cert_path']}）：{exc}；请检查证书路径与格式",
                ) from exc
        self._client = httpx.AsyncClient(
            timeout=httpx.Timeout(self.timeout_sec, connect=min(10.0, self.timeout_sec)),
            trust_env=False,
            verify=verify,
            headers=headers,
        )

    async def close(self) -> None:
        await self._client.aclose()

    async def __aenter__(self) -> "LLMClient":
        return self

    async def __aexit__(self, *exc) -> None:
        await self.close()

    # ---------- 基础探测 ----------
    async def _get_raw(self, url: str, timeout: float = 5.0) -> tuple[int, str]:
        resp = await self._client.get(url, timeout=timeout)
        return resp.status_code, resp.text

    async def probe_health(self) -> dict:
        t0 = time.monotonic()
        if not self.profile.get("supports_health"):
            return {
                "ok": False,
                "status_code": None,
                "latency_ms": 0.0,
                "error": "当前接入类型无 /health 端点",
                "skipped": True,
            }
        try:
            status, text = await self._get_raw(self.root_url + "/health", timeout=5.0)
            return {
                "ok": status == 200,
                "status_code": status,
                "latency_ms": round((time.monotonic() - t0) * 1000, 2),
                "error": None if status == 200 else text[:200],
            }
        except Exception as exc:
            return {"ok": False, "status_code": None, "latency_ms": round((time.monotonic() - t0) * 1000, 2), "error": str(exc)[:200]}

    async def probe_version(self) -> dict:
        if not self.profile.get("supports_version"):
            return {"ok": False, "version": "", "error": "当前接入类型不提供 /version", "skipped": True}
        try:
            status, text = await self._get_raw(self.root_url + "/version", timeout=5.0)
            if status != 200:
                return {"ok": False, "version": "", "error": f"HTTP {status}"}
            try:
                data = json.loads(text)
                version = str(data.get("version") or "") if isinstance(data, dict) else str(data)
            except Exception:
                version = text.strip()[:100]
            return {"ok": bool(version), "version": version, "error": None}
        except Exception as exc:
            return {"ok": False, "version": "", "error": str(exc)[:200]}

    async def probe_models(self) -> dict:
        t0 = time.monotonic()
        try:
            status, text = await self._get_raw(self.models_url, timeout=5.0)
            if status != 200:
                return {"ok": False, "models": [], "max_model_len": None, "model_found": False, "error": f"HTTP {status}"}
            data = json.loads(text)
            items = data.get("data") if isinstance(data, dict) else []
            models = []
            target_model = self.target.get("model")
            found = False
            max_len = None
            for item in items or []:
                mid = item.get("id") if isinstance(item, dict) else None
                if mid:
                    models.append(mid)
                if mid == target_model:
                    found = True
                    max_len = item.get("max_model_len") or (item.get("meta") or {}).get("max_model_len")
            return {
                "ok": True,
                "models": models,
                "model_found": found,
                "max_model_len": int(max_len) if max_len else None,
                "latency_ms": round((time.monotonic() - t0) * 1000, 2),
                "error": None,
            }
        except Exception as exc:
            return {"ok": False, "models": [], "max_model_len": None, "model_found": False, "error": str(exc)[:200]}

    async def probe_metrics(self, timeout: float = 2.0) -> dict:
        t0 = time.monotonic()
        if not self.target.get("metrics_enabled", True):
            return {
                "ok": False,
                "status_code": None,
                "text": "",
                "latency_ms": 0.0,
                "error": "未启用服务端指标采集",
                "skipped": True,
            }
        if not self.profile.get("supports_metrics") and not self.metrics_explicit:
            return {
                "ok": False,
                "status_code": None,
                "text": "",
                "latency_ms": 0.0,
                "error": "当前接入类型不提供 /metrics",
                "skipped": True,
            }
        try:
            resp = await self._client.get(self.metrics_url, timeout=timeout)
            latency = round((time.monotonic() - t0) * 1000, 2)
            if resp.status_code != 200:
                return {"ok": False, "status_code": resp.status_code, "text": "", "latency_ms": latency, "error": f"HTTP {resp.status_code}"}
            return {"ok": True, "status_code": 200, "text": resp.text, "latency_ms": latency, "error": None}
        except Exception as exc:
            return {"ok": False, "status_code": None, "text": "", "latency_ms": round((time.monotonic() - t0) * 1000, 2), "error": str(exc)[:200]}

    async def tokenize(self, messages: list[dict] | None = None, prompt: str | None = None) -> dict:
        body: dict[str, Any] = {"model": self.target.get("model")}
        if messages is not None:
            body["messages"] = messages
        else:
            body["prompt"] = prompt or ""
        try:
            if not self.profile.get("supports_tokenize"):
                return {"ok": False, "count": None, "error": "当前接入类型不支持 /tokenize（将降级为估算）", "skipped": True}
            resp = await self._client.post(self.root_url + "/tokenize", json=body, timeout=10.0)
            if resp.status_code != 200:
                return {"ok": False, "count": None, "error": f"HTTP {resp.status_code}: {resp.text[:160]}"}
            data = resp.json()
            return {"ok": True, "count": int(data.get("count") or 0), "error": None}
        except Exception as exc:
            return {"ok": False, "count": None, "error": str(exc)[:200]}

    # ---------- 对话请求 ----------
    def _payload(self, messages: list[dict], *, stream: bool, max_tokens: int, temperature: float, ignore_eos: bool, extra: dict | None = None) -> dict:
        payload: dict[str, Any] = {
            "model": self.target.get("model"),
            "messages": messages,
            "max_tokens": int(max_tokens),
            "temperature": float(temperature),
            "stream": bool(stream),
        }
        # 仅对声明支持的引擎附加扩展参数；其他服务走标准 OpenAI 字段，保证兼容性
        if ignore_eos and self.profile.get("send_ignore_eos"):
            payload["ignore_eos"] = True
        if stream and self.profile.get("send_stream_options"):
            payload["stream_options"] = {"include_usage": True}
        if extra:
            payload.update(extra)
        return payload

    async def chat(
        self,
        messages: list[dict],
        *,
        stream: bool = True,
        max_tokens: int = 32,
        temperature: float = 0.0,
        ignore_eos: bool = True,
        extra: dict | None = None,
    ) -> dict:
        start = time.monotonic()
        payload = self._payload(
            messages, stream=stream, max_tokens=max_tokens, temperature=temperature, ignore_eos=ignore_eos, extra=extra
        )
        try:
            result = await self._send_chat(payload, stream, start)
            # 严格服务端可能拒绝扩展参数：剥离后重试一次
            if not result.get("success") and result.get("http_status") == 400:
                retry = _retry_payload(payload, result.get("error_message") or "")
                if retry is not None:
                    result = await self._send_chat(retry, stream, start)
            return result
        except asyncio.CancelledError:
            raise
        except httpx.TimeoutException as exc:
            return _error_result("timeout", f"请求超时：{exc}", start, stream)
        except httpx.ConnectError as exc:
            return _error_result("connection", f"连接失败：{exc}", start, stream)
        except (httpx.RemoteProtocolError, httpx.ReadError, httpx.WriteError, httpx.ProtocolError) as exc:
            return _error_result("connection", f"连接异常：{exc}", start, stream)
        except Exception as exc:
            return _error_result("unknown", f"请求异常：{exc}", start, stream)

    async def _send_chat(self, payload: dict, stream: bool, start: float) -> dict:
        if stream:
            return await self._chat_stream(payload, start)
        return await self._chat_non_stream(payload, start)

    async def _read_body_limited(self, resp: httpx.Response) -> bytes:
        chunks = []
        total = 0
        async for part in resp.aiter_bytes():
            total += len(part)
            if total > MAX_RESPONSE_BYTES:
                raise ValueError("response_too_large")
            chunks.append(part)
        return b"".join(chunks)

    async def _chat_non_stream(self, payload: dict, start: float) -> dict:
        async with self._client.stream("POST", self.chat_url, json=payload) as resp:
            status = resp.status_code
            if status >= 400:
                body = (await resp.aread()).decode("utf-8", errors="replace")
                err_type, msg = _classify_http_error(status, body)
                return _error_result(err_type, msg, start, False, status)
            try:
                raw = await self._read_body_limited(resp)
            except ValueError:
                return _error_result("too_large", "响应超过单响应大小上限（2MB），已截断计数", start, False, status)
            e2e = round((time.monotonic() - start) * 1000, 3)
        try:
            data = json.loads(raw.decode("utf-8", errors="replace"))
        except Exception as exc:
            return _error_result("parse", f"响应解析失败：{exc}", start, False, status)
        choices = data.get("choices") or []
        content = ""
        finish_reason = None
        if choices:
            first = choices[0] or {}
            finish_reason = first.get("finish_reason")
            msg = first.get("message") or {}
            content = msg.get("content") or ""
            if isinstance(content, list):
                content = "".join(str(x.get("text", "")) if isinstance(x, dict) else str(x) for x in content)
        usage = _extract_usage(data.get("usage"))
        content = str(content or "")
        completion_tokens = usage["completion_tokens"]
        token_source = "usage" if usage["usage_present"] and completion_tokens is not None else "estimated"
        if completion_tokens is None:
            completion_tokens = estimate_tokens(content)
        return {
            "success": True,
            "error_type": None,
            "error_message": None,
            "http_status": status,
            "stream": False,
            "content": content,
            "finish_reason": finish_reason,
            "ttft_ms": None,
            "e2e_ms": e2e,
            "prompt_tokens": usage["prompt_tokens"],
            "completion_tokens": int(completion_tokens),
            "cached_tokens": usage["cached_tokens"],
            "usage_present": usage["usage_present"],
            "token_source": token_source,
            "output_preview": content[:200],
        }

    async def _chat_stream(self, payload: dict, start: float) -> dict:
        content_parts: list[str] = []
        first_content_at: float | None = None
        usage_raw: dict | None = None
        finish_reason = None
        total_bytes = 0
        chunk_count = 0
        async with self._client.stream("POST", self.chat_url, json=payload) as resp:
            status = resp.status_code
            if status >= 400:
                body = (await resp.aread()).decode("utf-8", errors="replace")
                err_type, msg = _classify_http_error(status, body)
                return _error_result(err_type, msg, start, True, status)
            async for line in resp.aiter_lines():
                if line is None:
                    continue
                total_bytes += len(line)
                if total_bytes > MAX_RESPONSE_BYTES * 4:
                    return _error_result("too_large", "流式响应超过大小上限，已终止", start, True, status)
                line = line.strip()
                if not line or line.startswith(":"):
                    continue
                if not line.startswith("data:"):
                    continue
                data_str = line[5:].strip()
                if data_str == "[DONE]":
                    break
                chunk_count += 1
                if chunk_count > MAX_STREAM_CHUNKS:
                    return _error_result("too_large", "流式响应 chunk 数超过上限（100000），已终止", start, True, status)
                try:
                    obj = json.loads(data_str)
                except Exception:
                    continue
                if isinstance(obj, dict) and obj.get("usage"):
                    usage_raw = obj["usage"]
                choices = obj.get("choices") if isinstance(obj, dict) else None
                if not choices:
                    continue
                for ch in choices:
                    if not isinstance(ch, dict):
                        continue
                    if ch.get("finish_reason"):
                        finish_reason = ch.get("finish_reason")
                    delta = ch.get("delta") or {}
                    piece = delta.get("content")
                    if not piece:
                        piece = delta.get("reasoning_content")
                    if isinstance(piece, str) and piece != "":
                        if first_content_at is None:
                            first_content_at = time.monotonic()
                        content_parts.append(piece)
            e2e = round((time.monotonic() - start) * 1000, 3)
            ttft = round((first_content_at - start) * 1000, 3) if first_content_at is not None else None
        content = "".join(content_parts)
        usage = _extract_usage(usage_raw)
        completion_tokens = usage["completion_tokens"]
        token_source = "usage" if usage["usage_present"] and completion_tokens is not None else "estimated"
        if completion_tokens is None:
            completion_tokens = estimate_tokens(content)
        return {
            "success": True,
            "error_type": None,
            "error_message": None,
            "http_status": status,
            "stream": True,
            "content": content,
            "finish_reason": finish_reason,
            "ttft_ms": ttft,
            "e2e_ms": e2e,
            "prompt_tokens": usage["prompt_tokens"],
            "completion_tokens": int(completion_tokens),
            "cached_tokens": usage["cached_tokens"],
            "usage_present": usage["usage_present"],
            "token_source": token_source,
            "output_preview": content[:200],
        }

    async def chat_stream_events(
        self,
        messages: list[dict],
        *,
        max_tokens: int = 256,
        temperature: float = 0.0,
        ignore_eos: bool = False,
        extra: dict | None = None,
    ):
        """体验对话用：按事件逐块产出增量内容与最终指标（异步生成器）。"""
        start = time.monotonic()
        payload = self._payload(
            messages, stream=True, max_tokens=max_tokens, temperature=temperature, ignore_eos=ignore_eos, extra=extra
        )
        content_parts: list[str] = []
        usage_raw: dict | None = None
        finish_reason = None
        first_content_at: float | None = None
        try:
            attempts = 0
            while True:
                async with self._client.stream("POST", self.chat_url, json=payload) as resp:
                    if resp.status_code >= 400:
                        body = (await resp.aread()).decode("utf-8", errors="replace")
                        err_type, msg = _classify_http_error(resp.status_code, body)
                        if resp.status_code == 400 and attempts < 2:
                            retry = _retry_payload(payload, body)
                            if retry is not None:
                                payload = retry
                                attempts += 1
                                continue
                        yield {"type": "error", "error_type": err_type, "message": msg, "http_status": resp.status_code}
                        return
                    async for line in resp.aiter_lines():
                        if line is None:
                            continue
                        line = line.strip()
                        if not line or line.startswith(":") or not line.startswith("data:"):
                            continue
                        data_str = line[5:].strip()
                        if data_str == "[DONE]":
                            break
                        try:
                            obj = json.loads(data_str)
                        except Exception:
                            continue
                        if isinstance(obj, dict) and obj.get("usage"):
                            usage_raw = obj["usage"]
                        choices = obj.get("choices") if isinstance(obj, dict) else None
                        if not choices:
                            continue
                        for ch in choices:
                            if not isinstance(ch, dict):
                                continue
                            if ch.get("finish_reason"):
                                finish_reason = ch.get("finish_reason")
                            delta = ch.get("delta") or {}
                            piece = delta.get("content")
                            if not piece:
                                piece = delta.get("reasoning_content")
                            if isinstance(piece, str) and piece:
                                if first_content_at is None:
                                    first_content_at = time.monotonic()
                                content_parts.append(piece)
                                yield {"type": "delta", "content": piece}
                break
            e2e = round((time.monotonic() - start) * 1000, 3)
            usage = _extract_usage(usage_raw)
            content = "".join(content_parts)
            completion_tokens = usage["completion_tokens"]
            token_source = "usage" if usage["usage_present"] and completion_tokens is not None else "estimated"
            if completion_tokens is None:
                completion_tokens = estimate_tokens(content)
            ttft = round((first_content_at - start) * 1000, 3) if first_content_at is not None else None
            tpot = None
            tps = None
            if ttft is not None and e2e is not None and int(completion_tokens) > 1:
                tpot = (e2e - ttft) / max(1, int(completion_tokens) - 1)
                if tpot > 0:
                    tps = 1000.0 / tpot
            yield {
                "type": "done",
                "content": content,
                "finish_reason": finish_reason,
                "metrics": {
                    "ttft_ms": ttft,
                    "e2e_ms": e2e,
                    "tpot_ms": round(tpot, 3) if tpot is not None else None,
                    "tps": round(tps, 3) if tps is not None else None,
                    "prompt_tokens": usage["prompt_tokens"],
                    "completion_tokens": int(completion_tokens),
                    "cached_tokens": usage["cached_tokens"],
                    "cached_tokens_present": usage["cached_tokens"] is not None,
                    "usage_present": usage["usage_present"],
                    "token_source": token_source,
                    "output_tps": round(int(completion_tokens) / (e2e / 1000.0), 3) if e2e and completion_tokens else None,
                },
            }
        except asyncio.CancelledError:
            raise
        except httpx.TimeoutException as exc:
            yield {"type": "error", "error_type": "timeout", "message": f"请求超时：{exc}"}
        except (httpx.ConnectError, httpx.RemoteProtocolError, httpx.ReadError, httpx.WriteError) as exc:
            yield {"type": "error", "error_type": "connection", "message": f"连接失败：{exc}"}
        except Exception as exc:
            yield {"type": "error", "error_type": "unknown", "message": f"请求异常：{exc}"}

    async def raw_chat(self, messages: list[dict], *, stream: bool, max_tokens: int = 2) -> dict:
        """诊断包用：返回原始响应文本与状态码（不脱敏，由调用方脱敏）。"""
        payload = self._payload(messages, stream=stream, max_tokens=max_tokens, temperature=0.0, ignore_eos=True)
        t0 = time.monotonic()
        try:
            resp = await self._client.post(self.chat_url, json=payload, timeout=30.0)
            if resp.status_code == 400:
                retry = _retry_payload(payload, resp.text)
                if retry is not None:
                    resp = await self._client.post(self.chat_url, json=retry, timeout=30.0)
            text = resp.text[:20_000]
            return {
                "ok": resp.status_code < 400,
                "status_code": resp.status_code,
                "latency_ms": round((time.monotonic() - t0) * 1000, 2),
                "content_type": resp.headers.get("content-type", ""),
                "body": text,
            }
        except Exception as exc:
            return {"ok": False, "status_code": None, "latency_ms": round((time.monotonic() - t0) * 1000, 2), "error": str(exc)[:300], "body": ""}
