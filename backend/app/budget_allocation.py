"""FORTRESS FINANCIAL — Customizable 50/30/20 Budget Allocation Engine (Python Parity).

Uses exact integer minor-unit (cents) and Decimal arithmetic with largest-remainder
rounding (tie-break: Needs -> Savings/Extra Debt -> Wants) so allocated cents always
reconcile EXACTLY to available take-home income.
"""

from __future__ import annotations

from dataclasses import dataclass
from decimal import Decimal
from typing import Any

from .money import dollars_to_cents

BUDGET_PRESETS: dict[str, dict[str, Any]] = {
    "standard-50-30-20": {"label": "50/30/20 Standard", "needs_pct": 50, "wants_pct": 30, "savings_debt_pct": 20},
    "aggressive-wealth": {"label": "50/10/40 Aggressive Wealth", "needs_pct": 50, "wants_pct": 10, "savings_debt_pct": 40},
    "debt-reduction": {"label": "60/10/30 Debt Reduction", "needs_pct": 60, "wants_pct": 10, "savings_debt_pct": 30},
    "high-cost": {"label": "70/10/20 High Cost of Living", "needs_pct": 70, "wants_pct": 10, "savings_debt_pct": 20},
    "financial-recovery": {"label": "80/5/15 Financial Recovery", "needs_pct": 80, "wants_pct": 5, "savings_debt_pct": 15},
}


def normalize_income_to_monthly_cents(amount: Decimal | int | float | str, frequency: str) -> int:
    """Normalize weekly, biweekly, semimonthly, monthly, or irregular net income to monthly cents."""
    cents = max(0, dollars_to_cents(amount))
    freq = frequency.strip().lower()
    if freq == "weekly":
        return int((Decimal(cents) * Decimal(52) / Decimal(12)).quantize(Decimal("1")))
    if freq == "biweekly":
        return int((Decimal(cents) * Decimal(26) / Decimal(12)).quantize(Decimal("1")))
    if freq == "semimonthly":
        return cents * 2
    return cents


def validate_percentages(needs_pct: Decimal | float | int, wants_pct: Decimal | float | int, savings_debt_pct: Decimal | float | int) -> tuple[int, int, int]:
    """Validate nonnegative percentages summing to exactly 100.00% (10,000 bps)."""
    n_bps = int((Decimal(str(needs_pct)) * 100).quantize(Decimal("1")))
    w_bps = int((Decimal(str(wants_pct)) * 100).quantize(Decimal("1")))
    s_bps = int((Decimal(str(savings_debt_pct)) * 100).quantize(Decimal("1")))
    if n_bps < 0 or w_bps < 0 or s_bps < 0:
        raise ValueError("Allocation percentages cannot be negative.")
    if n_bps + w_bps + s_bps != 10_000:
        raise ValueError(f"Allocation percentages must sum to exactly 100% (got {(n_bps + w_bps + s_bps) / 100:.2f}%).")
    return n_bps, w_bps, s_bps


def allocate_cents_exact(
    income_cents: int,
    needs_pct: Decimal | float | int,
    wants_pct: Decimal | float | int,
    savings_debt_pct: Decimal | float | int,
) -> dict[str, int]:
    """Apportion income_cents across Needs, Wants, and Savings/Extra Debt with zero drift."""
    safe_income = max(0, int(income_cents))
    n_bps, w_bps, s_bps = validate_percentages(needs_pct, wants_pct, savings_debt_pct)

    entries = [
        ("needs_cents", (safe_income * n_bps) // 10_000, (safe_income * n_bps) % 10_000, 0),
        ("savings_debt_cents", (safe_income * s_bps) // 10_000, (safe_income * s_bps) % 10_000, 1),
        ("wants_cents", (safe_income * w_bps) // 10_000, (safe_income * w_bps) % 10_000, 2),
    ]
    residual = safe_income - sum(e[1] for e in entries)
    result = {e[0]: e[1] for e in entries}
    for key, _, _, _ in sorted(entries, key=lambda x: (-x[2], x[3])):
        if residual <= 0:
            break
        result[key] += 1
        residual -= 1

    assert result["needs_cents"] + result["wants_cents"] + result["savings_debt_cents"] == safe_income
    return result


def evaluate_allocation_plan(
    income_cents: int,
    essential_obligations_cents: int,
    needs_pct: Decimal | float | int,
    wants_pct: Decimal | float | int,
    savings_debt_pct: Decimal | float | int,
) -> dict[str, Any]:
    """Compute allocation with essential-obligation protection and recovery trigger."""
    alloc = allocate_cents_exact(income_cents, needs_pct, wants_pct, savings_debt_pct)
    needs_underfunded = alloc["needs_cents"] < essential_obligations_cents
    insufficient_income = income_cents < essential_obligations_cents
    return {
        **alloc,
        "income_cents": income_cents,
        "essential_obligations_cents": essential_obligations_cents,
        "reconciled": sum(alloc.values()) == income_cents,
        "needs_underfunded": needs_underfunded,
        "insufficient_household_income": insufficient_income,
        "recovery_engine_recommended": insufficient_income,
        "requires_approval": True,
        "rounding_rule": "Largest-remainder cent apportionment (tie-break: Needs -> Savings/Extra Debt -> Wants).",
    }
