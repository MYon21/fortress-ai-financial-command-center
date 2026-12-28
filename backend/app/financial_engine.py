"""Deterministic financial calculation engine using Decimal & integer minor units.

All financial metrics are computed deterministically here — never by LLM guesses.
"""

from __future__ import annotations

from dataclasses import dataclass
from decimal import Decimal, ROUND_HALF_UP
from typing import Iterable

from .money import bps_to_rate, cents_to_decimal, cents_to_float, dollars_to_cents

TWO_PLACES = Decimal("0.01")
ZERO = Decimal("0")


def compute_cash_flow(income_cents: int, expense_cents: int) -> dict[str, int | float]:
    """Compute net cash flow and savings rate from exact cents."""
    cash_flow_cents = int(income_cents) - int(expense_cents)
    savings_rate_pct = (
        float(((Decimal(cash_flow_cents) / Decimal(income_cents)) * Decimal("100")).quantize(Decimal("0.1"), rounding=ROUND_HALF_UP))
        if income_cents > 0
        else 0.0
    )
    return {
        "income_cents": int(income_cents),
        "expense_cents": int(expense_cents),
        "cash_flow_cents": cash_flow_cents,
        "income": cents_to_float(income_cents),
        "expenses": cents_to_float(expense_cents),
        "cash_flow": cents_to_float(cash_flow_cents),
        "savings_rate_pct": savings_rate_pct,
    }


def compute_budget_variance(items: Iterable[dict]) -> list[dict]:
    """Calculate variance (limit - spent) and utilization percent per category."""
    results: list[dict] = []
    for item in items:
        limit_cents = int(item["limit_cents"])
        spent_cents = int(item["spent_cents"])
        variance_cents = limit_cents - spent_cents
        util_pct = (
            float(((Decimal(spent_cents) / Decimal(limit_cents)) * Decimal("100")).quantize(Decimal("0.1"), rounding=ROUND_HALF_UP))
            if limit_cents > 0
            else (100.0 if spent_cents > 0 else 0.0)
        )
        results.append({
            **item,
            "limit_cents": limit_cents,
            "spent_cents": spent_cents,
            "variance_cents": variance_cents,
            "limit": cents_to_float(limit_cents),
            "spent": cents_to_float(spent_cents),
            "variance": cents_to_float(variance_cents),
            "utilization_pct": util_pct,
            "status": "over" if variance_cents < 0 else ("watch" if util_pct >= 90 else "on_track"),
        })
    return results


def compute_safe_to_spend(
    liquid_cash_cents: int,
    upcoming_essential_bills_cents: int,
    committed_savings_cents: int,
    emergency_floor_cents: int = 0,
) -> dict[str, int | float]:
    """Safe-to-spend = liquid cash minus protected bills, committed savings, and reserve floor."""
    protected = int(upcoming_essential_bills_cents) + int(committed_savings_cents) + int(emergency_floor_cents)
    safe_cents = max(0, int(liquid_cash_cents) - protected)
    return {
        "liquid_cash_cents": int(liquid_cash_cents),
        "protected_cents": protected,
        "safe_to_spend_cents": safe_cents,
        "safe_to_spend": cents_to_float(safe_cents),
    }


def compute_net_worth(assets_cents: int, liabilities_cents: int) -> dict[str, int | float]:
    net_cents = int(assets_cents) - int(liabilities_cents)
    return {
        "assets_cents": int(assets_cents),
        "liabilities_cents": int(liabilities_cents),
        "net_worth_cents": net_cents,
        "assets": cents_to_float(assets_cents),
        "liabilities": cents_to_float(liabilities_cents),
        "net_worth": cents_to_float(net_cents),
    }


def compute_emergency_runway(liquid_cash_cents: int, monthly_expenses_cents: int) -> dict[str, int | float | str]:
    if monthly_expenses_cents <= 0:
        return {"runway_months": 0.0, "status": "insufficient_expense_data"}
    months = (Decimal(liquid_cash_cents) / Decimal(monthly_expenses_cents)).quantize(Decimal("0.1"), rounding=ROUND_HALF_UP)
    m_float = float(months)
    status = "strong" if m_float >= 6 else ("adequate" if m_float >= 3 else "vulnerable")
    return {"runway_months": m_float, "status": status}


def compute_dti_ratio(monthly_debt_payments_cents: int, monthly_gross_income_cents: int) -> dict[str, float | str]:
    if monthly_gross_income_cents <= 0:
        return {"dti_pct": 0.0, "status": "no_income"}
    pct = ((Decimal(monthly_debt_payments_cents) / Decimal(monthly_gross_income_cents)) * Decimal("100")).quantize(
        Decimal("0.1"), rounding=ROUND_HALF_UP
    )
    val = float(pct)
    status = "healthy" if val <= 28 else ("manageable" if val <= 36 else ("elevated" if val <= 43 else "high_risk"))
    return {"dti_pct": val, "status": status}


