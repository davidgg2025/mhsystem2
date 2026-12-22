from __future__ import annotations

from typing import Any


class AppError(Exception):
    """业务可预期的错误，统一转换为 {"error": {...}} 响应。"""

    def __init__(self, code: str, message: str, status_code: int = 400, details: Any = None):
        super().__init__(message)
        self.code = code
        self.message = message
        self.status_code = status_code
        self.details = details


def bad_request(message: str, code: str = "BAD_REQUEST", details: Any = None) -> AppError:
    return AppError(code, message, 400, details)


def not_found(message: str = "资源不存在", code: str = "NOT_FOUND") -> AppError:
    return AppError(code, message, 404)


def conflict(message: str, code: str = "CONFLICT") -> AppError:
    return AppError(code, message, 409)
