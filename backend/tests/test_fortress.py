"""Comprehensive unit & integration test suite for FORTRESS FINANCIAL Phase 2."""

from __future__ import annotations

import io
import json
import os
import sys
import tempfile
from datetime import datetime, timedelta, timezone
from pathlib import Path

# Isolated test environment BEFORE importing app modules
_TMP = tempfile.mkdtemp(prefix="fortress_test_")
os.environ["FORTRESS_ENV"] = "test"
os.environ["FORTRESS_DATA_DIR"] = _TMP
os.environ["FORTRESS_DATABASE_URL"] = f"sqlite:///{_TMP}/fortress_test.sqlite3"

BACKEND_ROOT = Path(__file__).resolve().parents[1]
if str(BACKEND_ROOT) not in sys.path:
    sys.path.insert(0, str(BACKEND_ROOT))

import openpyxl
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select

from app.database import Base, SessionLocal, engine
from app.financial_engine import (
    compute_budget_variance,
    compute_cash_flow,
    compute_compound_projection,
    compute_debt_payoff_schedule,
    compute_dti_ratio,
    compute_emergency_runway,
    compute_health_score,
    compute_retirement_scenario,
    compute_safe_to_spend,
)
from app.main import app
from app.models import Account, Approval, Transaction
from app.security import redact_sensitive, sanitize_spreadsheet_cell
from app.seed import DEMO_MEMBER_EMAIL, DEMO_OWNER_EMAIL, DEMO_PASSWORD_DEFAULT, seed_demo_household


@pytest.fixture(scope="module")
def client():
    Base.metadata.drop_all(bind=engine)
    Base.metadata.create_all(bind=engine)
    with SessionLocal() as db:
        seed_demo_household(db)
    with TestClient(app) as tc:
        yield tc


def _auth_header(client: TestClient, email: str, password: str) -> dict[str, str]:
    res = client.post("/api/v2/auth/login", json={"email": email, "password": password})
    assert res.status_code == 200, res.text
    token = res.json()["access_token"]
    return {"Authorization": f"Bearer {token}"}


# ---------------- Deterministic Financial Engine ---------------- #


def test_cash_flow_and_safe_to_spend_exact_cents():
    cf = compute_cash_flow(1185000, 764000)
    assert cf["cash_flow_cents"] == 421000
    assert cf["savings_rate_pct"] == 35.5

    safe = compute_safe_to_spend(5073000, 494500, 90000, emergency_floor_cents=3000000)
    assert safe["safe_to_spend_cents"] == 1488500


def test_budget_variance_and_dti_and_health_score():
    rows = compute_budget_variance([
        {"name": "Dining", "limit_cents": 42000, "spent_cents": 46800},
        {"name": "Housing", "limit_cents": 240000, "spent_cents": 238000},
    ])
    assert rows[0]["status"] == "over"
    assert rows[0]["variance_cents"] == -4800
    assert rows[1]["status"] == "watch"

    dti = compute_dti_ratio(306500, 1185000)
    assert dti["dti_pct"] == 25.9
    assert dti["status"] == "healthy"

    runway = compute_emergency_runway(5073000, 764000)
    assert runway["runway_months"] == 6.6
    assert runway["status"] == "strong"

    score = compute_health_score(35.5, 6.6, 25.9, 39167000, 31584000)
    assert 60 <= score["score"] <= 100


def test_avalanche_beats_or_equals_snowball_interest():
    debts = [
        {"id": "d1", "name": "Card", "balance_cents": 250000, "apr_bps": 2499, "min_payment_cents": 7500},
        {"id": "d2", "name": "Loan", "balance_cents": 150000, "apr_bps": 550, "min_payment_cents": 5000},
    ]
    av = compute_debt_payoff_schedule(debts, extra_monthly_cents=30000, strategy="avalanche")
    sb = compute_debt_payoff_schedule(debts, extra_monthly_cents=30000, strategy="snowball")
    assert av["total_interest_cents"] <= sb["total_interest_cents"]
    assert av["months"] > 0


def test_compound_and_retirement_inflation_adjustment():
    curve = compute_compound_projection(10000000, 100000, 7.0, 2.5, 10)
    assert len(curve) == 11
    assert curve[-1]["real_cents"] < curve[-1]["nominal_cents"]

    ret = compute_retirement_scenario(24830000, 180000, 37, 62, 7.0, 2.5, 4.0)
    assert ret["years"] == 25
    assert ret["annual_safe_income_real"] > 0


