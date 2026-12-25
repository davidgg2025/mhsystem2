from __future__ import annotations

import logging
import re
from logging.handlers import RotatingFileHandler
from pathlib import Path
from typing import Any

SENSITIVE_KEYWORDS = (
    "authorization",
    "authentication",
    "x-auth",
    "api-key",
    "api_key",
    "apikey",
    "token",
    "secret",
    "cookie",
    "password",
)

_MASK_PATTERNS = [
    (re.compile(r"(Bearer\s+)[A-Za-z0-9._\-]{6,}", re.IGNORECASE), r"\1••••"),
    (re.compile(r"\bsk-[A-Za-z0-9_\-]{6,}"), "sk-••••"),
    (
        re.compile(
            r"(?i)((?:api[_-]?key|authorization|authentication|x-auth(?:[-_][a-z0-9_-]+)?|"
            r"x-local-token|proxy-authorization)[\"']?\s*[:=]\s*[\"']?)([^\s\"',}][^\r\n\"',}]*)"
        ),
        r"\1••••",
    ),
]


def mask_secret(value: Any, visible: int = 3) -> str:
    if value is None:
        return ""
    text = str(value)
    if not text:
        return ""
    if len(text) <= visible * 2 + 2:
        return "••••"
    return f"{text[:visible]}••••{text[-visible:]}"


def is_sensitive_key(key: str) -> bool:
    lowered = (key or "").lower()
    return any(k in lowered for k in SENSITIVE_KEYWORDS)


def mask_headers(headers: dict[str, str] | None) -> dict[str, str]:
    if not headers:
        return {}
    return {
        str(k): (mask_secret(v) if is_sensitive_key(str(k)) else str(v))
        for k, v in headers.items()
    }


def redact_text(text: str) -> str:
    out = text
    for pattern, repl in _MASK_PATTERNS:
        out = pattern.sub(repl, out)
    return out


class _RedactFilter(logging.Filter):
    def filter(self, record: logging.LogRecord) -> bool:
        try:
            msg = record.getMessage()
            redacted = redact_text(msg)
            if redacted != msg:
                record.msg = redacted
                record.args = ()
        except Exception:
            pass
        return True


def setup_logging(data_dir: Path, level: int = logging.INFO) -> logging.Logger:
    logs_dir = data_dir / "logs"
    logs_dir.mkdir(parents=True, exist_ok=True)
    logger = logging.getLogger("app")
    logger.setLevel(level)
    if logger.handlers:
        return logger

    fmt = logging.Formatter(
        "%(asctime)s %(levelname)s [%(name)s] %(message)s", datefmt="%Y-%m-%d %H:%M:%S"
    )
    sh = logging.StreamHandler()
    sh.setFormatter(fmt)
    sh.addFilter(_RedactFilter())
    fh = RotatingFileHandler(
        logs_dir / "platform.log", maxBytes=5 * 1024 * 1024, backupCount=3, encoding="utf-8"
    )
    fh.setFormatter(fmt)
    fh.addFilter(_RedactFilter())
    logger.addHandler(sh)
    logger.addHandler(fh)
    logger.propagate = False

    for noisy in ("httpx", "httpcore", "uvicorn.access"):
        logging.getLogger(noisy).setLevel(logging.WARNING)
    return logger
