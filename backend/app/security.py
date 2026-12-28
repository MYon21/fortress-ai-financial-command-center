"""Security primitives: scrypt hashing, hashed session tokens, RBAC, redaction, formula safety."""

from __future__ import annotations

import hashlib
import hmac
import json
import re
import secrets
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any

from fastapi import Depends, Header, HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from .config import SESSION_TTL_HOURS
from .database import get_db
from .models import AuditLog, AuthSession, Member

ROLE_RANK = {
    "viewer": 1,
    "member": 2,
    "admin": 3,
    "owner": 4,
}

SENSITIVE_KEY_PATTERN = re.compile(
    r"(password|secret|token|authorization|ssn|account_number|routing|card_number|cvv|api_key)",
    re.IGNORECASE,
)

FORMULA_PREFIXES = ("=", "+", "-", "@", "\t", "\r")


def hash_password(password: str) -> str:
    """Hash a password using stdlib scrypt with a random 16-byte salt."""
    if len(password) < 8:
        raise ValueError("Password must be at least 8 characters long.")
    salt = secrets.token_bytes(16)
    digest = hashlib.scrypt(password.encode("utf-8"), salt=salt, n=2**14, r=8, p=1, dklen=32)
    return f"scrypt${salt.hex()}${digest.hex()}"


def verify_password(password: str, stored_hash: str) -> bool:
    """Verify a password against a stored scrypt hash in constant time."""
    try:
        algo, salt_hex, expected_hex = stored_hash.split("$", 2)
        if algo != "scrypt":
            return False
        salt = bytes.fromhex(salt_hex)
        expected = bytes.fromhex(expected_hex)
    except ValueError:
        return False
    computed = hashlib.scrypt(password.encode("utf-8"), salt=salt, n=2**14, r=8, p=1, dklen=32)
    return hmac.compare_digest(computed, expected)


def create_session_token(db: Session, member: Member) -> tuple[str, datetime]:
    """Create an opaque CSPRNG session token and store only its SHA-256 digest."""
    raw_token = secrets.token_urlsafe(32)
    token_hash = hashlib.sha256(raw_token.encode("utf-8")).hexdigest()
    expires_at = datetime.now(timezone.utc) + timedelta(hours=SESSION_TTL_HOURS)
    session_row = AuthSession(
        id=f"sess_{secrets.token_hex(12)}",
        member_id=member.id,
        household_id=member.household_id,
        token_hash=token_hash,
        expires_at=expires_at,
        revoked=False,
    )
    db.add(session_row)
    db.commit()
    return raw_token, expires_at


def revoke_session_token(db: Session, raw_token: str) -> None:
    token_hash = hashlib.sha256(raw_token.encode("utf-8")).hexdigest()
    row = db.execute(select(AuthSession).where(AuthSession.token_hash == token_hash)).scalar_one_or_none()
    if row:
        row.revoked = True
        db.commit()


def get_current_member(
    authorization: str | None = Header(default=None),
    db: Session = Depends(get_db),
) -> Member:
    """Resolve and validate the authenticated household member from Bearer token."""
    if not authorization or not authorization.lower().startswith("bearer "):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication required. Provide a valid Bearer session token.",
        )
    raw_token = authorization.split(" ", 1)[1].strip()
    if not raw_token:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Empty session token.")

    token_hash = hashlib.sha256(raw_token.encode("utf-8")).hexdigest()
    session_row = db.execute(
        select(AuthSession).where(AuthSession.token_hash == token_hash, AuthSession.revoked.is_(False))
    ).scalar_one_or_none()

    if not session_row:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid or revoked session token.")

    expires = session_row.expires_at
    if expires.tzinfo is None:
        expires = expires.replace(tzinfo=timezone.utc)
    if expires <= datetime.now(timezone.utc):
        session_row.revoked = True
        db.commit()
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Session expired. Please sign in again.")

    member = db.get(Member, session_row.member_id)
    if not member or not member.is_active or member.household_id != session_row.household_id:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Account inactive or household mismatch.")
    return member


def require_role(min_role: str):
    """Enforce RBAC minimum role on protected endpoints."""
    min_rank = ROLE_RANK.get(min_role, 99)

    def _checker(member: Member = Depends(get_current_member)) -> Member:
        if ROLE_RANK.get(member.role, 0) < min_rank:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"Insufficient permissions. Role '{min_role}' or higher is required.",
            )
        return member

    return _checker


def redact_sensitive(data: Any) -> Any:
    """Recursively mask sensitive fields before writing audit logs or diagnostics."""
    if isinstance(data, dict):
        return {
            k: "[REDACTED]" if SENSITIVE_KEY_PATTERN.search(str(k)) else redact_sensitive(v)
            for k, v in data.items()
        }
    if isinstance(data, list):
        return [redact_sensitive(item) for item in data]
    if isinstance(data, str) and len(data) >= 12 and data.isdigit():
        return "••••" + data[-4:]
    return data


def sanitize_spreadsheet_cell(value: Any) -> Any:
    """Neutralize spreadsheet formula injection (CWE-1236) on CSV/XLSX exports."""
    if value is None or isinstance(value, (int, float, bool)):
        return value
    text = str(value)
    if text and text[0] in FORMULA_PREFIXES:
        return "'" + text
    return text


def safe_resolve_under(base_dir: Path, filename: str) -> Path:
    """Prevent path traversal by verifying resolved path stays inside base_dir."""
    safe_name = Path(filename).name
    if not safe_name or safe_name in {".", ".."}:
        raise ValueError("Unsafe file path rejected.")
    resolved_base = base_dir.resolve()
    resolved_target = (resolved_base / safe_name).resolve()
    # Path.is_relative_to handles both POSIX and Windows separators.
    if resolved_target == resolved_base or not resolved_target.is_relative_to(resolved_base):
        raise ValueError("Unsafe file path rejected.")
    return resolved_target


def record_audit(
    db: Session,
    household_id: str,
    actor_member_id: str | None,
    action: str,
    entity_type: str,
    entity_id: str,
    details: dict[str, Any] | None = None,
) -> AuditLog:
    """Append a redacted audit log entry inside the caller's DB transaction."""
    safe_details = redact_sensitive(details or {})
    entry = AuditLog(
        id=f"aud_{secrets.token_hex(10)}",
        household_id=household_id,
        actor_member_id=actor_member_id,
        action=action,
        entity_type=entity_type,
        entity_id=entity_id,
        details_json=json.dumps(safe_details, default=str),
    )
    db.add(entry)
    return entry
