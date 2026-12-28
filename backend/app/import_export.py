"""Safe CSV and XLSX import/export pipeline with untrusted-data hardening."""

from __future__ import annotations

import csv
import hashlib
import io
import json
import secrets
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import openpyxl
import pandas as pd
from sqlalchemy import select
from sqlalchemy.orm import Session

from .config import ALLOWED_IMPORT_EXTENSIONS, IMPORTS_DIR, MAX_IMPORT_BYTES
from .models import Account, ImportBatch, Transaction
from .money import cents_to_float, dollars_to_cents
from .security import record_audit, safe_resolve_under, sanitize_spreadsheet_cell

DATA_DICTIONARY = {
    "version": "2.0.0",
    "currency_storage": "Integer minor units (cents) — e.g. $1,234.56 stored as 123456",
    "import_columns": [
        {"name": "date", "required": True, "type": "YYYY-MM-DD (or confirmed date_format)", "example": "2026-12-24"},
        {"name": "merchant", "required": True, "type": "string", "example": "Fresh Market Groceries"},
        {"name": "category", "required": False, "type": "string", "example": "Groceries"},
        {"name": "amount", "required": True, "type": "signed decimal (+ income, - expense)", "example": "-248.60"},
        {"name": "status", "required": False, "type": "cleared | pending | scheduled", "example": "cleared"},
        {"name": "notes", "required": False, "type": "string", "example": "Weekly pantry restock"},
    ],
    "security_rules": [
        "Macro-enabled workbooks (.xlsm, .xlsb, .xltm) are rejected.",
        "Formula cells starting with '=' in imports are never evaluated and are rejected during validation.",
        "Exports neutralize cells starting with =, +, -, @, tab, or CR to prevent spreadsheet formula injection.",
        "Original uploaded files are stored outside version-controlled directories with SHA-256 verification.",
    ],
}


def compute_tx_hash(household_id: str, account_id: str, tx_date: str, merchant: str, amount_cents: int) -> str:
    payload = f"{household_id}|{account_id}|{tx_date}|{merchant.strip().lower()}|{amount_cents}"
    return hashlib.sha256(payload.encode("utf-8")).hexdigest()


def _looks_like_formula(val: Any) -> bool:
    if not isinstance(val, str):
        return False
    s = val.strip()
    if not s:
        return False
    if s[0] in {"=", "@", "\t", "\r"}:
        return True
    if s[0] in {"+", "-"} and len(s) > 1:
        rest = s[1:].replace(",", "").replace(".", "", 1)
        if not rest.isdigit():
            return True
    return False


def _validate_and_read_rows(file_bytes: bytes, filename: str) -> tuple[str, list[dict[str, Any]], list[str]]:
    if not file_bytes:
        raise ValueError("Uploaded file is empty.")
    if len(file_bytes) > MAX_IMPORT_BYTES:
        raise ValueError(f"Uploaded file exceeds maximum allowed size ({MAX_IMPORT_BYTES} bytes).")

    ext = Path(filename).suffix.lower()
    if ext in {".xlsm", ".xlsb", ".xltm"}:
        raise ValueError("Macro-enabled Excel files are blocked for security.")
    if ext not in ALLOWED_IMPORT_EXTENSIONS:
        raise ValueError("Only .csv and .xlsx files are supported.")

    warnings: list[str] = []
    rows: list[dict[str, Any]] = []

    if ext == ".csv":
        try:
            text = file_bytes.decode("utf-8-sig")
        except UnicodeDecodeError as exc:
            raise ValueError("CSV file must be UTF-8 encoded.") from exc
        if not text.strip():
            raise ValueError("CSV file contains no rows.")
        df = pd.read_csv(io.StringIO(text), dtype=str, keep_default_na=False)
        for idx, rec in enumerate(df.to_dict(orient="records"), start=1):
            for k, v in rec.items():
                if _looks_like_formula(v):
                    raise ValueError(f"Formula detected at CSV row {idx}, column '{k}'. Formulas are prohibited.")
            rows.append({str(k).strip(): str(v).strip() for k, v in rec.items()})
        return "csv", rows, warnings

    # XLSX inspection with data_only=False so formulas are detected and never executed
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

    return "xlsx", rows, warnings


