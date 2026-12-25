from __future__ import annotations

import base64

import pytest

from app.core.errors import AppError
from app.repositories import ImageRepository, SettingsRepository, TargetRepository
from app.repositories.chat import ChatRepository
from app.services import chat as chat_module
from app.services.chat import MAX_HISTORY_MESSAGES, ChatService
from app.services.image_service import ImageService
from app.services.settings_service import SettingsService

TINY_PNG = base64.b64decode(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="
)


def default_events(call_no: int, messages: list[dict]) -> list[dict]:
    return [
        {"type": "delta", "content": "你"},
        {"type": "delta", "content": "好"},
        {
            "type": "done",
            "content": "你好",
            "metrics": {
                "ttft_ms": 12.5,
                "e2e_ms": 40.0,
                "tpot_ms": 27.5,
                "tps": 36.364,
                "prompt_tokens": 8,
                "completion_tokens": 2,
                "token_source": "usage",
            },
        },
    ]


def install_fake_client(monkeypatch, events_factory=default_events):
    record = {"calls": [], "closed": 0}

    class FakeClient:
        def __init__(self, target):
            self.target = target

        async def chat_stream_events(self, messages, *, max_tokens=256, temperature=0.0, ignore_eos=False, extra=None):
            record["calls"].append(
                {
                    "messages": messages,
                    "max_tokens": max_tokens,
                    "temperature": temperature,
                    "ignore_eos": ignore_eos,
                }
            )
            for event in events_factory(len(record["calls"]), messages):
                yield event

        async def close(self):
            record["closed"] += 1

    monkeypatch.setattr(chat_module, "LLMClient", FakeClient)
    return record


def make_service(db, cfg):
    settings = SettingsService(SettingsRepository(db))
    targets = TargetRepository(db)
    repo = ChatRepository(db)
    images = ImageService(ImageRepository(db), cfg, settings)
    service = ChatService(repo, targets, settings, images)
    return service, repo, targets, settings, images


async def make_target(targets: TargetRepository, name: str = "体验目标", model: str = "mock-model") -> dict:
    return await targets.create(
        {
            "name": name,
            "base_url": "http://127.0.0.1:8000/v1",
            "model": model,
            "extra_headers": {},
            "capabilities": {"provider": "vllm"},
        }
    )


async def collect(agen) -> list[dict]:
    return [event async for event in agen]


async def test_stream_rejects_invalid_payload_and_missing_target(db, cfg, monkeypatch):
    service, repo, targets, settings, images = make_service(db, cfg)
    record = install_fake_client(monkeypatch)

    with pytest.raises(AppError) as exc:
        await collect(service.stream(["not-a-dict"]))
    assert exc.value.code == "INVALID_CHAT" and exc.value.status_code == 400

    with pytest.raises(AppError) as exc:
        await collect(service.stream({"target_id": "nope", "message": "你好"}))
    assert exc.value.code == "NOT_FOUND" and exc.value.status_code == 404

    target = await make_target(targets)
    other = await make_target(targets, name="另一个目标")
    other_session = await repo.create(
        {"id": "sess-other", "target_id": other["id"], "target_name": other["name"], "model_name": other["model"], "title": "别的会话"}
    )

    cases = [
        ({"target_id": target["id"], "message": "   "}, "INVALID_CHAT", 400),
        ({"target_id": target["id"], "message": "hi", "max_tokens": 9000}, "INVALID_MAX_TOKENS", 400),
        ({"target_id": target["id"], "message": "hi", "max_tokens": -1}, "INVALID_MAX_TOKENS", 400),
        ({"target_id": target["id"], "message": "hi", "max_tokens": "abc"}, "INVALID_MAX_TOKENS", 400),
        ({"target_id": target["id"], "message": "hi", "temperature": 2.5}, "INVALID_TEMPERATURE", 400),
        ({"target_id": target["id"], "message": "hi", "temperature": "abc"}, "INVALID_TEMPERATURE", 400),
        ({"target_id": target["id"], "message": "", "image_id": "missing-image"}, "NOT_FOUND", 404),
        ({"target_id": target["id"], "message": "hi", "temperature": -0.1}, "INVALID_TEMPERATURE", 400),
        ({"target_id": target["id"], "message": "hi", "session_id": "missing"}, "NOT_FOUND", 404),
        ({"target_id": target["id"], "message": "hi", "session_id": other_session["id"]}, "INVALID_CHAT", 400),
    ]
    for payload, code, status in cases:
        with pytest.raises(AppError) as exc:
            await collect(service.stream(payload))
        assert exc.value.code == code, (payload, exc.value.code, exc.value.message)
        assert exc.value.status_code == status, (payload, exc.value.status_code)

    # 校验失败时既不调用模型也不新建会话
    assert record["calls"] == []
    _, total = await repo.list()
    assert total == 1  # 只有显式预置的 other_session


