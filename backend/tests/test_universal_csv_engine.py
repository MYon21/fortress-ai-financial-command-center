"""Unit tests for FORTRESS FINANCIAL Universal Financial CSV Decimal parity engine."""

from __future__ import annotations

import sys
import unittest
from decimal import Decimal
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from app.universal_csv_engine import (
    HoldingRecord,
    RetirementAccountRecord,
    RetirementAssumptions,
    SUPPORTED_RETIREMENT_ACCOUNT_TYPES,
    build_safe_csv,
    compute_portfolio_metrics,
    compute_retirement_projections,
    contains_formula_hazard,
    filter_visible_holdings,
    filter_visible_retirement_accounts,
    is_duplicate_holding,
    is_duplicate_retirement_account,
    neutralize_csv_cell,
    normalize_date,
    parse_and_validate_csv,
    parse_numeric_value,
    round_shares,
)


class UniversalCsvEngineTests(unittest.TestCase):
    def test_valid_csv_and_alternate_delimiters(self) -> None:
        raw = "date;merchant;amount\n2026-12-01;Fresh Market;-184.50\n2026-12-02;Payroll;2800.00\n".encode("utf-8")
        res = parse_and_validate_csv(raw, "bank.csv", required_headers=["date", "merchant", "amount"])
        self.assertEqual(res["delimiter"], ";")
        self.assertEqual(res["row_count"], 2)
        self.assertEqual(res["rows"][0]["amount"], "-184.50")

    def test_utf8_bom_and_missing_header_detection(self) -> None:
        bom_csv = "\ufeffticker,shares,market_value\nVTI,12.345678,3400.12\n".encode("utf-8")
        res = parse_and_validate_csv(bom_csv, "holdings.csv", required_headers=["ticker", "shares", "market_value"])
        self.assertEqual(res["encoding"], "utf-8-bom")
        self.assertEqual(round_shares(res["rows"][0]["shares"]), Decimal("12.345678"))

        with self.assertRaises(ValueError):
            parse_and_validate_csv(bom_csv, "holdings.csv", required_headers=["ticker", "cost_basis"])

    def test_blocks_macro_files_and_empty_or_malformed_uploads(self) -> None:
        with self.assertRaises(ValueError):
            parse_and_validate_csv(b"dummy", "statement.xlsm")
        with self.assertRaises(ValueError):
            parse_and_validate_csv(b"", "empty.csv")
        with self.assertRaises(ValueError):
            parse_and_validate_csv(b"abc\x00def", "binary.csv")

    def test_formula_injection_blocked_on_import_and_neutralized_on_export(self) -> None:
        evil = "merchant,amount\n=cmd|' /C calc'!A0,10.00\n".encode("utf-8")
        with self.assertRaises(ValueError):
            parse_and_validate_csv(evil, "evil.csv", required_headers=["merchant", "amount"])

        # Negative numbers must NOT be treated as formulas
        self.assertFalse(contains_formula_hazard("-184.50"))
        self.assertFalse(contains_formula_hazard("+250.00"))
        self.assertTrue(contains_formula_hazard("=SUM(A1:A5)"))
        self.assertTrue(contains_formula_hazard("@importxml"))
        self.assertTrue(contains_formula_hazard("+cmd|calc"))

        csv_out = build_safe_csv(["label", "amount"], [["=1+1", -42.75], ["@bad", 100]])
        self.assertIn("'=1+1", csv_out)
        self.assertIn("'@bad", csv_out)
        self.assertIn("-42.75", csv_out)
        self.assertEqual(neutralize_csv_cell(Decimal("-19.99")), "-19.99")

    def test_date_normalization_and_numeric_parsing(self) -> None:
        self.assertEqual(normalize_date("12/24/2026", "MM/DD/YYYY"), "2026-12-24")
        self.assertEqual(normalize_date("24/12/2026", "DD/MM/YYYY"), "2026-12-24")
        self.assertEqual(normalize_date("2026/12/24", "YYYY/MM/DD"), "2026-12-24")
        self.assertIsNone(normalize_date("2026-99-99", "YYYY-MM-DD"))
        self.assertEqual(parse_numeric_value("($1,234.56)"), Decimal("-1234.56"))
        self.assertEqual(parse_numeric_value("$3,400.12"), Decimal("3400.12"))

    def test_portfolio_metrics_cash_vs_securities_missing_basis_stale_and_dividends(self) -> None:
        holdings = [
            HoldingRecord(
                account_alias="Taxable",
                ticker="VTI",
                asset_class="US Equity",
                quantity=Decimal("10.123456"),
                market_value=Decimal("2800.00"),
                cost_basis=Decimal("2200.00"),
                valuation_date="2026-12-20",
                dividend_income=Decimal("42.50"),
                annual_yield=Decimal("1.50"),
                contributions=Decimal("500.00"),
                fees=Decimal("3.25"),
                allocation_target=Decimal("60"),
            ),
            HoldingRecord(
                account_alias="Taxable",
                ticker="SPAXX",
                asset_class="Cash Reserve",
                quantity=Decimal("1000.000000"),
                market_value=Decimal("1000.00"),
                cost_basis=None,  # Missing cost basis must NEVER be fabricated
                valuation_date="2026-10-01",  # Stale >30 days vs 2026-12-27
                is_cash_position=True,
                interest_income=Decimal("4.10"),
                allocation_target=Decimal("20"),
            ),
        ]
        m = compute_portfolio_metrics(holdings, today_iso="2026-12-27")
        self.assertEqual(m["total_value"], Decimal("3800.00"))
        self.assertEqual(m["securities_value"], Decimal("2800.00"))
        self.assertEqual(m["cash_value"], Decimal("1000.00"))
        # Cost basis only sums matched holdings; unrealized gain only compares matched MV - matched basis
        self.assertEqual(m["total_cost_basis"], Decimal("2200.00"))
        self.assertEqual(m["unrealized_gain"], Decimal("600.00"))
        self.assertEqual(m["holdings_missing_cost_basis"], 1)
        self.assertEqual(m["holdings_stale_count"], 1)
        self.assertEqual(m["actual_dividend_income"], Decimal("42.50"))
        self.assertEqual(m["actual_interest_income"], Decimal("4.10"))
        self.assertEqual(m["contributions"], Decimal("500.00"))
        self.assertEqual(m["fees"], Decimal("3.25"))
        self.assertEqual(m["data_status"], "stale")

    def test_all_missing_cost_basis_returns_none(self) -> None:
        holdings = [
            HoldingRecord(
                account_alias="Brokerage",
                ticker="VXUS",
                asset_class="Intl Equity",
                quantity=Decimal("5"),
                market_value=Decimal("300.00"),
                cost_basis=None,
                valuation_date="2026-12-25",
            )
        ]
        m = compute_portfolio_metrics(holdings, today_iso="2026-12-27")
        self.assertIsNone(m["total_cost_basis"])
        self.assertIsNone(m["unrealized_gain"])
        self.assertIsNone(m["unrealized_gain_pct"])
        self.assertEqual(m["data_status"], "provisional")

    def test_retirement_projections_all_scenarios_and_account_types(self) -> None:
        self.assertEqual(len(SUPPORTED_RETIREMENT_ACCOUNT_TYPES), 9)
        res = compute_retirement_projections(
            RetirementAssumptions(
                current_age=35,
                target_retirement_age=65,
                starting_portfolio=Decimal("195000"),
                monthly_contribution=Decimal("1800"),
                employer_match_monthly=Decimal("400"),
                annual_contribution_growth_pct=Decimal("2"),
                annual_return_pct=Decimal("7"),
                inflation_pct=Decimal("2.5"),
                annual_investment_fees_pct=Decimal("0.15"),
                withdrawal_rate_pct=Decimal("4"),
                desired_retirement_income_annual=Decimal("90000"),
                other_expected_income_annual=Decimal("24000"),
            )
        )
        self.assertEqual(res["years_to_retirement"], 30)
        self.assertLess(res["conservative_final"], res["baseline_final"])
        self.assertLess(res["baseline_final"], res["optimistic_final"])
        self.assertLess(res["inflation_adjusted_final"], res["baseline_final"])
        self.assertGreater(res["estimated_investment_growth"], Decimal("0"))
        self.assertEqual(res["effective_net_return_pct"], Decimal("6.85"))
        self.assertIn("Hypothetical projection", res["disclosure"])

    def test_duplicate_detection_and_demo_production_isolation(self) -> None:
        demo_h = HoldingRecord(
            account_alias="Demo Brokerage",
            ticker="VTI",
            asset_class="US Equity",
            quantity=Decimal("10"),
            market_value=Decimal("2750.00"),
            valuation_date="2026-12-20",
            data_status="demo",
        )
        prod_h = HoldingRecord(
            account_alias="Real Brokerage",
            ticker="BND",
            asset_class="Bonds",
            quantity=Decimal("20"),
            market_value=Decimal("1460.00"),
            valuation_date="2026-12-20",
            data_status="verified",
        )
        self.assertTrue(is_duplicate_holding([demo_h], demo_h))
        self.assertFalse(is_duplicate_holding([demo_h], prod_h))
        self.assertEqual(len(filter_visible_holdings([demo_h, prod_h], "demo")), 2)
        self.assertEqual(filter_visible_holdings([demo_h, prod_h], "production"), [prod_h])

        demo_r = RetirementAccountRecord(
            account_alias="Employer 401(k)",
            account_type="401(k)",
            statement_date="2026-12-20",
            balance=Decimal("125000.00"),
            data_status="demo",
        )
        prod_r = RetirementAccountRecord(
            account_alias="Roth IRA",
            account_type="Roth IRA",
            statement_date="2026-12-20",
            balance=Decimal("42000.00"),
            data_status="verified",
        )
        self.assertTrue(is_duplicate_retirement_account([demo_r], demo_r))
        self.assertFalse(is_duplicate_retirement_account([demo_r], prod_r))
        self.assertEqual(filter_visible_retirement_accounts([demo_r, prod_r], "production"), [prod_r])

    def test_export_and_reimport_reconciliation(self) -> None:
        headers = ["date", "merchant", "amount"]
        rows = [["2026-12-01", "Whole Foods", "-123.45"], ["2026-12-02", "Employer", "3000.00"]]
        exported = build_safe_csv(headers, rows)
        reimported = parse_and_validate_csv(exported.encode("utf-8"), "roundtrip.csv", required_headers=headers)
        self.assertEqual(reimported["row_count"], 2)
        self.assertEqual(parse_numeric_value(reimported["rows"][0]["amount"]), Decimal("-123.45"))
        self.assertEqual(parse_numeric_value(reimported["rows"][1]["amount"]), Decimal("3000.00"))


if __name__ == "__main__":
    unittest.main()
