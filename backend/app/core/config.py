from __future__ import annotations

import json
import os
import uuid
from dataclasses import dataclass, field
from datetime import datetime
from pathlib import Path

APP_ID = "mhsystem"
APP_NAME = "模型运营组件"
VERSION = "0.12.0"
ALLOWED_BIND_HOSTS = {"127.0.0.1"}
MODE_PROD = "prod"
MODE_DEMO = "demo"
VALID_MODES = (MODE_PROD, MODE_DEMO)
MODE_FILE_NAME = "mode.json"


def normalize_mode(value: object) -> str:
    raw = str(value or "").strip().lower()
    return raw if raw in VALID_MODES else MODE_PROD


def mode_label(mode: str) -> str:
    return "演示模式" if normalize_mode(mode) == MODE_DEMO else "生产模式"


def read_mode(base_data_dir: Path) -> str:
    """读取基础数据目录下的模式文件；缺失或损坏时回落到生产模式。"""
    path = Path(base_data_dir) / MODE_FILE_NAME
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except Exception:
        return MODE_PROD
    return normalize_mode(data.get("mode") if isinstance(data, dict) else data)


def write_mode(base_data_dir: Path, mode: str) -> str:
    """把运行模式写入基础数据目录（模式文件跨数据作用域共享）。"""
    normalized = normalize_mode(mode)
    base = Path(base_data_dir)
    base.mkdir(parents=True, exist_ok=True)
    path = base / MODE_FILE_NAME
    tmp = base / f".{MODE_FILE_NAME}.tmp"
    payload = {
        "mode": normalized,
        "updated_at": datetime.now().replace(microsecond=0).isoformat(timespec="seconds"),
    }
    tmp.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
    tmp.replace(path)
    return normalized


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
    # 运行模式：生产模式使用 data_dir；演示模式使用 base_data_dir/demo 独立作用域
    mode: str = MODE_PROD
    base_data_dir: Path | None = None

    def __post_init__(self) -> None:
        self.mode = normalize_mode(self.mode)
        self.data_dir = Path(self.data_dir)
        if self.base_data_dir is None:
            self.base_data_dir = self.data_dir
        else:
            self.base_data_dir = Path(self.base_data_dir)
        if self.mode == MODE_DEMO and self.data_dir == self.base_data_dir:
            self.data_dir = self.base_data_dir / MODE_DEMO

    @property
    def db_path(self) -> Path:
        return self.data_dir / "app.db"

    @property
    def mode_file(self) -> Path:
        return Path(self.base_data_dir or self.data_dir) / MODE_FILE_NAME

    def scoped_data_dir(self, mode: str) -> Path:
        base = Path(self.base_data_dir or self.data_dir)
        return base / MODE_DEMO if normalize_mode(mode) == MODE_DEMO else base

    def apply_mode(self, mode: str) -> str:
        """切换运行模式并同步生效数据目录（调用方负责重连数据库与重启后台任务）。"""
        self.mode = normalize_mode(mode)
        self.data_dir = self.scoped_data_dir(self.mode)
        return self.mode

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
                self.base_data_dir or self.data_dir,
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
    base_data = Path(data_dir).expanduser().resolve() if data_dir else _repo_root() / "data"
    mode = read_mode(base_data)
    active_data = base_data / MODE_DEMO if mode == MODE_DEMO else base_data
    cfg = AppConfig(
        host=os.environ.get("PLATFORM_HOST", "127.0.0.1").strip(),
        port=int(os.environ.get("PLATFORM_PORT", "8765")),
        data_dir=active_data,
        base_data_dir=base_data,
        mode=mode,
        version=os.environ.get("PLATFORM_VERSION", VERSION),
        open_browser=not _env_bool("PLATFORM_NO_BROWSER", False),
    )
    return cfg
