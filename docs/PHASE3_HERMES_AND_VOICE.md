# FORTRESS FINANCIAL — Phase 3: Hermes Intelligence & Global Voice

This document summarizes the Phase 3 architecture, honest host capability discovery, security safeguards, and verification status for FORTRESS FINANCIAL.

## 1. Honest Host Capability Discovery Matrix

Discovery ran directly against the runtime environment without inventing APIs or simulating missing binaries:

| Component | Observed Status | Details |
| --- | --- | --- |
| Compute Host | Linux x86_64 gVisor (`4.19.0-gvisor`) | **2 vCPUs**, **4.0 GiB RAM** (2.8 GiB available), **0B swap**, **no GPU** |
| Installed Runtimes | Present | `python3` (3.11.2), `node`, `ffmpeg` |
| External `hermes` CLI | Not Installed | `HERMES_API_URL` unset; orchestrator uses validated in-process Python skills |
| `ollama` Local LLM | Not Installed | Local HTTP endpoint unreachable |
| `faster-whisper` / `whisper` | Not Installed | Local offline STT pending binary install |
| `piper` / `espeak` / `espeak-ng` | Not Installed | Local offline TTS pending binary install |
| `GEMINI_API_KEY` | Configured | Server-side Mentor Chat, TTS, and Live API bridge enabled |
| `TELEGRAM_BOT_TOKEN` | Not Set | Telegram delivery stays disabled with safe redaction preview |

Live matrix endpoint: `GET /api/v2/capabilities` (rendered in the **Hermes Ops** workspace).

## 2. Hermes Financial Team (`ChiefOfStaffOrchestrator`)

Implemented in `backend/app/hermes_team.py` as one deterministic orchestrator coordinating 10 modular specialist skills:

1. **Chief of Staff** (`proposals-only`) — coordinates tasks, priorities, approvals, and team activity.
2. **CFO** (`read-only`) — cash flow, net worth, safe-to-spend, and liquidity.
3. **Budget Manager** (`read-only`) — spending caps, variances, and category pressure.
4. **Debt Manager** (`read-only`) — deterministic avalanche vs. snowball comparisons.
5. **Savings Manager** (`read-only`) — emergency reserve coverage and sinking funds.
6. **Wealth Builder** (`read-only`) — compound growth and inflation-adjusted projections.
7. **Financial Analyst** (`read-only`) — trend synthesis and scenario snapshots.
8. **Financial Auditor** (`read-only`) — duplicate, anomaly, and stale-record checks.
9. **Risk Officer** (`read-only`) — warning severity, bill coverage, and DTI checks.
10. **AI Financial Mentor** (`read-only`) — 13 educational coaching modes.

All calculations flow exclusively through `backend/app/financial_engine.py` (integer cents / `Decimal`). Allowlisted tools prohibit shell commands, raw SQL access, and external money transfers. Prompt-injection payloads are screened before dispatch.

## 3. AI Financial Mentor (13 Modes)

Configured in `server.ts` (`COACHING_MODE_PROMPTS`) and `src/workspaces/MentorWorkspace.tsx`:

- `Coach Me`, `Teach Me`, `ELI15`, `Challenge Me`, `Correct Me`, `What If`, `Accountability`, `Financial Audit`, `Purchase Advisor`, `Paycheck Coach`, `Crisis Mode`, `Wealth Builder`, `Family Mode`.

Every response enforces non-advisory boundaries (never claims to be a licensed financial advisor and never guarantees returns) and respects Privacy Mode.

## 4. Financial Learning Academy (16 Modules)

Defined in `src/data/academyCurriculum.ts` and rendered in `AcademyWorkspace`:

1. Financial Fundamentals
2. Budgeting Systems
3. Banking Architecture
4. Spending Psychology
5. Emergency Reserves
6. Credit Foundations
7. Debt Elimination
8. Sinking Funds
9. Insurance Essentials
10. Tax Literacy
11. Investing Fundamentals
12. Portfolio Concepts
13. Retirement Planning
14. Wealth Building
15. Financial Independence
16. Generational Wealth

Each module includes: core explanation, ELI15 summary, inline SVG concept diagram, practical exercise, interactive slider simulation, cheat sheet, printable lesson (`window.print()`), knowledge check quiz, and mastery tracking persisted in `localStorage` (`fortress_financial_academy_mastery_v1`).

## 5. Global Voice Architecture & Interactive Sphere

- **Single shared `VoiceController`** (`src/services/voiceController.ts` + `src/context/VoiceContext.tsx`) shared across the Command Center sphere, dashboard, global footer, and Mentor workspace.
- **10 explicit states:** `offline`, `connecting`, `ready`, `listening`, `transcribing`, `thinking`, `speaking`, `interrupted`, `muted`, `error`.
- **Orbital Sphere geometry (`src/components/MentorSphere.tsx`):** Electric cyan core with exact orbital tilts — **blue orbit `+38°`**, **purple orbit `−38°`**, **gold orbit `+80°`**.
- **Privacy & Consent defaults:** Wake-word listening **OFF**, continuous listening **OFF**, microphone capture gated behind an explicit consent modal (`AppShell.tsx`) before calling `getUserMedia`, persistent voice preferences in `VoiceSettingsModal.tsx`, and a duplicate-session guard.
- **Allowlisted Voice Command Router (`POST /api/v2/voice/command` & `routeVoiceCommandLocal`):** Supports workspace navigation, summaries, simulations, task review, and concept explanations; blocks arbitrary shell commands and approval/payment bypasses.

## 6. Emergency Stop, Automation & Optional Telegram

- **Emergency Stop (`POST /api/v2/safety/emergency-stop`):** Suspends workflow dispatch, reports `cancelled_workflows` and `non_cancellable_jobs`, preserves manual read-only financial access, and requires explicit admin confirmation (`confirmed: true`) via an inline UI dialog to resume.
- **6 Optional Approved Automation Workflows (`/api/v2/automation/workflows*`):** Toggleable with idempotency keys, cooldown windows, daily run limits, and failure reporting. OS-level Hermes cron remains pending.
- **Minimal-Disclosure Telegram (`POST /api/v2/telegram/test`):** Redacts currency amounts and 6+ digit account identifiers by default (`include_amounts: false`) and disables network delivery when `TELEGRAM_BOT_TOKEN` is unset or `DISABLE_EXTERNAL_TRANSMISSION=true`.

## 7. Automated Verification

- Backend pytest suite: `backend/.venv/bin/pytest backend/tests/ -v` -> **21 passed** (14 Phase 2 + 7 Phase 3 security/reliability tests, 1 Starlette `httpx` deprecation warning).
- Frontend type-check & production bundle verified with `lint_applet` (`tsc --noEmit`) and `compile_applet` (`vite build`).
