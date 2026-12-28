# FORTRESS FINANCIAL — Personal Financial OS (Phases 1–4)

A futuristic, local-first Family Budget and Wealth Builder operating platform built with React, TypeScript, Vite, Tailwind CSS, Recharts, Express, and a Python FastAPI + SQLite backend.

## Architecture Overview

- **Frontend**: React 19 SPA with 20 functional workspaces, futuristic Obsidian/Electric Cyan glass panels, `Orbitron` headings, `Inter` body text, `JetBrains Mono` tabular financial figures, and `prefers-reduced-motion` support.
- **Dual Data Modes & Portfolio Demo Isolation**:
  - **Demo Fixture Mode (default):** `MockApiAdapter` (`src/services/mockApiAdapter.ts`) backed by fictional Carter Family Household fixtures in `localStorage`.
  - **Vercel Portfolio Demo (`VITE_DEMO_ONLY=true` via `vercel.json`):** Disables all backend/SQLite/Hermes/export calls and displays an unmistakable fictional-data banner.
  - **Live SQLite Mode:** `backendApi` (`src/services/backendApiAdapter.ts`) talking to FastAPI `/api/v2/*` with in-memory Bearer session tokens (never persisted in `localStorage`).
- **Voice, AI & Proxy Server (`server.ts`, port 3000)**:
  - `GET /api/status`: Real runtime capability status (probes `GEMINI_API_KEY` and `FORTRESS_BACKEND_URL/api/v2/health`).
  - `/api/v2/*`: Streaming reverse proxy (15 MB cap) to the local Python FastAPI server (`http://127.0.0.1:8000`).
  - `POST /api/mentor/chat`: 13-mode financial mentor (`gemini-helium`) with non-advisory guardrails.
  - `POST /api/tts`: Unary WAV speech synthesis (`gemini-3.8-flash-lite-tts` / `gemini-3.8-flash-tts`).
  - `WS /live`: Real-time bidirectional voice bridge (`gemini-4-live`, 256 KB max payload).
- **Shared VoiceController**: `src/context/VoiceContext.tsx` powers the Command Center sphere (exact +38° / −38° / +80° orbits), AI Financial Mentor dashboard, and persistent global footer with 10 explicit states, explicit mic consent modal, and wake-word/continuous listening OFF by default.

## Live Demo & Deploy to Vercel

**Live site:** https://fortress-financial-app.vercel.app (Vercel project `fortress-financial`, repo `MYon21/fortress-financial`). It opens in Demo Fixture Mode with fictional data; from **Settings → Mode & Live SQLite Backend Connection** you can register a household or sign in to the live backend.

The repository is ready for Vercel's Vite preset:

