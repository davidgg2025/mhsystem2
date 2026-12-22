@echo off
setlocal enableextensions
cd /d "%~dp0"

rem ============================================================
rem  模型健康管理系统（mhsystem）Windows 停止脚本
rem  说明：按端口与进程命令行结束平台进程树，避免误杀其他程序
rem ============================================================

set "PORT=%PLATFORM_PORT%"
if "%PORT%"=="" set "PORT=8765"

rem 1) 判断是否为本平台：健康检查带 mhsystem 标识，或存在 python -m app.launch 进程
set "IS_SELF=0"
powershell -NoProfile -Command "try { $r = Invoke-WebRequest -UseBasicParsing -TimeoutSec 2 'http://127.0.0.1:%PORT%/api/health'; if ($r.Content -like '*mhsystem*') { exit 0 } } catch { }; exit 1" >nul 2>&1
if not errorlevel 1 set "IS_SELF=1"
powershell -NoProfile -Command "if (Get-CimInstance Win32_Process | Where-Object { $_.Name -like 'python*' -and $_.CommandLine -like '*app.launch*' }) { exit 0 } else { exit 1 }" >nul 2>&1
if not errorlevel 1 set "IS_SELF=1"

if "%IS_SELF%"=="0" (
  echo [提示] 未发现运行中的平台进程（端口 %PORT%）。
  goto end
)

rem 2) 按端口监听 PID 结束进程树（venv launcher 与真实 python 子进程会一并结束）
set "PID="
for /f "tokens=5" %%P in ('netstat -ano ^| findstr /r /c:":%PORT% .*LISTENING"') do (
  if not defined PID set "PID=%%P"
)
if defined PID if not "%PID%"=="0" (
  echo 正在停止平台（PID %PID%，端口 %PORT%）...
  taskkill /PID %PID% /T /F >nul 2>&1
)

rem 3) 兜底：清理残留的 python -m app.launch 进程
powershell -NoProfile -Command "Get-CimInstance Win32_Process | Where-Object { $_.Name -like 'python*' -and $_.CommandLine -like '*app.launch*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }" >nul 2>&1

rem 4) 等待端口释放
for /l %%I in (1,1,10) do (
  ping -n 2 127.0.0.1 >nul
  netstat -ano | findstr /r /c:":%PORT% .*LISTENING" >nul
  if errorlevel 1 goto stopped
)

rem 端口仍在监听：区分「进程未结束」与「端口被其他程序占用」
powershell -NoProfile -Command "if (Get-CimInstance Win32_Process | Where-Object { $_.Name -like 'python*' -and $_.CommandLine -like '*app.launch*' }) { exit 1 } else { exit 0 }" >nul 2>&1
if errorlevel 1 (
  echo [警告] 平台进程仍在运行，请以管理员身份重试，或在任务管理器中结束 python.exe。
  goto end
)
echo 平台已停止（端口 %PORT% 仍被占用或正在释放，请检查）。
goto end

:stopped
echo 平台已停止（端口 %PORT% 已释放）。
goto end

:end
endlocal
