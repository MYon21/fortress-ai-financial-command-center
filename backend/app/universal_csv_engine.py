"""Pure-Python Decimal parity engine for FORTRESS FINANCIAL Universal Financial CSV Import/Export.

Mirrors the TypeScript engine (`src/services/universalCsvEngine.ts`) using exact
`Decimal` arithmetic with `ROUND_HALF_UP` for monetary values (2 dp) and
fractional share quantities (6 dp). Uses only Python standard library modules.
"""

from __future__ import annotations

import csv
import hashlib
import io
import re
from dataclasses import dataclass, field
from datetime import date, datetime
from decimal import Decimal, InvalidOperation, ROUND_HALF_UP
from pathlib import Path
from typing import Any

MAX_CSV_FILE_BYTES = 10 * 1024 * 1024  # 10 MB
ALLOWED_CSV_EXTENSIONS = {".csv", ".tsv", ".txt"}
BLOCKED_MACRO_EXTENSIONS = {".xlsm", ".xlsb", ".xltm", ".exe", ".dll", ".bat", ".cmd", ".ps1", ".sh"}

SUPPORTED_RETIREMENT_ACCOUNT_TYPES = (
    "401(k)",
    "Roth IRA",
    "Traditional IRA",
    "403(b)",
    "457",
    "SEP IRA",
    "SIMPLE IRA",
    "Pension",
    "Other",
)

CENT = Decimal("0.01")
SHARE_PRECISION = Decimal("0.000001")
ZERO = Decimal("0")
HUNDRED = Decimal("100")


def to_decimal(value: Any, default: Decimal = ZERO) -> Decimal:
    if value is None or value == "":
        return default
    if isinstance(value, Decimal):
        return value
    try:
        return Decimal(str(value))
    except (InvalidOperation, ValueError):
        return default


def round_cents(value: Decimal | int | float | str) -> Decimal:
    return to_decimal(value).quantize(CENT, rounding=ROUND_HALF_UP)


def round_shares(value: Decimal | int | float | str) -> Decimal:
    return to_decimal(value).quantize(SHARE_PRECISION, rounding=ROUND_HALF_UP)


