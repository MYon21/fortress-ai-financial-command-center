"""FORTRESS FINANCIAL — Credit Intelligence, Metro 2 Mode A/B & FCRA Deadline Engine (Python Parity).

Local-first deterministic credit audit module.
- Never invents CDIA Metro 2 codes or bypasses IP restrictions.
- Never fabricates statutory deadlines or marks a case resolved without updated-report verification.
- Neutralizes spreadsheet formula injection in CSV exports.
"""

from __future__ import annotations

import re
from datetime import date, timedelta
from typing import Any

LEGAL_LIBRARY_VERSION = "2026.12-verified-us-gov"

VERIFIED_CITATIONS = {
    "15 U.S.C. § 1681e": "https://uscode.house.gov/view.xhtml?req=granuleid:USC-prelim-title15-section1681e",
    "15 U.S.C. § 1681i": "https://uscode.house.gov/view.xhtml?req=granuleid:USC-prelim-title15-section1681i",
    "15 U.S.C. § 1681s-2": "https://uscode.house.gov/view.xhtml?req=granuleid:USC-prelim-title15-section1681s-2",
    "15 U.S.C. § 1681c": "https://uscode.house.gov/view.xhtml?req=granuleid:USC-prelim-title15-section1681c",
    "15 U.S.C. § 1681c-2": "https://uscode.house.gov/view.xhtml?req=granuleid:USC-prelim-title15-section1681c-2",
    "15 U.S.C. § 1681b": "https://uscode.house.gov/view.xhtml?req=granuleid:USC-prelim-title15-section1681b",
    "12 CFR § 1022.43": "https://www.ecfr.gov/current/title-12/chapter-X/part-1022/subpart-E/section-1022.43",
}


def csv_safe_cell(value: Any) -> str:
    """Prevent spreadsheet formula injection for exported credit reports."""
    text = "" if value is None else str(value)
    if text and text[0] in ("=", "+", "-", "@", "\t", "\r"):
        text = "'" + text
    return '"' + text.replace('"', '""') + '"'


def mask_sensitive_identifiers(text: str) -> str:
    """Redact SSNs, long account numbers, and ISO DOBs."""
    s = re.sub(r"\b\d{3}-\d{2}-(\d{4})\b", r"•••-••-\1", text or "")
    s = re.sub(r"\b\d{9,17}\b", lambda m: "••••" + m.group(0)[-4:], s)
    s = re.sub(r"\b(19|20)\d{2}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])\b", "••••-••-••", s)
    return s


def add_business_days(start: date, days: int) -> date:
    cur = start
    remaining = days
    while remaining > 0:
        cur += timedelta(days=1)
        if cur.weekday() < 5:
            remaining -= 1
    return cur


def calculate_fcra_deadline(
    receipt_date_iso: str | None,
    *,
    extension_applied: bool = False,
    is_free_annual_report: bool = False,
    letter_type: str = "inaccurate_balance",
) -> dict[str, Any]:
    """Start statutory clock ONLY when a verified receipt/trigger date is recorded."""
    if not receipt_date_iso:
        return {
            "started": False,
            "due_date": None,
            "basis": "not_started",
            "note": "Clock has not started — record verified receipt date first.",
        }
    start = date.fromisoformat(receipt_date_iso)
    if letter_type == "identity_theft_block":
        due = add_business_days(start, 4)
        return {
            "started": True,
            "due_date": due.isoformat(),
            "basis": "identity_theft_4_business_day",
            "citation": "15 U.S.C. § 1681c-2",
        }
    if is_free_annual_report:
        return {
            "started": True,
            "due_date": (start + timedelta(days=45)).isoformat(),
            "basis": "free_annual_45_day",
            "citation": "15 U.S.C. § 1681j(d)(3)",
        }
    if extension_applied:
        return {
            "started": True,
            "due_date": (start + timedelta(days=45)).isoformat(),
            "basis": "extended_45_day",
            "citation": "15 U.S.C. § 1681i(a)(1)(B)",
        }
    return {
        "started": True,
        "due_date": (start + timedelta(days=30)).isoformat(),
        "basis": "standard_30_day",
        "citation": "15 U.S.C. § 1681i(a)(1)(A)",
    }


def can_mark_dispute_resolved(correction_verified: bool, verified_report_date: str | None) -> bool:
    """Enforce that responses alone cannot resolve a dispute without updated report verification."""
    return bool(correction_verified and verified_report_date)


def validate_metro2_mode_b(has_authorized_spec: bool) -> dict[str, Any]:
    """Gate Metro 2 technical validation behind lawful specification attestation."""
    if not has_authorized_spec:
        return {
            "allowed": False,
            "mode": "Mode A (Consumer Consistency)",
            "reason": "Mode B requires lawfully obtained current CDIA Metro 2 specifications. Proprietary codes are never invented.",
        }
    return {"allowed": True, "mode": "Mode B (Authorized Spec)"}
