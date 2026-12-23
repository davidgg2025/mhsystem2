<#
.SYNOPSIS
  组装 Windows 免安装绿色包：便携 Python + win_amd64 离线依赖 + 后端 + 前端产物 + start.bat。

.DESCRIPTION
  运行期不依赖 pip/Node/网络：
  1. 本机联网时先用 `pip download` 准备离线 wheel 目录（win_amd64），再在有网机器执行一次本脚本；
  2. 便携 Python 使用官方 Windows embeddable 包解压目录，脚本会补写 `python*._pth` 的 `Lib\site-packages` 与 `import site`；
  3. 依赖按 `backend/requirements.lock` 安装到 `runtime\python\Lib\site-packages`；
  4. 不复制 `data/` 与 `.venv/`，首次启动自动创建数据目录。

.PARAMETER PortablePython
  已解压的 Windows embeddable Python 目录（含 python.exe）。不传则只产出源码包，需手工放置 runtime\python。

.PARAMETER WheelsDir
  离线 wheel 目录（win_amd64 全量依赖）。

.PARAMETER PythonExe
  用于 pip 安装依赖的解释器，默认取 PATH 中的 python，需与便携 Python 小版本一致。

.PARAMETER OutputDir
  输出目录，默认仓库根目录下 dist。

.PARAMETER NoZip
  只生成目录，不压缩 zip。

.EXAMPLE
  python -m pip download -r backend\requirements.lock --dest D:\wheels --only-binary=:all: --platform win_amd64 --python-version 3.12 --implementation cp --abi cp312
  .\scripts\build_package.ps1 -PortablePython D:\python-3.12.8-embed-amd64 -WheelsDir D:\wheels
#>
param(
  [string]$PortablePython = "",
  [string]$WheelsDir = "",
  [string]$PythonExe = "",
  [string]$OutputDir = "",
  [switch]$NoZip
)

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
if (-not $OutputDir) { $OutputDir = Join-Path $root "dist" }

$configPath = Join-Path $root "backend\app\core\config.py"
$version = (Select-String -Path $configPath -Pattern '^VERSION = "(.+)"').Matches[0].Groups[1].Value
$pkg = Join-Path $OutputDir "mhsystem-$version"

Write-Host "[1/5] 校验源码完整性" -ForegroundColor Cyan
$required = @(
  "backend\app\main.py",
  "backend\app\launch.py",
  "backend\requirements.lock",
  "frontend\dist\index.html",
  "start.bat",
  "stop.bat",
  "README.md",
  "AGENTS.md"
)
foreach ($rel in $required) {
  $full = Join-Path $root $rel
  if (-not (Test-Path $full)) { throw "缺少打包必需文件：$rel" }
}

Write-Host "[2/5] 清理并创建输出目录：$pkg" -ForegroundColor Cyan
if (Test-Path $pkg) { Remove-Item $pkg -Recurse -Force }
New-Item -ItemType Directory -Path $pkg -Force | Out-Null

Write-Host "[3/5] 复制后端、前端产物与文档" -ForegroundColor Cyan
$robocopy = @("/E", "/NFL", "/NDL", "/NJH", "/NJS", "/NP", "/XD", "__pycache__", ".pytest_cache")
& robocopy (Join-Path $root "backend") (Join-Path $pkg "backend") @robocopy | Out-Null
if ($LASTEXITCODE -ge 8) { throw "复制 backend 失败（robocopy 退出码 $LASTEXITCODE）" }
& robocopy (Join-Path $root "frontend\dist") (Join-Path $pkg "frontend\dist") @robocopy | Out-Null
if ($LASTEXITCODE -ge 8) { throw "复制 frontend 失败（robocopy 退出码 $LASTEXITCODE）" }
foreach ($rel in @("start.bat", "stop.bat", "README.md", "AGENTS.md", "backend\requirements.lock")) {
  Copy-Item (Join-Path $root $rel) (Join-Path $pkg $rel) -Force
}
New-Item -ItemType Directory -Path (Join-Path $pkg "data") -Force | Out-Null
Set-Content -Path (Join-Path $pkg "data\.keep") -Value "运行时数据目录：app.db / backups / images / reports / certs / logs" -Encoding UTF8