def sha256_bytes(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def contains_formula_hazard(val: str) -> bool:
    """Block spreadsheet formula injection while allowing signed numeric values."""
    if not val:
        return False
    s = val.strip()
    if not s:
        return False
    if s[0] in {"=", "@", "\t", "\r"}:
        return True
    if s[0] in {"+", "-"} and len(s) > 1:
        cleaned = s[1:].replace(",", "").replace("$", "").replace("%", "").strip()
        if not re.fullmatch(r"\d+(\.\d+)?", cleaned):
            return True
    return False


def neutralize_csv_cell(val: Any) -> str:
    """Neutralize formula-hazard strings on CSV export without altering valid numbers."""
    if val is None:
        return ""
    if isinstance(val, (int, float, Decimal)):
        return str(val)
    text = str(val)
    stripped = text.strip()
    if not stripped:
        return ""
    if stripped[0] in {"=", "@", "\t", "\r"}:
        return "'" + text
    if stripped[0] in {"+", "-"} and len(stripped) > 1:
        cleaned = stripped[1:].replace(",", "").replace("$", "").replace("%", "").strip()
        if not re.fullmatch(r"\d+(\.\d+)?", cleaned):
            return "'" + text
    return text


def detect_encoding(raw: bytes) -> tuple[str, str]:
    if raw.startswith(b"\xef\xbb\xbf"):
        return raw.decode("utf-8-sig"), "utf-8-bom"
    if raw.startswith(b"\xff\xfe"):
        return raw.decode("utf-16-le"), "utf-16-le"
    try:
        return raw.decode("utf-8"), "utf-8"
    except UnicodeDecodeError:
        return raw.decode("latin-1"), "latin-1"


def detect_delimiter(sample: str) -> str:
    first_lines = "\n".join(sample.splitlines()[:5])
    candidates = [",", ";", "\t", "|"]
    best = ","
    best_score = -1
    for delim in candidates:
        counts = [line.count(delim) for line in first_lines.splitlines() if line.strip()]
        if counts and max(counts) > 0:
            score = sum(counts)
            if score > best_score:
                best_score = score
                best = delim
    return best


def normalize_date(raw: str, fmt: str = "YYYY-MM-DD") -> str | None:
    s = raw.strip()
    if not s:
        return None
    py_formats = {
        "YYYY-MM-DD": "%Y-%m-%d",
        "MM/DD/YYYY": "%m/%d/%Y",
        "DD/MM/YYYY": "%d/%m/%Y",
        "YYYY/MM/DD": "%Y/%m/%d",
    }
    target = py_formats.get(fmt)
    if not target:
        return None
    try:
        return datetime.strptime(s, target).strftime("%Y-%m-%d")
    except ValueError:
        return None


def parse_numeric_value(raw: str) -> Decimal | None:
    if raw is None:
        return None
    s = str(raw).strip()
    if not s:
        return None
    negative = False
    if s.startswith("(") and s.endswith(")"):
        negative = True
        s = s[1:-1].strip()
    s = s.replace(",", "").replace("$", "").replace("€", "").replace("£", "").replace("%", "").strip()
    if not s:
        return None
    try:
        val = Decimal(s)
        return -val if negative else val
    except InvalidOperation:
        return None


def is_stale_date(iso_date: str, threshold_days: int = 30, today_iso: str | None = None) -> bool:
    if not iso_date:
        return True
    try:
        d = date.fromisoformat(iso_date[:10])
        ref = date.fromisoformat(today_iso[:10]) if today_iso else date.today()
        return (ref - d).days > threshold_days
    except ValueError:
        return True


def parse_and_validate_csv(
    raw_bytes: bytes,
    filename: str,
    required_headers: list[str] | None = None,
) -> dict[str, Any]:
    if not raw_bytes:
        raise ValueError("Uploaded file is empty.")
    if len(raw_bytes) > MAX_CSV_FILE_BYTES:
        raise ValueError(f"File exceeds {MAX_CSV_FILE_BYTES} byte limit.")

    ext = Path(filename).suffix.lower()
    if ext in BLOCKED_MACRO_EXTENSIONS:
        raise ValueError(f"Blocked potentially unsafe file extension: {ext}")
    if ext not in ALLOWED_CSV_EXTENSIONS:
        raise ValueError(f"Unsupported file extension '{ext}'. Allowed: .csv, .tsv, .txt")
    if b"\x00" in raw_bytes[:1024] and not raw_bytes.startswith(b"\xff\xfe"):
        raise ValueError("Binary content detected in text CSV upload.")

    text, encoding = detect_encoding(raw_bytes)
    if not text.strip():
        raise ValueError("CSV file contains no readable rows.")

    delimiter = detect_delimiter(text)
    reader = csv.reader(io.StringIO(text), delimiter=delimiter)
    matrix = [row for row in reader if any(cell.strip() for cell in row)]
    if not matrix:
        raise ValueError("CSV file contains no header row.")

    headers = [h.strip() for h in matrix[0]]
    lower_headers = {h.lower() for h in headers}
    missing = [req for req in (required_headers or []) if req.lower() not in lower_headers]
    if missing:
        raise ValueError(f"Missing required column header(s): {', '.join(missing)}")

    rows: list[dict[str, str]] = []
    formula_violations: list[str] = []
    for row_idx, raw_row in enumerate(matrix[1:], start=2):
        rec: dict[str, str] = {}
        for col_idx, header in enumerate(headers):
            val = raw_row[col_idx].strip() if col_idx < len(raw_row) else ""
            if contains_formula_hazard(val):
                formula_violations.append(f"Row {row_idx}, column '{header}'")
            rec[header] = val
        rows.append(rec)

    if formula_violations:
        raise ValueError(
            "Formula injection hazard detected at: " + ", ".join(formula_violations[:5])
        )

    return {
        "filename": filename,
        "file_sha256": sha256_bytes(raw_bytes),
        "encoding": encoding,
        "delimiter": delimiter,
        "headers": headers,
        "rows": rows,
        "row_count": len(rows),
    }


def build_safe_csv(
    headers: list[str],
    rows: list[list[Any]],
    metadata_lines: list[str] | None = None,
) -> str:
    buf = io.StringIO()
    writer = csv.writer(buf, lineterminator="\n")
    for line in metadata_lines or []:
        buf.write(f"# {neutralize_csv_cell(line)}\n")
    writer.writerow([neutralize_csv_cell(h) for h in headers])
    for row in rows:
        writer.writerow([neutralize_csv_cell(c) for c in row])
    return buf.getvalue()


@dataclass
class HoldingRecord:
    account_alias: str
    ticker: str
    asset_class: str
    quantity: Decimal
    market_value: Decimal
    cost_basis: Decimal | None = None
    valuation_date: str = ""
    is_cash_position: bool = False
    realized_gain: Decimal = ZERO
    dividend_income: Decimal = ZERO
    interest_income: Decimal = ZERO
    annual_yield: Decimal = ZERO
    contributions: Decimal = ZERO
    withdrawals: Decimal = ZERO
    fees: Decimal = ZERO
    allocation_target: Decimal = ZERO
    data_status: str = "verified"


@dataclass
class RetirementAccountRecord:
    account_alias: str
    account_type: str
    statement_date: str
    balance: Decimal
    vested_balance: Decimal = ZERO
    employee_contribution: Decimal = ZERO
    employer_contribution: Decimal = ZERO
    fees: Decimal = ZERO
    withdrawals: Decimal = ZERO
    data_status: str = "verified"


@dataclass
class RetirementAssumptions:
    current_age: int
    target_retirement_age: int
    starting_portfolio: Decimal
    monthly_contribution: Decimal
    employer_match_monthly: Decimal
    annual_contribution_growth_pct: Decimal
    annual_return_pct: Decimal
    inflation_pct: Decimal
    annual_investment_fees_pct: Decimal
    withdrawal_rate_pct: Decimal
    desired_retirement_income_annual: Decimal
    retirement_duration_years: int = 30
    other_expected_income_annual: Decimal = ZERO


def compute_portfolio_metrics(
    holdings: list[HoldingRecord],
    today_iso: str | None = None,
) -> dict[str, Any]:
    if not holdings:
        return {
            "total_value": Decimal("0.00"),
            "cash_value": Decimal("0.00"),
            "securities_value": Decimal("0.00"),
            "total_cost_basis": None,
            "holdings_missing_cost_basis": 0,
            "holdings_stale_count": 0,
            "unrealized_gain": None,
            "unrealized_gain_pct": None,
            "realized_gains": Decimal("0.00"),
            "actual_dividend_income": Decimal("0.00"),
            "actual_interest_income": Decimal("0.00"),
            "estimated_annual_yield_income": Decimal("0.00"),
            "contributions": Decimal("0.00"),
            "withdrawals": Decimal("0.00"),
            "fees": Decimal("0.00"),
            "latest_valuation_date": None,
            "data_status": "unavailable",
            "allocation_by_class": [],
            "rebalancing_hints": [],
        }

    total_value = ZERO
    cash_value = ZERO
    securities_value = ZERO
    basis_sum = ZERO
    matched_basis_mv = ZERO
    missing_cost_basis = 0
    stale_count = 0
    realized_gains = ZERO
    actual_dividend = ZERO
    actual_interest = ZERO
    est_yield_income = ZERO
    contributions = ZERO
    withdrawals = ZERO
    fees = ZERO
    latest_date = ""
    class_map: dict[str, dict[str, Decimal]] = {}

    for h in holdings:
        val = round_cents(h.market_value)
        total_value += val
        if h.is_cash_position or h.asset_class == "Cash Reserve":
            cash_value += val
        else:
            securities_value += val

        if h.cost_basis is not None:
            basis_sum += round_cents(h.cost_basis)
            matched_basis_mv += val
        else:
            missing_cost_basis += 1

        if is_stale_date(h.valuation_date, threshold_days=30, today_iso=today_iso):
            stale_count += 1
        if h.valuation_date and h.valuation_date > latest_date:
            latest_date = h.valuation_date

        realized_gains += round_cents(h.realized_gain)
        actual_dividend += round_cents(h.dividend_income)
        actual_interest += round_cents(h.interest_income)
        est_yield_income += round_cents((val * to_decimal(h.annual_yield)) / HUNDRED)
        contributions += round_cents(h.contributions)
        withdrawals += round_cents(h.withdrawals)
        fees += round_cents(h.fees)

        bucket = class_map.setdefault(h.asset_class, {"value": ZERO, "target_pct": ZERO})
        bucket["value"] = round_cents(bucket["value"] + val)
        bucket["target_pct"] = round_cents(bucket["target_pct"] + to_decimal(h.allocation_target))

    total_value = round_cents(total_value)
    cash_value = round_cents(cash_value)
    securities_value = round_cents(securities_value)

    has_basis = missing_cost_basis < len(holdings)
    total_cost_basis = round_cents(basis_sum) if has_basis else None
    unrealized_gain = round_cents(matched_basis_mv - basis_sum) if has_basis else None
    unrealized_gain_pct = (
        round_cents(((matched_basis_mv - basis_sum) / basis_sum) * HUNDRED)
        if has_basis and basis_sum > ZERO
        else None
    )

    allocation_by_class = []
    for asset_class, bucket in class_map.items():
        actual_pct = round_cents((bucket["value"] / total_value) * HUNDRED) if total_value > ZERO else ZERO
        allocation_by_class.append({
            "asset_class": asset_class,
            "value": bucket["value"],
            "actual_pct": actual_pct,
            "target_pct": bucket["target_pct"],
            "drift_pct": round_cents(actual_pct - bucket["target_pct"]),
        })

    rebalancing_hints = []
    for h in holdings:
        actual_pct_raw = (h.market_value / total_value) * HUNDRED if total_value > ZERO else ZERO
        drift_pct = round_cents(actual_pct_raw - to_decimal(h.allocation_target))
        dollar_delta = round_cents(((to_decimal(h.allocation_target) - actual_pct_raw) * total_value) / HUNDRED)
        action = "Overweight" if drift_pct > Decimal("2") else "Underweight" if drift_pct < Decimal("-2") else "On Target"
        rebalancing_hints.append({
            "ticker": h.ticker,
            "action": action,
            "drift_pct": drift_pct,
            "dollar_delta": dollar_delta,
        })

    if any(h.data_status == "demo" for h in holdings):
        status = "demo"
    elif stale_count > 0:
        status = "stale"
    elif missing_cost_basis > 0:
        status = "provisional"
    else:
        status = "verified"

    return {
        "total_value": total_value,
        "cash_value": cash_value,
        "securities_value": securities_value,
        "total_cost_basis": total_cost_basis,
        "holdings_missing_cost_basis": missing_cost_basis,
        "holdings_stale_count": stale_count,
        "unrealized_gain": unrealized_gain,
        "unrealized_gain_pct": unrealized_gain_pct,
        "realized_gains": round_cents(realized_gains),
        "actual_dividend_income": round_cents(actual_dividend),
        "actual_interest_income": round_cents(actual_interest),
        "estimated_annual_yield_income": round_cents(est_yield_income),
        "contributions": round_cents(contributions),
        "withdrawals": round_cents(withdrawals),
        "fees": round_cents(fees),
        "latest_valuation_date": latest_date or None,
        "data_status": status,
        "allocation_by_class": allocation_by_class,
        "rebalancing_hints": rebalancing_hints,
    }


def _project_balance(
    start: Decimal,
    monthly_employee: Decimal,
    monthly_employer: Decimal,
    annual_contrib_growth_pct: Decimal,
    nominal_annual_return_pct: Decimal,
    annual_fee_pct: Decimal,
    years: int,
) -> tuple[Decimal, Decimal]:
    bal = max(ZERO, to_decimal(start))
    total_contrib = ZERO
    net_annual = max(Decimal("-0.5"), (to_decimal(nominal_annual_return_pct) - to_decimal(annual_fee_pct)) / HUNDRED)
    monthly_rate = net_annual / Decimal("12")
    growth_base = Decimal("1") + (max(ZERO, to_decimal(annual_contrib_growth_pct)) / HUNDRED)

    for y in range(years):
        growth_factor = growth_base ** y
        monthly_pmt = (max(ZERO, to_decimal(monthly_employee)) + max(ZERO, to_decimal(monthly_employer))) * growth_factor
        for _ in range(12):
            bal = bal * (Decimal("1") + monthly_rate) + monthly_pmt
            total_contrib += monthly_pmt

    return round_cents(bal), round_cents(total_contrib)


def compute_retirement_projections(a: RetirementAssumptions) -> dict[str, Any]:
    years = max(1, min(60, int(round(a.target_retirement_age - a.current_age))))
    net_return = round_cents(to_decimal(a.annual_return_pct) - to_decimal(a.annual_investment_fees_pct))
    cons_rate = max(ZERO, to_decimal(a.annual_return_pct) - Decimal("2"))
    opt_rate = to_decimal(a.annual_return_pct) + Decimal("2")

    cons_final, _ = _project_balance(
        a.starting_portfolio,
        a.monthly_contribution,
        a.employer_match_monthly,
        a.annual_contribution_growth_pct,
        cons_rate,
        a.annual_investment_fees_pct,
        years,
    )
    base_final, total_contrib = _project_balance(
        a.starting_portfolio,
        a.monthly_contribution,
        a.employer_match_monthly,
        a.annual_contribution_growth_pct,
        a.annual_return_pct,
        a.annual_investment_fees_pct,
        years,
    )
    opt_final, _ = _project_balance(
        a.starting_portfolio,
        a.monthly_contribution,
        a.employer_match_monthly,
        a.annual_contribution_growth_pct,
        opt_rate,
        a.annual_investment_fees_pct,
        years,
    )

    inf_factor = (Decimal("1") + max(ZERO, to_decimal(a.inflation_pct)) / HUNDRED) ** years
    inflation_adjusted_final = round_cents(base_final / inf_factor)
    estimated_investment_growth = round_cents(base_final - max(ZERO, to_decimal(a.starting_portfolio)) - total_contrib)
    estimated_annual_income = round_cents((inflation_adjusted_final * max(ZERO, to_decimal(a.withdrawal_rate_pct))) / HUNDRED)
    total_annual_income_with_other = round_cents(estimated_annual_income + max(ZERO, to_decimal(a.other_expected_income_annual)))
    funding_gap_annual = round_cents(max(ZERO, to_decimal(a.desired_retirement_income_annual)) - total_annual_income_with_other)

    if funding_gap_annual > Decimal("1000"):
        funding_status = "shortfall"
    elif funding_gap_annual < Decimal("-1000"):
        funding_status = "surplus"
    else:
        funding_status = "on-track"

    return {
        "years_to_retirement": years,
        "conservative_final": cons_final,
        "baseline_final": base_final,
        "optimistic_final": opt_final,
        "inflation_adjusted_final": inflation_adjusted_final,
        "total_future_contributions": total_contrib,
        "estimated_investment_growth": estimated_investment_growth,
        "estimated_annual_retirement_income": estimated_annual_income,
        "estimated_total_annual_income_with_other": total_annual_income_with_other,
        "retirement_funding_gap_annual": funding_gap_annual,
        "funding_status": funding_status,
        "effective_net_return_pct": net_return,
        "disclosure": (
            "Hypothetical projection assuming monthly end-of-period contributions, constant annual return net of fees, "
            "and illustrative inflation adjustment. Not guaranteed future performance or licensed financial advice."
        ),
    }


def is_duplicate_holding(existing: list[HoldingRecord], candidate: HoldingRecord) -> bool:
    for h in existing:
        if (
            h.account_alias.strip().lower() == candidate.account_alias.strip().lower()
            and h.ticker.strip().upper() == candidate.ticker.strip().upper()
            and h.valuation_date == candidate.valuation_date
            and abs(round_shares(h.quantity) - round_shares(candidate.quantity)) < Decimal("0.000001")
            and abs(round_cents(h.market_value) - round_cents(candidate.market_value)) < Decimal("0.01")
        ):
            return True
    return False


def is_duplicate_retirement_account(
    existing: list[RetirementAccountRecord],
    candidate: RetirementAccountRecord,
) -> bool:
    for r in existing:
        if (
            r.account_alias.strip().lower() == candidate.account_alias.strip().lower()
            and r.account_type == candidate.account_type
            and r.statement_date == candidate.statement_date
            and abs(round_cents(r.balance) - round_cents(candidate.balance)) < Decimal("0.01")
        ):
            return True
    return False


def filter_visible_holdings(holdings: list[HoldingRecord], data_mode: str) -> list[HoldingRecord]:
    if data_mode == "production":
        return [h for h in holdings if h.data_status != "demo"]
    return list(holdings)


def filter_visible_retirement_accounts(
    accounts: list[RetirementAccountRecord],
    data_mode: str,
) -> list[RetirementAccountRecord]:
    if data_mode == "production":
        return [a for a in accounts if a.data_status != "demo"]
    return list(accounts)
