"""Exact integer minor-unit (cents) and Decimal monetary arithmetic."""

from __future__ import annotations

from decimal import Decimal, InvalidOperation, ROUND_HALF_UP

TWO_PLACES = Decimal("0.01")
FOUR_PLACES = Decimal("0.0001")
HUNDRED = Decimal("100")


def to_decimal(value: Decimal | int | float | str) -> Decimal:
    """Safely convert numeric or currency string into Decimal."""
    if isinstance(value, Decimal):
        return value
    if isinstance(value, int):
        return Decimal(value)
    if isinstance(value, float):
        return Decimal(str(value))
    cleaned = str(value).strip().replace(",", "").replace("$", "")
    if cleaned.startswith("(") and cleaned.endswith(")"):
        cleaned = "-" + cleaned[1:-1]
    try:
        return Decimal(cleaned)
    except (InvalidOperation, ValueError) as exc:
        raise ValueError(f"Invalid monetary value: {value!r}") from exc


def dollars_to_cents(value: Decimal | int | float | str) -> int:
    """Convert a dollar amount to integer minor units (cents) with HALF_UP rounding."""
    dec = to_decimal(value).quantize(TWO_PLACES, rounding=ROUND_HALF_UP)
    return int(dec * HUNDRED)


def cents_to_decimal(cents: int) -> Decimal:
    """Convert integer minor units (cents) to Decimal dollars."""
    return (Decimal(int(cents)) / HUNDRED).quantize(TWO_PLACES, rounding=ROUND_HALF_UP)


def cents_to_float(cents: int) -> float:
    """API serialization helper ONLY (never used for internal math)."""
    return float(cents_to_decimal(cents))


def bps_to_rate(bps: int) -> Decimal:
    """Convert basis points (e.g. 525 = 5.25%) to Decimal fraction (0.0525)."""
    return Decimal(int(bps)) / Decimal("10000")


def pct_to_decimal(pct: Decimal | int | float | str) -> Decimal:
    """Convert percentage number (e.g. 7.0 -> 0.07) to Decimal ratio."""
    return (to_decimal(pct) / HUNDRED).quantize(Decimal("0.000001"), rounding=ROUND_HALF_UP)
