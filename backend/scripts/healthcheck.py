#!/usr/bin/env python3
"""Local-first system health check for FORTRESS FINANCIAL production & development environments."""

from __future__ import annotations

import json
import os
import sqlite3
import sys
from pathlib import Path

import httpx


def run_healthcheck(env: str, data_dir: Path, api_url: str) -> dict:
    db_path = data_dir / env / "db" / f"fortress_{env}.sqlite3"
    report: dict = {
        "environment": env,
        "data_dir": str(data_dir / env),
        "directories": {
            name: (data_dir / env / name).exists()
            for name in ("db", "imports", "backups", "logs")
        },
        "database_exists": db_path.exists(),
        "sqlite_integrity": "missing",
        "fastapi_health": "unreachable",
    }

    if db_path.exists():
        conn = sqlite3.connect(f"file:{db_path}?mode=ro", uri=True)
        try:
            row = conn.execute("PRAGMA integrity_check").fetchone()
            report["sqlite_integrity"] = str(row[0]) if row else "unknown"
        finally:
            conn.close()

    try:
        resp = httpx.get(f"{api_url.rstrip('/')}/api/v2/health", timeout=2.0)
        report["fastapi_health"] = resp.json() if resp.status_code == 200 else f"http_{resp.status_code}"
    except httpx.HTTPError:
        report["fastapi_health"] = "unreachable"

    return report


def main() -> int:
    env = os.getenv("FORTRESS_ENV", "production")
    data_dir = Path(os.getenv("FORTRESS_DATA_DIR", str(Path.home() / ".fortress_financial_runtime"))).expanduser().resolve()
    api_url = os.getenv("FORTRESS_BACKEND_URL", "http://127.0.0.1:8000")
    result = run_healthcheck(env, data_dir, api_url)
    print(json.dumps(result, indent=2))
    return 0 if result["sqlite_integrity"] in {"ok", "missing"} else 1


if __name__ == "__main__":
    sys.exit(main())