def _detect_transfer_or_refund(merchant: str, category: str, amount_cents: int, notes: str) -> tuple[bool, bool]:
    combined = f"{merchant} {category} {notes}".lower()
    is_transfer = any(k in combined for k in ("transfer", "xfer", "internal move", "credit card payment"))
    is_refund = amount_cents > 0 and any(k in combined for k in ("refund", "reversal", "chargeback", "return"))
    return is_transfer, is_refund


def create_import_preview(
    db: Session,
    household_id: str,
    member_id: str,
    account_id: str,
    filename: str,
    file_bytes: bytes,
    column_mapping: dict[str, str],
    date_format: str = "%Y-%m-%d",
    currency: str = "USD",
) -> ImportBatch:
    """Validate, preserve original file outside git, detect duplicates/transfers/refunds, and build preview."""
    account = db.get(Account, account_id)
    if not account or account.household_id != household_id:
        raise ValueError("Target account not found in your household.")

    file_format, raw_rows, warnings = _validate_and_read_rows(file_bytes, filename)
    sha256 = hashlib.sha256(file_bytes).hexdigest()

    batch_id = f"imp_{secrets.token_hex(8)}"
    stored_filename = f"{batch_id}_{Path(filename).name}"
    stored_path = safe_resolve_under(IMPORTS_DIR, stored_filename)
    stored_path.write_bytes(file_bytes)

    date_col = column_mapping.get("date", "date")
    merchant_col = column_mapping.get("merchant", "merchant")
    amount_col = column_mapping.get("amount", "amount")
    category_col = column_mapping.get("category", "category")
    notes_col = column_mapping.get("notes", "notes")
    status_col = column_mapping.get("status", "status")

    existing_hashes = set(
        db.execute(
            select(Transaction.external_hash).where(
                Transaction.household_id == household_id,
                Transaction.external_hash.is_not(None),
            )
        ).scalars().all()
    )

    seen_in_file: set[str] = set()
    preview_rows: list[dict[str, Any]] = []
    duplicate_count = 0
    transfer_count = 0
    refund_count = 0
    inflow_cents = 0
    outflow_cents = 0
    error_rows: list[str] = []

    for idx, rec in enumerate(raw_rows, start=1):
        if date_col not in rec or merchant_col not in rec or amount_col not in rec:
            raise ValueError(f"Missing mapped required column(s): need '{date_col}', '{merchant_col}', '{amount_col}'.")

        raw_date = str(rec.get(date_col, "")).strip()
        try:
            parsed_date = datetime.strptime(raw_date, date_format).strftime("%Y-%m-%d")
        except ValueError:
            error_rows.append(f"Row {idx}: invalid date '{raw_date}' for format '{date_format}'.")
            continue

        merchant = str(rec.get(merchant_col, "")).strip()[:200]
        if not merchant:
            error_rows.append(f"Row {idx}: empty merchant.")
            continue

        try:
            amount_cents = dollars_to_cents(rec.get(amount_col, ""))
        except ValueError:
            error_rows.append(f"Row {idx}: invalid monetary amount '{rec.get(amount_col, '')}'.")
            continue

        category = str(rec.get(category_col, "") or "Uncategorized").strip()[:100]
        notes = str(rec.get(notes_col, "")).strip()[:500]
        raw_status = str(rec.get(status_col, "cleared")).strip().lower()
        tx_status = raw_status if raw_status in {"cleared", "pending", "scheduled"} else "cleared"

        tx_hash = compute_tx_hash(household_id, account_id, parsed_date, merchant, amount_cents)
        is_duplicate = tx_hash in existing_hashes or tx_hash in seen_in_file
        seen_in_file.add(tx_hash)

        is_transfer, is_refund = _detect_transfer_or_refund(merchant, category, amount_cents, notes)
        if is_duplicate:
            duplicate_count += 1
        else:
            if amount_cents >= 0:
                inflow_cents += amount_cents
            else:
                outflow_cents += abs(amount_cents)
        if is_transfer:
            transfer_count += 1
        if is_refund:
            refund_count += 1

        preview_rows.append({
            "row_number": idx,
            "tx_date": parsed_date,
            "merchant": merchant,
            "category_name": category,
            "amount_cents": amount_cents,
            "amount": cents_to_float(amount_cents),
            "status": tx_status,
            "notes": notes,
            "external_hash": tx_hash,
            "is_duplicate": is_duplicate,
            "is_transfer": is_transfer,
            "is_refund": is_refund,
        })

    if error_rows:
        # Remove stored file? Keep audit record of rejected file safely, raise clear error
        raise ValueError("Import validation failed: " + "; ".join(error_rows[:5]))

    net_delta_cents = inflow_cents - outflow_cents
    reconciliation = {
        "currency": currency.upper(),
        "date_format": date_format,
        "total_rows": len(preview_rows),
        "new_rows": len(preview_rows) - duplicate_count,
        "duplicate_rows": duplicate_count,
        "transfer_rows": transfer_count,
        "refund_rows": refund_count,
        "inflow_cents": inflow_cents,
        "outflow_cents": outflow_cents,
        "net_delta_cents": net_delta_cents,
        "expected_ending_balance_cents": account.balance_cents + net_delta_cents,
        "warnings": warnings,
    }

    batch = ImportBatch(
        id=batch_id,
        household_id=household_id,
        account_id=account_id,
        uploaded_by_member_id=member_id,
        original_filename=Path(filename).name[:255],
        stored_path=str(stored_path),
        file_sha256=sha256,
        file_format=file_format,
        currency=currency.upper(),
        date_format=date_format,
        column_mapping_json=json.dumps(column_mapping),
        preview_rows_json=json.dumps(preview_rows),
        reconciliation_json=json.dumps(reconciliation),
        status="preview",
        row_count=len(preview_rows),
        duplicate_count=duplicate_count,
    )
    db.add(batch)
    record_audit(
        db,
        household_id,
        member_id,
        "import.preview_created",
        "import_batch",
        batch_id,
        {"filename": batch.original_filename, "sha256": sha256, "rows": len(preview_rows)},
    )
    db.commit()
    db.refresh(batch)
    return batch


