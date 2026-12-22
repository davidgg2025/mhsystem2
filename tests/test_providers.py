from __future__ import annotations

import asyncio
import json

import httpx
from conftest import base_target_payload


def test_providers_catalog_api(client):
    res = client.get("/api/providers")
    assert res.status_code == 200
    data = res.json()
    keys = [p["key"] for p in data["items"]]
    assert keys[0] == "auto"
    for expected in ("vllm", "sglang", "ollama", "openai", "deepseek", "custom"):
        assert expected in keys

    ollama = next(p for p in data["items"] if p["key"] == "ollama")
    assert ollama["supports_metrics"] is False
    vllm = next(p for p in data["items"] if p["key"] == "vllm")
    assert vllm["supports_metrics"] is True and vllm["base_url_example"].endswith("/v1")


def test_provider_inference_and_detection():
    from app.clients.providers import detect_provider, infer_provider, resolve_provider

    assert infer_provider("https://api.openai.com/v1") == "openai"
    assert infer_provider("https://api.deepseek.com/v1") == "deepseek"
    assert infer_provider("http://127.0.0.1:11434/v1") == "ollama"
    assert infer_provider("http://127.0.0.1:8000/v1") == "vllm"

    # 探测线索（版本 / metrics）优先于端口弱推断
    assert detect_provider({"base_url": "http://127.0.0.1:30000/v1"}, {"metrics_text": "vllm:num_requests_running 0"}) == "vllm"
    assert detect_provider({"base_url": "http://127.0.0.1:8000/v1"}, {"version": "sglang 0.4.0"}) == "sglang"

    # 用户显式选择优先
    target = {"base_url": "https://api.openai.com/v1", "capabilities": {"provider": "custom"}}
    assert resolve_provider(target) == "custom"


def test_usage_extraction_supports_multiple_providers():
    from app.clients.openai_client import _extract_usage

    openai_style = _extract_usage(
        {"prompt_tokens": 10, "completion_tokens": 2, "prompt_tokens_details": {"cached_tokens": 6}}
    )
    assert openai_style["cached_tokens"] == 6

    deepseek_style = _extract_usage(
        {"prompt_tokens": 12, "completion_tokens": 3, "prompt_cache_hit_tokens": 8}
    )
    assert deepseek_style["cached_tokens"] == 8
    assert deepseek_style["prompt_tokens"] == 12

    top_level = _extract_usage({"prompt_tokens": 4, "completion_tokens": 1, "cached_tokens": 2})
    assert top_level["cached_tokens"] == 2

    assert _extract_usage(None)["usage_present"] is False


def test_payload_respects_provider_capabilities():
    from app.clients.openai_client import LLMClient

    msgs = [{"role": "user", "content": "hi"}]
    vllm = LLMClient({"base_url": "http://127.0.0.1:8000/v1", "model": "m", "provider": "vllm"})
    p_vllm = vllm._payload(msgs, stream=True, max_tokens=4, temperature=0.0, ignore_eos=True)
    assert p_vllm.get("ignore_eos") is True
    assert p_vllm.get("stream_options") == {"include_usage": True}

    ollama = LLMClient({"base_url": "http://127.0.0.1:11434/v1", "model": "m"})
    p_ollama = ollama._payload(msgs, stream=True, max_tokens=4, temperature=0.0, ignore_eos=True)
    assert "ignore_eos" not in p_ollama
    assert "stream_options" not in p_ollama

    openai = LLMClient({"base_url": "https://api.openai.com/v1", "model": "gpt-4o-mini"})
    p_openai = openai._payload(msgs, stream=True, max_tokens=4, temperature=0.0, ignore_eos=True)
    assert "ignore_eos" not in p_openai
    assert p_openai.get("stream_options") == {"include_usage": True}


def test_chat_retries_when_server_rejects_extended_params():
    from app.clients.openai_client import LLMClient

    calls: list[dict] = []

    def handler(request: httpx.Request) -> httpx.Response:
        body = json.loads(request.content)
        calls.append(body)
        if len(calls) == 1:
            return httpx.Response(400, json={"error": {"message": "Unknown parameter: ignore_eos"}})
        return httpx.Response(
            200,
            json={
                "choices": [{"message": {"content": "hi"}, "finish_reason": "stop"}],
                "usage": {"prompt_tokens": 3, "completion_tokens": 1},
            },
        )

    async def run():
        target = {"base_url": "http://127.0.0.1:8000/v1", "model": "m", "provider": "vllm"}
        client = LLMClient(target)
        await client._client.aclose()
        client._client = httpx.AsyncClient(transport=httpx.MockTransport(handler))
        try:
            return await client.chat([{"role": "user", "content": "hi"}], stream=False, max_tokens=4)
        finally:
            await client.close()

    result = asyncio.run(run())
    assert result["success"] is True and result["content"] == "hi"
    assert len(calls) == 2
    assert "ignore_eos" in calls[0]
    assert "ignore_eos" not in calls[1]