[![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2FMYon21%2Ffortress-financial)

Or from the Vercel dashboard: **Add New → Project → Import** `MYon21/fortress-financial`.

Two project environment variables (set in Vercel → Project → Settings → Environment Variables) control the build mode, and one more wires the live backend:

| Variable | Value | Effect |
| --- | --- | --- |
| `VITE_DEMO_ONLY` | `true` | Isolated portfolio demo: no backend calls, fictional-data banner always shown. |
| `VITE_DEMO_ONLY` | `false` | Live-capable build: Demo Fixture Mode by default, live SQLite login enabled. |
| `FORTRESS_BACKEND_URL` | `https://<public-backend-url>` | Runtime URL of the live FastAPI backend. `api/proxy.js` forwards `/api/v2/*` to it server-side, so the browser stays same-origin (no CORS, no tunnel interstitial pages). |
| `VITE_API_BASE_URL` | *(unset)* | Optional: lets the browser call the backend origin directly instead of through the Vercel proxy. Leave unset for the proxy setup. |

- `vercel.json` sets `framework: vite`, `installCommand: npm ci`, `outputDirectory: dist`, rewrites `/api/v2/:path*` → `api/proxy.js` and everything else (except `/api/` and `/assets/`) → `index.html`, security headers, and immutable asset caching.
- `api/proxy.js` proxies `/api/v2/*` to `FORTRESS_BACKEND_URL` with a 60 s function budget; `api/status.js` probes `<FORTRESS_BACKEND_URL>/api/v2/health` and reports `pythonApi: connected|offline` honestly.
- The FastAPI backend in `backend/` is **not** deployed to Vercel (SQLite needs a persistent disk); live mode is hosted separately (below).

## Live data mode (this PC + free tunnel)

`backend/run_hosted.sh` starts a production-configured FastAPI + SQLite instance bound to `127.0.0.1:8010` (data in `~/.fortress_financial_runtime/production`, auto-generated `secret_key`, CORS limited to `FORTRESS_ALLOWED_ORIGINS`) and publishes it through a free Pinggy SSH tunnel (`ssh -p 443 -R 0:127.0.0.1:8010 a.pinggy.io`):

```bash
bash backend/run_hosted.sh
# prints: FORTRESS FINANCIAL live backend ready on http://127.0.0.1:8010
#         https://<random>.run.pinggy-free.link   <- public HTTPS origin
curl https://<random>.run.pinggy-free.link/api/v2/health
```

The tunnel URL is random on every start. After restarting the tunnel, point the Vercel functions at the new origin (no frontend rebuild needed, but the Vercel CLI redeploys to apply the env change):

```bash
vercel env rm FORTRESS_BACKEND_URL production --yes --confirm-name FORTRESS_BACKEND_URL
printf '%s' "https://<new-url>" | vercel env add FORTRESS_BACKEND_URL production
vercel --prod
```

Then on the live site: **Settings → Mode & Live SQLite Backend Connection → Create Household & Connect** (or sign in) — the header switches to LIVE SQLITE.

Notes: the site is only live-data-capable while this machine and the tunnel stay running; the free Pinggy tier shows a browser warning page for top-level navigations (irrelevant behind the Vercel server-side proxy, which is why the proxy approach is used) and may throttle long sessions; anyone can register a household through the proxy, so keep this a demo instance with no real financial data. `fly.toml` + `backend/Dockerfile` are an alternative container deploy for hosts with persistent volumes (Fly.io, Railway, Render disk).

## Quick Commands

```bash
# Frontend + Express/Gemini proxy (port 3000)
npm install
npm run dev      # Starts Express + Vite server on http://localhost:3000
npm run lint     # Runs TypeScript type-check (tsc --noEmit)
npm run build    # Builds production frontend bundle into dist/

# Private local-first Python backend (127.0.0.1:8000)
cd backend
python -m venv .venv
.venv/bin/pip install -r requirements.txt   # Windows: .venv/Scripts/pip
cd ..
./backend/run_dev.sh    # Development (with seeded demo household)
./backend/run_prod.sh   # Production (requires 32+ char FORTRESS_SECRET_KEY)
./backend/stop_prod.sh  # Clean shutdown

# Health check & encrypted SQLite backup/restore
backend/.venv/bin/python backend/scripts/healthcheck.py
FORTRESS_BACKUP_PASSPHRASE='...' backend/.venv/bin/python backend/scripts/backup_restore.py backup --env production

# Automated backend audit suite (62/62 passing)
backend/.venv/bin/pytest backend/tests/ -v
```

## Honest Audit Status (Verified Score: 89.0 / 100)

Ready for **private local-first staging** and **public Vercel portfolio demo** (`vercel.json`). Not declared unrestricted public production-ready until external-host items (HTTPS proxy, git history review, live mic E2E, and optional local AI binaries) are verified on the target machine.

| Component | Status |
| --- | --- |
| 20 Interactive Financial Workspaces | Implemented (Demo Mode + Live SQLite Mode) |
| 7-Column Keyboard-Accessible Kanban | Implemented (role-enforced approval/verification guards) |
| Python FastAPI + SQLite + Alembic Backend | Implemented (`backend/`, **62/62 pytest passing**) |
| Safe CSV/XLSX Import/Export & Rollback | Implemented (streaming 10 MB cap, macro/formula/DDE rejection) |
| Encrypted Backup & Restore (AES-256-CBC PBKDF2) | Implemented & round-trip verified (`backend/scripts/backup_restore.py`) |
| Hermes 10-Skill Deterministic Orchestrator Team | Implemented (allowlisted tools, zero shell/SQL) |
| 13-Mode AI Financial Mentor & 16-Module Academy | Implemented (`server.ts`, `MentorWorkspace.tsx`, `academyCurriculum.ts`) |
| 10-State Global VoiceController & Mic Consent Gate | Implemented (`VoiceContext.tsx`, `MentorSphere.tsx`, `VoiceSettingsModal.tsx`) |
| 6 Optional Automation Workflows & Confirmed Emergency Stop | Implemented (thread-locked idempotency, cooldowns, limits) |
| Isolated Vercel Portfolio Demo (`vercel.json`) | Configured (`VITE_DEMO_ONLY=true`) |
| External `hermes` CLI / OS Cron / `ollama` / `faster-whisper` / `piper` | Not installed on this host (2 vCPU / 4 GiB RAM / no GPU) |
| Telegram Bot Delivery | Disabled safely (`TELEGRAM_BOT_TOKEN` unset; redacts amounts by default) |

## Documentation

- `docs/PHASE4_AUDIT_REPORT.md` — Full audit score, test execution log, defects corrected, and unverified items.
- `docs/SECURITY.md` — Security architecture, privacy invariants, and repo hygiene checklist.
- `docs/DEPLOYMENT.md` — Local-first production setup, HTTPS notes, encrypted backups, maintenance, rollback, and Vercel demo guide.
- `docs/TROUBLESHOOTING.md` — Common operational and recovery errors with exact fixes.
- `docs/ARCHITECTURE.md` — System layering, adapter swap guide, and voice signal flow.
- `docs/COMPONENT_INVENTORY.md` — Complete inventory of reusable components and all 20 workspaces.
- `docs/PHASE2_API_AND_MIGRATIONS.md` — FastAPI `/api/v2/*` reference and Alembic migrations.
- `docs/PHASE3_HERMES_AND_VOICE.md` — Phase 3 capability matrix, 10-skill team, 13 Mentor modes, 16-module Academy, and 10-state VoiceController.
