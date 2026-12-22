from __future__ import annotations

import os
import uuid
from dataclasses import dataclass, field
from pathlib import Path

APP_ID = "mhsystem"
APP_NAME = "模型健康管理系统"
VERSION = "0.2.0"
ALLOWED_BIND_HOSTS = {"127.0.0.1"}


class StartupError(RuntimeError):
    """启动阶段可预期的配置或环境错误。"""


def _repo_root() -> Path:
    # backend/app/core/config.py -> 仓库根目录
    return Path(__file__).resolve().parents[3]


def _env_bool(name: str, default: bool = False) -> bool:
    raw = os.environ.get(name)
    if raw is None:
        return default
    return raw.strip().lower() in {"1", "true", "yes", "on"}


@dataclass
class AppConfig:
    host: str = "127.0.0.1"
    port: int = 8765
    data_dir: Path = field(default_factory=lambda: _repo_root() / "data")
    frontend_dist: Path = field(default_factory=lambda: _repo_root() / "frontend" / "dist")
    repo_root: Path = field(default_factory=_repo_root)
    version: str = VERSION
    instance_id: str = field(default_factory=lambda: uuid.uuid4().hex)
    open_browser: bool = True
    # 启动时由 make_token 注入，测试可显式指定
    local_token: str | None = None

    @property
    def db_path(self) -> Path:
        return self.data_dir / "app.db"

    @property
    def backups_dir(self) -> Path:
        return self.data_dir / "backups"

    @property
    def reports_dir(self) -> Path:
        return self.data_dir / "reports"

    @property
    def images_dir(self) -> Path:
        return self.data_dir / "images"

    @property
    def certs_dir(self) -> Path:
        return self.data_dir / "certs"

    @property
    def logs_dir(self) -> Path:
        return self.data_dir / "logs"

    def validate(self) -> None:
        host = (self.host or "").strip()
        if host not in ALLOWED_BIND_HOSTS:
            raise StartupError(
                f"仅允许绑定回环地址 127.0.0.1，当前配置为 {host!r}，启动已终止。"
            )
        if not isinstance(self.port, int) or not (1 <= self.port <= 65535):
            raise StartupError(f"端口配置非法：{self.port!r}，应为 1–65535 的整数。")

    def ensure_data_dir(self) -> None:
        """创建数据目录并检查可写性，不满足时抛出中文 StartupError。"""
        try:
            for p in (
                self.data_dir,
                self.backups_dir,
                self.reports_dir,
                self.images_dir,
                self.certs_dir,
                self.logs_dir,
            ):
                p.mkdir(parents=True, exist_ok=True)
            probe = self.data_dir / ".write_probe"
            probe.write_text("ok", encoding="utf-8")
            probe.unlink(missing_ok=True)
        except OSError as exc:
            raise StartupError(
                f"数据目录不可写：{self.data_dir}。请将程序解压到桌面或非 Program Files 的可写目录后重试。"
                f"（原始错误：{exc}）"
            ) from exc


def load_config() -> AppConfig:
    data_dir = os.environ.get("PLATFORM_DATA_DIR")
    cfg = AppConfig(
        host=os.environ.get("PLATFORM_HOST", "127.0.0.1").strip(),
        port=int(os.environ.get("PLATFORM_PORT", "8765")),
        data_dir=Path(data_dir).expanduser().resolve() if data_dir else _repo_root() / "data",
        version=os.environ.get("PLATFORM_VERSION", VERSION),
        open_browser=not _env_bool("PLATFORM_NO_BROWSER", False),
    )
    return cfg
