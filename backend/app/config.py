"""FORTRESS FINANCIAL Phase 2 — Environment-isolated runtime configuration."""

from __future__ import annotations

import os
import secrets
from pathlib import Path

APP_ENV = os.getenv("FORTRESS_ENV", "development").strip().lower()
if APP_ENV not in {"development", "production", "test"}:
    APP_ENV = "development"

# Keep databases, original imports, backups, and logs OUTSIDE version-controlled directories by default.
_DEFAULT_ROOT = Path.home() / ".fortress_financial_runtime"
DATA_ROOT = Path(os.getenv("FORTRESS_DATA_DIR", str(_DEFAULT_ROOT))).expanduser().resolve()
ENV_DATA_DIR = DATA_ROOT / APP_ENV

DB_DIR = ENV_DATA_DIR / "db"
IMPORTS_DIR = ENV_DATA_DIR / "imports"
BACKUPS_DIR = ENV_DATA_DIR / "backups"
LOGS_DIR = ENV_DATA_DIR / "logs"

for _directory in (DB_DIR, IMPORTS_DIR, BACKUPS_DIR, LOGS_DIR):
    _directory.mkdir(parents=True, exist_ok=True)

DEFAULT_DB_PATH = DB_DIR / f"fortress_{APP_ENV}.sqlite3"
DATABASE_URL = os.getenv("FORTRESS_DATABASE_URL", f"sqlite:///{DEFAULT_DB_PATH}")

# Session signing secret stays in server env (CSPRNG fallback for local dev only)
SECRET_KEY = os.getenv("FORTRESS_SECRET_KEY") or secrets.token_hex(32)
SESSION_TTL_HOURS = int(os.getenv("FORTRESS_SESSION_TTL_HOURS", "24"))
APPROVAL_TTL_HOURS = int(os.getenv("FORTRESS_APPROVAL_TTL_HOURS", "72"))

# Privacy invariant: disable external network transmission by default
DISABLE_EXTERNAL_TRANSMISSION = os.getenv("FORTRESS_DISABLE_EXTERNAL_TRANSMISSION", "true").lower() != "false"

# Comma-separated browser origins allowed to call the API (add the hosted frontend origin when deployed).
ALLOWED_ORIGINS = [
    origin.strip().rstrip("/")
    for origin in os.getenv("FORTRESS_ALLOWED_ORIGINS", "http://localhost:3000,http://127.0.0.1:3000").split(",")
    if origin.strip()
]

MAX_IMPORT_BYTES = int(os.getenv("FORTRESS_MAX_IMPORT_BYTES", str(10 * 1024 * 1024)))  # 10 MB
MAX_PDF_PAGES = int(os.getenv("FORTRESS_MAX_PDF_PAGES", "40"))
STATEMENT_RETENTION_DAYS = int(os.getenv("FORTRESS_STATEMENT_RETENTION_DAYS", "365"))
ALLOWED_IMPORT_EXTENSIONS = {
    ".csv",
    ".xlsx",
    ".pdf",
    ".ofx",
    ".qfx",
    ".qif",
    ".png",
    ".jpg",
    ".jpeg",
}

