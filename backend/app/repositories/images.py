from __future__ import annotations

from ..core.timeutil import now_iso
from ..db.database import Database


class ImageRepository:
    def __init__(self, db: Database):
        self.db = db

    async def create(self, data: dict) -> dict:
        await self.db.execute(
            """INSERT INTO images (id, filename, stored_name, mime, size_bytes, sha256, width, height, created_at)
               VALUES (?,?,?,?,?,?,?,?,?)""",
            (
                data["id"],
                data["filename"],
                data["stored_name"],
                data["mime"],
                int(data["size_bytes"]),
                data["sha256"],
                data.get("width"),
                data.get("height"),
                data.get("created_at") or now_iso(),
            ),
        )
        return await self.get(data["id"])  # type: ignore[return-value]

    async def get(self, image_id: str) -> dict | None:
        return await self.db.fetchone("SELECT * FROM images WHERE id=?", (image_id,))

    async def list(self) -> list[dict]:
        return await self.db.fetchall("SELECT * FROM images ORDER BY created_at DESC")

    async def delete(self, image_id: str) -> dict | None:
        row = await self.get(image_id)
        if row is None:
            return None
        await self.db.execute("DELETE FROM images WHERE id=?", (image_id,))
        return row
