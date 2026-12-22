#!/usr/bin/env bash
# 停止模型健康管理系统
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
PID_FILE="$ROOT/data/logs/platform.pid"
PORT="${PLATFORM_PORT:-8765}"
stopped=0

kill_group() {
  local pid="$1"
  kill -TERM -- "-$pid" 2>/dev/null || kill -TERM "$pid" 2>/dev/null || true
  for _ in $(seq 1 10); do
    kill -0 "$pid" 2>/dev/null || break
    sleep 1
  done
  if kill -0 "$pid" 2>/dev/null; then
    kill -KILL -- "-$pid" 2>/dev/null || kill -KILL "$pid" 2>/dev/null || true
  fi
}

if [ -f "$PID_FILE" ]; then
  pid="$(cat "$PID_FILE" 2>/dev/null || true)"
  if [ -n "${pid:-}" ] && kill -0 "$pid" 2>/dev/null; then
    kill_group "$pid"
    stopped=1
  fi
  rm -f "$PID_FILE"
fi

# 兜底：按命令行匹配（排除本脚本自身）
for pid in $(pgrep -f "[a]pp.launch" 2>/dev/null || true); do
  if [ "$pid" != "$$" ] && kill -0 "$pid" 2>/dev/null; then
    kill_group "$pid"
    stopped=1
  fi
done

if [ "$stopped" = "1" ]; then
  echo "平台已停止（端口 $PORT）"
else
  echo "未发现运行中的平台进程（端口 $PORT）"
fi
