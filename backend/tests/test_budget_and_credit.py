"""Automated unit tests for Customizable 50/30/20 Budget Allocation & Credit Intelligence."""

import pytest

from app.budget_allocation import (
    allocate_cents_exact,
    evaluate_allocation_plan,
    normalize_income_to_monthly_cents,
    validate_percentages,
)
from app.credit_intelligence import (
    VERIFIED_CITATIONS,
    calculate_fcra_deadline,
    can_mark_dispute_resolved,
    csv_safe_cell,
    mask_sensitive_identifiers,
    validate_metro2_mode_b,
)


def test_standard_50_30_20_exact():
    res = allocate_cents_exact(500_000, 50, 30, 20)
    assert res == {"needs_cents": 250_000, "wants_cents": 150_000, "savings_debt_cents": 100_000}


def test_odd_cent_exact_reconciliation():
    # $100.01 split 33.33 / 33.33 / 33.34 must sum exactly to 10,001 cents
    res = allocate_cents_exact(10_001, 33.33, 33.33, 33.34)
    assert sum(res.values()) == 10_001


def test_invalid_percentages_rejected():
    with pytest.raises(ValueError):
        validate_percentages(50, 30, 19)
    with pytest.raises(ValueError):
        validate_percentages(-5, 55, 50)


def test_income_frequency_normalization():
    assert normalize_income_to_monthly_cents(2000, "semimonthly") == 400_000
    assert normalize_income_to_monthly_cents(2000, "biweekly") == 433_333
    assert normalize_income_to_monthly_cents(1000, "weekly") == 433_333


def test_insufficient_income_triggers_recovery():
    plan = evaluate_allocation_plan(300_000, 350_000, 50, 30, 20)
    assert plan["insufficient_household_income"] is True
    assert plan["recovery_engine_recommended"] is True
    assert plan["reconciled"] is True


def test_fcra_deadline_requires_trigger_date():
    assert calculate_fcra_deadline(None)["started"] is False
    std = calculate_fcra_deadline("2026-12-01")
    assert std["due_date"] == "2026-12-31"
    ext = calculate_fcra_deadline("2026-12-01", extension_applied=True)
    assert ext["due_date"] == "2027-01-15"
    free = calculate_fcra_deadline("2026-12-01", is_free_annual_report=True)
    assert free["due_date"] == "2027-01-15"
    id_block = calculate_fcra_deadline("2026-12-07", letter_type="identity_theft_block")
    assert id_block["due_date"] == "2026-12-11"


def test_dispute_resolution_requires_verification():
    assert can_mark_dispute_resolved(False, None) is False
    assert can_mark_dispute_resolved(False, "2026-12-15") is False
    assert can_mark_dispute_resolved(True, "2026-12-15") is True


def test_metro2_mode_b_gating_and_verified_citations():
    assert validate_metro2_mode_b(False)["allowed"] is False
    assert validate_metro2_mode_b(True)["allowed"] is True
    assert "15 U.S.C. § 1681i" in VERIFIED_CITATIONS
    assert "12 CFR § 1022.43" in VERIFIED_CITATIONS


def test_csv_formula_injection_and_redaction():
    assert csv_safe_cell("=CMD|' /C calc'!A0").startswith("\"'=")
    assert "123-45-6789" not in mask_sensitive_identifiers("SSN 123-45-6789")
    assert "123456789012" not in mask_sensitive_identifiers("Account 123456789012")
