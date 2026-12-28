# FORTRESS FINANCIAL — Phase 2: API Reference, Migrations & Operations Guide

This document describes the Python FastAPI + SQLite Financial Operating System added alongside the existing Phase 1 React/Vite Command Center.

## Architecture Summary

| Service / File | Plain-English Purpose |
| --- | --- |
| `backend/app/config.py` | Chooses isolated runtime folders (`development`, `production`, `test`) outside Git so databases, uploaded spreadsheets, backups, and logs are never committed to source control. |
| `backend/app/money.py` | Stores all monetary amounts as exact integer cents (`*_cents`) and performs rate/interest math with Python `Decimal` (`ROUND_HALF_UP`) so rounding errors never drift balances. |
| `backend/app/database.py` | Configures SQLite with `PRAGMA foreign_keys=ON`, `WAL` journal mode, and `synchronous=NORMAL` for strict referential integrity and safe concurrent reads. |
| `backend/app/models.py` | Defines 24 versioned relational tables covering households, members, sessions, categories, accounts, transactions, budgets, bills, debts, savings goals, sinking funds, assets, liabilities, net worth snapshots, approvals, risk warnings, simulations, paycheck proposals, purchase evaluations, Kanban tasks/comments, import batches, and audit logs. |
| `backend/app/security.py` | Handles `scrypt` password hashing, SHA-256 hashed Bearer session tokens, household isolation, RBAC (`owner`, `admin`, `member`, `viewer`), sensitive-data redaction, path traversal protection, and spreadsheet formula-injection neutralization. |
| `backend/app/financial_engine.py` | Pure deterministic financial calculations (never AI-generated arithmetic): cash flow, budget variance, safe-to-spend, net worth, emergency runway, DTI ratio, health score, debt avalanche/snowball amortization, savings goal projections, compound nominal/inflation-adjusted growth, retirement scenarios, and cash-flow forecasts. |
| `backend/app/import_export.py` | Untrusted CSV/XLSX import pipeline (blocks `.xlsm`/`.xlsb`/`.xltm` macros & formulas, preserves originals outside Git with SHA-256, column mapping, preview, duplicate/transfer/refund detection, reconciliation, atomic commit, full rollback) plus formula-safe exports, templates, and `DATA_DICTIONARY`. |
| `backend/app/engines.py` | Implements the 8-monitor Early Warning System (deduplicated), read-only Digital Twin 3-scenario simulator, Paycheck Allocation Engine (protects obligations, prevents double allocation, approval-gated), Smart Purchase Advisor, and validated Kanban state machine. |
| `backend/app/seed.py` | Idempotent fictional **Carter Family Household** dataset used only in `development`/`test` environments. |
| `backend/app/main.py` | FastAPI application serving `/api/v2/*` with security headers, CORS for `localhost:3000`, and interactive OpenAPI documentation at `/docs`. |
| `src/services/backendApiAdapter.ts` | Typed browser client for `/api/v2/*` holding the Bearer token strictly in JavaScript memory (never `localStorage` or `sessionStorage`). |
| `server.ts` (`/api/v2` proxy) | Streams requests (including multipart CSV/XLSX uploads and binary downloads) from port `3000` to `FORTRESS_BACKEND_URL` (default `http://127.0.0.1:8000`) and probes `/api/v2/health` in `/api/status`. |

## Running the Backend Locally

```bash
./backend/run_dev.sh
```

This runs `alembic upgrade head` and starts Uvicorn on `http://127.0.0.1:8000`.
Interactive OpenAPI docs are available at `http://127.0.0.1:8000/docs`.

### Isolated Runtime Directory Layout

By default, runtime files are written outside the repository under `~/.fortress_financial_runtime/{env}/` (override with `FORTRESS_DATA_DIR`):

- `db/` — SQLite database files
- `imports/` — Preserved original CSV/XLSX uploads (SHA-256 checksummed)
- `backups/` — Database backup copies before migrations
- `logs/` — Operational logs

## Database Migrations & Rollback

```bash
# Apply latest schema migration
backend/.venv/bin/alembic -c backend/alembic.ini upgrade head

# Roll back initial migration cleanly (test/dev only — back up DB first!)
backend/.venv/bin/alembic -c backend/alembic.ini downgrade base

# Re-apply cleanly
backend/.venv/bin/alembic -c backend/alembic.ini upgrade head
```

## Fictional Development Seed Credentials

Created automatically only when `FORTRESS_ENV` is `development` or `test`:

- **Owner:** `owner@fortress.local` / `FortressDemo2026!`
- **Member:** `member@fortress.local` / `FortressDemo2026!`

## `/api/v2/*` Endpoint Overview

- **Health & Metadata:** `GET /api/v2/health`, `GET /api/v2/data-dictionary`, `GET /api/v2/kanban/transitions`
- **Auth:** `POST /api/v2/auth/register`, `POST /api/v2/auth/login`, `POST /api/v2/auth/logout`, `GET /api/v2/me`
- **Dashboard & Ledger:** `GET /api/v2/dashboard`, `POST /api/v2/transactions`, `PATCH /api/v2/budgets/{id}`, `POST /api/v2/bills`, `POST /api/v2/bills/{id}/toggle-paid`, `POST /api/v2/goals`, `POST /api/v2/goals/{id}/contribute`
- **Deterministic Calculators:** `POST /api/v2/debts/compare`, `POST /api/v2/retirement/project`
- **Imports & Safe Exports:** `POST /api/v2/imports/preview`, `POST /api/v2/imports/{batch_id}/commit`, `POST /api/v2/imports/{batch_id}/rollback`, `GET /api/v2/imports`, `GET /api/v2/exports/transactions.csv`, `GET /api/v2/exports/transactions.xlsx`, `GET /api/v2/templates/import.csv`, `GET /api/v2/templates/import.xlsx`
- **Engines:** `POST /api/v2/risks/scan`, `POST /api/v2/risks/{id}/resolve`, `POST /api/v2/simulations`, `GET /api/v2/simulations`, `POST /api/v2/paychecks/propose`, `POST /api/v2/purchases/evaluate`
- **Approvals, Kanban & Safety:** `POST /api/v2/approvals/{id}/decide`, `POST /api/v2/kanban`, `POST /api/v2/kanban/{id}/move`, `POST /api/v2/kanban/{id}/comments`, `POST /api/v2/kanban/generate`, `POST /api/v2/safety/emergency-stop`, `GET /api/v2/audit-logs`

## Verification Results

- **Alembic migration cycle:** `upgrade head` → `downgrade base` → `upgrade head` succeeded (exit code 0).
- **Automated backend tests:** `backend/.venv/bin/pytest backend/tests/test_fortress.py -v` → **14 passed, 1 Starlette httpx deprecation warning in 2.72s**.
- **Privacy & Safety guarantees:**
  - `.gitignore` excludes `backend/.venv/`, `*.db`, `*.sqlite*`, runtime directories, imports, backups, and logs.
  - `DISABLE_EXTERNAL_TRANSMISSION=true` by default.
  - Moving a Kanban task to `completed` returns `external_transaction_authorized: false`.
  - Bearer tokens are held strictly in JS/React memory (never persisted to `localStorage`).
