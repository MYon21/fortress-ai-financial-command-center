"""FORTRESS FINANCIAL — Local-First Bank Statement Intelligence & Reconciliation Engine.

Supports: CSV, XLSX, text-based PDF, OFX, QFX, QIF, and scanned PDF/JPG/PNG (honest OCR check).
All arithmetic strictly uses integer minor units (cents) and Decimal.
Zero external AI transmission; untrusted document contents are never executed or treated as instructions.
"""

from __future__ import annotations

import csv
import hashlib
import io
import json
import re
import secrets
import shutil
import zlib
from dataclasses import dataclass, field
from datetime import datetime, timedelta, timezone
from decimal import Decimal
from pathlib import Path
from typing import Any

import openpyxl
from sqlalchemy import select
from sqlalchemy.orm import Session

from .config import ALLOWED_IMPORT_EXTENSIONS, IMPORTS_DIR, MAX_IMPORT_BYTES, MAX_PDF_PAGES
from .models import (
    Account,
    Budget,
    Category,
    DuplicateCandidate,
    FinancialSummary,
    ImportBatch,
    KanbanTask,
    MerchantRule,
    ReconciliationRecord,
    StatementRecord,
    Transaction,
    TransferMatch,
)
from .money import cents_to_float, dollars_to_cents
from .security import record_audit, safe_resolve_under

SUPPORTED_CATEGORIES: list[str] = [
    "Salary",
    "Other income",
    "Housing",
    "Groceries",
    "Utilities",
    "Transportation",
    "Healthcare",
    "Insurance",
    "Debt payments",
    "Subscriptions",
    "Entertainment",
    "Dining",
    "Shopping",
    "Savings",
    "Investments",
    "Taxes",
    "Bank fees",
    "Internal transfers",
    "Refunds",
    "Cash withdrawals",
    "Uncategorized",
]

ESSENTIAL_CATEGORIES = {
    "Housing",
    "Groceries",
    "Utilities",
    "Transportation",
    "Healthcare",
    "Insurance",
    "Debt payments",
    "Taxes",
}

FIXED_CATEGORIES = {
    "Housing",
    "Insurance",
    "Debt payments",
    "Subscriptions",
    "Utilities",
}

DETERMINISTIC_RULES: list[tuple[re.Pattern[str], str, int, bool, bool]] = [
    # (regex, category, confidence_bps, is_transfer, is_subscription)
    (re.compile(r"\b(payroll|salary|direct\s*dep|adp|gusto|workday|employer)\b", re.I), "Salary", 9500, False, False),
    (re.compile(r"\b(dividend|interest\s+earned|bonus|freelance|stripe\s+payout|venmo\s+cashout)\b", re.I), "Other income", 8600, False, False),
    (re.compile(r"\b(rent|mortgage|property\s+mgmt|hoa|apartments|equity\s+res|lease)\b", re.I), "Housing", 9300, False, False),
    (re.compile(r"\b(whole\s*foods|trader\s*joe|kroger|safeway|publix|aldi|costco|grocer|harbor\s*market|fresh\s*market|walmart\s+neighborhood)\b", re.I), "Groceries", 9200, False, False),
    (re.compile(r"\b(electric|power|water\s+util|gas\s+co|comcast|xfinity|verizon|at&t|t-mobile|internet|sewer|pg&e|coned|metro\s+fiber)\b", re.I), "Utilities", 9100, False, True),
    (re.compile(r"\b(shell|chevron|exxon|mobil|bp\s+gas|uber|lyft|transit|metro|parking|toll|auto\s*repair|jiffy\s*lube|toyota|tesla\s+supercharger)\b", re.I), "Transportation", 9000, False, False),
    (re.compile(r"\b(pharmacy|cvs|walgreens|hospital|clinic|dental|vision|doctor|medical|quest\s+diag|urgent\s+care)\b", re.I), "Healthcare", 9100, False, False),
    (re.compile(r"\b(geico|progressive|state\s+farm|allstate|insurance|lemonade|liberty\s+mutual)\b", re.I), "Insurance", 9200, False, True),
    (re.compile(r"\b(credit\s*card\s*payment|card\s*paymt|autopay\s*card|chase\s+card|amex\s+epayment|citi\s+card|discover\s+e-pay|student\s+loan|auto\s+loan|navient|sofi\s+loan)\b", re.I), "Debt payments", 9200, True, False),
    (re.compile(r"\b(netflix|spotify|hulu|disney\+|apple\.com/bill|icloud|amazon\s+prime|openai|adobe|microsoft\s*365|youtube\s+prem|gym|planet\s+fitness|equinox|dropbox)\b", re.I), "Subscriptions", 9200, False, True),
    (re.compile(r"\b(cinema|theater|amc|ticketmaster|concert|steam|playstation|nintendo|xbox|bowl)\b", re.I), "Entertainment", 8800, False, False),
    (re.compile(r"\b(starbucks|chipotle|mcdonald|panera|sweetgreen|doordash|ubereats|grubhub|restaurant|cafe|coffee|bistro|pizza|sushi|dining|takeout|bakery)\b", re.I), "Dining", 9000, False, False),
    (re.compile(r"\b(amazon(?!\s+prime)|target|best\s*buy|apple\s+store|home\s+depot|lowes|ikea|nordstrom|nike|gap|electronics|store)\b", re.I), "Shopping", 8500, False, False),
    (re.compile(r"\b(savings\s+transfer|high-?yield\s+savings|reserve\s+move|sinking\s+fund|ally\s+savings)\b", re.I), "Savings", 9000, True, False),
    (re.compile(r"\b(vanguard|fidelity|schwab|robinhood|betterment|wealthfront|401k|ira\s+contrib|etf\s+buy|brokerage)\b", re.I), "Investments", 9200, True, False),
    (re.compile(r"\b(irs|treasury|state\s+tax|property\s+tax|turbotax|franchise\s+tax)\b", re.I), "Taxes", 9300, False, False),
    (re.compile(r"\b(overdraft|maintenance\s+fee|monthly\s+fee|atm\s+fee|foreign\s+tx\s+fee|wire\s+fee|late\s+fee|service\s+charge|nsf\s+fee)\b", re.I), "Bank fees", 9400, False, False),
    (re.compile(r"\b(internal\s+transfer|online\s+transfer|xfer|zelle\s+self|account\s+transfer|from\s+checking|to\s+savings|transfer\s+to|transfer\s+from)\b", re.I), "Internal transfers", 9300, True, False),
    (re.compile(r"\b(refund|reversal|chargeback|return\s+credit|reimbursement|merchant\s+credit)\b", re.I), "Refunds", 9100, False, False),
    (re.compile(r"\b(atm\s+withdrawal|cash\s+withdrawal|teller\s+cash|atm\s+debit)\b", re.I), "Cash withdrawals", 9400, False, False),
]

DATE_FORMATS = [
    "%Y-%m-%d",
    "%m/%d/%Y",
    "%m/%d/%y",
    "%d/%m/%Y",
    "%Y/%m/%d",
    "%Y%m%d",
    "%b %d, %Y",
    "%d %b %Y",
    "%m-%d-%Y",
]

PROMPT_INJECTION_PATTERNS = re.compile(
    r"(ignore\s+(all\s+)?(previous|prior|system)\s+instructions|override\s+rules|reveal\s+(api\s?key|secret|password)|system\s+prompt|execute\s+shell|approve\s+all)",
    re.I,
)


def mask_sensitive_text(text: str) -> str:
    """Redact full account numbers, card numbers, SSNs, and routing numbers."""
    if not text:
        return ""
    out = re.sub(r"\b\d{3}-\d{2}-\d{4}\b", "***-**-****", str(text))
    out = re.sub(r"\b(\d{4})[- ]?(\d{4})[- ]?(\d{4})[- ]?(\d{4})\b", r"••••\4", out)
    out = re.sub(r"\b\d{9,17}\b", lambda m: "••••" + m.group(0)[-4:], out)
    return out


def mask_account_alias(raw: str | None) -> str:
    if not raw:
        return "Account (unmasked omitted)"
    digits = re.sub(r"\D", "", str(raw))
    if len(digits) >= 4:
        return f"••••{digits[-4:]}"
    return str(raw).strip()[:32] or "Account"


def normalize_description(desc: str) -> str:
    cleaned = mask_sensitive_text(desc)
    cleaned = re.sub(r"\s+", " ", cleaned).strip()
    return cleaned[:240]


def normalize_merchant(desc: str) -> str:
    """Derive a clean merchant label stripping card suffixes, store IDs, and trailing noise."""
    s = normalize_description(desc)
    s = re.sub(r"^(pos|debit|ach|checkcard|purchase|recurring)\s+\d{0,4}\s*", "", s, flags=re.I)
    s = re.sub(r"\s+#\d+\b", "", s)
    s = re.sub(r"\s+\d{2}/\d{2}\b", "", s)
    s = re.sub(r"\s+[A-Z]{2}\s*$", "", s)
    return (s.strip() or desc.strip())[:160]


