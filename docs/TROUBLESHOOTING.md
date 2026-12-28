# FORTRESS FINANCIAL — Troubleshooting Guide

| Symptom | Likely Cause | Fix |
| --- | --- | --- |
| Backend shows `offline` in Settings | FastAPI service on port 8000 is not running | Run `./backend/run_dev.sh` (dev) or `./backend/run_prod.sh` (prod), then click **Probe Backend**. |
| `FORTRESS_SECRET_KEY must be at least 32 characters` | Missing or short production secret | Generate with `openssl rand -hex 32` and export in your local `.env`. |
| `403` when moving a Kanban task to `completed` | Non-admin attempted to set approval/verified flags | Have an `admin` or `owner` approve/verify the task. |
| `409 Approval has expired` | Approval passed its TTL (`APPROVAL_TTL_HOURS`) | Create a fresh proposal and approve it before expiration. |
| `413` on CSV/XLSX upload | File exceeds `MAX_IMPORT_BYTES` (10 MB default) | Split the statement export into smaller date ranges and re-upload. |
| Formula rejected during CSV/XLSX import | Cell starts with `=`, `@`, or non-numeric `+`/`-` | Remove spreadsheet formulas and export raw values only before importing. |
| `423` on Hermes skill or workflow run | Emergency Stop is active | Open **Hermes Ops**, review active alerts, click **Resume Operations…**, and confirm as admin. |
| Microphone permission prompt blocked | Browser requires HTTPS (or `localhost`) or user declined consent | Serve over HTTPS/Tailscale or `localhost:3000` and grant consent in the app dialog. |
| Telegram test returns `unconfigured` or `blocked_by_privacy_policy` | Missing env vars or `FORTRESS_DISABLE_EXTERNAL_TRANSMISSION=true` | Expected safe default; set `TELEGRAM_BOT_TOKEN` & `TELEGRAM_CHAT_ID` only if you want outbound alerts. |
| `Live backend access is disabled` | Built with `VITE_DEMO_ONLY=true` (`vercel.json`) | Expected for the public Vercel portfolio demo; unset `VITE_DEMO_ONLY` for private local deployments. |
