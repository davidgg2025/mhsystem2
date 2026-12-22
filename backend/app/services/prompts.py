from __future__ import annotations

import math
import random
import string
import uuid
from dataclasses import dataclass

from ..clients.openai_client import estimate_tokens
from ..core.errors import AppError

UNIT_TEXT = (
    "国家电网大模型运营保障平台用于验证前缀缓存命中率的共享上下文内容，"
    "包含运行指标、服务健康、响应延迟与吞吐分析；请保持注意力并完整读取以下材料。"
)


@dataclass
class PromptPlan:
    scenario: str
    requested_hit_rate: float
    input_tokens_target: int
    block_size: int
    prefix_text: str
    suffix_template: str
    suffix_marker: str
    prefix_full_tokens: int | None
    aligned_prefix_tokens: int
    theoretical_hit_rate: float
    estimated: bool
    has_image: bool
    warmup_needed: bool


async def _tokenize_text(tokenize_text, text: str) -> int | None:
    if tokenize_text is None:
        return None
    try:
        count = await tokenize_text(text)
        return int(count) if count is not None else None
    except Exception:
        return None


async def _text_for_tokens(tokenize_text, target_tokens: int) -> tuple[str, bool]:
    """构造 token 数接近 target_tokens 的文本；返回 (text, estimated)。"""
    if target_tokens <= 0:
        return "", False
    if tokenize_text is None:
        return (UNIT_TEXT * max(1, math.ceil(target_tokens / 24)))[: max(8, int(target_tokens * 1.4))], True

    unit_tokens = await _tokenize_text(tokenize_text, UNIT_TEXT)
    if not unit_tokens:
        return (UNIT_TEXT * max(1, math.ceil(target_tokens / 24)))[: max(8, int(target_tokens * 1.4))], True

    repeats = max(1, math.ceil(target_tokens / max(1, unit_tokens))) + 1
    long_text = UNIT_TEXT * repeats
    # 在长文本上二分查找字符数，使 token 数不超过目标（最多 12 次 /tokenize 调用）
    lo, hi = 0, len(long_text)
    best = ""
    best_tokens = 0
    for _ in range(12):
        if lo >= hi:
            break
        mid = (lo + hi + 1) // 2
        candidate = long_text[:mid]
        count = await _tokenize_text(tokenize_text, candidate)
        if count is None:
            return long_text[: max(8, int(target_tokens * 1.4))], True
        if count <= target_tokens:
            best = candidate
            best_tokens = count
            lo = mid
        else:
            hi = mid - 1
    if not best:
        # 目标很小：退回到单字符
        best = "国" * min(max(1, target_tokens), 16)
        best_tokens = target_tokens
    # 若离目标差得较多，按比例补齐少量字符
    if best_tokens < target_tokens and len(best) < len(long_text):
        missing = target_tokens - best_tokens
        extra_chars = min(len(long_text) - len(best), max(1, missing))
        candidate = long_text[: len(best) + extra_chars]
        count = await _tokenize_text(tokenize_text, candidate)
        if count is not None and count <= target_tokens:
            best = candidate
    return best, False


