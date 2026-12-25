from __future__ import annotations

import base64

import pytest

from app.core.config import AppConfig
from app.core.errors import AppError
from app.repositories import (
    DialRepository,
    ImageRepository,
    SettingsRepository,
    TargetRepository,
)
from app.services import dialer as dialer_module
from app.services.calendar_service import CalendarService
from app.services.dialer import Dialer
from app.services.image_service import ImageService
from app.services.settings_service import SettingsService

TINY_PNG = base64.b64decode(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="
)
SLOTS = {"工作时段", "非工作时段", "节假日", "特殊工作日"}


def ok_result(**overrides) -> dict:
    base = {
        "success": True,
        "error_type": None,
        "error_message": None,
        "http_status": 200,
        "stream": True,
        "content": "hello",
        "finish_reason": "stop",
        "ttft_ms": 100.0,
        "e2e_ms": 500.0,
        "prompt_tokens": 128,
        "completion_tokens": 16,
        "cached_tokens": 0,
        "usage_present": True,
        "token_source": "usage",
        "output_preview": "hello",
    }
    base.update(overrides)
    return base


def fail_result(**overrides) -> dict:
    base = {
        "success": False,
        "error_type": "connection",
        "error_message": "连接失败：refused",
        "http_status": None,
        "stream": True,
        "content": "",
        "finish_reason": None,
        "ttft_ms": None,
        "e2e_ms": 1.0,
        "prompt_tokens": None,
        "completion_tokens": None,
        "cached_tokens": None,
        "usage_present": False,
        "token_source": None,
        "output_preview": "",
    }
    base.update(overrides)
    return base


def install_fake_client(monkeypatch, *, chat=None, metrics_text=None):
    """替换 dialer 内部的 LLMClient，记录调用并返回记录字典；不访问网络。"""
    record = {"instances": [], "chat_calls": [], "tokenize_calls": [], "probe_calls": 0}

    class FakeClient:
        def __init__(self, target):
            self.target = target
            self.closed = False
            record["instances"].append(self)

        async def tokenize(self, messages=None, prompt=None):
            record["tokenize_calls"].append({"messages": messages, "prompt": prompt})
            if messages is not None:
                return {"ok": True, "count": 4 + sum(len(m.get("content") or "") for m in messages), "error": None}
            return {"ok": True, "count": len(prompt or ""), "error": None}

        async def probe_metrics(self, timeout=2.0):
            record["probe_calls"] += 1
            if metrics_text is None:
                return {"ok": False, "status_code": 500, "text": "", "latency_ms": 1.0, "error": "HTTP 500"}
            return {
                "ok": True,
                "status_code": 200,
                "text": metrics_text(record["probe_calls"]),
                "latency_ms": 1.0,
                "error": None,
            }

        async def chat(self, messages, *, stream=True, max_tokens=32, temperature=0.0, ignore_eos=True, extra=None):
            call = {
                "messages": messages,
                "stream": stream,
                "max_tokens": max_tokens,
                "temperature": temperature,
                "ignore_eos": ignore_eos,
            }
            record["chat_calls"].append(call)
            if chat is not None:
                return chat(call, len(record["chat_calls"]))
            return ok_result()

        async def close(self):
            self.closed = True

    monkeypatch.setattr(dialer_module, "LLMClient", FakeClient)
    return record


def make_dialer(db, tmp_path, *, slo_watch=None):
    cfg = AppConfig(
        data_dir=tmp_path / "data",
        frontend_dist=tmp_path,
        open_browser=False,
        local_token="t",
    )
    settings = SettingsService(SettingsRepository(db))
    targets = TargetRepository(db)
    dials = DialRepository(db)
    images = ImageService(ImageRepository(db), cfg, settings)
    dialer = Dialer(targets, dials, settings, CalendarService(settings), images, slo_watch=slo_watch)
    return dialer, targets, dials, settings, images


async def make_target(targets: TargetRepository, **overrides) -> dict:
    payload = {
        "name": "拨测目标",
        "base_url": "http://127.0.0.1:8000/v1",
        "model": "m-1",
        "gpu_count": 2,
        "gpu_count_confirmed": True,
        "extra_headers": {},
        "capabilities": {"provider": "vllm"},
    }
    payload.update(overrides)
    return await targets.create(payload)


