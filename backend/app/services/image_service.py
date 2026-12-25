from __future__ import annotations

import asyncio
import base64
import hashlib
import uuid
from pathlib import Path

from ..core.config import AppConfig
from ..core.errors import AppError, not_found
from ..core.timeutil import now_iso
from ..repositories.images import ImageRepository
from .settings_service import SettingsService

MAGIC = {
    b"\xff\xd8\xff": ("jpg", "image/jpeg"),
    b"\x89PNG\r\n\x1a\n": ("png", "image/png"),
    b"BM": ("bmp", "image/bmp"),
}
ALLOWED_EXT = {"jpg", "jpeg", "png", "webp", "bmp"}


def detect_image_mime(data: bytes) -> tuple[str, str] | None:
    for magic, info in MAGIC.items():
        if data.startswith(magic):
            return info
    if len(data) >= 12 and data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "webp", "image/webp"
    return None


class ImageService:
    def __init__(self, repo: ImageRepository, cfg: AppConfig, settings: SettingsService):
        self.repo = repo
        self.cfg = cfg
        self.settings = settings

    def _path(self, stored_name: str) -> Path:
        return self.cfg.images_dir / stored_name

    def _write_file(self, path: Path, data: bytes) -> None:
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(data)

    def _read_file(self, path: Path) -> bytes:
        if not path.exists():
            raise not_found("图片文件不存在")
        return path.read_bytes()

    def _read_builtin(self) -> tuple[str, bytes]:
        path = self.cfg.repo_root / "backend" / "app" / "assets" / "vision_test.png"
        if not path.exists():
            raise AppError("VISION_ASSET_MISSING", "内置测试图片缺失", status_code=500)
        return "image/png", path.read_bytes()

    async def upload(self, filename: str, data: bytes) -> dict:
        s = await self.settings.all()
        max_bytes = int(s.get("max_image_size_mb", 10)) * 1024 * 1024
        if not data:
            raise AppError("INVALID_IMAGE", "上传的图片为空")
        if len(data) > max_bytes:
            raise AppError(
                "IMAGE_TOO_LARGE",
                f"图片大小 {len(data) / 1024 / 1024:.2f}MB 超过上限 {s.get('max_image_size_mb', 10)}MB",
            )
        detected = detect_image_mime(data)
        ext_from_name = Path(filename or "").suffix.lower().lstrip(".")
        if detected is None:
            raise AppError("INVALID_IMAGE", "不支持的图片格式，仅支持 jpg/png/webp/bmp")
        ext, mime = detected
        alias_match = ext == "jpg" and ext_from_name == "jpeg"
        if ext_from_name and ext_from_name in ALLOWED_EXT and ext_from_name != ext and not alias_match:
            raise AppError("INVALID_IMAGE", "文件扩展名与图片内容不一致")
        if ext_from_name and ext_from_name not in ALLOWED_EXT:
            raise AppError("INVALID_IMAGE", "文件扩展名与图片内容不一致")
        image_id = uuid.uuid4().hex
        stored_name = f"{image_id}.{ext}"
        await asyncio.to_thread(self._write_file, self._path(stored_name), data)
        meta = await self.repo.create(
            {
                "id": image_id,
                "filename": filename or stored_name,
                "stored_name": stored_name,
                "mime": mime,
                "size_bytes": len(data),
                "sha256": hashlib.sha256(data).hexdigest(),
                "width": None,
                "height": None,
                "created_at": now_iso(),
            }
        )
        return self._decorate(meta)

    def _decorate(self, meta: dict | None) -> dict | None:
        if meta is None:
            return None
        out = dict(meta)
        out["url"] = f"/api/images/{out['id']}/file"
        return out

    async def list(self) -> list[dict]:
        return [self._decorate(m) for m in await self.repo.list()]

    async def get(self, image_id: str) -> dict:
        meta = await self.repo.get(image_id)
        if meta is None:
            raise not_found("图片不存在")
        return meta

    async def get_bytes(self, image_id: str) -> tuple[dict, bytes]:
        meta = await self.get(image_id)
        data = await asyncio.to_thread(self._read_file, self._path(meta["stored_name"]))
        return meta, data

    async def data_url(self, image_id: str) -> dict:
        meta, data = await self.get_bytes(image_id)
        encoded = await asyncio.to_thread(base64.b64encode, data)
        return {
            "id": meta["id"],
            "filename": meta["filename"],
            "mime": meta["mime"],
            "size_bytes": meta["size_bytes"],
            "data_url": f"data:{meta['mime']};base64,{encoded.decode()}",
        }

    async def delete(self, image_id: str) -> bool:
        meta = await self.repo.delete(image_id)
        if meta is None:
            return False
        await asyncio.to_thread(self._path(meta["stored_name"]).unlink, missing_ok=True)
        return True

    async def builtin_test_image(self) -> tuple[str, bytes]:
        return await asyncio.to_thread(self._read_builtin)