def compute_health_score(
    savings_rate_pct: float,
    runway_months: float,
    dti_pct: float,
    assets_cents: int,
    liabilities_cents: int,
) -> dict[str, int | dict[str, int]]:
    """Transparent 0–100 financial health score with exact component breakdown."""
    savings_pts = int(round(max(0.0, min(30.0, savings_rate_pct * 1.2))))
    runway_pts = int(round(max(0.0, min(25.0, (runway_months / 6.0) * 25.0))))
    dti_pts = int(round(max(0.0, min(25.0, max(0.0, (50.0 - dti_pct) / 50.0) * 25.0))))
    if assets_cents > 0:
        ratio = min(1.0, max(0.0, liabilities_cents / assets_cents))
        solvency_pts = int(round((1.0 - ratio) * 20.0))
    else:
        solvency_pts = 0
    total = min(100, savings_pts + runway_pts + dti_pts + solvency_pts)
    return {
        "score": total,
        "components": {
            "savings_rate": savings_pts,
            "emergency_runway": runway_pts,
            "debt_to_income": dti_pts,
            "solvency": solvency_pts,
        },
    }


def compute_debt_payoff_schedule(
    debts: list[dict],
    extra_monthly_cents: int = 0,
    strategy: str = "avalanche",
    max_months: int = 360,
) -> dict:
    """Deterministic monthly amortization comparing Avalanche (high APR) vs Snowball (low balance)."""
    if strategy not in {"avalanche", "snowball"}:
        raise ValueError("strategy must be 'avalanche' or 'snowball'")

    working = [
        {
            "id": d["id"],
            "name": d["name"],
            "balance_cents": int(d["balance_cents"]),
            "apr_bps": int(d["apr_bps"]),
            "min_payment_cents": int(d["min_payment_cents"]),
            "paid_off_month": None,
            "interest_paid_cents": 0,
        }
        for d in debts
        if int(d["balance_cents"]) > 0
    ]

    if not working:
        return {"strategy": strategy, "months": 0, "total_interest_cents": 0, "total_interest": 0.0, "timeline": [], "debts": []}

    timeline: list[dict] = []
    total_interest_cents = 0
    month = 0

    for month in range(1, max_months + 1):
        ordered = sorted(
            [w for w in working if w["balance_cents"] > 0],
            key=(lambda x: (-x["apr_bps"], x["balance_cents"]))
            if strategy == "avalanche"
            else (lambda x: (x["balance_cents"], -x["apr_bps"])),
        )
        if not ordered:
            month -= 1
            break

        # 1. Accrue monthly interest using exact Decimal rounded to integer cents
        for w in ordered:
            monthly_rate = bps_to_rate(w["apr_bps"]) / Decimal("12")
            interest = int((Decimal(w["balance_cents"]) * monthly_rate).quantize(Decimal("1"), rounding=ROUND_HALF_UP))
            w["balance_cents"] += interest
            w["interest_paid_cents"] += interest
            total_interest_cents += interest

        # 2. Pay minimums + cascade extra payment to top priority target
        extra_pool = max(0, int(extra_monthly_cents))
        for w in ordered:
            min_due = min(w["balance_cents"], w["min_payment_cents"])
            w["balance_cents"] -= min_due
            if w["balance_cents"] == 0 and w["paid_off_month"] is None:
                w["paid_off_month"] = month

        for w in ordered:
            if extra_pool <= 0:
                break
            if w["balance_cents"] <= 0:
                continue
            applied = min(w["balance_cents"], extra_pool)
            w["balance_cents"] -= applied
            extra_pool -= applied
            if w["balance_cents"] == 0 and w["paid_off_month"] is None:
                w["paid_off_month"] = month

        remaining_total = sum(w["balance_cents"] for w in working)
        if month == 1 or month % 3 == 0 or remaining_total == 0:
            timeline.append({
                "month": month,
                "remaining_balance_cents": remaining_total,
                "remaining_balance": cents_to_float(remaining_total),
            })

        if remaining_total == 0:
            break

    return {
        "strategy": strategy,
        "months": month,
        "total_interest_cents": total_interest_cents,
        "total_interest": cents_to_float(total_interest_cents),
        "timeline": timeline,
        "debts": [
            {
                "id": w["id"],
                "name": w["name"],
                "paid_off_month": w["paid_off_month"],
                "interest_paid_cents": w["interest_paid_cents"],
                "interest_paid": cents_to_float(w["interest_paid_cents"]),
            }
            for w in working
        ],
    }


