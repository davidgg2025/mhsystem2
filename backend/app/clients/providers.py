"""推理服务接入类型（Provider）预设与推断。

平台的核心拨测 / 压测只依赖 OpenAI 兼容协议（/v1/chat/completions），
各引擎的差异（metrics、/tokenize、ignore_eos、stream_options、/version 等）
集中在这里声明，客户端与服务层按 provider 能力做开关与优雅降级，
避免把平台绑死在单一引擎（如 vLLM）上。
"""
from __future__ import annotations

from urllib.parse import urlparse

# 能力字段说明：
#   supports_heavy: 是否为自托管推理引擎（保留字段，便于后续扩展）
#   supports_metrics: 是否默认提供 Prometheus /metrics
#   supports_tokenize: 是否提供 /tokenize（失败时业务会降级为估算）
#   supports_version: 是否探测 /version 获取引擎版本
#   supports_health: 是否探测 /health 作为存活信号
#   send_ignore_eos: 请求体是否携带 ignore_eos（仅 vLLM / SGLang 等引擎支持）
#   send_stream_options: 流式请求是否携带 stream_options.include_usage
PROVIDERS: dict[str, dict] = {
    "vllm": {
        "key": "vllm",
        "label": "vLLM",
        "description": "vLLM OpenAI 兼容服务，支持 /metrics、/tokenize 与 ignore_eos",
        "base_url_example": "http://127.0.0.1:8000/v1",
        "model_example": "Qwen/Qwen2.5-7B-Instruct",
        "api_key_required": False,
        "supports_health": True,
        "supports_metrics": True,
        "supports_tokenize": True,
        "supports_version": True,
        "send_ignore_eos": True,
        "send_stream_options": True,
        "metrics_enabled_default": True,
    },
    "sglang": {
        "key": "sglang",
        "label": "SGLang",
        "description": "SGLang OpenAI 兼容服务，支持 /metrics 与 /tokenize",
        "base_url_example": "http://127.0.0.1:30000/v1",
        "model_example": "Qwen/Qwen2.5-7B-Instruct",
        "api_key_required": False,
        "supports_health": True,
        "supports_metrics": True,
        "supports_tokenize": True,
        "supports_version": True,
        "send_ignore_eos": True,
        "send_stream_options": True,
        "metrics_enabled_default": True,
    },
    "ollama": {
        "key": "ollama",
        "label": "Ollama",
        "description": "Ollama 本地模型服务（OpenAI 兼容入口），无 /metrics 与 /tokenize",
        "base_url_example": "http://127.0.0.1:11434/v1",
        "model_example": "qwen2.5:7b",
        "api_key_required": False,
        "supports_health": False,
        "supports_metrics": False,
        "supports_tokenize": False,
        "supports_version": False,
        "send_ignore_eos": False,
        "send_stream_options": False,
        "metrics_enabled_default": False,
    },
    "openai": {
        "key": "openai",
        "label": "OpenAI 官方",
        "description": "OpenAI 官方 API，仅使用标准 Chat Completions 能力",
        "base_url_example": "https://api.openai.com/v1",
        "model_example": "gpt-4o-mini",
        "api_key_required": True,
        "supports_health": False,
        "supports_metrics": False,
        "supports_tokenize": False,
        "supports_version": False,
        "send_ignore_eos": False,
        "send_stream_options": True,
        "metrics_enabled_default": False,
    },
    "deepseek": {
        "key": "deepseek",
        "label": "DeepSeek",
        "description": "DeepSeek 官方 API，usage 中缓存命中字段为 prompt_cache_hit_tokens",
        "base_url_example": "https://api.deepseek.com/v1",
        "model_example": "deepseek-chat",
        "api_key_required": True,
        "supports_health": False,
        "supports_metrics": False,
        "supports_tokenize": False,
        "supports_version": False,
        "send_ignore_eos": False,
        "send_stream_options": True,
        "metrics_enabled_default": False,
    },
    "custom": {
        "key": "custom",
        "label": "自定义（OpenAI 兼容）",
        "description": "任意 OpenAI 兼容服务（如 One-API、LM Studio、云厂商托管接口）",
        "base_url_example": "https://example.com/v1",
        "model_example": "your-model",
        "api_key_required": False,
        "supports_health": True,
        "supports_metrics": True,
        "supports_tokenize": True,
        "supports_version": True,
        "send_ignore_eos": False,
        "send_stream_options": True,
        "metrics_enabled_default": True,
    },
    "auto": {
        "key": "auto",
        "label": "自动识别",
        "description": "根据 Base URL 与探测结果自动判断引擎类型",
        "base_url_example": "http://127.0.0.1:8000/v1",
        "model_example": "Qwen/Qwen2.5-7B-Instruct",
        "api_key_required": False,
        "supports_health": True,
        "supports_metrics": True,
        "supports_tokenize": True,
        "supports_version": True,
        "send_ignore_eos": True,
        "send_stream_options": True,
        "metrics_enabled_default": True,
    },
}