async def test_run_rejects_missing_target_and_invalid_params_before_calling_model(db, tmp_path, monkeypatch):
    dialer, targets, dials, settings, images = make_dialer(db, tmp_path)
    record = install_fake_client(monkeypatch)

    with pytest.raises(AppError) as exc:
        await dialer.run("missing", {})
    assert exc.value.code == "NOT_FOUND" and exc.value.status_code == 404

    target = await make_target(targets, max_model_len=1000)
    await settings.update({"max_dial_concurrency": 4, "max_images_per_request": 2})

    cases = [
        ({"concurrency": 5}, "INVALID_CONCURRENCY", 400),
        ({"concurrency": -1}, "INVALID_CONCURRENCY", 400),
        ({"max_tokens": 9000}, "INVALID_MAX_TOKENS", 400),
        ({"temperature": -0.1}, "INVALID_TEMPERATURE", 400),
        ({"temperature": 2.5}, "INVALID_TEMPERATURE", 400),
        ({"cache_scenario": "target", "hit_rate": 120}, "INVALID_HIT_RATE", 400),
        ({"cache_scenario": "target", "hit_rate": -1}, "INVALID_HIT_RATE", 400),
        ({"block_size": -1}, "INVALID_BLOCK_SIZE", 400),
        ({"warmup_count": -1}, "INVALID_WARMUP", 400),
        ({"warmup_count": 21}, "INVALID_WARMUP", 400),
        ({"input_tokens": 990}, "CONTEXT_LENGTH_EXCEEDED", 400),
        ({"input_tokens": -5}, "INVALID_INPUT_TOKENS", 400),
        ({"input_tokens": 0}, "INVALID_INPUT_TOKENS", 400),
        ({"concurrency": 0}, "INVALID_CONCURRENCY", 400),
        ({"max_tokens": "abc"}, "INVALID_MAX_TOKENS", 400),
        ({"temperature": "abc"}, "INVALID_TEMPERATURE", 400),
        ({"input_tokens": "abc"}, "INVALID_INPUT_TOKENS", 400),
        ({"cache_scenario": "target", "hit_rate": "abc"}, "INVALID_HIT_RATE", 400),
        ({"image_ids": "not-a-list"}, "INVALID_IMAGE", 400),
        ({"image_ids": ["a", "b", "c"]}, "TOO_MANY_IMAGES", 400),
        ({"image_ids": ["missing-image"]}, "NOT_FOUND", 404),
    ]
    for params, code, status in cases:
        with pytest.raises(AppError) as exc:
            await dialer.run(target["id"], params)
        assert exc.value.code == code, (params, exc.value.code, exc.value.message)
        assert exc.value.status_code == status, (params, exc.value.status_code)

    # 所有参数/目标校验都在构造 LLMClient 之前完成：不应产生任何模型请求或落库记录
    assert record["instances"] == []
    assert record["chat_calls"] == []
    _, total = await dials.list()
    assert total == 0