def approve_and_commit_import(db: Session, household_id: str, member_id: str, batch_id: str) -> ImportBatch:
    """Explicitly approve and atomically commit non-skipped rows from a preview batch."""
    from .engines import run_early_warning_scan
    from .statement_engine import generate_kanban_tasks_from_statement

    batch = db.get(ImportBatch, batch_id)
    if not batch or batch.household_id != household_id:
        raise ValueError("Import batch not found.")
    if batch.status != "preview":
        raise ValueError(f"Import batch cannot be committed from status '{batch.status}'.")

    account = db.get(Account, batch.account_id)
    if not account or account.household_id != household_id:
        raise ValueError("Associated account missing.")

    preview_rows = json.loads(batch.preview_rows_json)
    committed = 0
    balance_delta = 0

    try:
        for row in preview_rows:
            skip = row["skip_commit"] if "skip_commit" in row else row.get("is_duplicate")
            if skip:
                continue
            tx = Transaction(
                id=f"tx_{secrets.token_hex(8)}",
                household_id=household_id,
                account_id=batch.account_id,
                category_name=row["category_name"],
                tx_date=row["tx_date"],
                posting_date=row.get("posting_date") or row["tx_date"],
                raw_description=row.get("raw_description") or row["merchant"],
                merchant=row["merchant"],
                amount_cents=int(row["amount_cents"]),
                direction="credit" if int(row["amount_cents"]) >= 0 else "debit",
                status=row["status"],
                is_transfer=bool(row.get("is_transfer")),
                is_refund=bool(row.get("is_refund")),
                is_subscription=bool(row.get("is_subscription")),
                is_cash_withdrawal=bool(row.get("is_cash_withdrawal")),
                is_card_payment=bool(row.get("is_card_payment")),
                tx_reference=row.get("tx_reference"),
                fee_cents=int(row.get("fee_cents") or 0),
                interest_cents=int(row.get("interest_cents") or 0),
                running_balance_cents=row.get("running_balance_cents"),
                confidence_bps=row.get("confidence_bps"),
                classification_source=row.get("classification_source"),
                needs_review=bool(row.get("needs_review")),
                is_duplicate_candidate=bool(row.get("is_duplicate_candidate")),
                duplicate_of_tx_id=row.get("duplicate_of_tx_id"),
                source_row_number=row.get("row_number"),
                data_status=batch.data_status or "provisional",
                import_batch_id=batch.id,
                external_hash=row["external_hash"],
                notes=row.get("notes", ""),
            )
            db.add(tx)
            committed += 1
            balance_delta += int(row["amount_cents"])

        account.balance_cents += balance_delta
        account.last_synced_at = datetime.now(timezone.utc)
        if batch.reconciliation_status:
            account.reconciliation_status = batch.reconciliation_status
            if batch.reconciliation_status == "verified":
                account.last_reconciled_at = datetime.now(timezone.utc)
        batch.status = "committed"
        batch.approved_by_member_id = member_id
        batch.committed_count = committed
        batch.committed_at = datetime.now(timezone.utc)
        db.flush()

        # Recalculate risk signals & deduplicated Kanban tasks inside same transaction boundary
        try:
            run_early_warning_scan(db, household_id)
            generate_kanban_tasks_from_statement(db, household_id, member_id, batch)
        except Exception:
            pass

        record_audit(
            db,
            household_id,
            member_id,
            "import.committed",
            "import_batch",
            batch.id,
            {
                "committed_rows": committed,
                "balance_delta_cents": balance_delta,
                "reconciliation_status": batch.reconciliation_status,
            },
        )
        db.commit()
    except Exception:
        db.rollback()
        raise

    db.refresh(batch)
    return batch


