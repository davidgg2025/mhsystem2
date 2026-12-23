from __future__ import annotations

import os
import socket
import subprocess
import sys
import threading
import time
import webbrowser

try:
    import httpx
    import uvicorn
except ModuleNotFoundError as exc:
    missing = exc.name or str(exc)
    print(
        f"[启动失败] 当前 Python 环境缺少运行依赖：{missing}\n"
        "请优先在项目根目录双击 start.bat（会自动创建 .venv 并安装依赖）；\n"
        "或手动执行：\n"
        "  python -m venv .venv\n"
        "  .venv\\Scripts\\python.exe -m pip install -r backend\\requirements.txt\n"
        "  .venv\\Scripts\\python.exe -m app.launch",
        file=sys.stderr,
    )
    raise SystemExit(2)

from .core.config import APP_ID, AppConfig, StartupError, load_config


def port_in_use(host: str, port: int) -> bool:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
        sock.settimeout(0.5)
        return sock.connect_ex((host, port)) == 0


def existing_instance(port: int) -> dict | None:
    try:
        resp = httpx.get(f"http://127.0.0.1:{port}/api/health", timeout=2.0, trust_env=False)
        if resp.status_code == 200:
            data = resp.json()
            if data.get("app") == APP_ID:
                return data
    except Exception:
        return None
    return None


def _open_browser(url: str) -> None:
    """尝试在本机打开浏览器；WSL 下调用 Windows 默认浏览器。"""
    try:
        if webbrowser.open(url):
            return
    except Exception:
        pass
    ps = "/mnt/c/Windows/System32/WindowsPowerShell/v1.0/powershell.exe"
    if os.path.exists(ps):
        try:
            subprocess.Popen(
                [ps, "-NoProfile", "-Command", f"Start-Process '{url}'"],
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
            )
        except Exception:
            pass


def main() -> int:
    cfg: AppConfig = load_config()
    try:
        cfg.validate()
        cfg.ensure_data_dir()
    except StartupError as exc:
        print(f"[启动失败] {exc}", file=sys.stderr)
        return 1
    url = f"http://{cfg.host}:{cfg.port}/"
    if port_in_use(cfg.host, cfg.port):
        info = existing_instance(cfg.port)
        if info:
            print(f"平台已在运行：{url}（实例 {str(info.get('instance_id', ''))[:8]}），直接打开浏览器。")
            if cfg.open_browser:
                _open_browser(url)
            return 0
        print(
            f"[启动失败] 端口 {cfg.port} 已被其他程序占用。请通过环境变量 PLATFORM_PORT 指定其他端口后重试。",
            file=sys.stderr,
        )
        return 1

    if cfg.open_browser:
        threading.Timer(1.3, _open_browser, args=(url,)).start()

    from .main import create_app

    app = create_app(cfg)
    print(f"平台启动中：{url}（仅监听回环地址，单进程单 worker）")

    config = uvicorn.Config(
        app,
        host=cfg.host,
        port=cfg.port,
        workers=1,
        reload=False,
        log_level="warning",
        access_log=False,
    )
    server = uvicorn.Server(config)

    # 托盘令牌只从进程内 create_app 生成的同一个对象读取，不落盘、不写日志、不打印
    def _token_provider() -> str | None:
        return getattr(app.state, "local_token", None) or cfg.local_token

    tray = None
    try:
        from .tray import start_tray

        tray = start_tray(cfg, _token_provider, server, log=lambda message: print(message))
    except Exception as exc:  # 托盘任何异常都不得影响平台启动
        print(f"[托盘] 未启用：{exc}")

    try:
        server.run()
    finally:
        if tray is not None:
            try:
                tray.stop()
            except Exception:
                pass
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
