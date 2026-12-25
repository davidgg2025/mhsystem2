from __future__ import annotations

import pytest

from app.clients.openai_client import LLMClient
from app.core.errors import AppError
from app.core.logging import is_sensitive_key, mask_headers, redact_text


def _target(**overrides) -> dict:
    target = {"base_url": "https://127.0.0.1:8000/v1", "model": "m", "timeout_sec": 5}
    target.update(overrides)
    return target


def test_ca_cert_load_failure_raises_structured_error():
    """自定义 CA 加载失败必须报错，不能静默降级为跳过证书校验。"""
    with pytest.raises(AppError) as exc:
        LLMClient(_target(ca_cert_path="/nonexistent/mh-ca.pem"))
    assert exc.value.code == "INVALID_CA_CERT"
    assert exc.value.status_code == 400
    assert "CA 证书" in exc.value.message


def test_ca_cert_load_failure_never_creates_insecure_client(monkeypatch):
    import app.clients.openai_client as mod

    created: list[dict] = []

    def fake_async_client(*args, **kwargs):
        created.append(kwargs)
        return object()

    monkeypatch.setattr(mod.httpx, "AsyncClient", fake_async_client)
    with pytest.raises(AppError):
        LLMClient(_target(ca_cert_path="/nonexistent/mh-ca.pem"))
    assert created == []


def test_mask_headers_covers_auth_headers():
    masked = mask_headers(
        {
            "X-Auth": "xauth-secret-123456",
            "X-Auth-Token": "xtoken-secret-abcdef",
            "Authentication": "Basic dXNlcjpwYXNzLXNlY3JldA==",
            "Authorization": "Bearer hdr-secret-998877",
            "X-Trace": "trace-value",
        }
    )
    assert "secret" not in masked["X-Auth"]
    assert "secret" not in masked["X-Auth-Token"]
    assert "dXNlcjpwYXNz" not in masked["Authentication"]
    assert "hdr-secret-998877" not in masked["Authorization"]
    assert masked["X-Trace"] == "trace-value"
    assert is_sensitive_key("X-Auth")
    assert is_sensitive_key("X-Auth-Token")
    assert is_sensitive_key("Authentication")
    assert not is_sensitive_key("X-Trace")


def test_redact_text_covers_auth_headers():
    secret_values = (
        "xauth-secret-123456",
        "xtoken-secret-abcdef",
        "dXNlcjpwYXNzLXNlY3JldA==",
        "cHJveHk6c2VjcmV0",
        "json-auth-secret-987654",
    )
    text = (
        "X-Auth: xauth-secret-123456\n"
        "X-Auth-Token=xtoken-secret-abcdef\n"
        "Authentication: Basic dXNlcjpwYXNzLXNlY3JldA==\n"
        "Proxy-Authorization: Basic cHJveHk6c2VjcmV0\n"
        '{"x-auth": "json-auth-secret-987654"}'
    )
    out = redact_text(text)
    for value in secret_values:
        assert value not in out
    assert out.count("••••") >= len(secret_values)


def test_image_upload_rejects_oversized_file(client, auth):
    res = client.put("/api/settings", json={"max_image_size_mb": 1}, headers=auth)
    assert res.status_code == 200, res.text
    payload = b"\x89PNG\r\n\x1a\n" + b"0" * (1024 * 1024)
    res = client.post("/api/images", files={"file": ("big.png", payload, "image/png")}, headers=auth)
    assert res.status_code == 413, res.text
    assert res.json()["error"]["code"] == "IMAGE_TOO_LARGE"


def test_restore_upload_rejects_oversized_file(client, auth, monkeypatch):
    import app.api.routes as routes_mod

    monkeypatch.setattr(routes_mod, "MAX_RESTORE_UPLOAD_BYTES", 1024)
    payload = b"PK\x03\x04" + b"0" * 2048
    res = client.post(
        "/api/system/restore",
        files={"file": ("backup.zip", payload, "application/zip")},
        headers=auth,
    )
    assert res.status_code == 413, res.text
    assert res.json()["error"]["code"] == "BACKUP_TOO_LARGE"