async def test_run_cold_scenario_persists_record_with_response_usage_hit_rate(db, tmp_path, monkeypatch):
    dialer, targets, dials, settings, images = make_dialer(db, tmp_path)
    await settings.update({"max_dial_concurrency": 10, "default_block_size": 16})
    target = await make_target(targets, metrics_enabled=False)

    def chat(call, n):
        return ok_result(
            prompt_tokens=128,
            completion_tokens=8,
            cached_tokens=16,
            ttft_ms=100.0,
            e2e_ms=420.0,
        )

    record = install_fake_client(monkeypatch, chat=chat)
    result = await dialer.run(
        target["id"],
        {
            "input_tokens": 64,
            "max_tokens": 8,
            "concurrency": 2,
            "warmup_count": 0,
            "block_size": 16,
            "cache_scenario": "cold",
        },
        trigger_source="plan",
    )

    # 冷缓存：无共享前缀、无预热，直接以 2 个并发请求测量
    assert result["cache_scenario"] == "cold"
    assert result["target_hit_rate"] == 0.0
    assert result["warmup_count"] == 0
    assert len(record["chat_calls"]) == 2
    assert record["probe_calls"] == 0  # metrics_enabled=False 时不应去探测 /metrics
    assert all(inst.closed for inst in record["instances"])

    # 指标聚合：响应 usage 口径命中率 = 16/128 = 12.5%，理论值 0%，偏差 +12.5pp
    assert result["status"] == "success"
    assert result["success_count"] == 2 and result["total_count"] == 2
    assert result["success_rate"] == 100.0
    assert result["theoretical_hit_rate"] == 0.0
    assert result["actual_hit_rate"] == 12.5
    assert result["actual_hit_rate_source"] == "response_usage"
    assert result["prometheus_hit_rate"] is None
    assert result["deviation_pp"] == 12.5
    assert result["prompt_tokens_total"] == 256
    assert result["completion_tokens_total"] == 16
    assert result["cached_tokens_total"] == 32
    assert result["cached_tokens_samples"] == 2
    assert result["ttft_p50_ms"] == 100.0
    assert result["e2e_p95_ms"] == 420.0
    assert result["tpot_p50_ms"] == 45.714
    assert result["token_source"] == "usage"
    assert result["qps"] > 0 and result["duration_ms"] > 0
    assert result["gpu_count"] == 2 and result["gpu_count_confirmed"] is True
    assert result["time_slot"] in SLOTS
    assert result["trigger_source"] == "plan"
    assert result["image_count"] == 0 and result["image_bytes"] == 0
    assert result["input_tokens_target"] == 64 and result["max_tokens"] == 8
    assert len(result["requests"]) == 2
    assert result["requests"][0]["tpot_ms"] == 45.714
    assert result["requests"][0]["index"] == 1

    # 冷缓存实际命中 > 0 与偏差 > 5pp 都应写入诊断说明
    diagnostics = result["diagnostics"]
    assert any("冷缓存场景未构造共享前缀" in item for item in diagnostics)
    assert any("高于理论值 12.5 个百分点" in item for item in diagnostics)
    # metrics_enabled=False 时不追加「服务端指标不可用」诊断
    assert not any("服务端指标不可用" in item for item in diagnostics)

    # 落库可从仓储读回
    stored = await dials.get(result["id"])
    assert stored["status"] == "success"
    assert stored["actual_hit_rate"] == 12.5
    assert stored["actual_hit_rate_source"] == "response_usage"
    items, total = await dials.list()
    assert total == 1 and items[0]["id"] == result["id"]


async def test_run_hot_scenario_warmup_failures_and_prometheus_cross_check(db, tmp_path, monkeypatch):
    dialer, targets, dials, settings, images = make_dialer(db, tmp_path)
    target = await make_target(targets)

    def metrics_text(call_no: int) -> str:
        hits = 100 if call_no == 1 else 180
        queries = 400 if call_no == 1 else 600
        return "\n".join(
            [
                f'vllm:prefix_cache_hits_total{{engine="0",model_name="m-1"}} {hits}',
                f'vllm:prefix_cache_queries_total{{engine="0",model_name="m-1"}} {queries}',
                f'vllm:num_requests_running{{engine="0",model_name="m-1"}} 1.0',
            ]
        )

    def chat(call, n):
        if n <= 2:
            return fail_result()
        return ok_result(prompt_tokens=128, completion_tokens=8, cached_tokens=96, ttft_ms=120.0, e2e_ms=520.0)

    record = install_fake_client(monkeypatch, chat=chat, metrics_text=metrics_text)
    result = await dialer.run(
        target["id"],
        {
            "input_tokens": 128,
            "max_tokens": 16,
            "concurrency": 1,
            "warmup_count": 2,
            "block_size": 16,
            "temperature": 0.3,
            "ignore_eos": False,
            "cache_scenario": "hot",
        },
    )

    # 2 次预热（失败）+ 1 次正式请求
    assert len(record["chat_calls"]) == 3
    warmup_calls = record["chat_calls"][:2]
    assert all(c["max_tokens"] == 8 and c["temperature"] == 0.0 and c["ignore_eos"] is True for c in warmup_calls)
    measured = record["chat_calls"][2]
    assert measured["max_tokens"] == 16 and measured["temperature"] == 0.3 and measured["ignore_eos"] is False
    assert record["probe_calls"] == 2  # 正式请求前后各一次 /metrics 快照

    # 理论命中率 = 对齐前缀 112 / 输入 128 = 87.5%；响应口径 96/128 = 75%
    assert result["cache_scenario"] == "hot"
    assert result["target_hit_rate"] == 100.0
    assert result["warmup_count"] == 2
    assert result["theoretical_hit_rate"] == 87.5
    assert result["actual_hit_rate"] == 75.0
    assert result["actual_hit_rate_source"] == "both"
    # Prometheus 口径：(180-100)/(600-400) = 40%，仅作交叉参考
    assert result["prometheus_hit_rate"] == 40.0
    assert result["deviation_pp"] == -12.5
    assert result["temperature"] == 0.3 and result["ignore_eos"] is False
    assert result["server_metrics_before"]["available"] is True
    assert result["server_metrics_before"]["metrics"]["prefix_cache_hits_total"] == 100.0
    assert result["server_metrics_after"]["metrics"]["prefix_cache_queries_total"] == 600.0

    diagnostics = result["diagnostics"]
    assert any("预热请求有 2/2 次失败" in item for item in diagnostics)
    assert any("低于理论值 12.5 个百分点" in item for item in diagnostics)
    assert any("40.00%" in item and "counter_delta" in item for item in diagnostics)
    assert not any("服务端指标不可用" in item for item in diagnostics)


