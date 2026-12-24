from __future__ import annotations

import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DOC = ROOT / "docs" / "CONTRACTS.md"
TOKEN_RE = re.compile(r"/api/[A-Za-z0-9_{}/.*-]+")
PARAM_RE = re.compile(r"\{[^}]+\}")
BUILTIN_DOCS = {"/api/docs", "/api/openapi.json", "/api/redoc"}


def _norm(path: str) -> str:
    return PARAM_RE.sub("{}", path).rstrip("/")


def _documented() -> tuple[set[str], list[str]]:
    tokens = set(TOKEN_RE.findall(DOC.read_text(encoding="utf-8")))
    explicit = {_norm(t) for t in tokens if "*" not in t and t != "/api/*"}
    wildcard = [_norm(t[:-1]) for t in tokens if t.endswith("*") and t != "/api/*"]
    return explicit, wildcard


def _code_paths(app) -> set[str]:
    paths = set()
    for path in app.openapi().get("paths", {}):
        if path.startswith("/api"):
            paths.add(_norm(path))
    # OpenAPI 不包含 WebSocket；从真实路由补齐。
    for route in app.routes:
        path = getattr(route, "path", "")
        if path.startswith("/api") and path not in BUILTIN_DOCS:
            paths.add(_norm(path))
    return paths


def test_contract_doc_matches_openapi_routes(cfg):
    """docs/CONTRACTS.md 与 FastAPI 实际路由双向校验。

    1. 文档里明确写出的接口必须真实存在（防止文档记录已删除/改名的接口）；
    2. 后端注册的每个 /api 路由必须在文档中被显式路径或通配前缀覆盖
       （防止新增模块后文档无声过期）。
    """
    from app.main import create_app

    app = create_app(cfg)
    code_paths = _code_paths(app)
    explicit, wildcard = _documented()
    assert len(code_paths) >= 80, f"路由数量异常：{len(code_paths)}"
    assert len(explicit) >= 50, f"文档接口解析数量异常：{len(explicit)}"

    phantom = sorted(path for path in explicit if path not in code_paths)
    assert not phantom, "docs/CONTRACTS.md 记录了不存在的接口：\n" + "\n".join(phantom)

    def covered(path: str) -> bool:
        if path in explicit:
            return True
        return any(path == prefix or path.startswith(prefix + "/") for prefix in wildcard)

    undocumented = sorted(path for path in code_paths if not covered(path))
    assert not undocumented, (
        "后端接口未在 docs/CONTRACTS.md 中覆盖（请补充显式路径或通配前缀）：\n"
        + "\n".join(undocumented)
    )
