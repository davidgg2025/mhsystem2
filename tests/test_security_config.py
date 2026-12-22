from __future__ import annotations

from pathlib import Path

import pytest

from app.core.config import AppConfig, StartupError, load_config
from app.core.logging import is_sensitive_key, mask_headers, mask_secret, redact_text
from app.core.security import _hostname_of


def test_config_validate_rejects_non_loopback():
    with pytest.raises(StartupError):
        AppConfig(host="0.0.0.0").validate()
    with pytest.raises(StartupError):
        AppConfig(host="localhost").validate()
    with pytest.raises(StartupError):
        AppConfig(host="192.168.1.10").validate()
    AppConfig(host="127.0.0.1").validate()


def test_config_validate_port():
    with pytest.raises(StartupError):
        AppConfig(port=0).validate()
    with pytest.raises(StartupError):
        AppConfig(port=70000).validate()
    AppConfig(port=1).validate()
    AppConfig(port=65535).validate()


def test_ensure_data_dir_creates_subdirs(tmp_path: Path):
    cfg = AppConfig(data_dir=tmp_path / "data")
    cfg.ensure_data_dir()
    for sub in ("backups", "reports", "images", "certs", "logs"):
        assert (cfg.data_dir / sub).is_dir()
    assert not (cfg.data_dir / ".write_probe").exists()


def test_ensure_data_dir_unwritable(tmp_path: Path):
    blocker = tmp_path / "blocked"
    blocker.write_text("file", encoding="utf-8")
    cfg = AppConfig(data_dir=blocker)
    with pytest.raises(StartupError) as exc:
        cfg.ensure_data_dir()
    assert "数据目录不可写" in str(exc.value)


def test_load_config_env(monkeypatch, tmp_path: Path):
    monkeypatch.setenv("PLATFORM_HOST", "0.0.0.0")
    monkeypatch.setenv("PLATFORM_PORT", "9999")
    monkeypatch.setenv("PLATFORM_DATA_DIR", str(tmp_path / "d"))
    monkeypatch.setenv("PLATFORM_NO_BROWSER", "1")
    cfg = load_config()
    assert cfg.host == "0.0.0.0"
    assert cfg.port == 9999
    assert cfg.data_dir == (tmp_path / "d").resolve()
    assert cfg.open_browser is False
    with pytest.raises(StartupError):
        cfg.validate()


def test_load_config_defaults(monkeypatch):
    for key in ("PLATFORM_HOST", "PLATFORM_PORT", "PLATFORM_DATA_DIR", "PLATFORM_VERSION", "PLATFORM_NO_BROWSER"):
        monkeypatch.delenv(key, raising=False)
    cfg = load_config()
    assert cfg.host == "127.0.0.1"
    assert cfg.port == 8765
    assert cfg.open_browser is True


def test_mask_secret_and_headers():
    assert mask_secret("") == ""
    assert mask_secret(None) == ""
    assert mask_secret("abc") == "••••"
    assert mask_secret("sk-1234567890") == "sk-••••890"
    masked = mask_headers(
        {
            "Authorization": "Bearer hdr-secret-998877",
            "X-Api-Key": "secret-key-123456",
            "X-Trace": "trace-value",
        }
    )
    assert masked["Authorization"].startswith("Bea") and masked["Authorization"].endswith("877")
    assert "hdr-secret-998877" not in masked["Authorization"]
    assert "secret-key-123456" not in masked["X-Api-Key"]
    assert masked["X-Trace"] == "trace-value"
    assert mask_headers(None) == {}
    assert is_sensitive_key("Authorization")
    assert is_sensitive_key("x-api-key")
    assert not is_sensitive_key("X-Trace")


def test_redact_text():
    out = redact_text("Authorization: Bearer abcdef1234567890 and sk-abcdef123456")
    assert "abcdef1234567890" not in out
    assert "sk-abcdef123456" not in out
    assert "••••" in out
    out2 = redact_text('api_key="mysecretvalue123"')
    assert "mysecretvalue123" not in out2
    assert redact_text("普通文本") == "普通文本"


def test_hostname_parser():
    assert _hostname_of("127.0.0.1:8765") == ("127.0.0.1", "8765")
    assert _hostname_of("LOCALHOST") == ("localhost", None)
    assert _hostname_of("[::1]:8765") == ("::1", "8765")
    assert _hostname_of("") == ("", None)