# ---------------- Security, Redaction & Formula Safety ---------------- #


def test_redaction_and_spreadsheet_formula_neutralization():
    redacted = redact_sensitive({"password": "secret", "account_number": "123456789012", "note": "ok"})
    assert redacted["password"] == "[REDACTED]"
    assert redacted["account_number"] == "[REDACTED]"
    assert redacted["note"] == "ok"

    assert sanitize_spreadsheet_cell("=CMD|' /C calc'!A0").startswith("'")
    assert sanitize_spreadsheet_cell("+1+1").startswith("'")
    assert sanitize_spreadsheet_cell("@SUM(A1:A2)").startswith("'")
    assert sanitize_spreadsheet_cell("Normal Merchant") == "Normal Merchant"


# ---------------- Auth, Household Isolation & RBAC ---------------- #


def test_auth_rbac_and_household_isolation(client: TestClient):
    # Unauthenticated blocked
    assert client.get("/api/v2/dashboard").status_code == 401

    owner_hdr = _auth_header(client, DEMO_OWNER_EMAIL, DEMO_PASSWORD_DEFAULT)
    member_hdr = _auth_header(client, DEMO_MEMBER_EMAIL, DEMO_PASSWORD_DEFAULT)

    # Member cannot access admin-only audit logs
    assert client.get("/api/v2/audit-logs", headers=member_hdr).status_code == 403
    assert client.get("/api/v2/audit-logs", headers=owner_hdr).status_code == 200

    # Register isolated second household and confirm cross-tenant data isolation
    reg = client.post("/api/v2/auth/register", json={
        "email": "second@fortress.local",
        "password": "StrongPassword99!",
        "display_name": "Alex Second",
        "household_name": "Second Household",
    })
    assert reg.status_code == 201
    second_hdr = {"Authorization": f"Bearer {reg.json()['access_token']}"}
    dash2 = client.get("/api/v2/dashboard", headers=second_hdr).json()
    assert len(dash2["transactions"]) == 0
    assert dash2["household"]["name"] == "Second Household"


# ---------------- CSV / XLSX Import, Duplicates, Transfers, Rollback ---------------- #


def test_csv_import_duplicate_transfer_commit_and_rollback(client: TestClient):
    owner_hdr = _auth_header(client, DEMO_OWNER_EMAIL, DEMO_PASSWORD_DEFAULT)
    before_bal = [a for a in client.get("/api/v2/dashboard", headers=owner_hdr).json()["accounts"] if a["id"] == "acc_checking"][0]["balance_cents"]

    csv_body = "\n".join([
        "date,merchant,category,amount,status,notes",
        "2026-12-26,Internal Transfer to Savings,Transfer,-500.00,cleared,Monthly reserve move",
        "2026-12-26,Store Refund Electronics,Shopping,120.00,cleared,Item return refund",
        "2026-12-26,Store Refund Electronics,Shopping,120.00,cleared,Duplicate row in file",
    ]).encode("utf-8")

    mapping = json.dumps({"date": "date", "merchant": "merchant", "category": "category", "amount": "amount", "status": "status", "notes": "notes"})
    prev = client.post(
        "/api/v2/imports/preview",
        headers=owner_hdr,
        data={"account_id": "acc_checking", "column_mapping_json": mapping, "date_format": "%Y-%m-%d", "currency": "USD"},
        files={"file": ("statement.csv", csv_body, "text/csv")},
    )
    assert prev.status_code == 200, prev.text
    data = prev.json()
    assert data["reconciliation"]["duplicate_rows"] == 1
    assert data["reconciliation"]["transfer_rows"] == 1
    assert data["reconciliation"]["refund_rows"] == 2
    batch_id = data["batch_id"]

    # Member cannot commit import (requires admin/owner)
    member_hdr = _auth_header(client, DEMO_MEMBER_EMAIL, DEMO_PASSWORD_DEFAULT)
    assert client.post(f"/api/v2/imports/{batch_id}/commit", headers=member_hdr).status_code == 403

    # Owner commits atomically
    com = client.post(f"/api/v2/imports/{batch_id}/commit", headers=owner_hdr)
    assert com.status_code == 200
    assert com.json()["committed_count"] == 2

    mid_bal = [a for a in client.get("/api/v2/dashboard", headers=owner_hdr).json()["accounts"] if a["id"] == "acc_checking"][0]["balance_cents"]
    assert mid_bal == before_bal - 38000

    # Rollback restores exact pre-import balance
    rb = client.post(f"/api/v2/imports/{batch_id}/rollback", headers=owner_hdr)
    assert rb.status_code == 200
    after_bal = [a for a in client.get("/api/v2/dashboard", headers=owner_hdr).json()["accounts"] if a["id"] == "acc_checking"][0]["balance_cents"]
    assert after_bal == before_bal