async def test_run_non_metrics_provider_reports_unavailable_and_nulls(db, tmp_path, monkeypatch):
    dialer, targets, dials, settings, images = make_dialer(db, tmp_path)
    target = await make_target(
        targets,
        base_url="http://127.0.0.1:9000/v1",
        capabilities={"provider": "openai"},
        metrics_enabled=True,
    )

    def chat(call, n):
        return ok_result(
            prompt_tokens=64,
            completion_tokens=4,
            cached_tokens=None,
            usage_present=False,
            token_source="estimated",
            ttft_ms=50.0,
            e2e_ms=200.0,
        )

    record = install_fake_client(monkeypatch, chat=chat)
    result = await dialer.run(
        target["id"],
        {"input_tokens": 64, "max_tokens": 8, "concurrency": 1, "warmup_count": 0, "cache_scenario": "cold"},
    )

    # openai 接入类型不提供 /metrics：不探测、不伪造命中率
    assert record["probe_calls"] == 0
    assert result["server_metrics_before"]["available"] is False
    assert result["server_metrics_before"]["reason"] == "当前接入类型不提供 /metrics"
    assert result["actual_hit_rate"] is None
    assert result["actual_hit_rate_source"] is None
    assert result["prometheus_hit_rate"] is None
    assert result["deviation_pp"] is None
    assert result["token_source"] == "estimated"
    assert result["cached_tokens_samples"] == 0

    diagnostics = result["diagnostics"]
    assert any("服务端指标不可用：当前接入类型不提供 /metrics" in item for item in diagnostics)
    assert any("未获取到实际缓存命中数据" in item for item in diagnostics)
    assert any("输出 Token 数为估算值" in item for item in diagnostics)


async def test_run_attaches_images_and_slo_watch_failure_does_not_block(db, tmp_path, monkeypatch):
    dialer, targets, dials, settings, images = make_dialer(db, tmp_path)
    target = await make_target(targets, metrics_enabled=False)
    uploaded = await images.upload("pic.png", TINY_PNG)
    image_data = await images.data_url(uploaded["id"])

    record = install_fake_client(
        monkeypatch,
        chat=lambda call, n: ok_result(prompt_tokens=80, completion_tokens=4, cached_tokens=None),
    )
    params = {
        "input_tokens": 64,
        "max_tokens": 8,
        "concurrency": 1,
        "warmup_count": 0,
        "cache_scenario": "target",
        "hit_rate": 50,
        "image_ids": [uploaded["id"]],
    }

    calls = []

    class Watch:
        async def evaluate(self, target_arg, record_arg):
            calls.append((target_arg["id"], record_arg["id"]))

    class BrokenWatch:
        async def evaluate(self, target_arg, record_arg):
            raise RuntimeError("watch boom")

    dialer.slo_watch = Watch()
    first = await dialer.run(target["id"], params)
    assert calls == [(target["id"], first["id"])]

    # 请求体包含图片 data_url；图片场景标记估算并给出诊断
    content = record["chat_calls"][0]["messages"][0]["content"]
    assert isinstance(content, list)
    assert content[0]["type"] == "text"
    assert content[1]["type"] == "image_url"
    assert content[1]["image_url"]["url"] == image_data["data_url"]
    assert first["image_count"] == 1
    assert first["image_bytes"] == len(TINY_PNG)
    assert first["image_ids"] == [uploaded["id"]]
    # 图片场景含估算成分；理论命中率按实际 prompt_tokens 重算：对齐前缀 32 / 80 = 40%
    assert first["target_hit_rate"] == 50.0
    assert first["theoretical_hit_rate_estimated"] is True
    assert first["theoretical_hit_rate"] == 40.0
    assert any("请求包含图片" in item for item in first["diagnostics"])

    # SLO 看守异常只记日志，不影响拨测落库与返回
    dialer.slo_watch = BrokenWatch()
    second = await dialer.run(target["id"], params)
    assert second["status"] == "success" and second["id"] != first["id"]
    _, total = await dials.list()
    assert total == 2
