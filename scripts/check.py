#!/usr/bin/env python
"""项目一键体检。

用法：
    python scripts/check.py --quick  秒级自检（构建/迁移/前端语法/路由与文档契约，开发中随手跑）
    python scripts/check.py          快检（后端测试 + 前端语法，约 1 分钟，提交前必跑）
    python scripts/check.py --full   全检（额外跑浏览器冒烟，约 2–3 分钟，前端合并前必跑）

轻量检查（构建、迁移、升级演练、前端语法）并行执行（多线程起多个子进程）；
后端全量测试与浏览器冒烟依次串行，避免 CPU 争抢干扰事件循环计时断言（阈值 80ms）。

退出码：0 = 全部通过；1 = 有失败项。

设计原则：只回答一个问题 —— "现在这份代码能不能用"。
不做修复、不改文件，纯只读检查，任何人在任何时刻都可安全运行。
"""
from __future__ import annotations

import argparse
import os
import re
import shutil
import subprocess
import sys
import time
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
BAR = "=" * 62


def find_python() -> str:
    """优先用项目自带虚拟环境，与 start.bat 的选择顺序一致。"""
    for cand in (
        ROOT / "runtime" / "python" / "python.exe",
        ROOT / ".venv" / "Scripts" / "python.exe",
        ROOT / ".venv" / "bin" / "python",
    ):
        if cand.exists():
            return str(cand)
    return sys.executable


PY = find_python()


def find_git() -> str:
    """优先 PATH，其次 Windows 常见安装位置。

    部分环境（便携 Python / 精简 PATH）里 git 不在 PATH 上，
    体检就会跳过「当前版本」与「工作区是否干净」，看不出跑的是哪份代码。
    """
    found = shutil.which("git")
    if found:
        return found
    if os.name == "nt":
        for base in (
            Path(os.environ.get("ProgramFiles", r"C:\Program Files")),
            Path(os.environ.get("ProgramFiles(x86)", r"C:\Program Files (x86)")),
            Path(os.environ.get("LOCALAPPDATA", r"C:\Users")),
        ):
            cand = base / "Git" / "cmd" / "git.exe"
            if cand.exists():
                return str(cand)
    return "git"


GIT = find_git()


def run(cmd: list[str], cwd: Path = ROOT, timeout: int = 600, stdin: str | None = None) -> tuple[int, str]:
    """执行命令，返回 (退出码, 合并输出)。永不抛异常，超时按失败处理。"""
    env = dict(os.environ)
    env["PYTHONPATH"] = str(ROOT / "backend")
    env["PYTHONIOENCODING"] = "utf-8"
    try:
        p = subprocess.run(
            cmd,
            cwd=str(cwd),
            env=env,
            input=stdin,
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            timeout=timeout,
        )
        return p.returncode, (p.stdout or "") + (p.stderr or "")
    except subprocess.TimeoutExpired:
        return 124, f"[超时] 超过 {timeout} 秒未完成"
    except FileNotFoundError as exc:
        return 127, f"[找不到命令] {cmd[0]}: {exc}"
    except Exception as exc:  # 任何环境异常都不该让体检本身崩掉
        return 1, f"[执行异常] {exc}"


# ---------------------------------------------------------------- 检查项


def check_backend_tests() -> tuple[bool, str]:
    """后端全量测试 —— 最重要的一项，覆盖全部 pytest 用例。"""
    code, out = run([PY, "-m", "pytest", "-p", "no:warnings", "--tb=line", "-q"])
    tail = "\n".join(out.strip().splitlines()[-6:])
    return code == 0, tail