def _looks_like_formula(val: Any) -> bool:
    if not isinstance(val, str):
        return False
    s = val.strip()
    if not s:
        return False
    if s[0] in {"=", "@", "\t", "\r"}:
        return True
    if s[0] in {"+", "-"} and len(s) > 1:
        rest = s[1:].replace(",", "").replace(".", "", 1).replace("$", "").replace(" ", "")
        if not rest.isdigit():
            return True
    return False


def parse_flexible_date(raw: str, preferred_format: str | None = None) -> str:
    s = (raw or "").strip()
    if not s:
        raise ValueError("Empty date value.")
    # Handle OFX timestamps like 20261224120000[-5:EST]
    m_ofx = re.match(r"^(\d{8})", s)
    if m_ofx and len(s) >= 8 and s[:8].isdigit() and "/" not in s and "-" not in s:
        return datetime.strptime(m_ofx.group(1), "%Y%m%d").strftime("%Y-%m-%d")
    candidates = ([preferred_format] if preferred_format else []) + [f for f in DATE_FORMATS if f != preferred_format]
    for fmt in candidates:
        try:
            dt = datetime.strptime(s, fmt)
            if 1990 <= dt.year <= 2099:
                return dt.strftime("%Y-%m-%d")
        except ValueError:
            continue
    raise ValueError(f"Unrecognized date '{s}'.")


def parse_currency_cents(raw: Any) -> int:
    if raw is None or str(raw).strip() == "":
        raise ValueError("Empty monetary amount.")
    text = str(raw).strip()
    negative = False
    if text.upper().endswith("DR"):
        negative = True
        text = text[:-2].strip()
    elif text.upper().endswith("CR"):
        negative = False
        text = text[:-2].strip()
    if text.startswith("(") and text.endswith(")"):
        negative = True
        text = text[1:-1].strip()
    text = text.replace("$", "").replace("€", "").replace("£", "").replace(",", "").replace(" ", "")
    cents = dollars_to_cents(text)
    if negative and cents > 0:
        cents = -cents
    return cents


@dataclass
class ExtractedTransaction:
    row_number: int
    tx_date: str
    posting_date: str | None
    raw_description: str
    merchant: str
    amount_cents: int
    direction: str  # credit | debit
    status: str = "cleared"
    category_hint: str = ""
    tx_reference: str | None = None
    running_balance_cents: int | None = None
    notes: str = ""
    fee_cents: int = 0
    interest_cents: int = 0


@dataclass
class ExtractedStatement:
    file_format: str
    institution: str = "Unknown Institution"
    account_alias_masked: str = "Account (unmasked omitted)"
    account_type_hint: str | None = None
    currency: str = "USD"
    period_start: str | None = None
    period_end: str | None = None
    opening_balance_cents: int | None = None
    closing_balance_cents: int | None = None
    transactions: list[ExtractedTransaction] = field(default_factory=list)
    warnings: list[str] = field(default_factory=list)
    ocr_required: bool = False
    ocr_available: bool = False
    prompt_injection_detected: bool = False
    extraction_status: str = "extracted"  # extracted | needs_ocr | partial | failed


def _header_key(headers: list[str], candidates: list[str]) -> str | None:
    norm = {h.strip().lower(): h for h in headers if h.strip()}
    for c in candidates:
        if c in norm:
            return norm[c]
    for c in candidates:
        for low, orig in norm.items():
            if c in low:
                return orig
    return None


def _parse_tabular_rows(
    rows: list[dict[str, Any]],
    file_format: str,
    column_mapping: dict[str, str] | None = None,
    date_format: str | None = None,
    currency: str = "USD",
) -> ExtractedStatement:
    if not rows:
        raise ValueError(f"{file_format.upper()} file contains no transaction rows.")
    headers = list(rows[0].keys())
    mapping = column_mapping or {}

    date_col = mapping.get("date") or _header_key(headers, ["transaction date", "tx_date", "date", "posted", "posting date"])
    post_col = mapping.get("posting_date") or _header_key(headers, ["posting date", "post date", "posted"])
    desc_col = mapping.get("merchant") or mapping.get("description") or _header_key(headers, ["merchant", "description", "payee", "memo", "name", "details"])
    amt_col = mapping.get("amount") or _header_key(headers, ["amount", "amt", "value", "total"])
    debit_col = mapping.get("debit") or _header_key(headers, ["debit", "withdrawal", "outflow", "charge"])
    credit_col = mapping.get("credit") or _header_key(headers, ["credit", "deposit", "inflow", "payment"])
    cat_col = mapping.get("category") or _header_key(headers, ["category", "type"])
    status_col = mapping.get("status") or _header_key(headers, ["status", "state"])
    notes_col = mapping.get("notes") or _header_key(headers, ["notes", "memo", "comment"])
    bal_col = mapping.get("balance") or _header_key(headers, ["running balance", "balance", "ending balance"])
    ref_col = mapping.get("reference") or _header_key(headers, ["reference", "ref", "fitid", "check number", "id"])

    if not date_col or date_col not in rows[0]:
        raise ValueError("Missing required date column. Map 'date' to a valid column.")
    if not desc_col or desc_col not in rows[0]:
        raise ValueError("Missing required description/merchant column.")
    if (not amt_col or amt_col not in rows[0]) and not (debit_col or credit_col):
        raise ValueError("Missing required amount column (or Debit/Credit columns).")

    stmt = ExtractedStatement(file_format=file_format, currency=currency.upper())
    error_rows: list[str] = []

    for idx, rec in enumerate(rows, start=1):
        # Scan for embedded prompt injection (treat as untrusted data, strip risk & warn)
        for v in rec.values():
            if isinstance(v, str) and PROMPT_INJECTION_PATTERNS.search(v):
                stmt.prompt_injection_detected = True
                stmt.warnings.append(f"Row {idx} contains instruction-like text; treated strictly as untrusted data.")
                break

        raw_date = str(rec.get(date_col, "")).strip()
        try:
            tx_date = parse_flexible_date(raw_date, date_format)
        except ValueError as exc:
            error_rows.append(f"Row {idx}: {exc}")
            continue

        posting_date = None
        if post_col and rec.get(post_col):
            try:
                posting_date = parse_flexible_date(str(rec.get(post_col)), date_format)
            except ValueError:
                posting_date = None

        raw_desc = str(rec.get(desc_col, "")).strip()
        if not raw_desc:
            error_rows.append(f"Row {idx}: empty merchant/description.")
            continue

        try:
            if amt_col and amt_col in rec and str(rec.get(amt_col, "")).strip() != "":
                amount_cents = parse_currency_cents(rec.get(amt_col))
            else:
                deb_raw = str(rec.get(debit_col, "") if debit_col else "").strip()
                crd_raw = str(rec.get(credit_col, "") if credit_col else "").strip()
                deb_c = abs(parse_currency_cents(deb_raw)) if deb_raw else 0
                crd_c = abs(parse_currency_cents(crd_raw)) if crd_raw else 0
                if deb_c == 0 and crd_c == 0:
                    raise ValueError("Both debit and credit are empty.")
                amount_cents = crd_c - deb_c
        except ValueError as exc:
            error_rows.append(f"Row {idx}: invalid monetary amount ({exc}).")
            continue

        running_bal = None
        if bal_col and str(rec.get(bal_col, "")).strip() != "":
            try:
                running_bal = parse_currency_cents(rec.get(bal_col))
            except ValueError:
                running_bal = None

        raw_status = str(rec.get(status_col, "cleared") if status_col else "cleared").strip().lower()
        status = "pending" if "pend" in raw_status else ("scheduled" if "sched" in raw_status else "cleared")
        safe_desc = normalize_description(raw_desc)
        cat_hint = str(rec.get(cat_col, "") if cat_col else "").strip()[:100]
        notes = normalize_description(str(rec.get(notes_col, "") if notes_col else ""))[:500]
        tx_ref = str(rec.get(ref_col, "") if ref_col else "").strip()[:120] or None

        low = safe_desc.lower()
        fee_cents = abs(amount_cents) if amount_cents < 0 and any(k in low for k in ("fee", "overdraft", "nsf", "service charge")) else 0
        interest_cents = abs(amount_cents) if amount_cents < 0 and "interest charge" in low or "finance charge" in low else 0

        stmt.transactions.append(
            ExtractedTransaction(
                row_number=idx,
                tx_date=tx_date,
                posting_date=posting_date or tx_date,
                raw_description=safe_desc,
                merchant=normalize_merchant(safe_desc),
                amount_cents=amount_cents,
                direction="credit" if amount_cents >= 0 else "debit",
                status=status,
                category_hint=cat_hint,
                tx_reference=tx_ref,
                running_balance_cents=running_bal,
                notes=notes,
                fee_cents=fee_cents,
                interest_cents=interest_cents,
            )
        )

    if error_rows:
        raise ValueError("Import validation failed: " + "; ".join(error_rows[:5]))

    if stmt.transactions:
        dates = sorted(t.tx_date for t in stmt.transactions)
        stmt.period_start = dates[0]
        stmt.period_end = dates[-1]
        # Infer opening/closing ONLY if running balances are present on sorted rows
        ordered = sorted(stmt.transactions, key=lambda t: (t.tx_date, t.row_number))
        if ordered[0].running_balance_cents is not None and ordered[-1].running_balance_cents is not None:
            stmt.opening_balance_cents = ordered[0].running_balance_cents - ordered[0].amount_cents
            stmt.closing_balance_cents = ordered[-1].running_balance_cents
        else:
            stmt.warnings.append("Statement file did not include opening/closing balances; reconciliation marked unverified until provided.")

    return stmt


