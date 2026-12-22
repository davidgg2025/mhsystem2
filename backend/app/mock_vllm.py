from __future__ import annotations

import asyncio
import hashlib
import json
import os
import time
import uuid
from dataclasses import dataclass, field

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse, PlainTextResponse, StreamingResponse

from .clients.openai_client import estimate_tokens


@dataclass
class MockConfig:
    model: str = "mock-vllm-model"
    version: str = "0.11.2-mock"
    max_model_len: int = 8192
    prefill_ms: float = 60.0
    decode_ms_per_token: float = 8.0
    error_rate: float = 0.0
    no_usage: bool = False
    cached_tokens_supported: bool = True
    old_metric_names: bool = False
    max_images_per_prompt: int = 4
    queue_per_concurrency: float = 0.6
    kv_per_concurrency: float = 0.035
    metrics_prefix: str = "vllm"
    stall_metrics_ms: float = 0.0
    extra: dict = field(default_factory=dict)


def _metric_name(config: MockConfig, base: str) -> str:
    if config.old_metric_names:
        return f"{config.metrics_prefix}_{base}"
    return f"{config.metrics_prefix}:{base}"


def _tokenize(text: str) -> int:
    return estimate_tokens(text)


class MockState:
    def __init__(self, config: MockConfig):
        self.config = config
        self.lock = asyncio.Lock()
        self.running = 0
        self.waiting = 0
        self.total_requests = 0
        self.failed_requests = 0
        self.prefix_hits = 0.0
        self.prefix_queries = 0.0
        self.prompt_tokens_total = 0.0
        self.generation_tokens_total = 0.0
        self.success_by_reason: dict[str, float] = {}
        self.recent_prompts: list[str] = []
        self.queue_time_sum = 0.0
        self.queue_time_count = 0.0
        self.prefill_time_sum = 0.0
        self.decode_time_sum = 0.0
        self.e2e_time_sum = 0.0
        self.ttft_sum = 0.0
        self.request_count_for_hist = 0.0
        self.last_throughput = 0.0
        self.started_at = time.time()


def _common_prefix_tokens(previous: list[str], prompt: str) -> int:
    best = 0
    for old in previous:
        limit = min(len(old), len(prompt))
        idx = 0
        while idx < limit and old[idx] == prompt[idx]:
            idx += 1
        best = max(best, _tokenize(prompt[:idx]))
    return best