def check_frontend_syntax() -> tuple[bool, str]:
    """前端所有 JS 语法检查，不启动浏览器，几秒完成。

    用 `node --input-type=module --check` 从 stdin 读源码，而不是 `node --check <文件>`：
    1. 这些文件是 ESM（顶层 import/export），按文件路径解析会走 CommonJS 规则；
    2. 实测 `node --check <文件>` 对嵌套模板字符串里的写法会漏报（exit=0），
       同样内容经 stdin 传入能正确报 SyntaxError —— 曾出现整站白屏但语法检查「通过」。
    """
    node = shutil.which("node")
    if not node:
        return True, "[跳过] 未安装 node，前端语法检查不可用（不影响后端）"
    files = sorted(set((ROOT / "frontend" / "dist" / "js").rglob("*.js")))

    def check_one(f: Path) -> str:
        rel = f.relative_to(ROOT)
        try:
            source = f.read_text(encoding="utf-8")
        except OSError as exc:
            return f"{rel}: [读取失败] {exc}"
        code, out = run([node, "--input-type=module", "--check"], timeout=60, stdin=source)
        if code != 0:
            lines = [line.strip() for line in out.splitlines() if line.strip()]
            message = next((line for line in lines if "Error" in line), lines[-1] if lines else "")
            return f"{rel}: {message}"
        return ""

    # 每个文件起一个 node 子进程，彼此独立；并行后从「文件数 × 启动开销」降到几批完成
    workers = max(1, min(8, os.cpu_count() or 4, len(files) or 1))
    with ThreadPoolExecutor(max_workers=workers) as pool:
        bad = [err for err in pool.map(check_one, files) if err]
    if bad:
        return False, "\n".join(bad[:8])
    return True, f"{len(files)} 个 JS 文件语法全部正确"


def check_frontend_routes() -> tuple[bool, str]:
    """前后端路由契约：前端调用路径必须命中后端路由（秒级）。"""
    code, out = run(
        [PY, "-m", "pytest", "tests/test_frontend_routes.py", "-p", "no:warnings", "-q", "--tb=line"],
        timeout=120,
    )
    tail = "\n".join(out.strip().splitlines()[-4:])
    return code == 0, tail


def check_contract_docs() -> tuple[bool, str]:
    """文档接口契约：docs/CONTRACTS.md 与 FastAPI OpenAPI 路由双向一致。"""
    code, out = run(
        [PY, "-m", "pytest", "tests/test_contract_docs.py", "-p", "no:warnings", "-q", "--tb=line"],
        timeout=120,
    )
    tail = "\n".join(out.strip().splitlines()[-4:])
    return code == 0, tail


def check_migrations() -> tuple[bool, str]:
    """只读校验：迁移定义可加载，且现有数据库版本不高于代码支持版本。

    不执行任何写入，可随时安全运行。
    """
    probe = (
        "import sys; sys.path.insert(0,'backend');"
        "from app.db.migrations import MIGRATIONS, current_schema_version;"
        "from pathlib import Path;"
        "latest=MIGRATIONS[-1][0];"
        "db=Path('data/app.db');"
        "cur=current_schema_version(db) if db.exists() else latest;"
        "print(f'代码支持 v{latest} / 当前数据库 v{cur}');"
        "sys.exit(0 if cur<=latest else 3)"
    )
    code, out = run([PY, "-c", probe], timeout=120)
    detail = out.strip().splitlines()[-1] if out.strip() else ""
    if code == 3:
        return False, detail + "  → 数据库版本高于代码，可能用了更新的程序打开过"
    return code == 0, detail


def check_upgrade_drill() -> tuple[bool, str]:
    """升级演练：在临时目录造旧库→升到当前版本→逐字段比对数据，不碰真实 data/。

    回答"这次升级会不会丢数据"，而不是只看版本号大小。
    """
    code, out = run([PY, "scripts/upgrade_check.py", "--json"], timeout=120)
    try:
        import json

        data = json.loads(out[out.index("{"): out.rindex("}") + 1])
        errors = data.get("errors") or []
        if code == 0 and data.get("ok"):
            checks = len(data.get("data_checks") or [])
            struct = len(data.get("structure_checks") or [])
            return True, (
                f"v{data['from_version']}→v{data['to_version']} 数据零丢失"
                f"（{checks} 项业务数据 + {struct} 项结构 + 备份）"
            )
        return False, "; ".join(errors) or "升级演练未通过"
    except Exception as exc:
        return False, f"[演练结果解析失败] {exc}；输出：{out[-200:]}"