async def test_stream_creates_session_and_builds_multi_turn_messages(db, cfg, monkeypatch):
    service, repo, targets, settings, images = make_service(db, cfg)
    target = await make_target(targets)
    record = install_fake_client(monkeypatch)

    message = "请用一句话介绍你自己，这样标题会被截断到二十四字符以内"
    events = await collect(service.stream({"target_id": target["id"], "message": message}))
    assert [event["type"] for event in events] == ["meta", "delta", "delta", "done", "complete"]

    meta = events[0]
    assert meta["session_id"] and meta["target_name"] == "体验目标" and meta["model"] == "mock-model"
    assert len(meta["request_id"]) == 32
    assert [e["content"] for e in events if e["type"] == "delta"] == ["你", "好"]
    assert events[-1]["session_id"] == meta["session_id"]
    assert events[-1]["error"] is None
    assert events[-1]["metrics"]["completion_tokens"] == 2

    # 首次调用使用默认 max_tokens=min(512, 32*8)=256、temperature=0.7
    first_call = record["calls"][0]
    assert first_call["max_tokens"] == 256 and first_call["temperature"] == 0.7
    assert first_call["ignore_eos"] is False
    assert first_call["messages"] == [{"role": "user", "content": message}]
    assert record["closed"] == 1

    session = await repo.get(meta["session_id"])
    assert session["title"] == message[:24]
    assert len(session["messages"]) == 2
    user_msg, assistant_msg = session["messages"]
    assert user_msg["role"] == "user" and user_msg["content"] == message
    assert user_msg["image_id"] is None and user_msg["image_name"] is None
    assert user_msg["created_at"]
    assert assistant_msg["role"] == "assistant" and assistant_msg["content"] == "你好"
    assert assistant_msg["metrics"]["ttft_ms"] == 12.5
    assert assistant_msg["error"] is None

    # 第二轮带 session_id：请求带上历史（user + assistant），并按传入参数覆盖 max_tokens/temperature
    second = await collect(
        service.stream(
            {
                "target_id": target["id"],
                "session_id": meta["session_id"],
                "message": "继续说说",
                "max_tokens": 64,
                "temperature": 0.2,
            }
        )
    )
    assert second[-1]["type"] == "complete" and second[-1]["error"] is None
    second_call = record["calls"][1]
    assert second_call["max_tokens"] == 64 and second_call["temperature"] == 0.2
    assert second_call["messages"] == [
        {"role": "user", "content": message},
        {"role": "assistant", "content": "你好"},
        {"role": "user", "content": "继续说说"},
    ]
    session = await repo.get(meta["session_id"])
    assert len(session["messages"]) == 4
    assert session["title"] == message[:24]
    assert record["closed"] == 2


async def test_stream_image_only_message_and_follow_up(db, cfg, monkeypatch):
    service, repo, targets, settings, images = make_service(db, cfg)
    target = await make_target(targets)
    uploaded = await images.upload("图.png", TINY_PNG)
    image_data = await images.data_url(uploaded["id"])
    record = install_fake_client(monkeypatch)

    events = await collect(service.stream({"target_id": target["id"], "image_id": uploaded["id"]}))
    assert events[-1]["type"] == "complete" and events[-1]["error"] is None
    session_id = events[0]["session_id"]

    first_messages = record["calls"][0]["messages"]
    assert len(first_messages) == 1 and first_messages[0]["role"] == "user"
    content = first_messages[0]["content"]
    assert content == [
        {"type": "text", "text": "请描述这张图片。"},
        {"type": "image_url", "image_url": {"url": image_data["data_url"]}},
    ]

    session = await repo.get(session_id)
    assert session["title"] == "图片对话"
    user_msg, assistant_msg = session["messages"]
    assert user_msg["content"] == ""
    assert user_msg["image_id"] == uploaded["id"] and user_msg["image_name"] == "图.png"
    assert assistant_msg["role"] == "assistant"

    # 第二轮同时带文字和图片：拒绝空内容，使用给定文字；历史中的空内容用户消息被过滤
    second = await collect(
        service.stream(
            {
                "target_id": target["id"],
                "session_id": session_id,
                "image_id": uploaded["id"],
                "message": "看图说话",
            }
        )
    )
    assert second[-1]["type"] == "complete" and second[-1]["error"] is None
    second_messages = record["calls"][1]["messages"]
    assert second_messages[0] == {"role": "assistant", "content": "你好"}
    assert second_messages[-1]["role"] == "user"
    assert second_messages[-1]["content"][0] == {"type": "text", "text": "看图说话"}
    assert second_messages[-1]["content"][1]["image_url"]["url"] == image_data["data_url"]


