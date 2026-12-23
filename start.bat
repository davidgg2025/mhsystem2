@echo off
setlocal enableextensions
cd /d "%~dp0"

rem ============================================================
rem  模型健康管理系统（mhsystem）Windows 启动脚本
rem  约束：单进程单 worker，仅监听回环地址（127.0.0.1），禁用 reload
rem  说明：优先使用 runtime\python（绿色包）；否则使用/创建 .venv 并自动补装依赖
rem ============================================================

set "ROOT=%~dp0"
set "PYTHONPATH=%ROOT%backend"
if "%PLATFORM_HOST%"=="" set "PLATFORM_HOST=127.0.0.1"
if "%PLATFORM_PORT%"=="" set "PLATFORM_PORT=8765"

rem 1) 绿色包内置便携 Python（依赖随包提供）
if exist "%ROOT%runtime\python\python.exe" set "PYTHONHOME=%ROOT%runtime\python"
if exist "%ROOT%runtime\python\python.exe" set "PYTHON=%ROOT%runtime\python\python.exe"
if exist "%ROOT%runtime\python\python.exe" goto run

rem 2) 已有本地虚拟环境：仍会校验依赖，缺失时自动补装
if exist "%ROOT%.venv\Scripts\python.exe" set "PYTHON=%ROOT%.venv\Scripts\python.exe"
if exist "%ROOT%.venv\Scripts\python.exe" goto ensure_deps

rem 3) 查找可用的本机 Python 3.12+，不再假设系统一定有 py 命令
set "BASEPY="
py -3 -c "import sys; sys.exit(0 if sys.version_info >= (3, 12) else 1)" >nul 2>&1
if not errorlevel 1 set "BASEPY=py -3"
if defined BASEPY goto found_py
python -c "import sys; sys.exit(0 if sys.version_info >= (3, 12) else 1)" >nul 2>&1
if not errorlevel 1 set "BASEPY=python"
if defined BASEPY goto found_py
python3 -c "import sys; sys.exit(0 if sys.version_info >= (3, 12) else 1)" >nul 2>&1
if not errorlevel 1 set "BASEPY=python3"
if defined BASEPY goto found_py

echo ============================================================
echo [启动失败] 未检测到可用的 Python 3.12 或更高版本。
echo 请安装 64 位 Python 3.12+，安装时勾选 "Add python.exe to PATH"，
echo 安装完成后重新双击 start.bat。
echo ============================================================
goto failed

:found_py
echo [初始化] 首次启动，正在创建本地虚拟环境 .venv ...
%BASEPY% -m venv "%ROOT%.venv"
if errorlevel 1 goto venv_failed
set "PYTHON=%ROOT%.venv\Scripts\python.exe"
goto ensure_deps

:venv_failed
echo ============================================================
echo [启动失败] 创建虚拟环境 .venv 失败。
echo 请确认 Python 安装完整、当前目录可写，或先删除残留的 .venv 后重试。
echo ============================================================
goto failed

:ensure_deps
rem 仅校验运行必需依赖；缺失则自动安装，避免出现 ModuleNotFoundError: httpx 等报错
"%PYTHON%" -c "import importlib.metadata as m; [m.version(n) for n in ('fastapi','uvicorn','websockets','httpx','aiosqlite','python-multipart')]" >nul 2>&1
if not errorlevel 1 goto run
echo [初始化] 检测到依赖缺失，正在安装 backend\requirements.txt ...
"%PYTHON%" -m pip install --disable-pip-version-check -r "%ROOT%backend\requirements.txt"
if not errorlevel 1 goto run
echo [提示] 默认源安装失败，正在切换阿里云镜像重试 ...
"%PYTHON%" -m pip install --disable-pip-version-check -r "%ROOT%backend\requirements.txt" -i https://mirrors.aliyun.com/pypi/simple/ --trusted-host mirrors.aliyun.com
if not errorlevel 1 goto run
goto pip_failed

:pip_failed
echo ============================================================
echo [启动失败] 运行依赖安装失败，请检查网络后重新双击 start.bat。
echo 如仍失败，请删除项目目录下的 .venv 文件夹后重试。
echo ============================================================
goto failed

:run
echo ============================================================
echo  模型健康管理系统 0.2.0
echo  访问地址：http://127.0.0.1:%PLATFORM_PORT%/
echo  运行模式：单进程单 worker，仅回环监听
echo  浏览器要求：Microsoft Edge / Google Chrome 等 Chromium 内核（90+）
echo  数据目录：%ROOT%data（升级时请保留）
echo  如是首次启动，请把程序解压到桌面等可写目录，不要放在 Program Files
echo  若被 EDR/软件限制策略拦截 python.exe，请联系运营报备加白
echo ============================================================
echo.

"%PYTHON%" -m app.launch
if errorlevel 1 goto failed
goto end

:failed
echo.
echo [启动失败] 请查看上方的中文错误提示；按任意键关闭窗口。
pause >nul

:end
endlocal
