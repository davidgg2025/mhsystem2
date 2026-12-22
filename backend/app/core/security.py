from __future__ import annotations

import secrets
from typing import Iterable
from urllib.parse import urlsplit

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse

ALLOWED_HOSTNAMES = {"127.0.0.1", "localhost"}
WRITE_METHODS = {"POST", "PUT", "PATCH", "DELETE"}
LOOPBACK_HOSTNAMES = {"127.0.0.1", "localhost", "::1"}


def origin_allowed(origin: str | None, port: int | str, extra_allowed_hosts: Iterable[str] = ()) -> bool:
    """WebSocket 同源校验：浏览器握手一定携带 Origin，只接受本机且端口一致的来源。

    非浏览器客户端不发送 Origin（返回 True，由本地令牌把关）；Origin 为 "null" 一律拒绝。
    """
    if origin is None:
        return True
    raw = str(origin).strip()
    if not raw or raw.lower() == "null":
        return False
    try:
        parsed = urlsplit(raw)
    except ValueError:
        return False
    if parsed.scheme not in ("http", "https"):
        return False
    host = (parsed.hostname or "").lower()
    allowed = LOOPBACK_HOSTNAMES | {h.lower() for h in extra_allowed_hosts}
    if host not in allowed:
        return False
    effective_port = parsed.port if parsed.port is not None else (443 if parsed.scheme == "https" else 80)
    return str(effective_port) == str(port)


def make_local_token() -> str:
    return secrets.token_urlsafe(32)


def _hostname_of(host_header: str) -> tuple[str, str | None]:
    raw = (host_header or "").strip()
    if not raw:
        return "", None
    if raw.startswith("["):
        end = raw.find("]")
        host = raw[1:end] if end > 0 else raw
        rest = raw[end + 1 :] if end > 0 else ""
        port = rest[1:] if rest.startswith(":") else None
        return host.lower(), port
    if ":" in raw:
        host, port = raw.rsplit(":", 1)
        return host.lower(), port
    return raw.lower(), None


def install_local_guard(app: FastAPI, token: str, port: int, extra_allowed_hosts: Iterable[str] = ()) -> None:
    allowed = ALLOWED_HOSTNAMES | {h.lower() for h in extra_allowed_hosts}

    @app.middleware("http")
    async def _guard(request: Request, call_next):
        hostname, host_port = _hostname_of(request.headers.get("host", ""))
        if hostname not in allowed:
            return JSONResponse(
                status_code=403,
                content={"error": {"code": "FORBIDDEN_HOST", "message": "仅允许从本机（127.0.0.1 / localhost）访问服务。"}},
            )
        if host_port is not None and host_port != str(port) and "testserver" not in hostname:
            return JSONResponse(
                status_code=403,
                content={"error": {"code": "FORBIDDEN_PORT", "message": "请求端口与服务端口不一致。"}},
            )
        if request.method.upper() in WRITE_METHODS and request.url.path.startswith("/api/"):
            supplied = request.headers.get("x-local-token", "")
            if not supplied or not secrets.compare_digest(supplied, token):
                return JSONResponse(
                    status_code=403,
                    content={"error": {"code": "FORBIDDEN_TOKEN", "message": "缺少有效的本地访问令牌，写操作被拒绝。"}},
                )
        return await call_next(request)
