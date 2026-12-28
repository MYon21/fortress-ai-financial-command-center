#!/usr/bin/env python3
"""Atomic SQLite backup, SHA-256 verification, and OpenSSL AES-256-CBC (PBKDF2) encryption utility.

Usage:
  FORTRESS_BACKUP_PASSPHRASE='...' python backend/scripts/backup_restore.py backup [--env production]
  FORTRESS_BACKUP_PASSPHRASE='...' python backend/scripts/backup_restore.py restore --file <path.enc> --target <dest.sqlite3>
  python backend/scripts/backup_restore.py verify --file <sqlite3_path>

Never passes passphrases on the command line (reads FORTRESS_BACKUP_PASSPHRASE from env).
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import shutil
import sqlite3
import subprocess
import sys
from datetime import datetime, timezone
from pathlib import Path


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as fh:
        for chunk in iter(lambda: fh.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


def check_sqlite_integrity(db_path: Path) -> str:
    conn = sqlite3.connect(f"file:{db_path}?mode=ro", uri=True)
    try:
        row = conn.execute("PRAGMA integrity_check").fetchone()
        return str(row[0]) if row else "unknown"
    finally:
        conn.close()


def atomic_sqlite_backup(source_db: Path, dest_db: Path) -> None:
    if not source_db.exists():
        raise FileNotFoundError(f"Source database does not exist: {source_db}")
    dest_db.parent.mkdir(parents=True, exist_ok=True)
    src = sqlite3.connect(f"file:{source_db}?mode=ro", uri=True)
    dst = sqlite3.connect(str(dest_db))
    try:
        src.backup(dst)
    finally:
        dst.close()
        src.close()


def encrypt_file_openssl(src: Path, dst: Path, passphrase_env: str = "FORTRESS_BACKUP_PASSPHRASE") -> None:
    if not os.getenv(passphrase_env):
        raise ValueError(f"Environment variable {passphrase_env} must be set for encrypted backup.")
    if shutil.which("openssl") is None:
        raise RuntimeError("openssl binary is required for AES-256 encryption.")
    subprocess.run(
        [
            "openssl",
            "enc",
            "-aes-256-cbc",
            "-pbkdf2",
            "-iter",
            "200000",
            "-salt",
            "-in",
            str(src),
            "-out",
            str(dst),
            "-pass",
            f"env:{passphrase_env}",
        ],
        check=True,
    )


def decrypt_file_openssl(src: Path, dst: Path, passphrase_env: str = "FORTRESS_BACKUP_PASSPHRASE") -> None:
    if not os.getenv(passphrase_env):
        raise ValueError(f"Environment variable {passphrase_env} must be set for restore.")
    if shutil.which("openssl") is None:
        raise RuntimeError("openssl binary is required for AES-256 decryption.")
    subprocess.run(
        [
            "openssl",
            "enc",
            "-d",
            "-aes-256-cbc",
            "-pbkdf2",
            "-iter",
            "200000",
            "-in",
            str(src),
            "-out",
            str(dst),
            "-pass",
            f"env:{passphrase_env}",
        ],
        check=True,
    )


def create_encrypted_backup(source_db: Path, backup_dir: Path, passphrase_env: str = "FORTRESS_BACKUP_PASSPHRASE") -> dict:
    ts = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    backup_dir.mkdir(parents=True, exist_ok=True)
    raw_backup = backup_dir / f"fortress_{ts}.sqlite3"
    enc_backup = backup_dir / f"fortress_{ts}.sqlite3.enc"
    manifest_path = backup_dir / f"fortress_{ts}.manifest.json"

    atomic_sqlite_backup(source_db, raw_backup)
    integrity = check_sqlite_integrity(raw_backup)
    if integrity != "ok":
        raw_backup.unlink(missing_ok=True)
        raise RuntimeError(f"SQLite backup integrity check failed: {integrity}")

    plain_sha = sha256_file(raw_backup)
    encrypt_file_openssl(raw_backup, enc_backup, passphrase_env=passphrase_env)
    enc_sha = sha256_file(enc_backup)
    # Remove plaintext temporary snapshot immediately after encryption
    raw_backup.unlink(missing_ok=True)

    manifest = {
        "created_at": ts,
        "cipher": "aes-256-cbc-pbkdf2-200000",
        "encrypted_file": enc_backup.name,
        "encrypted_sha256": enc_sha,
        "plaintext_sha256": plain_sha,
        "integrity_check": integrity,
    }
    manifest_path.write_text(json.dumps(manifest, indent=2), encoding="utf-8")
    return {"manifest_path": str(manifest_path), "encrypted_path": str(enc_backup), **manifest}


def restore_encrypted_backup(
    enc_file: Path,
    target_db: Path,
    manifest_path: Path | None = None,
    passphrase_env: str = "FORTRESS_BACKUP_PASSPHRASE",
) -> dict:
    if not enc_file.exists():
        raise FileNotFoundError(f"Encrypted backup not found: {enc_file}")

    expected_enc_sha = None
    expected_plain_sha = None
    if manifest_path and manifest_path.exists():
        m = json.loads(manifest_path.read_text(encoding="utf-8"))
        expected_enc_sha = m.get("encrypted_sha256")
        expected_plain_sha = m.get("plaintext_sha256")

    actual_enc_sha = sha256_file(enc_file)
    if expected_enc_sha and actual_enc_sha != expected_enc_sha:
        raise ValueError("Encrypted backup SHA-256 mismatch — aborting restore.")

    target_db.parent.mkdir(parents=True, exist_ok=True)
    tmp_db = target_db.with_suffix(".restore_tmp")
    decrypt_file_openssl(enc_file, tmp_db, passphrase_env=passphrase_env)

    actual_plain_sha = sha256_file(tmp_db)
    if expected_plain_sha and actual_plain_sha != expected_plain_sha:
        tmp_db.unlink(missing_ok=True)
        raise ValueError("Decrypted SQLite SHA-256 mismatch — aborting restore.")

    integrity = check_sqlite_integrity(tmp_db)
    if integrity != "ok":
        tmp_db.unlink(missing_ok=True)
        raise RuntimeError(f"Restored SQLite integrity check failed: {integrity}")

    tmp_db.replace(target_db)
    return {"restored_path": str(target_db), "plaintext_sha256": actual_plain_sha, "integrity_check": integrity}


def main() -> int:
    parser = argparse.ArgumentParser(description="FORTRESS FINANCIAL encrypted SQLite backup & restore tool")
    sub = parser.add_subparsers(dest="cmd", required=True)

    p_bak = sub.add_parser("backup", help="Create encrypted atomic SQLite backup")
    p_bak.add_argument("--env", default=os.getenv("FORTRESS_ENV", "production"))
    p_bak.add_argument("--data-dir", default=os.getenv("FORTRESS_DATA_DIR", str(Path.home() / ".fortress_financial_runtime")))

    p_res = sub.add_parser("restore", help="Verify and restore encrypted SQLite backup")
    p_res.add_argument("--file", required=True)
    p_res.add_argument("--manifest", default="")
    p_res.add_argument("--target", required=True)

    p_ver = sub.add_parser("verify", help="Run PRAGMA integrity_check on a SQLite DB")
    p_ver.add_argument("--file", required=True)

    args = parser.parse_args()
    if args.cmd == "backup":
        root = Path(args.data_dir).expanduser().resolve() / args.env
        result = create_encrypted_backup(root / "db" / f"fortress_{args.env}.sqlite3", root / "backups")
        print(json.dumps(result, indent=2))
        return 0
    if args.cmd == "restore":
        mpath = Path(args.manifest) if args.manifest else None
        result = restore_encrypted_backup(Path(args.file), Path(args.target), manifest_path=mpath)
        print(json.dumps(result, indent=2))
        return 0
    if args.cmd == "verify":
        res = check_sqlite_integrity(Path(args.file))
        print(json.dumps({"file": args.file, "integrity_check": res}, indent=2))
        return 0 if res == "ok" else 1
    return 1


if __name__ == "__main__":
    sys.exit(main())
