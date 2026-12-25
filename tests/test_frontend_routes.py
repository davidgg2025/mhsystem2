from __future__ import annotations

import re
from pathlib import Path

from app.api.routes import router as api_router
from app.api.routes_ops import router as ops_router

ROOT = Path(__file__).resolve().parents[1]
SRC_DIR = ROOT / "frontend" / "src"
SOURCE_SUFFIXES = (".js", ".ts", ".vue")

CALL_RE = re.compile(r"api\.(get|post|put|delete|patch)\(\s*[`'\"]([^`'\"]+)[`'\"]")


def _source_files() -> list[Path]:
    """前端源码文件（迁移期兼容 JS，迁入 SFC 后为 .vue / .ts）。"""
    return sorted(p for p in SRC_DIR.rglob("*") if p.suffix in SOURCE_SUFFIXES)


def _route_paths() -> list[tuple[str, str]]:
    rows: list[tuple[str, str]] = []
    for router in (api_router, ops_router):
        for route in router.routes:
            path = getattr(route, "path", "")
            methods = getattr(route, "methods", set()) or set()
            if not path.startswith("/api"):
                path = "/api" + path
            for method in methods:
                if method in ("HEAD", "OPTIONS"):
                    continue
                rows.append((method.upper(), path))
    return rows


def _frontend_calls() -> list[tuple[str, str, str, int]]:
    calls: list[tuple[str, str, str, int]] = []
    for path in _source_files():
        for line_no, line in enumerate(path.read_text(encoding="utf-8").splitlines(), start=1):
            for match in CALL_RE.finditer(line):
                url = re.sub(r"\$\{[^}]+\}", "{param}", match.group(2)).split("?")[0]
                if url.startswith("/api"):
                    calls.append((match.group(1).upper(), url, str(path), line_no))
    return calls


def _to_regex(path: str) -> re.Pattern[str]:
    escaped = re.escape(path)
    escaped = re.sub(r"\\\{[^{}]*\\\}", r"[^/]+", escaped)
    return re.compile("^" + escaped + "$")


def test_frontend_api_calls_match_backend_routes():
    """前端直接写死的接口路径必须能对上真实路由。

    历史问题：上手引导调用 `/api/reports`（后端不存在），每次 404 被静默吞掉，
    导致引导步骤永远无法完成。这里把「前端调用的路径」与「后端注册的路由」
    做静态比对，避免同类问题再次出现。

    以 `/` 结尾的路径是字符串拼接的动态片段（如 `/api/plans/` + id + `/pause`），
    无法静态判断，跳过；模板变量 `${...}` 统一当成单段通配。
    """
    routes = _route_paths()
    assert routes, "后端路由解析失败"
    compiled = [(method, _to_regex(path), path) for method, path in routes]

    mismatches = []
    checked = 0
    for method, url, file_path, line_no in _frontend_calls():
        if url.endswith("/"):
            continue
        checked += 1
        if any(
            route_method == method and pattern.match(url)
            for route_method, pattern, _ in compiled
        ):
            continue
        related = [path for _, _, path in compiled if path.split("/{")[0] == url.split("/{")[0]]
        mismatches.append(
            f"{Path(file_path).name}:{line_no} {method} {url}（同前缀已有：{related[:3]}）"
        )

    assert checked >= 40, f"前端调用解析数量异常：{checked}"
    assert not mismatches, "前端调用了后端不存在的接口：\n" + "\n".join(mismatches)


# 控件标签 + 属性；跨行匹配，因为模板里常把属性拆成多行
ELEMENT_RE = re.compile(r"<(select|input|textarea)\b([^>]*)>", re.S)
V_MODEL_RE = re.compile(r"(?<![\w-])v-model(?:\.\w+)?\s*=")
CHANGE_RE = re.compile(r"(?<![\w-])(?:@change|v-on:change)\s*=")


def _v_model_with_change(text: str) -> list[str]:
    """返回同时挂了 v-model 与 change 监听的控件属性片段。"""
    hits: list[str] = []
    for match in ELEMENT_RE.finditer(text):
        attrs = match.group(2)
        if V_MODEL_RE.search(attrs) and CHANGE_RE.search(attrs):
            line_no = text[: match.start()].count("\n") + 1
            hits.append(f"L{line_no} <{match.group(1)} …{' '.join(attrs.split())[:120]}")
    return hits


def test_no_v_model_with_change_handler():
    """下拉/输入不要同时挂 v-model 与 @change。

    历史问题：Vue 3 里 @change 先于 v-model 写回执行，处理函数读筛选值时拿到旧值，
    使「异常处置 / 报告与对比 / 历史与趋势」三处筛选静默失效（选了等于没选）。
    需要"选完就重新查询"时，请只保留 v-model，用 watch 监听筛选值再发请求。
    """
    # 先证明检查本身有效：两种属性顺序都要能被识别
    assert _v_model_with_change('<select v-model="filters.a" @change="applyFilters">')
    assert _v_model_with_change('<select @change="applyFilters" v-model="filters.a">')
    assert _v_model_with_change('<select\n  v-model="filters.a"\n  v-on:change="applyFilters"\n>')
    assert not _v_model_with_change('<select v-model="filters.a">')

    offenders: list[str] = []
    for path in _source_files():
        for hit in _v_model_with_change(path.read_text(encoding="utf-8")):
            offenders.append(f"{path.relative_to(ROOT)} {hit}")

    assert not offenders, (
        "以下控件同时使用 v-model 与 @change，事件顺序会让处理函数读到旧值，"
        "请改用 watch 监听筛选值：\n" + "\n".join(offenders)
    )