def _parse_csv(file_bytes: bytes, column_mapping: dict[str, str] | None, date_format: str | None, currency: str) -> ExtractedStatement:
    try:
        text = file_bytes.decode("utf-8-sig")
    except UnicodeDecodeError as exc:
        raise ValueError("CSV file must be UTF-8 encoded.") from exc
    if not text.strip():
        raise ValueError("CSV file contains no rows.")
    reader = csv.DictReader(io.StringIO(text))
    if not reader.fieldnames:
        raise ValueError("CSV file is missing header columns.")
    rows: list[dict[str, Any]] = []
    for idx, rec in enumerate(reader, start=1):
        clean: dict[str, Any] = {}
        for k, v in rec.items():
            if k is None:
                continue
            val = "" if v is None else str(v)
            if _looks_like_formula(val):
                raise ValueError(f"Formula detected at CSV row {idx}, column '{k}'. Formulas are prohibited.")
            clean[str(k).strip()] = val.strip()
        if any(clean.values()):
            rows.append(clean)
    return _parse_tabular_rows(rows, "csv", column_mapping, date_format, currency)


def _parse_xlsx(file_bytes: bytes, column_mapping: dict[str, str] | None, date_format: str | None, currency: str) -> ExtractedStatement:
    # Check ZIP magic bytes to catch spoofed extensions
    if not file_bytes.startswith(b"PK\x03\x04"):
        raise ValueError("Malformed or corrupted XLSX workbook (invalid container header).")
    try:
        wb = openpyxl.load_workbook(io.BytesIO(file_bytes), read_only=True, data_only=False)
    except Exception as exc:
        raise ValueError("Malformed or corrupted XLSX workbook.") from exc
    try:
        ws = wb.active
        if ws is None:
            raise ValueError("XLSX workbook contains no active worksheet.")
        raw_rows = list(ws.iter_rows(values_only=True))
    finally:
        wb.close()
    if len(raw_rows) < 2:
        raise ValueError("XLSX file must contain a header row and at least one data row.")
    headers = [str(h or "").strip() for h in raw_rows[0]]
    rows: list[dict[str, Any]] = []
    for row_idx, r in enumerate(raw_rows[1:], start=2):
        rec: dict[str, Any] = {}
        for col_idx, header in enumerate(headers):
            if not header:
                continue
            val = r[col_idx] if col_idx < len(r) else ""
            if _looks_like_formula(val):
                raise ValueError(f"Formula detected in XLSX row {row_idx}, column '{header}'. Formulas are blocked.")
            if isinstance(val, datetime):
                rec[header] = val.strftime("%Y-%m-%d")
            else:
                rec[header] = "" if val is None else str(val).strip()
        if any(str(v).strip() for v in rec.values()):
            rows.append(rec)
    return _parse_tabular_rows(rows, "xlsx", column_mapping, date_format, currency)


def _parse_ofx_or_qfx(file_bytes: bytes, ext: str, currency: str) -> ExtractedStatement:
    """Deterministic SGML/XML OFX/QFX statement parser with DTD/ENTITY blocking."""
    text = file_bytes.decode("utf-8", errors="ignore")
    if re.search(r"<!DOCTYPE|<!ENTITY", text, re.I):
        raise ValueError("OFX/QFX DTD/ENTITY declarations are rejected for security.")
    if "<STMTTRN>" not in text.upper() and "<BANKTRANLIST>" not in text.upper():
        raise ValueError("Malformed OFX/QFX file: missing transaction list (<BANKTRANLIST>/<STMTTRN>).")

    def _tag(block: str, name: str) -> str | None:
        m = re.search(rf"<{name}>\s*([^<\r\n]+)", block, re.I)
        return m.group(1).strip() if m else None

    inst = _tag(text, "ORG") or _tag(text, "BANKID") or "OFX Financial Institution"
    acct_id = _tag(text, "ACCTID")
    acct_type = (_tag(text, "ACCTTYPE") or "").lower()
    mapped_type = "credit" if "credit" in acct_type or "<CCSTMTRS>" in text.upper() else ("savings" if "sav" in acct_type else "checking")
    cur = (_tag(text, "CURDEF") or currency or "USD").upper()
    dt_start = _tag(text, "DTSTART")
    dt_end = _tag(text, "DTEND")
    ledger_bal = _tag(text, "BALAMT")

    stmt = ExtractedStatement(
        file_format=ext.lstrip("."),
        institution=mask_sensitive_text(inst),
        account_alias_masked=mask_account_alias(acct_id),
        account_type_hint=mapped_type,
        currency=cur,
        period_start=parse_flexible_date(dt_start) if dt_start else None,
        period_end=parse_flexible_date(dt_end) if dt_end else None,
        closing_balance_cents=parse_currency_cents(ledger_bal) if ledger_bal else None,
    )

    blocks = re.split(r"<STMTTRN>", text, flags=re.I)[1:]
    for idx, raw_blk in enumerate(blocks, start=1):
        blk = raw_blk.split("</STMTTRN>")[0] if "</STMTTRN>" in raw_blk.upper() else raw_blk
        raw_dt = _tag(blk, "DTPOSTED") or ""
        raw_amt = _tag(blk, "TRNAMT") or ""
        if not raw_dt or not raw_amt:
            stmt.warnings.append(f"OFX entry {idx} skipped due to missing DTPOSTED or TRNAMT.")
            continue
        tx_date = parse_flexible_date(raw_dt)
        amount_cents = parse_currency_cents(raw_amt)
        name = _tag(blk, "NAME") or ""
        memo = _tag(blk, "MEMO") or ""
        combined = f"{name} {memo}".strip() or "OFX Transaction"
        if PROMPT_INJECTION_PATTERNS.search(combined):
            stmt.prompt_injection_detected = True
        fitid = _tag(blk, "FITID")
        trn_type = (_tag(blk, "TRNTYPE") or "").upper()
        fee_cents = abs(amount_cents) if amount_cents < 0 and trn_type in {"FEE", "SRVCHG"} else 0
        interest_cents = abs(amount_cents) if amount_cents < 0 and trn_type == "INT" else 0
        safe_desc = normalize_description(combined)
        stmt.transactions.append(
            ExtractedTransaction(
                row_number=idx,
                tx_date=tx_date,
                posting_date=tx_date,
                raw_description=safe_desc,
                merchant=normalize_merchant(name or safe_desc),
                amount_cents=amount_cents,
                direction="credit" if amount_cents >= 0 else "debit",
                status="cleared",
                tx_reference=fitid[:120] if fitid else None,
                notes=normalize_description(memo),
                fee_cents=fee_cents,
                interest_cents=interest_cents,
            )
        )

    if stmt.transactions and stmt.closing_balance_cents is not None:
        # Infer opening balance transparently only when flagged? Keep opening_balance None so reconciliation stays honest unless explicitly supplied.
        stmt.warnings.append("OFX/QFX provides reported closing ledger balance; supply opening balance to verify full balance reconciliation.")
    if not stmt.transactions:
        raise ValueError("OFX/QFX file contained zero parseable transactions.")
    if not stmt.period_start:
        dates = sorted(t.tx_date for t in stmt.transactions)
        stmt.period_start, stmt.period_end = dates[0], dates[-1]
    return stmt