def rollback_import_batch(
    db: Session,
    household_id: str,
    member_id: str,
    batch_id: str,
    reason: str = "User requested rollback",
) -> ImportBatch:
    """Atomically reverse all transactions committed by an import batch."""
    batch = db.get(ImportBatch, batch_id)
    if not batch or batch.household_id != household_id:
        raise ValueError("Import batch not found.")
    if batch.status != "committed":
        raise ValueError(f"Only committed batches can be rolled back (current: '{batch.status}').")

    account = db.get(Account, batch.account_id)
    if not account or account.household_id != household_id:
        raise ValueError("Associated account missing.")

    txs = db.execute(
        select(Transaction).where(
            Transaction.household_id == household_id,
            Transaction.import_batch_id == batch.id,
        )
    ).scalars().all()

    try:
        reversed_delta = sum(t.amount_cents for t in txs)
        for t in txs:
            db.delete(t)
        account.balance_cents -= reversed_delta
        account.last_synced_at = datetime.now(timezone.utc)
        batch.status = "rolled_back"
        batch.rollback_reason = (reason or "User requested rollback")[:500]
        batch.rolled_back_at = datetime.now(timezone.utc)
        batch.rolled_back_by_member_id = member_id
        record_audit(
            db,
            household_id,
            member_id,
            "import.rolled_back",
            "import_batch",
            batch.id,
            {
                "deleted_rows": len(txs),
                "reversed_delta_cents": reversed_delta,
                "reason": batch.rollback_reason,
            },
        )
        db.commit()
    except Exception:
        db.rollback()
        raise

    db.refresh(batch)
    return batch


