# Security Summary

**Reviewed Files**: 14 core backend, proxy, and frontend config files
**Issues Resolved**: 6

### Issues Resolved
| Area | File | Line | What Was Happening | Impact | Status | How It Was Fixed |
|---|---|---|---|---|---|---|
| Approval Gate Check | `backend/app/engines.py` | 560 | Any household `member` could pass `approval_granted=true` or `verified=true` when moving a Kanban task to completed. | High | Fixed | Required `admin` or `owner` role before granting approval or verification; returns `403` otherwise. |
| Import Upload Size Cap | `backend/app/main.py` | 598 | File uploads were read completely into memory before checking `MAX_IMPORT_BYTES`. | Medium | Fixed | Stream-read at most `MAX_IMPORT_BYTES + 1` bytes and return `413` immediately if exceeded. |
| Proxy Body Buffering & Headers | `server.ts` | 133 | Express proxy buffered the full request body before enforcing the 15 MB limit and lacked global `nosniff`/`no-referrer` headers. | Medium | Fixed | Added global response headers, streaming byte-limit abort (`413`), and a 256 KB WebSocket `maxPayload` cap. |
| Spreadsheet Formula Blocking | `backend/app/import_export.py` | 49 | Import validation checked leading `=` only, missing `@` and non-numeric `+`/`-` prefixes. | Medium | Fixed | Added `_looks_like_formula` blocking `=`, `@`, `\t`, `\r`, and non-numeric `+`/`-` prefixes while keeping signed numeric amounts valid. |
| Concurrent Workflow Race | `backend/app/hermes_team.py` | 576 | Automation idempotency check lacked thread locking under concurrent triggers. | Medium | Fixed | Added `threading.Lock()` around idempotency, cooldown, and daily limit transitions. |
| Portfolio Demo Isolation | `src/services/backendApiAdapter.ts` | 223 | Public demo deployments had no compile-time kill switch preventing backend API calls. | Low | Fixed | Added `VITE_DEMO_ONLY=true` (`vercel.json`) blocking all backend, Hermes, and export calls with a clear demo banner. |

### Safeguards Verified
| Area | File | How It's Protected |
|---|---|---|
| Secrets & Keys | `.env.example`, `server.ts`, `backend/app/config.py` | Private keys stay strictly in server-side env vars; repo grep found 0 hardcoded API/private keys. |
| Session Storage | `src/services/backendApiAdapter.ts` | Bearer tokens live strictly in JS memory (never `localStorage`/`sessionStorage`). |
| Database Isolation & Audit | `backend/app/main.py`, `backend/app/security.py` | Queries scoped by `household_id`, passwords hashed with salted `scrypt`, audit logs redacted and append-only. |
| Dependency Hygiene | `bun.lock` | `bun audit` checked 296 packages and found 0 vulnerabilities. |
| Encrypted Backups | `backend/scripts/backup_restore.py` | Atomic SQLite backup + SHA-256 manifest + OpenSSL AES-256-CBC PBKDF2-200k encryption verified end-to-end. |

## PoC Verification

### Member Self-Approval Bypass on Kanban Tasks

#### Summary
| Field | Value |
|---|---|
| Issue Type | Missing Role Check on Approval Flag |
| Impact | High |
| Affected File | `backend/app/engines.py:560` |
| Test Scenario | A `member` sends `POST /api/v2/kanban/{task_id}/move` with `{"target_column": "completed", "approval_granted": true, "verified": true}` on a critical approval-gated task. |

#### How It Was Fixed
`move_kanban_task` passes `actor_role=member.role` to `transition_kanban_task`, which rejects `approval_granted=True` or `verified=True` unless `actor_role` is `admin` or `owner`.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Member request hits `POST /api/v2/kanban/{task_id}/move` (`main.py:841`) | Passes `actor_role="member"` |
| 2 | Reaches privilege check in `transition_kanban_task` (`engines.py:570`) | Raises `PermissionError` |
| 3 | Caught in `main.py:852` | Returns **HTTP 403 Forbidden** (task remains blocked) |

#### Conclusion
**Fix Verified** — Confirmed by automated pytest `test_kanban_member_cannot_self_approve_or_bypass_verification` (29/29 passing).

### Concurrent Duplicate Workflow Trigger

#### Summary
| Field | Value |
|---|---|
| Issue Type | Duplicate Execution Under Concurrency |
| Impact | Medium |
| Affected File | `backend/app/hermes_team.py:614` |
| Test Scenario | Five worker threads simultaneously call `run_workflow` with the same `idempotency_key`. |

#### How It Was Fixed
Idempotency check, cooldown, daily limit, and key registration now run atomically inside `with self._lock:`.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | 5 threads enter `run_workflow` simultaneously with identical key | Acquire `self._lock` sequentially |
| 2 | First thread registers key and executes skill | Returns `completed` |
| 3 | Remaining 4 threads find key in `seen_idempotency_keys` | Return `duplicate_skipped` |

#### Conclusion
**Fix Verified** — Confirmed by automated pytest `test_concurrent_automation_idempotency_executes_once` (`completed == 1`, `duplicate_skipped == 4`).
