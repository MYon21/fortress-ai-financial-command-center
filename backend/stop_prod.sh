#!/usr/bin/env bash
set -euo pipefail

DATA_DIR="${FORTRESS_DATA_DIR:-$HOME/.fortress_financial_runtime}"
PID_FILE="$DATA_DIR/production/fortress_api.pid"

if [[ ! -f "$PID_FILE" ]]; then
  echo "No PID file found at $PID_FILE (service appears stopped)."
  exit 0
fi

PID="$(cat "$PID_FILE")"
if kill -0 "$PID" 2>/dev/null; then
  echo "Stopping FORTRESS FINANCIAL FastAPI production service (PID $PID)..."
  kill -TERM "$PID"
  sleep 2
  if kill -0 "$PID" 2>/dev/null; then
    echo "Process still alive; sending SIGKILL..."
    kill -KILL "$PID"
  fi
fi

rm -f "$PID_FILE"
echo "Shutdown complete."
