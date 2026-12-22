from __future__ import annotations

import pytest

from app.core.errors import AppError
from app.services.prompts import (
    PromptPlan,
    build_messages,
    build_prompt_plan,
    make_request_text,
    recompute_theoretical,
)


async def fake_tokenize_text(text: str) -> int:
    return len(text)


async def fake_tokenize_messages(messages: list[dict]) -> int:
    total = 4  # 消息包装开销
    for m in messages:
        content = m.get("content")
        if isinstance(content, str):
            total += len(content)
    return total


async def test_build_plan_cold():
    plan = await build_prompt_plan(input_tokens=256, hit_rate=0.0, block_size=16, scenario="cold")
    assert plan.theoretical_hit_rate == 0.0
    assert plan.aligned_prefix_tokens == 0
    assert plan.prefix_text == ""
    assert plan.warmup_needed is False
    assert plan.scenario == "cold"
    text = make_request_text(plan, marker="abcd1234567890ef")
    assert text.startswith("[请求标识 abcd1234567890ef]")


async def test_build_plan_target_hit_rate_aligned_to_block():
    plan = await build_prompt_plan(
        input_tokens=1000,
        hit_rate=0.8,
        block_size=16,
        tokenize_prompt=fake_tokenize_text,
        tokenize_messages=fake_tokenize_messages,
        scenario="target",
    )
    # 80% of 1000 = 800，按 block 16 对齐 → 800；消息开销 4 → 前缀文本 796
    assert plan.aligned_prefix_tokens == 800
    assert plan.theoretical_hit_rate == 80.0
    assert plan.prefix_full_tokens == 800
    assert plan.warmup_needed is True
    assert plan.estimated is False

    text_a = make_request_text(plan, marker="aaaaaaaaaaaaaaaa")
    text_b = make_request_text(plan, marker="bbbbbbbbbbbbbbbb")
    assert text_a.startswith(plan.prefix_text)
    assert text_b.startswith(plan.prefix_text)
    assert "[请求标识 aaaaaaaaaaaaaaaa]" in text_a
    assert "[请求标识 bbbbbbbbbbbbbbbb]" in text_b
    assert "0000000000000000" not in text_a
    assert text_a != text_b
    # 共享前缀一致，仅后缀不同
    assert text_a[: len(plan.prefix_text)] == text_b[: len(plan.prefix_text)]


async def test_build_plan_infeasible_and_edge_small_input():
    with pytest.raises(AppError) as exc:
        await build_prompt_plan(input_tokens=10, hit_rate=0.5, block_size=16)
    assert exc.value.code == "INFEASIBLE_PROMPT"

    # 命中率 0 时允许小于 block 长度的输入
    plan = await build_prompt_plan(input_tokens=10, hit_rate=0.0, block_size=16, tokenize_prompt=fake_tokenize_text)
    assert plan.theoretical_hit_rate == 0.0

    # 20 tokens、16 block、90%：对齐后为 0 前缀，不应异常
    plan2 = await build_prompt_plan(
        input_tokens=20,
        hit_rate=0.9,
        block_size=16,
        tokenize_prompt=fake_tokenize_text,
        tokenize_messages=fake_tokenize_messages,
    )
    assert plan2.aligned_prefix_tokens == 0
    assert plan2.theoretical_hit_rate == 0.0
    assert plan2.warmup_needed is False

    with pytest.raises(AppError) as exc2:
        await build_prompt_plan(input_tokens=0, hit_rate=0.5, block_size=16)
    assert exc2.value.code == "INVALID_INPUT_TOKENS"

    with pytest.raises(AppError) as exc3:
        await build_prompt_plan(input_tokens=100, hit_rate=0.5, block_size=0)
    assert exc3.value.code == "INVALID_BLOCK_SIZE"


async def test_build_plan_hit_rate_clamped():
    plan = await build_prompt_plan(
        input_tokens=400,
        hit_rate=1.5,
        block_size=16,
        tokenize_prompt=fake_tokenize_text,
        tokenize_messages=fake_tokenize_messages,
    )
    assert 0.0 <= plan.theoretical_hit_rate <= 100.0
    # 全部命中时预留至少一个 block 的 suffix，避免命中率超过 100%
    assert plan.aligned_prefix_tokens <= 400 - 16
    assert plan.theoretical_hit_rate <= 100.0


async def test_build_plan_estimated_without_tokenizer():
    plan = await build_prompt_plan(input_tokens=200, hit_rate=0.5, block_size=16, scenario="target")
    assert plan.estimated is True
    assert plan.prefix_text != ""
    assert plan.theoretical_hit_rate > 0
    assert plan.warmup_needed is True


async def test_build_plan_tokenizer_failure_falls_back_to_estimate():
    async def broken(text: str) -> int:
        raise RuntimeError("tokenize unavailable")

    plan = await build_prompt_plan(
        input_tokens=300,
        hit_rate=0.5,
        block_size=16,
        tokenize_prompt=broken,
        tokenize_messages=broken,
    )
    assert plan.estimated is True
    assert plan.prefix_text != ""
    assert plan.theoretical_hit_rate >= 0.0


async def test_build_plan_with_image_marks_estimated():
    plan = await build_prompt_plan(
        input_tokens=500,
        hit_rate=0.5,
        block_size=16,
        tokenize_prompt=fake_tokenize_text,
        tokenize_messages=fake_tokenize_messages,
        has_image=True,
    )
    assert plan.has_image is True
    assert plan.estimated is True


def test_recompute_theoretical():
    plan = PromptPlan(
        scenario="target",
        requested_hit_rate=0.8,
        input_tokens_target=1000,
        block_size=16,
        prefix_text="",
        suffix_template="",
        suffix_marker="m",
        prefix_full_tokens=800,
        aligned_prefix_tokens=800,
        theoretical_hit_rate=80.0,
        estimated=False,
        has_image=False,
        warmup_needed=True,
    )
    assert recompute_theoretical(plan, 1000) == 80.0
    assert recompute_theoretical(plan, 2000) == 40.0
    assert recompute_theoretical(plan, None) == 80.0
    assert recompute_theoretical(plan, 0) == 80.0

    cold = PromptPlan(**{**plan.__dict__, "aligned_prefix_tokens": 0, "theoretical_hit_rate": 0.0})
    assert recompute_theoretical(cold, 1000) == 0.0


def test_build_messages_text_and_vision():
    plain = build_messages("你好")
    assert plain == [{"role": "user", "content": "你好"}]
    img = {"data_url": "data:image/png;base64,AAAA", "filename": "a.png", "mime": "image/png"}
    vision = build_messages("描述图片", [img, img])
    content = vision[0]["content"]
    assert vision[0]["role"] == "user"
    assert content[0] == {"type": "text", "text": "描述图片"}
    assert content[1]["type"] == "image_url"
    assert content[1]["image_url"]["url"] == img["data_url"]
    assert len(content) == 3
