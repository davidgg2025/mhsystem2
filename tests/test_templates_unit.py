from __future__ import annotations

import pytest

from app.core.errors import AppError
from app.repositories import SettingsRepository
from app.services.settings_service import SettingsService
from app.services.templates import BUILTIN_TEMPLATES, TemplateService


def make_service(db):
    settings = SettingsService(SettingsRepository(db))
    return TemplateService(settings), settings


async def test_builtin_templates_listed_and_fetched_by_id(db):
    service, _ = make_service(db)

    catalog = await service.list()
    items = catalog["items"]
    builtin_ids = [item["id"] for item in items]
    assert builtin_ids == [item["id"] for item in BUILTIN_TEMPLATES]
    assert len(items) == 4
    assert all(item["builtin"] is True for item in items)

    quick = await service.get("builtin-quick-check")
    assert quick["builtin"] is True
    assert quick["kind"] == "single"
    assert quick["config"]["input_tokens"] == 256
    assert quick["config"]["duration_sec"] == 10

    matrix = await service.get("builtin-capacity-matrix")
    assert matrix["kind"] == "group"
    assert matrix["config"]["matrix"]["concurrency"] == [1, 4, 8, 16, 32]

    with pytest.raises(AppError) as exc:
        await service.get("builtin-not-exist")
    assert exc.value.code == "NOT_FOUND" and exc.value.status_code == 404


async def test_save_rejects_invalid_payloads_without_side_effects(db):
    service, settings = make_service(db)

    invalid_payloads = [
        ["not", "a", "dict"],
        "string-payload",
        {"name": "", "kind": "single", "config": {}},
        {"name": "   ", "kind": "single", "config": {}},
        {"name": "n" * 61, "kind": "single", "config": {}},
        {"name": "合法名称", "kind": "matrix", "config": {}},
        {"name": "合法名称", "kind": "single", "config": ["not-a-dict"]},
        {"name": "合法名称", "kind": "single"},
    ]
    for payload in invalid_payloads:
        with pytest.raises(AppError) as exc:
            await service.save(payload)
        assert exc.value.code == "INVALID_TEMPLATE", payload
        assert exc.value.status_code == 400

    assert (await settings.all())["custom_templates"] == []
    assert len((await service.list())["items"]) == 4


async def test_save_creates_multiple_and_rejects_duplicate_names(db):
    service, settings = make_service(db)

    created = await service.save(
        {
            "name": "  策略-A  ",
            "description": "x" * 250,
            "kind": "group",
            "config": {"matrix": {"concurrency": [1, 2]}, "cooldown_sec": 1},
        }
    )
    assert created["builtin"] is False
    assert created["name"] == "策略-A"
    assert len(created["id"]) == 12
    assert len(created["description"]) == 200
    assert created["kind"] == "group"
    assert created["config"] == {"matrix": {"concurrency": [1, 2]}, "cooldown_sec": 1}

    # 同名新建被拒绝，且不覆盖已有策略
    with pytest.raises(AppError) as exc:
        await service.save({"name": "策略-A", "kind": "single", "config": {"concurrency": 2}})
    assert exc.value.code == "TEMPLATE_EXISTS" and exc.value.status_code == 409
    with pytest.raises(AppError) as exc:
        await service.save({"name": "快速体检", "kind": "single", "config": {}})
    assert exc.value.code == "TEMPLATE_EXISTS" and exc.value.status_code == 409

    # 支持新增多个不同名称的自定义策略
    long_name = "名" * 60
    second = await service.save({"name": long_name, "kind": "single", "config": {}})
    assert second["name"] == long_name
    assert second["id"] != created["id"]

    stored = (await settings.all())["custom_templates"]
    assert len(stored) == 2
    assert [item["name"] for item in stored] == [long_name, "策略-A"]  # 新保存的排在最前

    catalog = await service.list()
    assert len(catalog["items"]) == 6
    custom_items = [item for item in catalog["items"] if not item["builtin"]]
    assert [item["name"] for item in custom_items] == [long_name, "策略-A"]
    fetched = await service.get(created["id"])
    assert fetched["builtin"] is False and fetched["name"] == "策略-A"