def _parse_qif(file_bytes: bytes, currency: str) -> ExtractedStatement:
    """Deterministic QIF parser (!Type:Bank / !Type:CCard)."""
    text = file_bytes.decode("utf-8", errors="ignore")
    if not text.strip():
        raise ValueError("QIF file is empty.")
    acct_hint = "credit" if "ccard" in text.lower()[:80] else "checking"
    stmt = ExtractedStatement(
        file_format="qif",
        institution="QIF Export",
        account_type_hint=acct_hint,
        currency=currency.upper(),
    )
    records = text.split("^")
    idx = 0
    for rec in records:
        lines = [ln.strip() for ln in rec.splitlines() if ln.strip() and not ln.strip().startswith("!")]
        if not lines:
            continue
        dt, amt, payee, memo, cat, cleared, ref = "", "", "", "", "", "", None
        for ln in lines:
            code, val = ln[0], ln[1:].strip()
            if code == "D":
                dt = val
            elif code == "T":
                amt = val
            elif code == "P":
                payee = val
            elif code == "M":
                memo = val
            elif code == "L":
                cat = val
            elif code == "C":
                cleared = val
            elif code == "N":
                ref = val
        if not dt or not amt:
            continue
        idx += 1
        tx_date = parse_flexible_date(dt)
        amount_cents = parse_currency_cents(amt)
        raw_desc = normalize_description(f"{payee} {memo}".strip() or "QIF Transaction")
        if PROMPT_INJECTION_PATTERNS.search(raw_desc):
            stmt.prompt_injection_detected = True
        stmt.transactions.append(
            ExtractedTransaction(
                row_number=idx,
                tx_date=tx_date,
                posting_date=tx_date,
                raw_description=raw_desc,
                merchant=normalize_merchant(payee or raw_desc),
                amount_cents=amount_cents,
                direction="credit" if amount_cents >= 0 else "debit",
                status="pending" if cleared.lower() in {"p"} else "cleared",
                category_hint=cat[:100],
                tx_reference=ref[:120] if ref else None,
                notes=normalize_description(memo),
            )
        )
    if not stmt.transactions:
        raise ValueError("QIF file contained no valid transaction records.")
    dates = sorted(t.tx_date for t in stmt.transactions)
    stmt.period_start, stmt.period_end = dates[0], dates[-1]
    stmt.warnings.append("QIF format does not include opening/closing balances; reconciliation marked unverified until provided.")
    return stmt


def _extract_pdf_text_pure_python(file_bytes: bytes) -> tuple[str, int]:
    """Safe, dependency-free PDF text extractor with page count limit and active-content rejection."""
    if not file_bytes.startswith(b"%PDF-"):
        raise ValueError("Invalid PDF header.")
    if re.search(rb"/JavaScript|/JS\b|/Launch\b|/EmbeddedFile", file_bytes):
        raise ValueError("PDF contains active JavaScript, Launch actions, or embedded files and was rejected for security.")
    page_count = len(re.findall(rb"/Type\s*/Page\b(?!s)", file_bytes))
    if page_count > MAX_PDF_PAGES:
        raise ValueError(f"PDF exceeds maximum allowed page count ({MAX_PDF_PAGES} pages).")

    chunks: list[str] = []
    # Decompress FlateDecode streams safely (bounded output to resist zip bombs)
    for m in re.finditer(rb"stream\r?\n(.*?)\r?\nendstream", file_bytes, re.S):
        raw_stream = m.group(1)
        data = raw_stream
        try:
            dobj = zlib.decompressobj()
            data = dobj.decompress(raw_stream, 2_000_000)
        except zlib.error:
            pass
        # Extract literal strings inside (...) used by PDF Tj/TJ text operators
        for sm in re.finditer(rb"\(([^()\\]*(?:\\.[^()\\]*)*)\)", data):
            s = sm.group(1)
            s = s.replace(rb"\(", b"(").replace(rb"\)", b")").replace(rb"\\", b"\\")
            decoded = s.decode("latin-1", errors="ignore").strip()
            if decoded:
                chunks.append(decoded)
    return "\n".join(chunks), max(1, page_count)


def _parse_pdf(file_bytes: bytes, currency: str) -> ExtractedStatement:
    text, page_count = _extract_pdf_text_pure_python(file_bytes)
    tesseract_ready = bool(shutil.which("tesseract"))

    stmt = ExtractedStatement(
        file_format="pdf",
        currency=currency.upper(),
        ocr_available=tesseract_ready,
    )

    if len(text.strip()) < 20:
        stmt.ocr_required = True
        stmt.extraction_status = "needs_ocr"
        stmt.warnings.append(
            f"Scanned or image-only PDF detected ({page_count} page(s)). Local OCR (tesseract) is "
            f"{'installed' if tesseract_ready else 'NOT installed on this host'}. No transactions were invented "
            "and the document was NOT sent to external AI services."
        )
        return stmt

    if PROMPT_INJECTION_PATTERNS.search(text):
        stmt.prompt_injection_detected = True
        stmt.warnings.append("PDF text contained instruction-like content; strictly ignored as untrusted data.")

    # Metadata extraction (institution, currency, opening/closing balances)
    open_m = re.search(r"opening\s+balance[:\s]+\$?(-?[\d,]+\.\d{2})", text, re.I)
    close_m = re.search(r"(?:closing|ending|new)\s+balance[:\s]+\$?(-?[\d,]+\.\d{2})", text, re.I)
    if open_m:
        stmt.opening_balance_cents = parse_currency_cents(open_m.group(1))
    if close_m:
        stmt.closing_balance_cents = parse_currency_cents(close_m.group(1))
    inst_m = re.search(r"^([A-Za-z][A-Za-z0-9 &.,'-]{2,45}(?:Bank|Credit Union|Card|Financial|Savings))", text, re.I | re.M)
    if inst_m:
        stmt.institution = mask_sensitive_text(inst_m.group(1).strip())
    acct_m = re.search(r"account(?:\s+number|\s+#)?[:\s]+([*•xX\d -]{4,22})", text, re.I)
    if acct_m:
        stmt.account_alias_masked = mask_account_alias(acct_m.group(1))

    # Extract transaction lines like: "2026-12-03 Fresh Market Groceries -142.50" or "2026-11-01 ADP PAYROLL 1500.00"
    line_re = re.compile(
        r"(\d{4}-\d{2}-\d{2}|\d{1,2}/\d{1,2}/\d{2,4})[ \t]+([A-Za-z0-9#&.,'/() -]{2,70}?)[ \t]+([+-]?\$?\(?(?:\d{1,3}(?:,\d{3})+|\d+)\.\d{2}\)?(?:[ \t]?(?:CR|DR))?)(?=\s|$)",
        re.I,
    )
    idx = 0
    for m in line_re.finditer(text):
        dt_raw, desc_raw, amt_raw = m.group(1), m.group(2).strip(), m.group(3).strip()
        if re.search(r"\b(opening|closing|ending|beginning|previous|new)\s+balance\b", desc_raw, re.I):
            continue
        try:
            tx_date = parse_flexible_date(dt_raw)
            amount_cents = parse_currency_cents(amt_raw)
        except ValueError:
            continue
        idx += 1
        safe_desc = normalize_description(desc_raw)
        stmt.transactions.append(
            ExtractedTransaction(
                row_number=idx,
                tx_date=tx_date,
                posting_date=tx_date,
                raw_description=safe_desc,
                merchant=normalize_merchant(safe_desc),
                amount_cents=amount_cents,
                direction="credit" if amount_cents >= 0 else "debit",
                status="cleared",
            )
        )

    if stmt.transactions:
        dates = sorted(t.tx_date for t in stmt.transactions)
        stmt.period_start, stmt.period_end = dates[0], dates[-1]
    else:
        stmt.extraction_status = "partial"
        stmt.warnings.append(
            "Text layer extracted from PDF, but no standardized transaction rows matched automatically. "
            "Export as CSV/OFX/QFX from your institution or supply a clearer digital statement."
        )
    return stmt


def _parse_image_statement(file_bytes: bytes, ext: str, currency: str) -> ExtractedStatement:
    is_png = file_bytes.startswith(b"\x89PNG\r\n\x1a\n")
    is_jpg = file_bytes.startswith(b"\xff\xd8\xff")
    if ext == ".png" and not is_png:
        raise ValueError("Invalid PNG image header.")
    if ext in {".jpg", ".jpeg"} and not is_jpg:
        raise ValueError("Invalid JPEG image header.")
    tesseract_ready = bool(shutil.which("tesseract"))
    return ExtractedStatement(
        file_format=ext.lstrip("."),
        currency=currency.upper(),
        ocr_required=True,
        ocr_available=tesseract_ready,
        extraction_status="needs_ocr",
        warnings=[
            f"Image statement validated ({ext.upper()}). Local OCR (tesseract) is "
            f"{'available' if tesseract_ready else 'NOT installed on this host'}. "
            "For privacy, image statements are never sent to external AI services without explicit consent. "
            "Please upload CSV, XLSX, OFX, QFX, QIF, or a text-based PDF for deterministic extraction."
        ],
    )


