from __future__ import annotations

import uuid
from typing import AsyncGenerator

from ..clients.openai_client import LLMClient
from ..core.errors import bad_request, not_found
from ..core.timeutil import now_iso
from ..repositories.chat import ChatRepository
from ..repositories.targets import TargetRepository
from .image_service import ImageService
from .settings_service import SettingsService

MAX_HISTORY_MESSAGES = 20


class ChatService:
    """模型体验（简版）：文本多轮 + 单图、流式输出、逐轮指标、会话保存。

    体验对话不计入拨测与压测统计，仅保存会话消息与指标。
    """

    def __init__(
        self,
        repo: ChatRepository,
        targets: TargetRepository,
        settings: SettingsService,
        images: ImageService,
    ):
        self.repo = repo
        self.targets = targets
        self.settings = settings
        self.images = images

    async def list_sessions(self, limit: int = 50, offset: int = 0) -> dict:
        items, total = await self.repo.list(limit=limit, offset=offset)
        slim = []
        for item in items:
            messages = item.get("messages") or []
            slim.append(
                {
                    "id": item["id"],
                    "target_id": item["target_id"],
                    "target_name": item.get("target_name"),
                    "model_name": item.get("model_name"),
                    "title": item.get("title"),
                    "message_count": len(messages),
                    "updated_at": item.get("updated_at"),
                    "created_at": item.get("created_at"),
                }
            )
        return {"items": slim, "total": total, "limit": limit, "offset": offset}

    async def get_session(self, session_id: str) -> dict:
        session = await self.repo.get(session_id)
        if session is None:
            raise not_found("会话不存在")
        return session

    async def delete_session(self, session_id: str) -> dict:
        ok = await self.repo.delete(session_id)
        if not ok:
            raise not_found("会话不存在")
        return {"ok": True}

    async def rename_session(self, session_id: str, title: str) -> dict:
        session = await self.repo.get(session_id)
        if session is None:
            raise not_found("会话不存在")
        if not str(title or "").strip():
            raise bad_request("标题不能为空", "INVALID_TITLE")
        return await self.repo.update(session_id, {"title": str(title).strip()[:80]}) or {}

    async def stream(
        self,
        payload: dict,
    ) -> AsyncGenerator[dict, None]:
        if not isinstance(payload, dict):
            raise bad_request("请求应为对象", "INVALID_CHAT")
        target_id = str(payload.get("target_id") or "")
        target = await self.targets.get(target_id)
        if target is None:
            raise not_found("目标不存在")
        text = str(payload.get("message") or "").strip()
        image_id = payload.get("image_id")
        if not text and not image_id:
            raise bad_request("请输入消息内容", "INVALID_CHAT")
        settings = await self.settings.all()
        raw_max_tokens = payload.get("max_tokens")
        if raw_max_tokens is None or raw_max_tokens == "":
            max_tokens = min(512, int(settings.get("default_dial_max_tokens", 32)) * 8)
        else:
            try:
                max_tokens = int(raw_max_tokens)
            except (TypeError, ValueError) as exc:
                raise bad_request("max_tokens 应为整数", "INVALID_MAX_TOKENS") from exc
        if not (1 <= max_tokens <= 8192):
            raise bad_request("max_tokens 应在 1–8192 之间", "INVALID_MAX_TOKENS")
        raw_temperature = payload.get("temperature")
        if raw_temperature is None or raw_temperature == "":
            temperature = 0.7
        else:
            try:
                temperature = float(raw_temperature)
            except (TypeError, ValueError) as exc:
                raise bad_request("temperature 应为数字", "INVALID_TEMPERATURE") from exc
        if not (0.0 <= temperature <= 2.0):
            raise bad_request("temperature 应在 0–2 之间", "INVALID_TEMPERATURE")
        session_id = payload.get("session_id")
        session = None
        if session_id:
            session = await self.repo.get(str(session_id))
            if session is None:
                raise not_found("会话不存在")
            if session["target_id"] != target_id:
                raise bad_request("会话所属目标与当前目标不一致", "INVALID_CHAT")
        # 先校验图片再创建会话，避免图片不存在时遗留空会话
        image_data = None
        if image_id:
            image_data = await self.images.data_url(str(image_id))
        if session is None:
            title = text[:24] if text else "图片对话"
            session = await self.repo.create(
                {
                    "id": uuid.uuid4().hex,
                    "target_id": target_id,
                    "target_name": target.get("name", ""),
                    "model_name": target.get("model", ""),
                    "title": title or "新会话",
                    "messages": [],
                }
            )
        history = list(session.get("messages") or [])[-MAX_HISTORY_MESSAGES:]
        messages = [{"role": m["role"], "content": m["content"]} for m in history if m.get("content")]
        if image_data:
            content = [{"type": "text", "text": text or "请描述这张图片。"}]
            content.append({"type": "image_url", "image_url": {"url": image_data["data_url"]}})
            messages.append({"role": "user", "content": content})
        else:
            messages.append({"role": "user", "content": text})
        user_message = {
            "role": "user",
            "content": text,
            "image_id": image_data["id"] if image_data else None,
            "image_name": image_data["filename"] if image_data else None,
            "created_at": now_iso(),
        }
        yield {
            "type": "meta",
            "session_id": session["id"],
            "target_name": target.get("name"),
            "model": target.get("model"),
            "request_id": uuid.uuid4().hex,
        }
        client = LLMClient(target)
        content_parts: list[str] = []
        metrics: dict = {}
        error: dict | None = None
        try:
            async for event in client.chat_stream_events(
                messages,
                max_tokens=max_tokens,
                temperature=temperature,
                ignore_eos=False,
            ):
                if event["type"] == "delta":
                    content_parts.append(event["content"])
                    yield event
                elif event["type"] == "done":
                    metrics = event.get("metrics") or {}
                    content_parts = [event.get("content") or "".join(content_parts)]
                    yield {"type": "done", "metrics": metrics}
                elif event["type"] == "error":
                    error = event
                    yield event
        finally:
            await client.close()
            assistant_text = "".join(content_parts)
            current = await self.repo.get(session["id"])
            stored = list((current or {}).get("messages") or [])
            stored.append(user_message)
            if assistant_text or metrics:
                stored.append(
                    {
                        "role": "assistant",
                        "content": assistant_text,
                        "metrics": metrics,
                        "error": error,
                        "created_at": now_iso(),
                    }
                )
            await self.repo.update(
                session["id"],
                {
                    "messages": stored,
                    "title": (current or {}).get("title") or session.get("title") or "新会话",
                },
            )
        yield {"type": "complete", "session_id": session["id"], "metrics": metrics, "error": error}
