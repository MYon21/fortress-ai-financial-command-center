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

## Repository Hygiene Checklist

`.gitignore` excludes `.env*` (except `.env.example`), `backend/.venv/`, `*.db`, `*.sqlite*`, `data/`, `imports/`, `backups/`, `logs/`, and `fortress_runtime/`. Never commit real bank exports, credentials, or backup archives.