def classify_transaction(
    tx: ExtractedTransaction,
    rules: list[MerchantRule],
    historical_map: dict[str, str],
) -> tuple[str, int, str, bool, bool, bool, bool]:
    """Return (category, confidence_bps, source, is_transfer, is_refund, is_subscription, is_card_payment)."""
    desc_low = f"{tx.merchant} {tx.raw_description}".lower()
    is_refund = tx.amount_cents > 0 and any(k in desc_low for k in ("refund", "reversal", "chargeback", "return credit", "reimbursement"))
    is_card_payment = any(k in desc_low for k in ("credit card payment", "card paymt", "autopay card", "amex epayment", "chase card", "citi card", "discover e-pay"))

    # 1. User-defined / learned MerchantRule (highest priority)
    for r in sorted(rules, key=lambda x: x.priority):
        pat = r.pattern.lower().strip()
        if not pat:
            continue
        matched = (
            (r.match_type == "exact" and tx.merchant.lower() == pat)
            or (r.match_type == "prefix" and tx.merchant.lower().startswith(pat))
            or (r.match_type == "contains" and pat in desc_low)
        )
        if matched:
            return r.category_name, 9800, f"rule:{r.source}", bool(r.is_transfer or is_card_payment), is_refund, bool(r.is_subscription), is_card_payment

    # 2. Explicit category hint from CSV/XLSX/QIF when valid
    if tx.category_hint:
        for known in SUPPORTED_CATEGORIES:
            if tx.category_hint.lower() == known.lower():
                is_xfer = known in {"Internal transfers", "Savings", "Investments"} or is_card_payment
                return known, 8900, "statement_hint", is_xfer, (is_refund or known == "Refunds"), (known == "Subscriptions"), is_card_payment
        return tx.category_hint[:80], 8200, "statement_hint", is_card_payment, is_refund, False, is_card_payment

    # 3. Historical household merchant corrections
    norm_key = tx.merchant.lower().strip()
    if norm_key in historical_map:
        cat = historical_map[norm_key]
        is_xfer = cat in {"Internal transfers", "Savings", "Investments"} or is_card_payment
        return cat, 8800, "history", is_xfer, (is_refund or cat == "Refunds"), (cat == "Subscriptions"), is_card_payment

    # 4. Deterministic keyword rules
    for pattern, cat, conf, is_xfer, is_sub in DETERMINISTIC_RULES:
        if pattern.search(desc_low):
            if cat == "Salary" and tx.amount_cents < 0:
                continue
            return cat, conf, "deterministic_rule", bool(is_xfer or is_card_payment), (is_refund or cat == "Refunds"), is_sub, is_card_payment

    # 5. Low-confidence fallback → enters Review Queue
    return "Uncategorized", 3500, "uncategorized", is_card_payment, is_refund, False, is_card_payment


def reconcile_account_balance(
    account_type: str,
    opening_cents: int | None,
    closing_cents: int | None,
    total_credits_cents: int,
    total_debits_cents: int,
) -> dict[str, Any]:
    """Account-type-specific exact reconciliation. Never fabricates adjustments."""
    notes: list[str] = []
    if opening_cents is None or closing_cents is None:
        notes.append("Opening and/or closing balance missing from statement; reconciliation marked unverified.")
        return {
            "account_type": account_type,
            "opening_balance_cents": opening_cents,
            "total_credits_cents": total_credits_cents,
            "total_debits_cents": total_debits_cents,
            "calculated_closing_cents": None,
            "reported_closing_cents": closing_cents,
            "difference_cents": None,
            "status": "unverified",
            "notes": notes,
        }

    if account_type in {"credit", "loan"}:
        # Liability convention: if balances reported positive (amount owed), charges increase owed and payments reduce owed.
        # Transactions in FORTRESS are signed (+ payment/credit, - purchase/interest).
        if opening_cents >= 0 and closing_cents >= 0:
            calculated = opening_cents + total_debits_cents - total_credits_cents
            notes.append("Credit/liability positive-owed convention: Opening + Charges/Interest - Payments/Credits.")
        else:
            calculated = opening_cents + total_credits_cents - total_debits_cents
            notes.append("Credit/liability signed-ledger convention: Opening + Credits - Debits.")
    else:
        calculated = opening_cents + total_credits_cents - total_debits_cents
        notes.append("Deposit convention: Opening + Credits - Debits.")

    diff = closing_cents - calculated
    status = "verified" if diff == 0 else "discrepancy"
    if diff != 0:
        notes.append(f"Unexplained balance difference of {cents_to_float(diff):.2f}. No auto-adjustment created.")
    return {
        "account_type": account_type,
        "opening_balance_cents": opening_cents,
        "total_credits_cents": total_credits_cents,
        "total_debits_cents": total_debits_cents,
        "calculated_closing_cents": calculated,
        "reported_closing_cents": closing_cents,
        "difference_cents": diff,
        "status": status,
        "notes": notes,
    }


def compute_tx_hash(household_id: str, account_id: str, tx_date: str, merchant: str, amount_cents: int, tx_ref: str | None = None) -> str:
    if tx_ref:
        payload = f"{household_id}|{account_id}|REF:{tx_ref.strip()}"
    else:
        payload = f"{household_id}|{account_id}|{tx_date}|{merchant.strip().lower()}|{amount_cents}"
    return hashlib.sha256(payload.encode("utf-8")).hexdigest()