def check_import_clean() -> tuple[bool, str]:
    """确认应用工厂能构建，捕获语法/导入错误。"""
    code, out = run(
        [
            PY,
            "-c",
            "import sys; sys.path.insert(0,'backend');"
            "from app.main import create_app; print('app factory ok')",
        ],
        timeout=180,
    )
    return code == 0, out.strip().splitlines()[-1] if out.strip() else ""


def check_data_dir() -> tuple[bool, str]:
    """确认 data/ 目录与数据库存在（只读探测，不写入）。"""
    db = ROOT / "data" / "app.db"
    if not db.exists():
        return True, "[提示] 尚无 data/app.db，首次启动时会自动创建"
    size = db.stat().st_size / 1024 / 1024
    return True, f"data/app.db 存在（{size:.1f} MB）"


def check_frontend_smoke() -> tuple[bool, str]:
    """前端浏览器冒烟 —— 只在 --full 时运行，需要 Chromium。"""
    node = shutil.which("node")
    if not node:
        return False, "[跳过] 未安装 node，无法运行浏览器冒烟"
    code, out = run(
        [node, "tests/frontend_smoke.mjs", "--require-browser"],
        timeout=420,
    )
    tail = "\n".join(out.strip().splitlines()[-8:])
    return code == 0, tail


def check_git_clean() -> tuple[bool, str]:
    """提示是否有未提交改动，方便判断"当前跑的是哪个版本"。"""
    if not (ROOT / ".git").exists():
        return True, "[警告] 无版本控制"
    code, out = run([GIT, "status", "--porcelain"], timeout=60)
    if code != 0:
        return True, "[跳过] git 状态读取失败"
    dirty = [ln for ln in out.splitlines() if ln.strip()]
    if not dirty:
        return True, "工作区干净（与上次提交一致）"
    return True, f"有 {len(dirty)} 个文件未提交改动（不影响检查结果，但请记得提交）"


# ---------------------------------------------------------------- 主流程

CHECKS_QUICK = [
    ("应用可构建", check_import_clean),
    ("数据库迁移可用", check_migrations),
    ("前端语法检查", check_frontend_syntax),
    ("前后端路由契约", check_frontend_routes),
    ("文档与接口契约", check_contract_docs),
]

CHECKS_FAST = [
    ("应用可构建", check_import_clean),
    ("数据库迁移可用", check_migrations),
    ("升级路径数据保全", check_upgrade_drill),
    ("后端全量测试", check_backend_tests),
    ("前端语法检查", check_frontend_syntax),
]

CHECKS_FULL = CHECKS_FAST + [("前端浏览器冒烟", check_frontend_smoke)]


def _ensure_utf8_stdio() -> None:
    """控制台编码是 GBK 等非 UTF-8 时，输出「▶」「✗」会抛 UnicodeEncodeError，体检直接崩溃。"""
    for stream in (sys.stdout, sys.stderr):
        reconfigure = getattr(stream, "reconfigure", None)
        if reconfigure is None:
            continue
        try:
            reconfigure(encoding="utf-8", errors="replace")
        except (OSError, ValueError):
            pass