SECONDARY_ORDER = ("vllm", "sglang", "ollama", "openai", "deepseek", "custom")


def normalize_provider(value: str | None) -> str:
    key = str(value or "").strip().lower()
    return key if key in PROVIDERS else "auto"


def get_profile(provider: str | None) -> dict:
    return PROVIDERS.get(normalize_provider(provider), PROVIDERS["auto"])


def provider_catalog() -> list[dict]:
    """供前端渲染接入类型预设（不含实现细节，仅能力摘要）。"""
    out = []
    for key in ("auto", *SECONDARY_ORDER):
        p = PROVIDERS[key]
        out.append(
            {
                "key": p["key"],
                "label": p["label"],
                "description": p["description"],
                "base_url_example": p["base_url_example"],
                "model_example": p["model_example"],
                "api_key_required": p["api_key_required"],
                "supports_metrics": p["supports_metrics"],
                "supports_tokenize": p["supports_tokenize"],
                "supports_version": p["supports_version"],
                "supports_health": p["supports_health"],
                "metrics_enabled_default": p["metrics_enabled_default"],
            }
        )
    return out


def _host_hint(host: str, port: int | None, path: str) -> tuple[str, bool]:
    host = (host or "").lower()
    path = (path or "").lower()
    if host.endswith("api.openai.com"):
        return "openai", True
    if host.endswith("deepseek.com"):
        return "deepseek", True
    if port == 11434 or path.startswith("/api"):
        return "ollama", True
    return "", False


def _hint_provider(hints: dict | None) -> tuple[str, bool]:
    if not hints:
        return "", False
    version = str(hints.get("version") or "").lower()
    metrics = str(hints.get("metrics_text") or "").lower()
    if "vllm" in version or "vllm:" in metrics or "vllm_" in metrics:
        return "vllm", True
    if "sglang" in version or "sglang:" in metrics or "sglang_" in metrics:
        return "sglang", True
    if "ollama" in version:
        return "ollama", True
    return "", False


def _infer_provider(base_url: str, hints: dict | None = None) -> tuple[str, bool]:
    """返回 (provider, 是否高置信)。高置信来源：域名/端口/版本/metrics 文本。"""
    hint, confident = _hint_provider(hints)
    if confident:
        return hint, True
    parsed = urlparse(str(base_url or ""))
    host = parsed.hostname or ""
    try:
        port = parsed.port
    except ValueError:
        port = None
    host_p, host_conf = _host_hint(host, port, parsed.path or "")
    if host_conf:
        return host_p, True
    # 弱推断：本地 /v1 端点默认按 vLLM 处理，保持对既有部署的兼容
    if host in ("127.0.0.1", "localhost", "::1") or host.startswith("192.168.") or host.startswith("10."):
        return "vllm", False
    if port in (8000, 30000):
        return ("vllm" if port == 8000 else "sglang"), False
    return "custom", False


def infer_provider(base_url: str, hints: dict | None = None) -> str:
    return _infer_provider(base_url, hints)[0]


def resolve_provider(target: dict, hints: dict | None = None, *, prefer_hints: bool = False) -> str:
    """结合用户选择、Base URL、探测线索与历史结果，得出实际生效的 provider。"""
    caps = target.get("capabilities") or {}
    preferred = normalize_provider(target.get("provider") or caps.get("provider") or "auto")
    if preferred != "auto":
        return preferred
    inferred, confident = _infer_provider(str(target.get("base_url") or ""), hints)
    if confident:
        return inferred
    if prefer_hints:
        return inferred
    previous = normalize_provider(caps.get("provider_effective") or "auto")
    if previous != "auto":
        return previous
    return inferred


def detect_provider(target: dict, hints: dict | None = None) -> str:
    """探测后判定生效 provider：高置信线索 > 历史生效值 > Base URL 弱推断。"""
    caps = target.get("capabilities") or {}
    preferred = normalize_provider(target.get("provider") or caps.get("provider") or "auto")
    if preferred != "auto":
        return preferred
    inferred, confident = _infer_provider(str(target.get("base_url") or ""), hints)
    if confident:
        return inferred
    previous = normalize_provider(caps.get("provider_effective") or "auto")
    if previous != "auto":
        return previous
    return inferred


def target_profile(target: dict, hints: dict | None = None) -> dict:
    return get_profile(resolve_provider(target, hints))


def supports_metrics(target: dict) -> bool:
    """目标是否值得尝试 /metrics：接入类型支持，或用户显式配置了 metrics_url。"""
    if str(target.get("metrics_url") or "").strip():
        return True
    return bool(target_profile(target)["supports_metrics"])