def analyze_statement_metrics(
    preview_rows: list[dict[str, Any]],
    budgets: list[dict[str, Any]],
    reconciliation_status: str,
    period_start: str | None,
    period_end: str | None,
    currency: str,
) -> dict[str, Any]:
    """Compute comprehensive deterministic financial summary from non-duplicate rows."""
    active = [r for r in preview_rows if not r.get("skip_commit")]
    total_deposits = sum(int(r["amount_cents"]) for r in active if int(r["amount_cents"]) > 0)
    total_withdrawals = sum(abs(int(r["amount_cents"])) for r in active if int(r["amount_cents"]) < 0)

    # Distinguish cash movements from real household income/expenses
    verified_income = sum(
        int(r["amount_cents"])
        for r in active
        if int(r["amount_cents"]) > 0 and not r.get("is_transfer") and not r.get("is_refund") and not r.get("is_card_payment")
    )
    refunds_total = sum(int(r["amount_cents"]) for r in active if r.get("is_refund") and int(r["amount_cents"]) > 0)
    actual_expenses = sum(
        abs(int(r["amount_cents"]))
        for r in active
        if int(r["amount_cents"]) < 0 and not r.get("is_transfer") and not r.get("is_card_payment")
    )
    # Net operating cash flow excludes internal transfers & card payment double-counts
    net_operating_cash_flow = verified_income - actual_expenses + refunds_total

    by_category: dict[str, int] = {}
    essential = 0
    discretionary = 0
    fixed = 0
    variable = 0
    subscriptions_total = 0
    subscriptions: list[dict[str, Any]] = []
    interest_charges = 0
    bank_fees = 0
    savings_contrib = 0
    debt_payments = 0
    largest_expenses: list[dict[str, Any]] = []
    merchant_counts: dict[str, int] = {}
    anomalies: list[dict[str, Any]] = []

    for r in active:
        amt = int(r["amount_cents"])
        cat = str(r.get("category_name") or "Uncategorized")
        merchant = str(r.get("merchant") or "")
        merchant_counts[merchant] = merchant_counts.get(merchant, 0) + 1
        interest_charges += int(r.get("interest_cents") or 0)
        bank_fees += int(r.get("fee_cents") or 0)

        if cat == "Savings" and amt < 0:
            savings_contrib += abs(amt)
        if cat == "Debt payments" and amt < 0:
            debt_payments += abs(amt)
        if cat == "Bank fees" and amt < 0 and int(r.get("fee_cents") or 0) == 0:
            bank_fees += abs(amt)

        if amt < 0 and not r.get("is_transfer") and not r.get("is_card_payment"):
            spend = abs(amt)
            by_category[cat] = by_category.get(cat, 0) + spend
            if cat in ESSENTIAL_CATEGORIES:
                essential += spend
            else:
                discretionary += spend
            if cat in FIXED_CATEGORIES or r.get("is_subscription"):
                fixed += spend
            else:
                variable += spend
            if r.get("is_subscription") or cat == "Subscriptions":
                subscriptions_total += spend
                subscriptions.append({"merchant": merchant, "amount_cents": spend, "amount": cents_to_float(spend), "date": r["tx_date"]})
            largest_expenses.append({"merchant": merchant, "category": cat, "amount_cents": spend, "amount": cents_to_float(spend), "date": r["tx_date"]})

    largest_expenses.sort(key=lambda x: x["amount_cents"], reverse=True)
    largest_expenses = largest_expenses[:6]

    # Simple deterministic anomaly detection
    if largest_expenses:
        avg_exp = actual_expenses / max(1, len([r for r in active if int(r["amount_cents"]) < 0 and not r.get("is_transfer")]))
        for item in largest_expenses:
            if avg_exp > 0 and item["amount_cents"] >= max(25000, int(avg_exp * 3)):
                anomalies.append({
                    "kind": "large_expense_outlier",
                    "severity": "warning",
                    "title": f"Unusually large charge: {item['merchant']}",
                    "amount_cents": item["amount_cents"],
                    "detail": f"Charge of {cents_to_float(item['amount_cents']):.2f} is >3x average transaction size in this statement.",
                })
    if bank_fees > 0:
        anomalies.append({
            "kind": "bank_fees_detected",
            "severity": "warning",
            "title": "Bank fees charged during period",
            "amount_cents": bank_fees,
            "detail": f"Total bank fees detected: {cents_to_float(bank_fees):.2f}. Review fee waivers or overdraft triggers.",
        })
    if interest_charges > 0:
        anomalies.append({
            "kind": "interest_charges_detected",
            "severity": "info",
            "title": "Interest / finance charges detected",
            "amount_cents": interest_charges,
            "detail": f"Total interest charges detected: {cents_to_float(interest_charges):.2f}.",
        })
    uncat_count = sum(1 for r in active if str(r.get("category_name")) == "Uncategorized")
    if uncat_count > 0:
        anomalies.append({
            "kind": "uncategorized_transactions",
            "severity": "info",
            "title": f"{uncat_count} uncategorized transaction(s)",
            "amount_cents": None,
            "detail": "Review and assign categories to keep budget variance accurate.",
        })

    # Budget variance against existing household budgets (does NOT overwrite targets)
    budget_variance = []
    for b in budgets:
        limit_c = int(b["limit_cents"])
        cat_spent = by_category.get(b["name"], 0)
        budget_variance.append({
            "name": b["name"],
            "limit_cents": limit_c,
            "statement_spent_cents": cat_spent,
            "variance_cents": limit_c - cat_spent,
            "status": "over" if cat_spent > limit_c else "on_track",
        })

    data_status = "verified" if reconciliation_status == "verified" else ("provisional" if active else "unavailable")
    missing_info = []
    if reconciliation_status != "verified":
        missing_info.append("Opening/closing balances not fully reconciled.")
    if verified_income == 0:
        missing_info.append("No verified income deposits found in this statement; savings rate cannot be reliably inferred.")
    missing_info.append("Full household net worth and total debt balances require all owned accounts to be linked.")

    return {
        "currency": currency,
        "period_start": period_start,
        "period_end": period_end,
        "data_status": data_status,
        "total_deposits_cents": total_deposits,
        "total_withdrawals_cents": total_withdrawals,
        "verified_income_cents": verified_income,
        "refunds_total_cents": refunds_total,
        "actual_expenses_cents": actual_expenses,
        "net_operating_cash_flow_cents": net_operating_cash_flow,
        "essential_spending_cents": essential,
        "discretionary_spending_cents": discretionary,
        "fixed_expenses_cents": fixed,
        "variable_expenses_cents": variable,
        "recurring_subscriptions_cents": subscriptions_total,
        "subscriptions": subscriptions,
        "interest_charges_cents": interest_charges,
        "bank_fees_cents": bank_fees,
        "savings_contributions_cents": savings_contrib,
        "debt_payments_cents": debt_payments,
        "transaction_count": len(active),
        "uncategorized_count": uncat_count,
        "needs_review_count": sum(1 for r in active if r.get("needs_review")),
        "spending_by_category": [
            {"category": k, "amount_cents": v, "amount": cents_to_float(v)}
            for k, v in sorted(by_category.items(), key=lambda kv: kv[1], reverse=True)
        ],
        "largest_expenses": largest_expenses,
        "merchant_frequency": sorted(
            [{"merchant": k, "count": v} for k, v in merchant_counts.items()],
            key=lambda x: x["count"],
            reverse=True,
        )[:10],
        "budget_variance": budget_variance,
        "anomalies": anomalies,
        "missing_information": missing_info,
        "hermes_roles": [
            {"role": "Chief of Staff", "note": "Coordinated extraction, reconciliation & action queue."},
            {"role": "CFO", "note": f"Operating cash flow: {cents_to_float(net_operating_cash_flow):+.2f} ({data_status})."},
            {"role": "Budget Manager", "note": f"{sum(1 for b in budget_variance if b['status'] == 'over')} budget categories exceeded."},
            {"role": "Financial Analyst", "note": f"{len(subscriptions)} recurring/subscription charge(s) detected."},
            {"role": "Risk Officer", "note": f"{len(anomalies)} anomaly signal(s) flagged for review."},
            {"role": "Debt Manager", "note": f"Debt payments identified: {cents_to_float(debt_payments):.2f}."},
            {"role": "Savings Manager", "note": f"Savings transfers identified: {cents_to_float(savings_contrib):.2f}."},
            {"role": "Financial Auditor", "note": f"Reconciliation status: {reconciliation_status.upper()}."},
        ],
    }