async def test_update_custom_strategy_and_rejects_builtin_or_conflicts(db):
    service, settings = make_service(db)
    first = await service.save(
        {"name": "策略-A", "description": "旧说明", "kind": "single", "config": {"concurrency": 1}}
    )
    second = await service.save({"name": "策略-B", "kind": "single", "config": {"concurrency": 2}})

    updated = await service.update(
        first["id"],
        {
            "name": "策略-A2",
            "description": "新说明",
            "kind": "group",
            "config": {"matrix": {"concurrency": [1, 4]}, "cooldown_sec": 2, "fail_strategy": "stop"},
        },
    )
    assert updated["id"] == first["id"]
    assert updated["name"] == "策略-A2"
    assert updated["description"] == "新说明"
    assert updated["kind"] == "group"
    assert updated["config"]["matrix"]["concurrency"] == [1, 4]
    assert updated["builtin"] is False

    # 修改为同名（与其它自定义或内置策略冲突）被拒绝
    with pytest.raises(AppError) as exc:
        await service.update(first["id"], {"name": second["name"]})
    assert exc.value.code == "TEMPLATE_EXISTS" and exc.value.status_code == 409
    with pytest.raises(AppError) as exc:
        await service.update(first["id"], {"name": "缓存命中率验证"})
    assert exc.value.code == "TEMPLATE_EXISTS" and exc.value.status_code == 409

    # 内置策略不可修改；不存在的策略返回 404
    with pytest.raises(AppError) as exc:
        await service.update("builtin-quick-check", {"name": "改名"})
    assert exc.value.code == "INVALID_TEMPLATE" and exc.value.status_code == 400
    with pytest.raises(AppError) as exc:
        await service.update("custom-not-exist", {"name": "改名"})
    assert exc.value.code == "NOT_FOUND" and exc.value.status_code == 404

    # 列表顺序不变，内容已更新
    custom_items = [item for item in (await service.list())["items"] if not item["builtin"]]
    assert [item["name"] for item in custom_items] == ["策略-B", "策略-A2"]
    assert (await settings.all())["custom_templates"][1]["description"] == "新说明"


async def test_update_rejects_invalid_payload_without_side_effects(db):
    service, settings = make_service(db)
    saved = await service.save({"name": "策略-A", "kind": "single", "config": {"concurrency": 1}})
    original = (await settings.all())["custom_templates"]

    invalid_payloads = [
        {"kind": "matrix"},
        {"name": "   "},
        {"name": "n" * 61},
        {"config": ["not-a-dict"]},
    ]
    for payload in invalid_payloads:
        with pytest.raises(AppError) as exc:
            await service.update(saved["id"], payload)
        assert exc.value.code == "INVALID_TEMPLATE", payload
        assert exc.value.status_code == 400
    assert (await settings.all())["custom_templates"] == original


async def test_delete_builtin_missing_and_custom(db):
    service, settings = make_service(db)

    with pytest.raises(AppError) as exc:
        await service.delete("builtin-quick-check")
    assert exc.value.code == "INVALID_TEMPLATE" and exc.value.status_code == 400

    with pytest.raises(AppError) as exc:
        await service.delete("custom-not-exist")
    assert exc.value.code == "NOT_FOUND" and exc.value.status_code == 404

    saved = await service.save({"name": "待删除模板", "kind": "single", "config": {"concurrency": 1}})
    assert await service.delete(saved["id"]) == {"ok": True}
    assert (await settings.all())["custom_templates"] == []
    assert len((await service.list())["items"]) == 4

    with pytest.raises(AppError) as exc:
        await service.delete(saved["id"])
    assert exc.value.code == "NOT_FOUND"