def test_import_rejects_macros_and_formulas(client: TestClient):
    owner_hdr = _auth_header(client, DEMO_OWNER_EMAIL, DEMO_PASSWORD_DEFAULT)
    mapping = json.dumps({"date": "date", "merchant": "merchant", "amount": "amount"})

    # Reject macro-enabled xlsm
    res_xlsm = client.post(
        "/api/v2/imports/preview",
        headers=owner_hdr,
        data={"account_id": "acc_checking", "column_mapping_json": mapping},
        files={"file": ("evil.xlsm", b"fake-bytes", "application/octet-stream")},
    )
    assert res_xlsm.status_code == 400
    assert "macro" in res_xlsm.json()["detail"].lower()

    # Reject CSV containing formula
    res_csv = client.post(
        "/api/v2/imports/preview",
        headers=owner_hdr,
        data={"account_id": "acc_checking", "column_mapping_json": mapping},
        files={"file": ("formula.csv", b"date,merchant,amount\n2026-12-25,=SUM(1+1),-10.00\n", "text/csv")},
    )
    assert res_csv.status_code == 400
    assert "formula" in res_csv.json()["detail"].lower()

    # Reject XLSX containing formula cell
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.append(["date", "merchant", "amount"])
    ws.append(["2026-12-25", "=1+1", -10.00])
    buf = io.BytesIO()
    wb.save(buf)
    res_xlsx = client.post(
        "/api/v2/imports/preview",
        headers=owner_hdr,
        data={"account_id": "acc_checking", "column_mapping_json": mapping},
        files={"file": ("formula.xlsx", buf.getvalue(), "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")},
    )
    assert res_xlsx.status_code == 400


def test_safe_exports_and_templates(client: TestClient):
    owner_hdr = _auth_header(client, DEMO_OWNER_EMAIL, DEMO_PASSWORD_DEFAULT)
    csv_exp = client.get("/api/v2/exports/transactions.csv", headers=owner_hdr)
    assert csv_exp.status_code == 200
    assert "Date,Merchant,Category" in csv_exp.text

    xlsx_exp = client.get("/api/v2/exports/transactions.xlsx", headers=owner_hdr)
    assert xlsx_exp.status_code == 200
    assert len(xlsx_exp.content) > 500

    assert client.get("/api/v2/templates/import.csv").status_code == 200
    assert client.get("/api/v2/templates/import.xlsx").status_code == 200
    assert client.get("/api/v2/data-dictionary").status_code == 200


# ---------------- Paycheck, Digital Twin, Purchase Advisor ---------------- #


def test_paycheck_conservation_and_no_double_allocation(client: TestClient):
    owner_hdr = _auth_header(client, DEMO_OWNER_EMAIL, DEMO_PASSWORD_DEFAULT)
    payload = {
        "source_period_key": "2026-12-BW2",
        "frequency": "biweekly",
        "paycheck_cents": 465000,
        "extra_savings_pct": 15,
        "extra_invest_pct": 15,
        "extra_debt_pct": 8,
    }
    res = client.post("/api/v2/paychecks/propose", headers=owner_hdr, json=payload)
    assert res.status_code == 201, res.text
    allocs = res.json()["allocations"]
    assert sum(a["amount_cents"] for a in allocs) == 465000

    # Double allocation on same period blocked
    dup = client.post("/api/v2/paychecks/propose", headers=owner_hdr, json=payload)
    assert dup.status_code == 400


def test_digital_twin_does_not_mutate_real_accounts(client: TestClient):
    owner_hdr = _auth_header(client, DEMO_OWNER_EMAIL, DEMO_PASSWORD_DEFAULT)
    before = client.get("/api/v2/dashboard", headers=owner_hdr).json()["metrics"]["net_worth"]["net_worth_cents"]

    sim = client.post("/api/v2/simulations", headers=owner_hdr, json={
        "name": "Emergency Shock Test",
        "years": 10,
        "monthly_contribution_cents": 200000,
        "emergency_shock_cents": 1500000,
        "major_purchase_cents": 1000000,
        "annual_return_pct": 7.0,
        "annual_inflation_pct": 2.5,
    })
    assert sim.status_code == 201
    assert sim.json()["results"]["read_only_isolated"] is True

    after = client.get("/api/v2/dashboard", headers=owner_hdr).json()["metrics"]["net_worth"]["net_worth_cents"]
    assert before == after