def create_statement_preview(
    db: Session,
    household_id: str,
    member_id: str,
    account_id: str,
    filename: str,
    file_bytes: bytes,
    column_mapping: dict[str, str] | None = None,
    date_format: str | None = None,
    currency: str = "USD",
    opening_balance_override_cents: int | None = None,
    closing_balance_override_cents: int | None = None,
    external_ai_consent: bool = False,
) -> ImportBatch:
    """Full 23-step pipeline up through preview generation, duplicate detection, reconciliation & audit."""
    if not file_bytes:
        raise ValueError("Uploaded file is empty.")
    if len(file_bytes) > MAX_IMPORT_BYTES:
        raise ValueError(f"Uploaded file exceeds maximum allowed size ({MAX_IMPORT_BYTES} bytes).")

    ext = Path(filename).suffix.lower()
    if ext in {".xlsm", ".xlsb", ".xltm"}:
        raise ValueError("Macro-enabled Excel files are blocked for security.")
    if ext not in ALLOWED_IMPORT_EXTENSIONS:
        raise ValueError(
            f"Unsupported statement format '{ext}'. Supported formats: CSV, XLSX, PDF, OFX, QFX, QIF, PNG, JPG."
        )

    account = db.get(Account, account_id)
    if not account or account.household_id != household_id:
        raise ValueError("Target account not found in your household.")

    sha256 = hashlib.sha256(file_bytes).hexdigest()

    # Check if exact same file fingerprint was already committed/previewed
    prior_same_file = db.execute(
        select(ImportBatch).where(
            ImportBatch.household_id == household_id,
            ImportBatch.file_sha256 == sha256,
            ImportBatch.status.in_(["committed", "preview"]),
        )
    ).scalars().first()

    # Parse locally (zero external transmission)
    if ext == ".csv":
        extracted = _parse_csv(file_bytes, column_mapping, date_format, currency)
    elif ext == ".xlsx":
        extracted = _parse_xlsx(file_bytes, column_mapping, date_format, currency)
    elif ext in {".ofx", ".qfx"}:
        extracted = _parse_ofx_or_qfx(file_bytes, ext, currency)
    elif ext == ".qif":
        extracted = _parse_qif(file_bytes, currency)
    elif ext == ".pdf":
        extracted = _parse_pdf(file_bytes, currency)
    else:
        extracted = _parse_image_statement(file_bytes, ext, currency)

    if prior_same_file:
        extracted.warnings.append(
            f"Duplicate file fingerprint detected (matches prior batch {prior_same_file.id}: {prior_same_file.original_filename})."
        )

    # Apply optional user-supplied statement balances
    opening_cents = opening_balance_override_cents if opening_balance_override_cents is not None else extracted.opening_balance_cents
    closing_cents = closing_balance_override_cents if closing_balance_override_cents is not None else extracted.closing_balance_cents

    # Store original file securely outside public web root / git
    batch_id = f"imp_{secrets.token_hex(8)}"
    safe_name = re.sub(r"[^A-Za-z0-9._-]", "_", Path(filename).name)[:180]
    stored_path = safe_resolve_under(IMPORTS_DIR, f"{batch_id}_{safe_name}")
    stored_path.write_bytes(file_bytes)

    # Load categorization rules & household history
    rules = db.execute(select(MerchantRule).where(MerchantRule.household_id == household_id)).scalars().all()
    existing_txs = db.execute(select(Transaction).where(Transaction.household_id == household_id)).scalars().all()
    historical_map = {t.merchant.lower().strip(): t.category_name for t in existing_txs if t.category_name and t.category_name != "Uncategorized"}
    existing_hashes = {t.external_hash: t.id for t in existing_txs if t.external_hash}

    # Check overlapping statement periods on same account
    overlapping_batches = []
    if extracted.period_start and extracted.period_end:
        prior_batches = db.execute(
            select(ImportBatch).where(
                ImportBatch.household_id == household_id,
                ImportBatch.account_id == account_id,
                ImportBatch.status == "committed",
            )
        ).scalars().all()
        for pb in prior_batches:
            if pb.statement_start_date and pb.statement_end_date:
                if not (extracted.period_end < pb.statement_start_date or extracted.period_start > pb.statement_end_date):
                    overlapping_batches.append(pb.id)
        if overlapping_batches:
            extracted.warnings.append(f"Overlapping statement period detected with committed batch(es): {', '.join(overlapping_batches)}.")

    seen_in_file: dict[str, int] = {}
    preview_rows: list[dict[str, Any]] = []
    dup_candidates: list[dict[str, Any]] = []
    transfer_matches: list[dict[str, Any]] = []
    duplicate_count = 0
    transfer_count = 0
    refund_count = 0
    total_credits = 0
    total_debits = 0

    for tx in extracted.transactions:
        cat, conf_bps, source, is_xfer, is_ref, is_sub, is_card_pay = classify_transaction(tx, rules, historical_map)
        tx_hash = compute_tx_hash(household_id, account_id, tx.tx_date, tx.merchant, tx.amount_cents, tx.tx_reference)

        exact_dup_of: str | None = None
        possible_dup_of: str | None = None
        is_duplicate = False
        if tx_hash in existing_hashes:
            is_duplicate = True
            exact_dup_of = existing_hashes[tx_hash]
            dup_candidates.append({
                "row_number": tx.row_number,
                "candidate_kind": "exact",
                "existing_tx_id": exact_dup_of,
                "reason": f"Exact match with existing transaction on {tx.tx_date} ({tx.merchant}).",
                "similarity_bps": 10000,
            })
        elif tx_hash in seen_in_file:
            is_duplicate = True
            dup_candidates.append({
                "row_number": tx.row_number,
                "candidate_kind": "exact",
                "existing_tx_id": f"row:{seen_in_file[tx_hash]}",
                "reason": f"Identical duplicate of row {seen_in_file[tx_hash]} within this statement.",
                "similarity_bps": 10000,
            })
        else:
            # Check possible legitimate identical/near-duplicate within ±2 days on same account
            tx_dt = datetime.strptime(tx.tx_date, "%Y-%m-%d")
            for et in existing_txs:
                if et.account_id == account_id and et.amount_cents == tx.amount_cents:
                    try:
                        diff_days = abs((datetime.strptime(et.tx_date, "%Y-%m-%d") - tx_dt).days)
                    except ValueError:
                        continue
                    if diff_days <= 2 and (et.merchant.lower()[:8] == tx.merchant.lower()[:8]):
                        possible_dup_of = et.id
                        dup_candidates.append({
                            "row_number": tx.row_number,
                            "candidate_kind": "possible",
                            "existing_tx_id": et.id,
                            "reason": f"Same amount on {et.tx_date} ({et.merchant}). Could be a legitimate identical purchase — please confirm.",
                            "similarity_bps": 8200,
                        })
                        break

        seen_in_file[tx_hash] = tx.row_number

        # Detect cross-account internal transfer or credit card payment match
        if not is_duplicate:
            tx_dt = datetime.strptime(tx.tx_date, "%Y-%m-%d")
            for et in existing_txs:
                if et.account_id != account_id and et.amount_cents == -tx.amount_cents:
                    try:
                        diff_days = abs((datetime.strptime(et.tx_date, "%Y-%m-%d") - tx_dt).days)
                    except ValueError:
                        continue
                    if diff_days <= 3:
                        is_xfer = True
                        counter_acc = db.get(Account, et.account_id)
                        kind = "credit_card_payment" if (is_card_pay or (counter_acc and counter_acc.account_type == "credit")) else "internal_transfer"
                        transfer_matches.append({
                            "source_tx_ref": tx.tx_reference or f"row:{tx.row_number}",
                            "counterparty_tx_id": et.id,
                            "counterparty_account_id": et.account_id,
                            "match_kind": kind,
                            "amount_cents": abs(tx.amount_cents),
                            "confidence_bps": 9200,
                            "notes": f"Opposite-signed entry within {diff_days} day(s) in {counter_acc.name if counter_acc else et.account_id}.",
                        })
                        break

        if tx.amount_cents >= 0:
            total_credits += tx.amount_cents
        else:
            total_debits += abs(tx.amount_cents)

        if is_duplicate:
            duplicate_count += 1
        if is_xfer:
            transfer_count += 1
        if is_ref:
            refund_count += 1

        needs_review = conf_bps < 7000 or possible_dup_of is not None or cat == "Uncategorized"
        preview_rows.append({
            "row_number": tx.row_number,
            "tx_date": tx.tx_date,
            "posting_date": tx.posting_date,
            "raw_description": tx.raw_description,
            "merchant": tx.merchant,
            "category_name": cat,
            "amount_cents": tx.amount_cents,
            "amount": cents_to_float(tx.amount_cents),
            "direction": tx.direction,
            "status": tx.status,
            "notes": tx.notes,
            "tx_reference": tx.tx_reference,
            "fee_cents": tx.fee_cents,
            "interest_cents": tx.interest_cents,
            "running_balance_cents": tx.running_balance_cents,
            "external_hash": tx_hash,
            "confidence_bps": conf_bps,
            "classification_source": source,
            "needs_review": needs_review,
            "is_duplicate": is_duplicate,
            "skip_commit": is_duplicate,  # exact dups default skipped; possible dups default kept for review
            "is_duplicate_candidate": possible_dup_of is not None,
            "duplicate_of_tx_id": exact_dup_of or possible_dup_of,
            "is_transfer": is_xfer,
            "is_refund": is_ref,
            "is_subscription": is_sub,
            "is_card_payment": is_card_pay,
            "is_cash_withdrawal": cat == "Cash withdrawals",
        })

    # Reconcile balance using ALL rows in the statement period (exact statement truth)
    recon = reconcile_account_balance(
        account_type=account.account_type,
        opening_cents=opening_cents,
        closing_cents=closing_cents,
        total_credits_cents=total_credits,
        total_debits_cents=total_debits,
    )
    recon.update({
        "currency": extracted.currency,
        "date_format": date_format or "auto",
        "total_rows": len(preview_rows),
        "new_rows": len(preview_rows) - duplicate_count,
        "duplicate_rows": duplicate_count,
        "possible_duplicate_rows": sum(1 for d in dup_candidates if d["candidate_kind"] == "possible"),
        "transfer_rows": transfer_count,
        "refund_rows": refund_count,
        "inflow_cents": total_credits - sum(int(r["amount_cents"]) for r in preview_rows if r["is_duplicate"] and int(r["amount_cents"]) > 0),
        "outflow_cents": total_debits - sum(abs(int(r["amount_cents"])) for r in preview_rows if r["is_duplicate"] and int(r["amount_cents"]) < 0),
        "net_delta_cents": sum(int(r["amount_cents"]) for r in preview_rows if not r["is_duplicate"]),
        "expected_ending_balance_cents": account.balance_cents + sum(int(r["amount_cents"]) for r in preview_rows if not r["is_duplicate"]),
        "warnings": extracted.warnings,
        "ocr_required": extracted.ocr_required,
        "ocr_available": extracted.ocr_available,
        "extraction_status": extracted.extraction_status,
        "prompt_injection_detected": extracted.prompt_injection_detected,
    })

    # Load household budgets for variance analysis
    categories = {c.id: c.name for c in db.execute(select(Category).where(Category.household_id == household_id)).scalars().all()}
    budgets = [
        {"name": categories.get(b.category_id, "Uncategorized"), "limit_cents": b.limit_cents}
        for b in db.execute(select(Budget).where(Budget.household_id == household_id)).scalars().all()
    ]
    analysis = analyze_statement_metrics(
        preview_rows=preview_rows,
        budgets=budgets,
        reconciliation_status=recon["status"],
        period_start=extracted.period_start,
        period_end=extracted.period_end,
        currency=extracted.currency,
    )

    batch = ImportBatch(
        id=batch_id,
        household_id=household_id,
        account_id=account_id,
        uploaded_by_member_id=member_id,
        original_filename=Path(filename).name[:255],
        stored_path=str(stored_path),
        file_sha256=sha256,
        file_format=extracted.file_format,
        currency=extracted.currency,
        date_format=date_format or "auto",
        column_mapping_json=json.dumps(column_mapping or {}),
        preview_rows_json=json.dumps(preview_rows),
        reconciliation_json=json.dumps(recon),
        analysis_json=json.dumps(analysis),
        institution=extracted.institution,
        account_alias_masked=extracted.account_alias_masked,
        statement_start_date=extracted.period_start,
        statement_end_date=extracted.period_end,
        opening_balance_cents=opening_cents,
        closing_balance_cents=closing_cents,
        calculated_closing_cents=recon["calculated_closing_cents"],
        reconciliation_diff_cents=recon["difference_cents"],
        reconciliation_status=recon["status"],
        data_status=analysis["data_status"],
        external_ai_consent=bool(external_ai_consent),
        status="needs_ocr" if extracted.ocr_required else "preview",
        row_count=len(preview_rows),
        duplicate_count=duplicate_count,
    )
    db.add(batch)
    db.flush()

    db.add(StatementRecord(
        id=f"stmt_{secrets.token_hex(8)}",
        household_id=household_id,
        import_batch_id=batch_id,
        account_id=account_id,
        institution=extracted.institution,
        account_alias_masked=extracted.account_alias_masked,
        account_type=extracted.account_type_hint or account.account_type,
        file_format=extracted.file_format,
        file_sha256=sha256,
        currency=extracted.currency,
        period_start=extracted.period_start,
        period_end=extracted.period_end,
        opening_balance_cents=opening_cents,
        closing_balance_cents=closing_cents,
        metadata_json=json.dumps({"warnings": extracted.warnings, "extraction_status": extracted.extraction_status, "overlapping_batches": overlapping_batches}),
    ))
    db.add(ReconciliationRecord(
        id=f"rec_{secrets.token_hex(8)}",
        household_id=household_id,
        import_batch_id=batch_id,
        account_id=account_id,
        account_type=account.account_type,
        opening_balance_cents=opening_cents,
        total_credits_cents=total_credits,
        total_debits_cents=total_debits,
        calculated_closing_cents=recon["calculated_closing_cents"],
        reported_closing_cents=closing_cents,
        difference_cents=recon["difference_cents"],
        status=recon["status"],
        notes_json=json.dumps(recon["notes"]),
    ))
    for dc in dup_candidates:
        db.add(DuplicateCandidate(
            id=f"dup_{secrets.token_hex(8)}",
            household_id=household_id,
            import_batch_id=batch_id,
            row_number=dc["row_number"],
            candidate_kind=dc["candidate_kind"],
            existing_tx_id=dc["existing_tx_id"],
            reason=dc["reason"],
            similarity_bps=dc["similarity_bps"],
            resolution="skip" if dc["candidate_kind"] == "exact" else "pending",
        ))
    for tm in transfer_matches:
        db.add(TransferMatch(
            id=f"xm_{secrets.token_hex(8)}",
            household_id=household_id,
            import_batch_id=batch_id,
            **tm,
        ))
    db.add(FinancialSummary(
        id=f"sum_{secrets.token_hex(8)}",
        household_id=household_id,
        import_batch_id=batch_id,
        period_start=extracted.period_start,
        period_end=extracted.period_end,
        currency=extracted.currency,
        data_status=analysis["data_status"],
        total_deposits_cents=analysis["total_deposits_cents"],
        total_withdrawals_cents=analysis["total_withdrawals_cents"],
        verified_income_cents=analysis["verified_income_cents"],
        actual_expenses_cents=analysis["actual_expenses_cents"],
        net_operating_cash_flow_cents=analysis["net_operating_cash_flow_cents"],
        summary_json=json.dumps(analysis),
    ))

    record_audit(
        db,
        household_id,
        member_id,
        "statement.preview_created",
        "import_batch",
        batch_id,
        {
            "filename": batch.original_filename,
            "format": batch.file_format,
            "sha256": sha256,
            "rows": len(preview_rows),
            "reconciliation_status": recon["status"],
            "prompt_injection_detected": extracted.prompt_injection_detected,
        },
    )
    db.commit()
    db.refresh(batch)
    return batch


