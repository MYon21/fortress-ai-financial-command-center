# FORTRESS FINANCIAL — Security & Privacy Guide

## Core Security Architecture

- **Server-Only Secrets:** Private credentials (`GEMINI_API_KEY`, `FORTRESS_SECRET_KEY`, `FORTRESS_BACKUP_PASSPHRASE`, `TELEGRAM_BOT_TOKEN`) reside strictly in server-side environment variables and are never prefixed with `VITE_` or exposed to the browser.
- **In-Memory Session Tokens:** Custom FastAPI Bearer session tokens are stored exclusively in JavaScript memory (`backendApiAdapter.ts`), never in `localStorage` or `sessionStorage`. Tokens are hashed with SHA-256 on the server and passwords use salted `scrypt`.
- **Household Data Isolation & RBAC:** Every protected FastAPI route scopes queries by the authenticated member's `household_id` and enforces least-privilege roles (`viewer` < `member` < `admin` < `owner`).
- **Approval-Gate Integrity:** Only `admin` or `owner` roles can grant approval or mark gated Kanban tasks as verified (`engines.py`). Expired approvals return `409 Conflict` and cannot be executed.
- **Spreadsheet Import/Export Safety:** Imports reject macro extensions (`.xlsm`, `.xlsb`, `.xltm`), oversized files (`413` above `MAX_IMPORT_BYTES`), malformed workbooks, and formulas starting with `=`, `@`, or DDE-style `+`/`-` non-numeric prefixes. Exports neutralize leading `=`, `+`, `-`, `@`, tab, and CR characters.
- **Append-Only Audit Log:** Audit records redact sensitive keys and account-like digit strings automatically, and no API routes allow editing or deleting audit rows.
- **Allowlisted AI & Voice Tools:** The 10-skill `ChiefOfStaffOrchestrator` exposes read-only or tightly scoped proposal tools with zero shell access, zero raw SQL, and zero external payment rights. Spoken shell commands and approval bypass phrases are rejected.
- **Privacy Invariant & Minimal-Disclosure Alerts:** `FORTRESS_DISABLE_EXTERNAL_TRANSMISSION=true` blocks outbound telemetry and Telegram calls by default. Telegram previews strip currency amounts and 6+ digit IDs unless explicitly opted in.
- **Public Demo Isolation:** Setting `VITE_DEMO_ONLY=true` (`vercel.json`) forces fictional browser fixtures and disables all backend API, SQLite, Hermes, and export calls.

## Runtime Server Hardening (this build)

### Transport headers (Express proxy `server.ts` + FastAPI backend `main.py` + Vercel `vercel.json`)
- **Content-Security-Policy**: `default-src 'self'`; scripts and styles same-origin only; web fonts limited to `fonts.googleapis.com`/`fonts.gstatic.com`; images `self` + `data:`; connections same-origin only; `frame-ancestors 'none'` (clickjacking defense); `base-uri 'self'`.
- **X-Frame-Options: DENY** on every response (Express, FastAPI, Vercel).
- **X-Content-Type-Options: nosniff**, **Referrer-Policy: no-referrer**, **Permissions-Policy** (camera, geolocation, microphone disabled) on every response.
- **Strict-Transport-Security** (`max-age=31536000; includeSubDomains`) added whenever the request terminates over HTTPS (Vercel deployment; tunnel/frontend behind HTTPS).

### Network boundaries
- **Loopback bind by default:** `server.ts` listens on `127.0.0.1` unless `FORTRESS_HOST` (or `HOST`) is set intentionally. The Python backend binds `127.0.0.1` in `run_dev.sh`/`run_prod.sh` and `0.0.0.0` only inside containers where the platform provides the network edge (Fly forces HTTPS).
- **CORS allowlists, no wildcards:** Express proxy reflects `Access-Control-Allow-Origin` only for origins in `FORTRESS_ALLOWED_ORIGINS` (default `http://localhost:3000,http://127.0.0.1:3000`); FastAPI `CORSMiddleware` uses the same allowlist with `allow_credentials=False`. OPTIONS preflight returns 204.
- **Body caps:** 15 MB on the `/api/v2` reverse proxy and Vercel `api/proxy.js`, 1 MB on Express JSON endpoints, 10 MB (`MAX_IMPORT_BYTES`) on FastAPI statement/CSV imports, enforced while streaming (no unbounded buffering).
- **WebSocket `/live`:** `maxPayload` 256 KB (unchanged), plus per-IP connection rate limiting (15 connections/minute); traffic is proxied server-side to Gemini Live so the browser never holds API keys.

### Rate limiting (fixed-window, in-memory, per IP)
- `POST /api/mentor/chat`: 30 requests/minute.
- `POST /api/tts`: 20 requests/minute.
- `POST /api/tts/fish*` (incl. test): 30 requests/minute.
- `POST /api/v2/auth/register`: 60 requests/minute per IP.
- `POST /api/v2/auth/login`: 30 requests/minute per IP + email.
- Excess returns `429` with `Retry-After`.

### Administrative mutation guard
- `PUT /api/voice/config` and `POST /api/tts/fish/limits` (which write server-side voice config and spend/char limits) require `FORTRESS_ADMIN_KEY` to match the `X-Admin-Key` header. When `FORTRESS_ADMIN_KEY` is unset, mutations are accepted only from loopback clients — safe because `server.ts` binds to `127.0.0.1` by default.

## Repository Hygiene Checklist

`.gitignore` excludes `.env*` (except `.env.example`), `backend/.venv/`, `*.db`, `*.sqlite*`, `data/`, `imports/`, `backups/`, `logs/`, and `fortress_runtime/`. Never commit real bank exports, credentials, or backup archives.
