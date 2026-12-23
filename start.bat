@echo off
setlocal enableextensions
cd /d "%~dp0"

rem ============================================================
rem  模型健康管理系统（mhsystem）Windows 启动脚本
rem  约束：单进程单 worker，仅监听回环地址（127.0.0.1），禁用 reload
rem  说明：绿色包内置便携 Python 时使用 runtime\python，否则回退本机 Python
rem ============================================================

set "ROOT=%~dp0"
set "PYTHONPATH=%ROOT%backend"
if "%PLATFORM_HOST%"=="" set "PLATFORM_HOST=127.0.0.1"
if "%PLATFORM_PORT%"=="" set "PLATFORM_PORT=8765"

if exist "%ROOT%runtime\python\python.exe" (
  set "PYTHONHOME=%ROOT%runtime\python"
  set PYTHON="%ROOT%runtime\python\python.exe"
  goto run
)
if exist "%ROOT%.venv\Scripts\python.exe" (
  set PYTHON="%ROOT%.venv\Scripts\python.exe"
  goto run
)

rem 本机 Python：依次尝试 py 启动器、PATH 中的 python / python3
rem 注意：未装 py 启动器时 "py" 命令不存在；应用商店占位符 python.exe 也需实际试跑验证
set "PYTHON="
call :try_python py -3.12
if defined PYTHON goto run
call :try_python py -3
if defined PYTHON goto run
call :try_python python
if defined PYTHON goto run
call :try_python python3
if defined PYTHON goto run
echo.
echo [启动失败] 未找到可用的 Python 3.12 及以上版本（py / python 均不可用）。
echo   1. 绿色包：请确认 runtime\python\python.exe 存在且未被安全软件隔离；
echo   2. 源码运行：安装 Python 3.12+（python.org，安装时勾选 Add python.exe to PATH），
echo      再按 README 创建 .venv 后重新双击 start.bat。
echo.
pause >nul
goto end

:try_python
rem 试跑候选解释器，要求版本 >= 3.12 且能真正启动
%* -c "import sys; sys.exit(0 if sys.version_info >= (3, 12) else 1)" >nul 2>&1
if errorlevel 1 exit /b 1
set "PYTHON=%*"
exit /b 0

:run
echo ============================================================
echo  模型健康管理系统 0.1.0
echo  使用 Python：%PYTHON%
echo  访问地址：http://127.0.0.1:%PLATFORM_PORT%/
echo  运行模式：单进程单 worker，仅回环监听
echo  浏览器要求：Microsoft Edge / Google Chrome 等 Chromium 内核（90+）
echo  数据目录：%ROOT%data（升级时请保留）
echo  如是首次启动，请把程序解压到桌面等可写目录，不要放在 Program Files
echo  若被 EDR/软件限制策略拦截 python.exe，请联系运营报备加白
echo ============================================================
echo.

%PYTHON% -m app.launch
if errorlevel 1 goto failed
goto end

:failed
echo.
echo [启动失败] 请查看上方的中文错误提示；按任意键关闭窗口。
pause >nul

:end
endlocal
