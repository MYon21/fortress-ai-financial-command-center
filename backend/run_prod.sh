#!/usr/bin/env bash
set -euo pipefail

# FORTRESS FINANCIAL — Local-First Production Startup Script (binds strictly to 127.0.0.1)
export FORTRESS_ENV="production"
export FORTRESS_DATA_DIR="${FORTRESS_DATA_DIR:-$HOME/.fortress_financial_runtime}"
export FORTRESS_DISABLE_EXTERNAL_TRANSMISSION="${FORTRESS_DISABLE_EXTERNAL_TRANSMISSION:-true}"

if [[ -z "${FORTRESS_SECRET_KEY:-}" || "${#FORTRESS_SECRET_KEY}" -lt 32 ]]; then
  echo "ERROR: FORTRESS_SECRET_KEY must be set to a random value of at least 32 characters in production." >&2
  exit 1
fi

export FORTRESS_DATABASE_URL="sqlite:///$FORTRESS_DATA_DIR/production/db/fortress_production.sqlite3"
mkdir -p "$FORTRESS_DATA_DIR/production/"{db,imports,backups,logs}

cd "$(dirname "$0")"
# POSIX venvs use .venv/bin, Windows venvs use .venv/Scripts
if [[ -x ".venv/bin/python" ]]; then VENV_BIN=".venv/bin"; else VENV_BIN=".venv/Scripts"; fi
"$VENV_BIN/alembic" upgrade head

PID_FILE="$FORTRESS_DATA_DIR/production/fortress_api.pid"
LOG_FILE="$FORTRESS_DATA_DIR/production/logs/fastapi.log"

echo "Starting FORTRESS FINANCIAL FastAPI production service on 127.0.0.1:${FORTRESS_PORT:-8000}..."
nohup "$VENV_BIN/uvicorn" app.main:app --host 127.0.0.1 --port "${FORTRESS_PORT:-8000}" >> "$LOG_FILE" 2>&1 &
echo $! > "$PID_FILE"
echo "Started PID $(cat "$PID_FILE"). Run backend/scripts/healthcheck.py to verify."