def compute_savings_goal_projection(target_cents: int, current_cents: int, monthly_cents: int) -> dict:
    remaining = max(0, int(target_cents) - int(current_cents))
    progress_pct = (
        float(min(Decimal("100"), ((Decimal(current_cents) / Decimal(target_cents)) * Decimal("100")).quantize(Decimal("0.1"))))
        if target_cents > 0
        else 0.0
    )
    if remaining == 0:
        months_to_goal = 0
    elif monthly_cents <= 0:
        months_to_goal = None
    else:
        months_to_goal = int((Decimal(remaining) / Decimal(monthly_cents)).to_integral_value(rounding=ROUND_HALF_UP))
        if months_to_goal * monthly_cents < remaining:
            months_to_goal += 1
    return {
        "target_cents": int(target_cents),
        "current_cents": int(current_cents),
        "remaining_cents": remaining,
        "progress_pct": progress_pct,
        "months_to_goal": months_to_goal,
    }


def compute_compound_projection(
    starting_cents: int,
    monthly_contribution_cents: int,
    annual_return_pct: Decimal | float | str,
    annual_inflation_pct: Decimal | float | str,
    years: int,
) -> list[dict]:
    """Compound annual growth with exact nominal and inflation-adjusted real balances."""
    nominal_rate = Decimal(str(annual_return_pct)) / Decimal("100")
    inflation_rate = Decimal(str(annual_inflation_pct)) / Decimal("100")
    monthly_nominal = nominal_rate / Decimal("12")

    balance = Decimal(int(starting_cents))
    points: list[dict] = []

    for year in range(0, max(0, int(years)) + 1):
        deflator = (Decimal("1") + inflation_rate) ** year
        real_cents = int((balance / deflator).quantize(Decimal("1"), rounding=ROUND_HALF_UP))
        nom_cents = int(balance.quantize(Decimal("1"), rounding=ROUND_HALF_UP))
        points.append({
            "year": year,
            "nominal_cents": nom_cents,
            "real_cents": real_cents,
            "nominal": cents_to_float(nom_cents),
            "real": cents_to_float(real_cents),
        })
        if year < years:
            for _ in range(12):
                balance = balance * (Decimal("1") + monthly_nominal) + Decimal(int(monthly_contribution_cents))

    return points


def compute_retirement_scenario(
    starting_cents: int,
    monthly_contribution_cents: int,
    current_age: int,
    retirement_age: int,
    annual_return_pct: float = 7.0,
    annual_inflation_pct: float = 2.5,
    safe_withdrawal_pct: float = 4.0,
) -> dict:
    years = max(0, int(retirement_age) - int(current_age))
    curve = compute_compound_projection(
        starting_cents=starting_cents,
        monthly_contribution_cents=monthly_contribution_cents,
        annual_return_pct=annual_return_pct,
        annual_inflation_pct=annual_inflation_pct,
        years=years,
    )
    final_pt = curve[-1]
    swr = Decimal(str(safe_withdrawal_pct)) / Decimal("100")
    annual_nominal_income_cents = int((Decimal(final_pt["nominal_cents"]) * swr).quantize(Decimal("1"), rounding=ROUND_HALF_UP))
    annual_real_income_cents = int((Decimal(final_pt["real_cents"]) * swr).quantize(Decimal("1"), rounding=ROUND_HALF_UP))
    return {
        "years": years,
        "projected_nominal_cents": final_pt["nominal_cents"],
        "projected_real_cents": final_pt["real_cents"],
        "projected_nominal": final_pt["nominal"],
        "projected_real": final_pt["real"],
        "annual_safe_income_nominal": cents_to_float(annual_nominal_income_cents),
        "annual_safe_income_real": cents_to_float(annual_real_income_cents),
        "curve": curve,
    }


def compute_cash_flow_forecast(
    starting_cash_cents: int,
    monthly_income_cents: int,
    monthly_expenses_cents: int,
    months: int = 12,
) -> list[dict]:
    """Deterministic rolling cash-flow runway forecast."""
    cash = int(starting_cash_cents)
    monthly_delta = int(monthly_income_cents) - int(monthly_expenses_cents)
    forecast: list[dict] = []
    for m in range(1, max(1, int(months)) + 1):
        cash += monthly_delta
        forecast.append({
            "month": m,
            "projected_cash_cents": cash,
            "projected_cash": cents_to_float(cash),
            "shortage_risk": cash < 0,
        })
    return forecast


def compute_monthly_loan_payment_cents(principal_cents: int, apr_bps: int, term_months: int) -> int:
    """Standard amortizing loan payment computed with high-precision Decimal."""
    if principal_cents <= 0 or term_months <= 0:
        return 0
    if apr_bps <= 0:
        return int((Decimal(principal_cents) / Decimal(term_months)).quantize(Decimal("1"), rounding=ROUND_HALF_UP))
    r = bps_to_rate(apr_bps) / Decimal("12")
    n = term_months
    factor = (Decimal("1") + r) ** n
    payment = Decimal(principal_cents) * (r * factor) / (factor - Decimal("1"))
    return int(payment.quantize(Decimal("1"), rounding=ROUND_HALF_UP))
