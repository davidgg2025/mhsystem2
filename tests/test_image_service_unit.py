from __future__ import annotations

import base64
import hashlib

import pytest

from app.core.config import AppConfig
from app.core.errors import AppError
from app.repositories import ImageRepository, SettingsRepository
from app.services.image_service import ImageService, detect_image_mime
from app.services.settings_service import SettingsService

TINY_PNG = base64.b64decode(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="
)
TINY_JPG = b"\xff\xd8\xff\xe0" + b"\x00" * 16
TINY_BMP = b"BM" + b"\x00" * 16
TINY_WEBP = b"RIFF" + b"\x24\x00\x00\x00" + b"WEBPVP8 " + b"\x00" * 8


def make_service(db, cfg: AppConfig):
    settings = SettingsService(SettingsRepository(db))
    repo = ImageRepository(db)
    return ImageService(repo, cfg, settings), repo, settings


def test_detect_image_mime_magic_variants():
    assert detect_image_mime(TINY_PNG) == ("png", "image/png")
    assert detect_image_mime(TINY_JPG) == ("jpg", "image/jpeg")
    assert detect_image_mime(TINY_BMP) == ("bmp", "image/bmp")
    assert detect_image_mime(TINY_WEBP) == ("webp", "image/webp")
    assert detect_image_mime(b"GIF89a" + b"\x00" * 10) is None
    assert detect_image_mime(b"") is None
    assert detect_image_mime(b"RIFF1234WEB") is None  # 长度不足 12 字节，不能判 WEBP
    assert detect_image_mime(b"RIFF1234WEBP") == ("webp", "image/webp")


async def test_upload_rejects_empty_unknown_extension_and_oversize(db, cfg, tmp_path):
    service, repo, settings = make_service(db, cfg)

    with pytest.raises(AppError) as exc:
        await service.upload("empty.png", b"")
    assert exc.value.code == "INVALID_IMAGE" and exc.value.status_code == 400

    with pytest.raises(AppError) as exc:
        await service.upload("photo.jpg", TINY_PNG)
    assert exc.value.code == "INVALID_IMAGE" and "不一致" in exc.value.message

    with pytest.raises(AppError) as exc:
        await service.upload("anim.gif", b"GIF89a" + b"\x00" * 16)
    assert exc.value.code == "INVALID_IMAGE"

    # 扩展名与内容不一致：未知扩展名被拒绝
    with pytest.raises(AppError) as exc:
        await service.upload("note.txt", TINY_PNG)
    assert exc.value.code == "INVALID_IMAGE"
    assert "不一致" in exc.value.message

    # 无扩展名与 .jpeg 别名均可保存，存储扩展名以探测结果为准
    no_ext = await service.upload("blob", TINY_PNG)
    assert no_ext["filename"] == "blob" and no_ext["mime"] == "image/png"
    alias = await service.upload("photo.JPEG", TINY_JPG)
    assert alias["mime"] == "image/jpeg" and alias["stored_name"].endswith(".jpg")

    # 超过 max_image_size_mb 上限
    await settings.update({"max_image_size_mb": 1})
    big = TINY_PNG + b"\x00" * (1024 * 1024)
    with pytest.raises(AppError) as exc:
        await service.upload("big.png", big)
    assert exc.value.code == "IMAGE_TOO_LARGE" and exc.value.status_code == 400
    assert "超过上限 1MB" in exc.value.message

    # 失败的上传不应留下文件或元数据
    stored = await repo.list()
    assert len(stored) == 2
    files = sorted(p.name for p in cfg.images_dir.iterdir())
    assert files == sorted(item["stored_name"] for item in stored)


async def test_upload_get_list_data_url_delete_roundtrip(db, cfg):
    service, repo, settings = make_service(db, cfg)

    meta = await service.upload("样本.png", TINY_PNG)
    assert len(meta["id"]) == 32
    assert meta["filename"] == "样本.png"
    assert meta["stored_name"] == f"{meta['id']}.png"
    assert meta["mime"] == "image/png"
    assert meta["size_bytes"] == len(TINY_PNG)
    assert meta["sha256"] == hashlib.sha256(TINY_PNG).hexdigest()
    assert meta["width"] is None and meta["height"] is None
    assert meta["created_at"]
    assert meta["url"] == f"/api/images/{meta['id']}/file"

    path = cfg.images_dir / meta["stored_name"]
    assert path.exists() and path.read_bytes() == TINY_PNG

    listed = await service.list()
    assert [item["url"] for item in listed] == [meta["url"]]

    fetched_meta, data = await service.get_bytes(meta["id"])
    assert fetched_meta["id"] == meta["id"] and data == TINY_PNG

    resolved = await service.data_url(meta["id"])
    assert resolved["id"] == meta["id"]
    assert resolved["filename"] == "样本.png"
    assert resolved["mime"] == "image/png"
    assert resolved["size_bytes"] == len(TINY_PNG)
    prefix = "data:image/png;base64,"
    assert resolved["data_url"].startswith(prefix)
    assert base64.b64decode(resolved["data_url"][len(prefix) :]) == TINY_PNG

    assert await service.delete(meta["id"]) is True
    assert not path.exists()
    assert await service.list() == []
    with pytest.raises(AppError) as exc:
        await service.get(meta["id"])
    assert exc.value.code == "NOT_FOUND" and exc.value.status_code == 404
    assert await service.delete(meta["id"]) is False


async def test_missing_file_and_builtin_asset_errors(db, cfg, tmp_path):
    service, repo, settings = make_service(db, cfg)

    meta = await service.upload("gone.png", TINY_PNG)
    (cfg.images_dir / meta["stored_name"]).unlink()
    with pytest.raises(AppError) as exc:
        await service.get_bytes(meta["id"])
    assert exc.value.code == "NOT_FOUND" and exc.value.status_code == 404
    # 文件已丢失时仍可清理元数据
    assert await service.delete(meta["id"]) is True

    # 默认 repo_root 指向真实仓库，内置测试图片存在且为 PNG
    mime, data = await service.builtin_test_image()
    assert mime == "image/png"
    assert data.startswith(b"\x89PNG\r\n\x1a\n")

    # 内置资产缺失时返回明确错误
    broken_cfg = AppConfig(
        data_dir=cfg.data_dir,
        frontend_dist=cfg.frontend_dist,
        repo_root=tmp_path / "missing-repo",
        open_browser=False,
        local_token="t",
    )
    broken, _, _ = make_service(db, broken_cfg)
    with pytest.raises(AppError) as exc:
        await broken.builtin_test_image()
    assert exc.value.code == "VISION_ASSET_MISSING"
    assert exc.value.status_code == 500
