#!/usr/bin/env bash
# FORTRESS FINANCIAL — Live-data mode host for this PC.
#
# Runs a production-configured FastAPI + SQLite instance bound to 127.0.0.1 and
# exposes it through a free Cloudflare quick tunnel (no account needed).
# The public https URL is random per run; point the Vercel frontend at it with
# VITE_API_BASE_URL (see README, "Live data mode").
#
# Overrides: FORTRESS_PORT (default 8010), FORTRESS_DATA_DIR, FORTRESS_ALLOWED_ORIGINS.
set -euo pipefail

cd "$(dirname "$0")"
# POSIX venvs use .venv/bin, Windows venvs use .venv/Scripts
if [[ -x ".venv/bin/python" ]]; then VENV_BIN=".venv/bin"; else VENV_BIN=".venv/Scripts"; fi

export FORTRESS_ENV="production"
export FORTRESS_DISABLE_EXTERNAL_TRANSMISSION="${FORTRESS_DISABLE_EXTERNAL_TRANSMISSION:-true}"
# Browser origins allowed to call this API (the deployed frontend)
export FORTRESS_ALLOWED_ORIGINS="${FORTRESS_ALLOWED_ORIGINS:-https://fortress-financial-app.vercel.app}"
PORT="${FORTRESS_PORT:-8010}"

# FORTRESS_DATA_DIR is left unset by default so the app resolves its own
# platform-correct home directory (~/.fortress_financial_runtime/production).
SECRET_DIR="${FORTRESS_DATA_DIR:-$HOME/.fortress_financial_runtime}/secret"
mkdir -p "$SECRET_DIR"
SECRET_FILE="$SECRET_DIR/production_secret_key"
if [[ ! -s "$SECRET_FILE" ]]; then
  "$VENV_BIN/python" -c "import secrets; print(secrets.token_hex(32))" > "$SECRET_FILE"
fi
export FORTRESS_SECRET_KEY="$(cat "$SECRET_FILE")"

"$VENV_BIN/alembic" upgrade head

"$VENV_BIN/python" -m uvicorn app.main:app --host 127.0.0.1 --port "$PORT" &
API_PID=$!
trap 'kill "$API_PID" 2>/dev/null || true; [[ -n "${TUNNEL_PID:-}" ]] && kill "$TUNNEL_PID" 2>/dev/null || true' EXIT

for _ in $(seq 1 30); do
  curl -fsS "http://127.0.0.1:$PORT/api/v2/health" >/dev/null 2>&1 && break
  sleep 1
done
echo "FORTRESS FINANCIAL live backend ready on http://127.0.0.1:$PORT"

cloudflared tunnel --url "http://127.0.0.1:$PORT" --no-autoupdate &
TUNNEL_PID=$!
wait