# 未指定便携 Python 时，若仓库根目录已内置 runtime\python 则直接复用
if (-not $PortablePython) {
  $localRuntime = Join-Path $root "runtime\python"
  if (Test-Path (Join-Path $localRuntime "python.exe")) { $PortablePython = $localRuntime }
}

if (-not $PortablePython) {
  Write-Warning "未指定 -PortablePython：本次只产出源码包。请解压 embeddable Python 到 $pkg\runtime\python 后重新运行，或按 README 手工安装依赖。"
} else {
  Write-Host "[4/5] 复制便携 Python 并安装离线依赖" -ForegroundColor Cyan
  if (-not (Test-Path (Join-Path $PortablePython "python.exe"))) {
    throw "PortablePython 目录下未找到 python.exe：$PortablePython"
  }
  & robocopy $PortablePython (Join-Path $pkg "runtime\python") @robocopy | Out-Null
  if ($LASTEXITCODE -ge 8) { throw "复制便携 Python 失败（robocopy 退出码 $LASTEXITCODE）" }
  $sitePackages = Join-Path $pkg "runtime\python\Lib\site-packages"
  New-Item -ItemType Directory -Path $sitePackages -Force | Out-Null
  $pthFile = Get-ChildItem (Join-Path $pkg "runtime\python") -Filter "python*._pth" -File | Select-Object -First 1
  if ($pthFile) {
    $lines = Get-Content $pthFile.FullName
    if ($lines -notcontains "Lib\site-packages") { Add-Content $pthFile.FullName "Lib\site-packages" }
    # 存在 ._pth 时 Python 处于隔离模式、忽略 PYTHONPATH，需把 backend 写进 sys.path
    if ($lines -notcontains "..\..\backend") { Add-Content $pthFile.FullName "..\..\backend" }
    if ($lines -notcontains "import site") { Add-Content $pthFile.FullName "import site" }
  } else {
    Write-Warning "未找到 python*._pth，若使用官方 embeddable 包请手工确认已启用 site-packages。"
  }
  if (-not $WheelsDir) {
    Write-Warning "未指定 -WheelsDir：跳过依赖安装，运行期会因缺少 fastapi/uvicorn 等依赖启动失败。"
  } else {
    if (-not $PythonExe) {
      $PythonExe = (Get-Command python -ErrorAction SilentlyContinue).Source
      if (-not $PythonExe) { throw "未找到可用于 pip 的 python，请通过 -PythonExe 指定。" }
    }
    $embedVersion = (& (Join-Path $pkg "runtime\python\python.exe") -V) -replace "Python\s+", ""
    $hostVersion = (& $PythonExe -V) -replace "Python\s+", ""
    if ($embedVersion -ne $hostVersion) {
      Write-Warning "便携 Python 版本 $embedVersion 与 pip 解释器版本 $hostVersion 不一致，wheel ABI 可能不匹配。"
    }
    & $PythonExe -m pip install --no-index --find-links $WheelsDir --target $sitePackages -r (Join-Path $pkg "backend\requirements.lock")
    if ($LASTEXITCODE -ne 0) { throw "离线依赖安装失败（pip 退出码 $LASTEXITCODE）" }
  }
}

Write-Host "[5/5] 冒烟校验与压缩" -ForegroundColor Cyan
$entry = Join-Path $pkg "backend\app\launch.py"
Get-Content $entry -TotalCount 1 | Out-Null
$pyForCheck = Join-Path $pkg "runtime\python\python.exe"
if (Test-Path $pyForCheck) {
  $env:PYTHONPATH = Join-Path $pkg "backend"
  & $pyForCheck -c "import fastapi, uvicorn, aiosqlite, websockets; print('deps-ok')"
  if ($LASTEXITCODE -ne 0) { throw "便携 Python 依赖导入校验失败，请检查离线 wheel 是否完整。" }
  Remove-Item Env:\PYTHONPATH
}

if (-not $NoZip) {
  $zip = "$pkg.zip"
  if (Test-Path $zip) { Remove-Item $zip -Force }
  Compress-Archive -Path (Join-Path $pkg "*") -DestinationPath $zip -CompressionLevel Optimal
  Write-Host "绿色包已生成：$zip" -ForegroundColor Green
}
Write-Host "绿色包目录：$pkg" -ForegroundColor Green
Write-Host "目标机解压后双击 start.bat 启动、双击 stop.bat 停止（仅监听 127.0.0.1:8765，单进程单 worker）。" -ForegroundColor Green