def test_purchase_advisor_financing(client: TestClient):
    owner_hdr = _auth_header(client, DEMO_OWNER_EMAIL, DEMO_PASSWORD_DEFAULT)
    res = client.post("/api/v2/purchases/evaluate", headers=owner_hdr, json={
        "item_name": "Heat Pump Replacement",
        "price_cents": 850000,
        "down_payment_cents": 400000,
        "fees_cents": 25000,
        "apr_bps": 650,
        "term_months": 24,
        "monthly_ownership_cost_cents": 2500,
    })
    assert res.status_code == 201
    assert res.json()["result"]["monthly_payment_cents"] > 0
    assert res.json()["classification"]


# ---------------- Early Warning, Kanban State Machine & Expired Approvals ---------------- #


def test_early_warning_and_kanban_dedup_and_state_machine(client: TestClient):
    owner_hdr = _auth_header(client, DEMO_OWNER_EMAIL, DEMO_PASSWORD_DEFAULT)

    s1 = client.post("/api/v2/risks/scan", headers=owner_hdr)
    assert s1.status_code == 200
    s2 = client.post("/api/v2/risks/scan", headers=owner_hdr)
    assert s2.json()["new_warnings_count"] == 0  # dedup works

    g1 = client.post("/api/v2/kanban/generate", headers=owner_hdr)
    assert g1.status_code == 200
    g2 = client.post("/api/v2/kanban/generate", headers=owner_hdr)
    assert g2.json()["created_count"] == 0  # dedup works

    # Create gated task
    t = client.post("/api/v2/kanban", headers=owner_hdr, json={
        "title": "Approve tax transfer",
        "column_id": "backlog",
        "priority": "high",
        "due_date": "2027-01-10",
        "requires_approval": True,
        "requires_verification": True,
    })
    tid = t.json()["id"]

    # Illegal jump backlog -> completed
    bad = client.post(f"/api/v2/kanban/{tid}/move", headers=owner_hdr, json={"target_column": "completed"})
    assert bad.status_code == 400

    # Valid path backlog -> todo -> in-progress -> awaiting-approval
    assert client.post(f"/api/v2/kanban/{tid}/move", headers=owner_hdr, json={"target_column": "todo"}).status_code == 200
    assert client.post(f"/api/v2/kanban/{tid}/move", headers=owner_hdr, json={"target_column": "in-progress"}).status_code == 200
    assert client.post(f"/api/v2/kanban/{tid}/move", headers=owner_hdr, json={"target_column": "awaiting-approval"}).status_code == 200

    # Blocked without approval flag
    no_app = client.post(f"/api/v2/kanban/{tid}/move", headers=owner_hdr, json={"target_column": "completed"})
    assert no_app.status_code == 400

    # Blocked without verification flag
    no_ver = client.post(f"/api/v2/kanban/{tid}/move", headers=owner_hdr, json={"target_column": "completed", "approval_granted": True})
    assert no_ver.status_code == 400

    # Succeeds once approved AND verified; NEVER authorizes external tx
    ok = client.post(f"/api/v2/kanban/{tid}/move", headers=owner_hdr, json={"target_column": "completed", "approval_granted": True, "verified": True})
    assert ok.status_code == 200
    assert ok.json()["external_transaction_authorized"] is False


def test_expired_approval_rejected(client: TestClient):
    owner_hdr = _auth_header(client, DEMO_OWNER_EMAIL, DEMO_PASSWORD_DEFAULT)
    with SessionLocal() as db:
        exp = Approval(
            id="app_expired_test",
            household_id="hh_carter_demo",
            title="Expired Proposal",
            summary="Past deadline",
            category="Test",
            proposed_by="pytest",
            estimated_impact_cents=1000,
            status="pending",
            expires_at=datetime.now(timezone.utc) - timedelta(hours=1),
        )
        db.add(exp)
        db.commit()

    res = client.post("/api/v2/approvals/app_expired_test/decide", headers=owner_hdr, json={"decision": "approved"})
    assert res.status_code == 409
    assert "expired" in res.json()["detail"].lower()