def export_statement_analysis_csv_safe(batch: ImportBatch) -> str:
    """Formula-injection-safe CSV export containing statement summary, reconciliation, categories & rows."""
    analysis = json.loads(batch.analysis_json or "{}")
    recon = json.loads(batch.reconciliation_json or "{}")
    rows = json.loads(batch.preview_rows_json or "[]")
    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow(["Section", "Metric / Date", "Detail / Merchant", "Category", "Amount", "Status / Notes"])
    writer.writerow(["Metadata", "File", sanitize_spreadsheet_cell(batch.original_filename), batch.file_format, "", batch.status])
    writer.writerow(["Metadata", "Period", sanitize_spreadsheet_cell(f"{batch.statement_start_date or 'N/A'} to {batch.statement_end_date or 'N/A'}"), batch.currency, "", batch.data_status or "provisional"])
    writer.writerow(["Reconciliation", "Status", sanitize_spreadsheet_cell(recon.get("status", "unverified")), "", f"{cents_to_float(recon.get('difference_cents') or 0):.2f}", "diff = reported - calculated"])
    for label, key in [
        ("Total Deposits", "total_deposits_cents"),
        ("Total Withdrawals", "total_withdrawals_cents"),
        ("Verified Income", "verified_income_cents"),
        ("Actual Expenses", "actual_expenses_cents"),
        ("Net Operating Cash Flow", "net_operating_cash_flow_cents"),
        ("Bank Fees", "bank_fees_cents"),
        ("Interest Charges", "interest_charges_cents"),
        ("Savings Contributions", "savings_contributions_cents"),
        ("Debt Payments", "debt_payments_cents"),
    ]:
        writer.writerow(["Summary", label, "", "", f"{cents_to_float(analysis.get(key) or 0):.2f}", analysis.get("data_status", "provisional")])
    for cat in analysis.get("spending_by_category", []):
        writer.writerow(["Category", sanitize_spreadsheet_cell(cat["category"]), "", "", f"{cat['amount']:.2f}", "expense"])
    for r in rows:
        writer.writerow([
            "Transaction",
            sanitize_spreadsheet_cell(r["tx_date"]),
            sanitize_spreadsheet_cell(r["merchant"]),
            sanitize_spreadsheet_cell(r["category_name"]),
            f"{cents_to_float(r['amount_cents']):.2f}",
            sanitize_spreadsheet_cell("skipped_dup" if r.get("skip_commit") else r.get("status", "cleared")),
        ])
    return buf.getvalue()


def export_statement_analysis_xlsx_safe(batch: ImportBatch) -> bytes:
    """Multi-sheet formula-injection-safe XLSX statement report."""
    analysis = json.loads(batch.analysis_json or "{}")
    recon = json.loads(batch.reconciliation_json or "{}")
    rows = json.loads(batch.preview_rows_json or "[]")
    wb = openpyxl.Workbook()

    ws_sum = wb.active
    ws_sum.title = "StatementSummary"
    ws_sum.append(["Field", "Value", "Notes"])
    ws_sum.append(["File", sanitize_spreadsheet_cell(batch.original_filename), batch.file_format])
    ws_sum.append(["Currency", batch.currency, "Minor units stored internally as integer cents"])
    ws_sum.append(["Period Start", batch.statement_start_date or "N/A", ""])
    ws_sum.append(["Period End", batch.statement_end_date or "N/A", ""])
    ws_sum.append(["Data Trust Label", analysis.get("data_status", "provisional"), "verified only when balances reconcile exactly"])
    ws_sum.append(["Reconciliation Status", recon.get("status", "unverified"), ""])
    ws_sum.append(["Opening Balance", cents_to_float(recon["opening_balance_cents"]) if recon.get("opening_balance_cents") is not None else "N/A", ""])
    ws_sum.append(["Total Credits", cents_to_float(recon.get("total_credits_cents") or 0), ""])
    ws_sum.append(["Total Debits", cents_to_float(recon.get("total_debits_cents") or 0), ""])
    ws_sum.append(["Calculated Closing", cents_to_float(recon["calculated_closing_cents"]) if recon.get("calculated_closing_cents") is not None else "N/A", ""])
    ws_sum.append(["Reported Closing", cents_to_float(recon["reported_closing_cents"]) if recon.get("reported_closing_cents") is not None else "N/A", ""])
    ws_sum.append(["Reconciliation Diff", cents_to_float(recon["difference_cents"]) if recon.get("difference_cents") is not None else "N/A", ""])
    ws_sum.append(["Verified Income", cents_to_float(analysis.get("verified_income_cents") or 0), "Excludes transfers, card payments, refunds"])
    ws_sum.append(["Actual Expenses", cents_to_float(analysis.get("actual_expenses_cents") or 0), "Excludes transfers & card payments"])
    ws_sum.append(["Net Operating Cash Flow", cents_to_float(analysis.get("net_operating_cash_flow_cents") or 0), ""])

    ws_cat = wb.create_sheet("CategoryBreakdown")
    ws_cat.append(["Category", "Amount"])
    for cat in analysis.get("spending_by_category", []):
        ws_cat.append([sanitize_spreadsheet_cell(cat["category"]), float(f"{cat['amount']:.2f}")])

    ws_tx = wb.create_sheet("Transactions")
    ws_tx.append(["Row", "Date", "Merchant", "Category", "Amount", "Direction", "Status", "Confidence", "Skipped", "Notes"])
    for r in rows:
        ws_tx.append([
            r.get("row_number"),
            sanitize_spreadsheet_cell(r["tx_date"]),
            sanitize_spreadsheet_cell(r["merchant"]),
            sanitize_spreadsheet_cell(r["category_name"]),
            float(f"{cents_to_float(r['amount_cents']):.2f}"),
            sanitize_spreadsheet_cell(r.get("direction", "")),
            sanitize_spreadsheet_cell(r.get("status", "cleared")),
            round((r.get("confidence_bps") or 0) / 100, 1),
            "yes" if r.get("skip_commit") else "no",
            sanitize_spreadsheet_cell(r.get("notes", "")),
        ])

    out = io.BytesIO()
    wb.save(out)
    return out.getvalue()