def create_mock_app(config: MockConfig | None = None) -> FastAPI:
    config = config or MockConfig()
    state = MockState(config)
    app = FastAPI(title="Mock vLLM", version=config.version)
    app.state.mock = state

    @app.get("/version")
    async def version():
        return {"version": config.version}

    @app.get("/health")
    async def health():
        return PlainTextResponse("OK")

    @app.get("/v1/models")
    async def models():
        return {
            "object": "list",
            "data": [
                {
                    "id": config.model,
                    "object": "model",
                    "max_model_len": config.max_model_len,
                }
            ],
        }

    @app.post("/tokenize")
    async def tokenize(payload: dict):
        if payload.get("messages"):
            text = json.dumps(payload["messages"], ensure_ascii=False)
        else:
            text = str(payload.get("prompt") or "")
        return {"count": _tokenize(text), "max_model_len": config.max_model_len, "model": config.model}

    @app.get("/metrics")
    async def metrics():
        if config.stall_metrics_ms > 0:
            await asyncio.sleep(config.stall_metrics_ms / 1000.0)
        async with state.lock:
            running = state.running
            waiting = state.waiting
        kv = min(0.99, running * config.kv_per_concurrency)
        model_label = f'model_name="{config.model}"'
        lines = [
            "# HELP vllm:num_requests_running Number of requests currently running.",
            "# TYPE vllm:num_requests_running gauge",
            f'{_metric_name(config, "num_requests_running")}{{{model_label}}} {running}',
            f'{_metric_name(config, "num_requests_waiting")}{{{model_label}}} {waiting}',
            f'{_metric_name(config, "kv_cache_usage_perc")}{{{model_label}}} {kv:.4f}',
            f'{_metric_name(config, "gpu_cache_usage_perc")}{{{model_label}}} {kv:.4f}',
            f'{_metric_name(config, "prefix_cache_hits_total")}{{{model_label}}} {state.prefix_hits:.1f}',
            f'{_metric_name(config, "prefix_cache_queries_total")}{{{model_label}}} {state.prefix_queries:.1f}',
            f'{_metric_name(config, "prompt_tokens_total")}{{{model_label}}} {state.prompt_tokens_total:.1f}',
            f'{_metric_name(config, "generation_tokens_total")}{{{model_label}}} {state.generation_tokens_total:.1f}',
            f'{_metric_name(config, "num_preemptions_total")}{{{model_label}}} 0',
            f'{_metric_name(config, "avg_generation_throughput_toks_per_s")}{{{model_label}}} {state.last_throughput:.3f}',
        ]
        for reason, value in state.success_by_reason.items():
            lines.append(
                f'{_metric_name(config, "request_success_total")}{{{model_label},finished_reason="{reason}"}} {value:.1f}'
            )
        histograms = [
            ("request_queue_time_seconds", state.queue_time_sum, state.queue_time_count),
            ("request_prefill_time_seconds", state.prefill_time_sum, state.request_count_for_hist),
            ("request_decode_time_seconds", state.decode_time_sum, state.request_count_for_hist),
            ("e2e_request_latency_seconds", state.e2e_time_sum, state.request_count_for_hist),
            ("time_to_first_token_seconds", state.ttft_sum, state.request_count_for_hist),
            ("request_prompt_tokens", state.prompt_tokens_total, state.request_count_for_hist),
            ("request_generation_tokens", state.generation_tokens_total, state.request_count_for_hist),
        ]
        for base, total, count in histograms:
            name = _metric_name(config, base)
            lines.append(f'{name}_sum{{{model_label}}} {total:.4f}')
            lines.append(f'{name}_count{{{model_label}}} {count:.0f}')
        return PlainTextResponse("\n".join(lines) + "\n")

    def _image_count(messages: list[dict]) -> int:
        count = 0
        for message in messages or []:
            content = message.get("content")
            if isinstance(content, list):
                count += sum(1 for part in content if isinstance(part, dict) and part.get("type") == "image_url")
        return count

    def _prompt_text(messages: list[dict]) -> str:
        parts = []
        for message in messages or []:
            content = message.get("content")
            if isinstance(content, str):
                parts.append(content)
            elif isinstance(content, list):
                for part in content:
                    if isinstance(part, dict) and part.get("type") == "text":
                        parts.append(str(part.get("text") or ""))
        return "\n".join(parts)

    async def _handle(payload: dict, raw: Request):
        messages = payload.get("messages") or []
        images = _image_count(messages)
        if images > config.max_images_per_prompt:
            return JSONResponse(
                status_code=400,
                content={"error": {"message": f"too many images: {images} > {config.max_images_per_prompt}"}},
            )
        if not messages:
            return JSONResponse(status_code=400, content={"error": {"message": "messages is required"}})
        stream = bool(payload.get("stream"))
        max_tokens = int(payload.get("max_tokens") or 16)
        prompt_text = _prompt_text(messages)
        prompt_tokens = _tokenize(prompt_text) + images * 32
        if prompt_tokens + max_tokens > config.max_model_len:
            return JSONResponse(
                status_code=400,
                content={"error": {"message": f"maximum context length is {config.max_model_len} tokens", "type": "BadRequestError"}},
            )
        async with state.lock:
            state.waiting += 1
        queue_start = time.monotonic()
        await asyncio.sleep(0.005 * max(0, state.running))
        async with state.lock:
            state.waiting = max(0, state.waiting - 1)
            state.running += 1
            state.total_requests += 1
            state.queue_time_sum += time.monotonic() - queue_start
            state.queue_time_count += 1
            previous = list(state.recent_prompts[-8:])
            state.recent_prompts.append(prompt_text[:4000])
            state.recent_prompts = state.recent_prompts[-8:]
            block = 16
            cached_tokens = 0
            if prompt_text:
                raw_cached = _common_prefix_tokens(previous, prompt_text)
                cached_tokens = (raw_cached // block) * block
                cached_tokens = min(cached_tokens, prompt_tokens)
            state.prefix_queries += prompt_tokens
            state.prefix_hits += cached_tokens
            state.prompt_tokens_total += prompt_tokens
        started = time.monotonic()
        prefill = config.prefill_ms / 1000.0
        await asyncio.sleep(prefill)
        ttft = time.monotonic() - started
        content = "".join(f"模拟输出片段{i}。" for i in range(max_tokens))
        completion_tokens = min(max_tokens, _tokenize(content) or max_tokens)
        error = config.error_rate > 0 and (hash(uuid.uuid4().hex) % 10000) / 10000.0 < config.error_rate
        usage = None
        if not config.no_usage:
            usage = {
                "prompt_tokens": prompt_tokens,
                "completion_tokens": completion_tokens,
                "total_tokens": prompt_tokens + completion_tokens,
            }
            if config.cached_tokens_supported and cached_tokens > 0:
                usage["prompt_tokens_details"] = {"cached_tokens": cached_tokens}
        request_id = "chatcmpl-" + uuid.uuid4().hex[:16]
        created = int(time.time())

        async def finish(status_reason: str, failed: bool = False) -> None:
            elapsed = time.monotonic() - started
            async with state.lock:
                state.running = max(0, state.running - 1)
                state.e2e_time_sum += elapsed
                state.ttft_sum += ttft
                state.prefill_time_sum += prefill
                state.decode_time_sum += max(0.0, elapsed - prefill)
                state.request_count_for_hist += 1
                if failed:
                    state.failed_requests += 1
                else:
                    state.generation_tokens_total += completion_tokens
                    state.success_by_reason[status_reason] = state.success_by_reason.get(status_reason, 0.0) + 1
                if elapsed > 0:
                    state.last_throughput = completion_tokens / elapsed

        if error:
            await finish("error", failed=True)
            return JSONResponse(status_code=500, content={"error": {"message": "mock internal error", "type": "InternalServerError"}})

        if not stream:
            for _ in range(max_tokens):
                await asyncio.sleep(config.decode_ms_per_token / 1000.0)
            await finish("stop")
            body = {
                "id": request_id,
                "object": "chat.completion",
                "created": created,
                "model": config.model,
                "choices": [
                    {
                        "index": 0,
                        "message": {"role": "assistant", "content": content},
                        "finish_reason": "stop",
                    }
                ],
            }
            if usage:
                body["usage"] = usage
            return JSONResponse(content=body)

        async def stream_body():
            for index in range(max_tokens):
                piece = f"模拟输出片段{index}。"
                await asyncio.sleep(config.decode_ms_per_token / 1000.0)
                chunk = {
                    "id": request_id,
                    "object": "chat.completion.chunk",
                    "created": created,
                    "model": config.model,
                    "choices": [{"index": 0, "delta": {"content": piece}, "finish_reason": None}],
                }
                yield f"data: {json.dumps(chunk, ensure_ascii=False)}\n\n"
            final = {
                "id": request_id,
                "object": "chat.completion.chunk",
                "created": created,
                "model": config.model,
                "choices": [{"index": 0, "delta": {}, "finish_reason": "stop"}] if not config.no_usage else [{"index": 0, "delta": {}, "finish_reason": "stop"}],
            }
            if usage:
                final["usage"] = usage
            yield f"data: {json.dumps(final, ensure_ascii=False)}\n\n"
            if usage:
                usage_chunk = {
                    "id": request_id,
                    "object": "chat.completion.chunk",
                    "created": created,
                    "model": config.model,
                    "choices": [],
                    "usage": usage,
                }
                yield f"data: {json.dumps(usage_chunk, ensure_ascii=False)}\n\n"
            yield "data: [DONE]\n\n"
            await finish("stop")

        return StreamingResponse(stream_body(), media_type="text/event-stream")

    @app.post("/v1/chat/completions")
    async def chat_completions(request: Request):
        payload = await request.json()
        return await _handle(payload, request)

    return app


def config_from_env() -> MockConfig:
    def env_bool(name: str, default: bool = False) -> bool:
        raw = os.environ.get(name)
        if raw is None:
            return default
        return raw.strip().lower() in {"1", "true", "yes", "on"}

    return MockConfig(
        model=os.environ.get("MOCK_MODEL", "mock-vllm-model"),
        version=os.environ.get("MOCK_VERSION", "0.11.2-mock"),
        max_model_len=int(os.environ.get("MOCK_MAX_MODEL_LEN", "8192")),
        prefill_ms=float(os.environ.get("MOCK_PREFILL_MS", "60")),
        decode_ms_per_token=float(os.environ.get("MOCK_DECODE_MS_PER_TOKEN", "8")),
        error_rate=float(os.environ.get("MOCK_ERROR_RATE", "0")),
        no_usage=env_bool("MOCK_NO_USAGE"),
        cached_tokens_supported=not env_bool("MOCK_NO_CACHED_TOKENS"),
        old_metric_names=env_bool("MOCK_OLD_METRICS"),
        metrics_prefix=os.environ.get("MOCK_METRICS_PREFIX", "vllm"),
        max_images_per_prompt=int(os.environ.get("MOCK_MAX_IMAGES", "4")),
        stall_metrics_ms=float(os.environ.get("MOCK_STALL_METRICS_MS", "0")),
    )


def main() -> None:
    import uvicorn

    port = int(os.environ.get("MOCK_PORT", "8001"))
    uvicorn.run(create_mock_app(config_from_env()), host="127.0.0.1", port=port, log_level="info")


if __name__ == "__main__":
    main()