async def test_stream_caps_history_and_records_error_without_assistant_message(db, cfg, monkeypatch):
    service, repo, targets, settings, images = make_service(db, cfg)
    target = await make_target(targets)

    # 历史截断：保留最近 MAX_HISTORY_MESSAGES 条，并过滤空内容消息
    history = [
        {"role": "user" if i % 2 == 0 else "assistant", "content": "" if i == 10 else f"m{i}", "created_at": "2026-01-01T10:00:00"}
        for i in range(25)
    ]
    session = await repo.create(
        {
            "id": "sess-history",
            "target_id": target["id"],
            "target_name": target["name"],
            "model_name": target["model"],
            "title": "长会话",
            "messages": history,
        }
    )
    record = install_fake_client(monkeypatch)
    await collect(service.stream({"target_id": target["id"], "session_id": session["id"], "message": "新问题"}))
    sent = record["calls"][0]["messages"]
    expected_history = [
        {"role": "user" if i % 2 == 0 else "assistant", "content": f"m{i}"}
        for i in range(len(history) - MAX_HISTORY_MESSAGES, len(history))
        if i != 10
    ]
    assert sent == expected_history + [{"role": "user", "content": "新问题"}]
    stored = await repo.get(session["id"])
    assert len(stored["messages"]) == len(history) + 2

    # 错误路径：模型返回 error 事件 → complete 带 error，仅保存用户消息
    def error_events(call_no, messages):
        return [{"type": "error", "error_type": "timeout", "message": "请求超时：read timeout", "http_status": None}]

    install_fake_client(monkeypatch, events_factory=error_events)
    events = await collect(service.stream({"target_id": target["id"], "message": "会失败的请求"}))
    assert [event["type"] for event in events] == ["meta", "error", "complete"]
    assert events[-1]["metrics"] == {}
    assert events[-1]["error"]["error_type"] == "timeout"
    failed = await repo.get(events[0]["session_id"])
    assert len(failed["messages"]) == 1
    assert failed["messages"][0]["role"] == "user" and failed["messages"][0]["content"] == "会失败的请求"


async def test_session_list_get_rename_delete(db, cfg):
    service, repo, targets, settings, images = make_service(db, cfg)
    target = await make_target(targets)

    first = await repo.create(
        {
            "id": "sess-1",
            "target_id": target["id"],
            "target_name": target["name"],
            "model_name": target["model"],
            "title": "会话一",
            "messages": [{"role": "user", "content": "a"}, {"role": "assistant", "content": "b"}],
        }
    )
    second = await repo.create(
        {
            "id": "sess-2",
            "target_id": target["id"],
            "target_name": target["name"],
            "model_name": target["model"],
            "title": "会话二",
            "messages": [{"role": "user", "content": "c"}],
        }
    )

    listing = await service.list_sessions()
    assert listing["total"] == 2 and listing["limit"] == 50 and listing["offset"] == 0
    by_id = {item["id"]: item for item in listing["items"]}
    assert set(by_id) == {"sess-1", "sess-2"}
    assert by_id["sess-1"]["message_count"] == 2 and by_id["sess-2"]["message_count"] == 1
    assert by_id["sess-1"]["target_id"] == target["id"]
    assert by_id["sess-1"]["target_name"] == target["name"]
    assert by_id["sess-1"]["model_name"] == target["model"]
    assert "messages" not in by_id["sess-1"]

    page_a = await service.list_sessions(limit=1, offset=0)
    page_b = await service.list_sessions(limit=1, offset=1)
    assert page_a["total"] == 2 and page_b["total"] == 2
    assert {page_a["items"][0]["id"], page_b["items"][0]["id"]} == {"sess-1", "sess-2"}

    detail = await service.get_session("sess-1")
    assert len(detail["messages"]) == 2

    with pytest.raises(AppError) as exc:
        await service.rename_session("sess-1", "   ")
    assert exc.value.code == "INVALID_TITLE" and exc.value.status_code == 400

    renamed = await service.rename_session("sess-1", "  " + "标" * 100)
    assert renamed["title"] == "标" * 80

    with pytest.raises(AppError) as exc:
        await service.rename_session("missing", "新标题")
    assert exc.value.code == "NOT_FOUND" and exc.value.status_code == 404

    with pytest.raises(AppError) as exc:
        await service.get_session("missing")
    assert exc.value.code == "NOT_FOUND"
    with pytest.raises(AppError) as exc:
        await service.delete_session("missing")
    assert exc.value.code == "NOT_FOUND"

    assert await service.delete_session("sess-1") == {"ok": True}
    remaining, total = await repo.list()
    assert total == 1 and remaining[0]["id"] == second["id"]
    assert first["id"] == "sess-1" and first["title"] == "会话一"