def test_probe_skips_metrics_when_disabled_or_unsupported():
    from app.clients.openai_client import LLMClient

    async def run():
        disabled = LLMClient(
            {"base_url": "http://127.0.0.1:8000/v1", "model": "m", "provider": "vllm", "metrics_enabled": False}
        )
        unsupported = LLMClient({"base_url": "https://api.openai.com/v1", "model": "gpt-4o-mini"})
        try:
            a = await disabled.probe_metrics()
            b = await unsupported.probe_metrics()
            c = await unsupported.probe_health()
            d = await unsupported.tokenize(prompt="hi")
            e = await unsupported.probe_version()
            return a, b, c, d, e
        finally:
            await disabled.close()
            await unsupported.close()

    disabled, unsupported, health, tok, version = asyncio.run(run())
    assert disabled["skipped"] and not disabled["ok"]
    assert unsupported["skipped"] and not unsupported["ok"]
    assert health["skipped"] and tok["skipped"] and version["skipped"]


def test_target_provider_selection_and_probe_degradation(client, auth, monkeypatch):
    from app.clients.openai_client import LLMClient

    created = client.post(
        "/api/targets",
        json=base_target_payload(name="云模型服务", base_url="https://api.openai.com/v1", model="gpt-4o-mini", provider="openai"),
        headers=auth,
    )
    assert created.status_code == 200, created.text
    target = created.json()
    assert target["provider"] == "openai"
    # OpenAI 接入类型默认不开启 /metrics 采集
    assert target["metrics_enabled"] is False

    updated = client.put(f"/api/targets/{target['id']}", json={"provider": "custom"}, headers=auth)
    assert updated.status_code == 200, updated.text
    assert updated.json()["provider"] == "custom"
    assert updated.json()["capabilities"]["provider"] == "custom"

    async def health_404(self):
        return {"ok": False, "status_code": 404, "latency_ms": 1.0, "error": "HTTP 404"}

    async def models_ok(self):
        return {"ok": True, "models": ["gpt-4o-mini"], "model_found": True, "max_model_len": None, "error": None}

    async def metrics_skipped(self, *_a, **_k):
        return {"ok": False, "status_code": None, "text": "", "latency_ms": 0.0, "error": "当前接入类型不提供 /metrics", "skipped": True}

    async def tok_skipped(self, *_a, **_k):
        return {"ok": False, "count": None, "error": "当前接入类型不支持 /tokenize", "skipped": True}

    async def version_skipped(self):
        return {"ok": False, "version": "", "error": "当前接入类型不提供 /version", "skipped": True}

    async def chat_ok(self, *_a, **_k):
        return {
            "success": True,
            "stream": True,
            "usage_present": True,
            "cached_tokens": 0,
            "ttft_ms": 5.0,
            "e2e_ms": 8.0,
            "error_type": None,
            "error_message": None,
        }

    monkeypatch.setattr(LLMClient, "probe_health", health_404)
    monkeypatch.setattr(LLMClient, "probe_models", models_ok)
    monkeypatch.setattr(LLMClient, "probe_metrics", metrics_skipped)
    monkeypatch.setattr(LLMClient, "tokenize", tok_skipped)
    monkeypatch.setattr(LLMClient, "probe_version", version_skipped)
    monkeypatch.setattr(LLMClient, "chat", chat_ok)

    res = client.post(f"/api/targets/{target['id']}/probe", headers=auth)
    assert res.status_code == 200, res.text
    probe = res.json()["probe"]
    assert probe["chat_ok"] is True
    assert probe["provider"] == "custom"
    assert probe["provider_effective"] == "custom"
    assert probe["provider_label"] == "自定义（OpenAI 兼容）"
    # /health 不可用但对话探测正常：不应计入错误，而是提示
    assert not any("/health" in e for e in probe["errors"])
    assert probe["errors"] == []
    assert probe["warnings"]