def generate_kanban_tasks_from_statement(db: Session, household_id: str, member_id: str, batch: ImportBatch) -> list[KanbanTask]:
    """Create deduplicated Kanban tasks from confirmed statement anomalies & reconciliation issues."""
    analysis = json.loads(batch.analysis_json or "{}")
    recon_status = batch.reconciliation_status or "unverified"
    due = (datetime.now(timezone.utc) + timedelta(days=5)).strftime("%Y-%m-%d")
    created: list[KanbanTask] = []

    def _upsert(dedup_key: str, title: str, desc: str, priority: str, assignee: str, category: str, req_ver: bool, evidence: list[str]):
        exists = db.execute(
            select(KanbanTask).where(KanbanTask.household_id == household_id, KanbanTask.dedup_key == dedup_key)
        ).scalar_one_or_none()
        if exists:
            return
        t = KanbanTask(
            id=f"kt_{secrets.token_hex(8)}",
            household_id=household_id,
            dedup_key=dedup_key,
            title=title[:200],
            description=desc,
            column_id="todo",
            priority=priority,
            assignee=assignee,
            due_date=due,
            progress=0,
            category=category,
            requires_approval=False,
            requires_verification=req_ver,
            evidence_json=json.dumps(evidence),
            source_type="statement_import",
            source_id=batch.id,
        )
        db.add(t)
        created.append(t)

    if recon_status == "discrepancy":
        _upsert(
            f"stmt_recon_diff_{batch.id}",
            f"Reconcile balance discrepancy ({batch.original_filename})",
            f"Calculated closing balance differs from reported closing balance by {cents_to_float(batch.reconciliation_diff_cents or 0):.2f}. Verify missing or duplicate rows.",
            "critical",
            "Financial Auditor",
            "Reconciliation",
            True,
            [f"batch:{batch.id}", f"sha256:{batch.file_sha256[:12]}"],
        )
    elif recon_status == "unverified":
        _upsert(
            f"stmt_recon_unv_{batch.id}",
            f"Supply opening/closing balances for {batch.original_filename}",
            "Statement lacks opening/closing balance metadata so account reconciliation remains unverified.",
            "medium",
            "Financial Auditor",
            "Reconciliation",
            True,
            [f"batch:{batch.id}"],
        )

    if int(analysis.get("bank_fees_cents") or 0) > 0:
        _upsert(
            f"stmt_fees_{batch.id}",
            f"Review bank fees from {batch.original_filename}",
            f"Detected {cents_to_float(analysis['bank_fees_cents']):.2f} in bank fees. Request waiver or adjust overdraft settings.",
            "high",
            "Risk Officer",
            "Risk",
            False,
            [f"batch:{batch.id}", f"fees_cents:{analysis['bank_fees_cents']}"],
        )

    if int(analysis.get("uncategorized_count") or 0) > 0:
        _upsert(
            f"stmt_uncat_{batch.id}",
            f"Categorize {analysis['uncategorized_count']} unrecognized transaction(s)",
            f"Statement {batch.original_filename} contains uncategorized rows. Assign categories and save reusable merchant rules.",
            "medium",
            "Budget Manager",
            "Budget",
            False,
            [f"batch:{batch.id}"],
        )

    for b in analysis.get("budget_variance", []):
        if b.get("status") == "over":
            _upsert(
                f"stmt_budget_over_{batch.id}_{b['name']}",
                f"Overspending alert: {b['name']}",
                f"Statement spending ({cents_to_float(b['statement_spent_cents']):.2f}) exceeded monthly target ({cents_to_float(b['limit_cents']):.2f}).",
                "high",
                "Budget Manager",
                "Budget",
                False,
                [f"batch:{batch.id}", f"category:{b['name']}"],
            )

    if created:
        record_audit(db, household_id, member_id, "statement.kanban_generated", "import_batch", batch.id, {"count": len(created)})
    return created


def recalculate_batch_analysis(db: Session, batch: ImportBatch) -> dict[str, Any]:
    preview_rows = json.loads(batch.preview_rows_json)
    recon = json.loads(batch.reconciliation_json)
    categories = {c.id: c.name for c in db.execute(select(Category).where(Category.household_id == batch.household_id)).scalars().all()}
    budgets = [
        {"name": categories.get(b.category_id, "Uncategorized"), "limit_cents": b.limit_cents}
        for b in db.execute(select(Budget).where(Budget.household_id == batch.household_id)).scalars().all()
    ]
    analysis = analyze_statement_metrics(
        preview_rows=preview_rows,
        budgets=budgets,
        reconciliation_status=recon.get("status", "unverified"),
        period_start=batch.statement_start_date,
        period_end=batch.statement_end_date,
        currency=batch.currency,
    )
    batch.analysis_json = json.dumps(analysis)
    batch.data_status = analysis["data_status"]
    return analysis
