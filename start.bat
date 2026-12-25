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
set "APPVER=未知"
for /f "tokens=2 delims== " %%A in ('findstr /b VERSION "%ROOT%backend\app\core\config.py"') do set "APPVER=%%~A"

if exist "%ROOT%runtime\python\python.exe" (
  set "PYTHONHOME=%ROOT%runtime\python"
  set "PYTHON=%ROOT%runtime\python\python.exe"
  goto run
)
if exist "%ROOT%.venv\Scripts\python.exe" (
  set "PYTHON=%ROOT%.venv\Scripts\python.exe"
  goto run
)
set "PYTHON=py -3.12"

:run
echo ============================================================
echo  模型健康管理系统 %APPVER%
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
