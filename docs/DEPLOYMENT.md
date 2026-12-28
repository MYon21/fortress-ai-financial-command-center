# FORTRESS FINANCIAL — Deployment Guide (Private Local-First & Vercel Demo)

## A. Private Local-First Production Deployment

Keep the SQLite database, original CSV/XLSX imports, encrypted backups, and local AI/Hermes runtimes strictly on authorized local infrastructure. Do **not** expose port `8000` directly to the public internet.

### 1. Environment Configuration
Copy `.env.example` to `.env` (never commit `.env`) and configure:
- `FORTRESS_ENV=production`
- `FORTRESS_DATA_DIR=/path/outside/repo/fortress_data`
- `FORTRESS_SECRET_KEY=<32+ random characters>` (e.g., `openssl rand -hex 32`)
- `FORTRESS_BACKUP_PASSPHRASE=<strong passphrase>` (env var only; never on CLI)
- `FORTRESS_DISABLE_EXTERNAL_TRANSMISSION=true`
- Optional: `GEMINI_API_KEY`, `HERMES_API_URL`, `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`

### 2. Dependencies & Migrations
```bash
npm install
npm run build
cd backend && .venv/bin/alembic upgrade head
```

### 3. Startup, Health Check & Shutdown
```bash
# Start private FastAPI backend bound strictly to 127.0.0.1:8000
./backend/run_prod.sh

# Verify directories, SQLite PRAGMA integrity_check, and API health
backend/.venv/bin/python backend/scripts/healthcheck.py

# Clean shutdown
./backend/stop_prod.sh
```

### 4. HTTPS for Mobile / Remote Microphone Access
Browsers require HTTPS (or `localhost`) for `getUserMedia` microphone access. Place a private reverse proxy (such as Caddy, Nginx, or Tailscale Serve) in front of `localhost:3000` over your VPN/LAN — never expose the unauthenticated port `8000` backend.

### 5. Optional Local AI Services (Not Pre-Installed in Container)
- **Ollama:** Install locally, pull a quantized model suited to your RAM/GPU (<=3B on 4 GiB CPU-only hosts), and keep bound to `127.0.0.1:11434`.
- **Voice (`faster-whisper` / `piper`):** Install locally and configure voice preferences in the app's **Voice Settings** modal.
- **Hermes CLI:** Install locally if you wish to replace the built-in deterministic 10-skill Python orchestrator with external agent scheduling.

### 6. Encrypted Backup & Verified Restore
```bash
# Create atomic SQLite backup, SHA-256 manifest, and AES-256-CBC (PBKDF2 200k) encrypted archive
FORTRESS_BACKUP_PASSPHRASE='...' backend/.venv/bin/python backend/scripts/backup_restore.py backup --env production

# Verify and restore to target DB (aborts on checksum or integrity mismatch)
FORTRESS_BACKUP_PASSPHRASE='...' backend/.venv/bin/python backend/scripts/backup_restore.py restore \
  --file <archive.sqlite3.enc> --manifest <archive.manifest.json> --target /path/to/restored.sqlite3
```

### 7. Weekly Maintenance Routine
1. Run `backend/scripts/healthcheck.py` to confirm `sqlite_integrity: "ok"`.
2. Run an encrypted backup via `backup_restore.py backup` and test-restore into a scratch path monthly.
3. Review the **Early Warning** and **Approvals** queues plus the Admin Audit Trail for stale or expired items.
4. Keep `bun audit` / Python dependency updates reviewed on a scheduled cadence.

### 8. Rollback Procedures
- **Import batch rollback:** Use **Settings → Recent Import Batches → Rollback** (reverses ledger balance atomically).
- **Schema rollback:** `cd backend && .venv/bin/alembic downgrade -1` (take an encrypted backup first).
- **Database disaster recovery:** Stop the service (`./backend/stop_prod.sh`), restore the latest verified encrypted backup via `backup_restore.py restore`, run `healthcheck.py`, and restart.

## B. Separate Vercel Portfolio Demonstration Deployment

The repository includes `vercel.json` configured with `"VITE_DEMO_ONLY": "true"`:
1. Push the repository to GitHub (confirm `.env`, `*.sqlite3`, `backups/`, and `data/` are excluded).
2. Import the project into Vercel — `vercel.json` automatically runs `npm run build`, serves `dist/`, enforces security headers, and enables `VITE_DEMO_ONLY=true`.
3. In Portfolio Demo Mode:
   - Only fictional household fixtures in browser memory/`localStorage` are used.
   - All live backend API calls, SQLite login, private CSV/XLSX exports, Hermes endpoints, and real credentials are blocked.
   - An unmistakable **PORTFOLIO DEMO MODE** banner displays across every view.