def main() -> int:
    _ensure_utf8_stdio()
    ap = argparse.ArgumentParser(description="mhsystem 一键体检")
    ap.add_argument("--full", action="store_true", help="包含前端浏览器冒烟（较慢）")
    ap.add_argument("--quick", action="store_true", help="秒级自检：构建/迁移/前端语法/路由与文档契约（开发中随手跑）")
    args = ap.parse_args()

    if args.quick:
        tests = CHECKS_QUICK
    else:
        tests = CHECKS_FULL if args.full else CHECKS_FAST
    label = "（轻量自检）" if args.quick else ("（全检）" if args.full else "（快检）")
    print(BAR)
    print("  mhsystem 项目体检" + label)
    print(f"  时间：{time.strftime('%Y-%m-%d %H:%M:%S')}")
    print(BAR)

    # 环境信息，方便排查"为什么我这里跑不过"
    code, head = run([GIT, "log", "--oneline", "-1"], timeout=30)
    if code == 0 and head.strip():
        print(f"  当前版本：{head.strip()}")
    ok_git, msg_git = check_git_clean()
    print(f"  {msg_git}")
    print(f"  Python：{PY}")
    print(f"  数据目录：{check_data_dir()[1]}")
    print()

    def timed(name: str, fn) -> tuple[str, bool, str, float]:
        t0 = time.time()
        try:
            ok, detail = fn()
        except Exception as exc:  # 单项意外不应中断整体
            ok, detail = False, f"[检查本身出错] {exc}"
        return name, ok, detail or "", time.time() - t0

    def show(name: str, ok: bool, detail: str, dt: float) -> None:
        print(f"  ▶ {name} ... {'通过' if ok else '失败'}（{dt:.1f}s）", flush=True)
        if detail:
            for line in detail.splitlines():
                print(f"      {line}", flush=True)
        print(flush=True)

    started = time.time()
    by_name: dict[str, tuple[bool, str, float]] = {}
    # 轻量检查并行；后端全量测试与浏览器冒烟都吃 CPU，且后端有事件循环计时断言（阈值 80ms），
    # 并行会互相干扰导致误报，因此这两项依次串行执行。
    heavy_names = {"后端全量测试", "前端浏览器冒烟"}
    light = [(name, fn) for name, fn in tests if name not in heavy_names]
    heavy = [(name, fn) for name, fn in tests if name in heavy_names]
    if args.quick:
        print(f"  轻量自检并行执行（{len(light)} 项）...")
    else:
        print(f"  轻量检查并行执行（{len(light)} 项）；后端全量测试与浏览器冒烟依次串行，避免计时类断言互相干扰...")
    print()
    with ThreadPoolExecutor(max_workers=max(1, len(light))) as pool:
        futures = {pool.submit(timed, name, fn): name for name, fn in light}
        for fut in as_completed(futures):
            name, ok, detail, dt = fut.result()
            by_name[futures[fut]] = (ok, detail, dt)
            show(name, ok, detail, dt)
    for name, fn in heavy:
        print(f"  ▶ {name} ... ", end="", flush=True)
        _, ok, detail, dt = timed(name, fn)
        by_name[name] = (ok, detail, dt)
        print(f"{'通过' if ok else '失败'}（{dt:.1f}s）", flush=True)
        if detail:
            for line in detail.splitlines():
                print(f"      {line}", flush=True)
        print(flush=True)

    results = [(name, by_name[name][0], by_name[name][1], by_name[name][2]) for name, _ in tests if name in by_name]
    failed = [r for r in results if not r[1]]
    print(BAR)
    if failed:
        print(f"  结论：不通过 —— {len(failed)} 项失败 / 共 {len(results)} 项")
        for name, _, _, _ in failed:
            print(f"    ✗ {name}")
        print()
        print("  这份代码目前不要交付、不要发布。")
        print("  若刚改过代码，用 git 回滚到上一个可用版本（见 docs/OPERATIONS.md）。")
        print(BAR)
        return 1

    print(f"  结论：全部通过 —— {len(results)} 项检查无失败")
    print(f"  总耗时：{time.time() - started:.1f} 秒（轻量项并行、重负载项串行；各项耗时之和 {sum(r[3] for r in results):.1f} 秒）")
    print("  这份代码可以正常使用。")
    print(BAR)
    return 0


if __name__ == "__main__":
    sys.exit(main())