def export_transactions_csv_safe(rows: list[Transaction]) -> str:
    """Generate formula-injection-safe CSV export."""
    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow(["Date", "Merchant", "Category", "Amount", "Status", "Transfer", "Refund", "Notes"])
    for t in rows:
        writer.writerow([
            sanitize_spreadsheet_cell(t.tx_date),
            sanitize_spreadsheet_cell(t.merchant),
            sanitize_spreadsheet_cell(t.category_name),
            f"{cents_to_float(t.amount_cents):.2f}",
            sanitize_spreadsheet_cell(t.status),
            "yes" if t.is_transfer else "no",
            "yes" if t.is_refund else "no",
            sanitize_spreadsheet_cell(t.notes),
        ])
    return buf.getvalue()


def export_transactions_xlsx_safe(rows: list[Transaction]) -> bytes:
    """Generate formula-injection-safe XLSX export workbook."""
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "Transactions"
    ws.append(["Date", "Merchant", "Category", "Amount", "Status", "Transfer", "Refund", "Notes"])
    for t in rows:
        ws.append([
            sanitize_spreadsheet_cell(t.tx_date),
            sanitize_spreadsheet_cell(t.merchant),
            sanitize_spreadsheet_cell(t.category_name),
            float(f"{cents_to_float(t.amount_cents):.2f}"),
            sanitize_spreadsheet_cell(t.status),
            "yes" if t.is_transfer else "no",
            "yes" if t.is_refund else "no",
            sanitize_spreadsheet_cell(t.notes),
        ])
    out = io.BytesIO()
    wb.save(out)
    return out.getvalue()


def build_import_template_csv() -> str:
    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow(["date", "merchant", "category", "amount", "status", "notes"])
    writer.writerow(["2026-12-25", "Sample Grocery Market", "Groceries", "-125.40", "cleared", "Example expense"])
    writer.writerow(["2026-12-26", "Sample Payroll Deposit", "Salary", "3200.00", "cleared", "Example income"])
    return buf.getvalue()


def build_import_template_xlsx() -> bytes:
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "ImportTemplate"
    ws.append(["date", "merchant", "category", "amount", "status", "notes"])
    ws.append(["2026-12-25", "Sample Grocery Market", "Groceries", -125.40, "cleared", "Example expense"])
    ws.append(["2026-12-26", "Sample Payroll Deposit", "Salary", 3200.00, "cleared", "Example income"])
    out = io.BytesIO()
    wb.save(out)
    return out.getvalue()
