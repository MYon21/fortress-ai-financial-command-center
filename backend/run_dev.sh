#!/usr/bin/env bash
set -euo pipefail

export FORTRESS_ENV="${FORTRESS_ENV:-development}"
export FORTRESS_DATA_DIR="${FORTRESS_DATA_DIR:-$HOME/.fortress_financial_runtime}"
export FORTRESS_DATABASE_URL="${FORTRESS_DATABASE_URL:-sqlite:///$FORTRESS_DATA_DIR/$FORTRESS_ENV/db/fortress_${FORTRESS_ENV}.sqlite3}"

cd "$(dirname "$0")"
# POSIX venvs use .venv/bin, Windows venvs use .venv/Scripts
if [[ -x ".venv/bin/python" ]]; then VENV_BIN=".venv/bin"; else VENV_BIN=".venv/Scripts"; fi
"$VENV_BIN/alembic" upgrade head
exec "$VENV_BIN/uvicorn" app.main:app --host 127.0.0.1 --port "${FORTRESS_PORT:-8000}"