async def build_prompt_plan(
    *,
    input_tokens: int,
    hit_rate: float,
    block_size: int,
    tokenize_prompt=None,
    tokenize_messages=None,
    has_image: bool = False,
    scenario: str = "target",
) -> PromptPlan:
    T = int(input_tokens)
    B = int(block_size)
    h = max(0.0, min(1.0, float(hit_rate)))
    if T < 1:
        raise AppError("INVALID_INPUT_TOKENS", "输入长度必须为正整数")
    if B < 1:
        raise AppError("INVALID_BLOCK_SIZE", "block 大小必须为正整数")
    if h > 0 and T < B:
        raise AppError(
            "INFEASIBLE_PROMPT",
            f"输入长度 {T} 小于单个 block（{B} tokens），无法构造前缀缓存命中；请提高输入长度或选择 0% 场景。",
        )

    estimated = False
    overhead = 0
    if tokenize_messages is not None:
        try:
            ov = await tokenize_messages([{"role": "user", "content": ""}])
            if ov:
                overhead = int(ov)
        except Exception:
            overhead = 0
    if not overhead:
        overhead = 0 if tokenize_prompt is not None else 16
        if tokenize_prompt is None:
            estimated = True

    if h <= 0:
        prefix_text = ""
        aligned_full = 0
        suffix_target = T
    else:
        aligned_target = max(B, math.floor((T * h) / B) * B)
        aligned_target = min(aligned_target, T - B) if T > B else 0
        aligned_target = max(0, math.floor(aligned_target / B) * B)
        prefix_text_tokens = max(0, aligned_target - overhead)
        prefix_text, est = await _text_for_tokens(tokenize_prompt, prefix_text_tokens)
        estimated = estimated or est
        if tokenize_messages is not None and not has_image:
            full = await _tokenize_text(tokenize_messages, [{"role": "user", "content": prefix_text}])
            prefix_full_tokens = full if full is not None else estimate_tokens(prefix_text) + overhead
        elif tokenize_messages is not None and has_image:
            full = await _tokenize_text(tokenize_messages, [{"role": "user", "content": prefix_text}])
            prefix_full_tokens = full if full is not None else estimate_tokens(prefix_text) + overhead
            estimated = True
        else:
            prefix_full_tokens = estimate_tokens(prefix_text) + overhead
            estimated = True
        aligned_full = math.floor(prefix_full_tokens / B) * B
        suffix_target = max(B, T - aligned_full)
        if has_image:
            estimated = True

    marker = "0000000000000000"
    if suffix_target <= 0:
        suffix_target = max(4, min(T, 16))
    suffix_body, est2 = await _text_for_tokens(tokenize_prompt, max(1, suffix_target - 6))
    suffix_template = f"[请求标识 {marker}] {suffix_body}"
    estimated = estimated or est2

    if h <= 0:
        theoretical = 0.0
    else:
        theoretical = (aligned_full / T * 100.0) if T > 0 else 0.0
        theoretical = max(0.0, min(100.0, theoretical))

    if scenario == "cold":
        h = 0.0
    return PromptPlan(
        scenario=scenario,
        requested_hit_rate=h,
        input_tokens_target=T,
        block_size=B,
        prefix_text=prefix_text,
        suffix_template=suffix_template,
        suffix_marker=marker,
        prefix_full_tokens=aligned_full if h > 0 else 0,
        aligned_prefix_tokens=aligned_full if h > 0 else 0,
        theoretical_hit_rate=round(theoretical, 2),
        estimated=estimated,
        has_image=has_image,
        warmup_needed=(h > 0 and aligned_full > 0),
    )


def random_marker() -> str:
    return uuid.uuid4().hex[:16]


def make_request_text(plan: PromptPlan, marker: str | None = None) -> str:
    tag = marker or random_marker()
    suffix = plan.suffix_template.replace(plan.suffix_marker, tag)
    return f"{plan.prefix_text}{suffix}"


def build_messages(text: str, image_data: list[dict] | None = None) -> list[dict]:
    if not image_data:
        return [{"role": "user", "content": text}]
    content: list[dict] = [{"type": "text", "text": text}]
    for img in image_data:
        content.append({"type": "image_url", "image_url": {"url": img["data_url"]}})
    return [{"role": "user", "content": content}]


def recompute_theoretical(plan: PromptPlan, actual_prompt_tokens: float | None) -> float:
    if plan.aligned_prefix_tokens <= 0:
        return 0.0
    if actual_prompt_tokens and actual_prompt_tokens > 0:
        rate = plan.aligned_prefix_tokens / float(actual_prompt_tokens) * 100.0
        return round(max(0.0, min(100.0, rate)), 2)
    return plan.theoretical_hit_rate
