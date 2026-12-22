#!/usr/bin/env bash
# 启动模型健康管理系统（单进程单 worker，仅监听回环地址）
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
if [ -n "${PLATFORM_PYTHON:-}" ]; then
  PYTHON="$PLATFORM_PYTHON"
elif [ -x "$ROOT/.venv/bin/python" ]; then
  PYTHON="$ROOT/.venv/bin/python"
else
  PYTHON="$(command -v python3 || true)"
fi
HOST="${PLATFORM_HOST:-127.0.0.1}"
PORT="${PLATFORM_PORT:-8765}"
LOG_DIR="$ROOT/data/logs"
LOG_FILE="$LOG_DIR/platform.out"
PID_FILE="$LOG_DIR/platform.pid"
mkdir -p "$LOG_DIR"

if command -v curl >/dev/null 2>&1; then
  health() {
    curl -fsS -m 2 "http://$HOST:$PORT/api/health" >/dev/null 2>&1
  }
else
  health() {
    "$PYTHON" -c "import sys,urllib.request; sys.exit(0 if urllib.request.urlopen('http://$HOST:$PORT/api/health', timeout=2).status == 200 else 1)" >/dev/null 2>&1
  }
fi

if health; then
  echo "平台已在运行：http://$HOST:$PORT/"
  exit 0
fi

[ -x "$PYTHON" ] || { echo "[启动失败] 未找到 Python：$PYTHON" >&2; exit 1; }
echo "正在启动平台：http://$HOST:$PORT/ ..."

cd "$ROOT"
export PYTHONPATH="$ROOT/backend"
export PLATFORM_DATA_DIR="$ROOT/data"
export PLATFORM_HOST="$HOST"
export PLATFORM_PORT="$PORT"
if [ -n "${PLATFORM_NO_BROWSER:-}" ]; then
  export PLATFORM_NO_BROWSER
fi

setsid nohup "$PYTHON" -m app.launch >"$LOG_FILE" 2>&1 &
echo $! >"$PID_FILE"

for _ in $(seq 1 30); do
  if health; then
    echo "平台就绪：http://$HOST:$PORT/（PID $(cat "$PID_FILE" 2>/dev/null || echo '?')）"
    exit 0
  fi
  sleep 1
done

echo "[启动超时] 平台未在等待时间内就绪，请查看日志：$LOG_FILE" >&2
tail -n 20 "$LOG_FILE" >&2 || true
exit 1
