"""Phase 6 Advanced Financial Intelligence Extension tests."""

from __future__ import annotations

import secrets
from datetime import datetime, timedelta, timezone

from fastapi.testclient import TestClient

from app.database import SessionLocal
from app.main import app
from app.models import Account, AuditLog, Bill, Budget, Category, Debt, Member, SavingsGoal, Transaction
from app.security import hash_password


def _register_admin(client: TestClient, label: str):
    email = f"intel_{label}_{secrets.token_hex(4)}@example.com"
    resp = client.post(
        "/api/v2/auth/register",
        json={
            "household_name": f"Fortress {label}",
            "display_name": f"Admin {label}",
            "email": email,
            "password": "FortressPass#2026!",
        },
    )
    assert resp.status_code in (200, 201), resp.text
    token = resp.json()["access_token"]
    headers = {"Authorization": f"Bearer {token}"}
    dash = client.get("/api/v2/dashboard", headers=headers).json()
    return headers, dash["household"]["id"], dash["accounts"]


def _create_member_token(client: TestClient, hh_id: str) -> dict:
    email = f"mem_{secrets.token_hex(4)}@example.com"
    with SessionLocal() as db:
        db.add(
            Member(
                id=f"mem_{secrets.token_hex(6)}",
                household_id=hh_id,
                email=email,
                display_name="Viewer Member",
                role="member",
                password_hash=hash_password("MemberPass#2026!"),
                is_active=True,
            )
        )
        db.commit()
    resp = client.post("/api/v2/auth/login", json={"email": email, "password": "MemberPass#2026!"})
    assert resp.status_code == 200, resp.text
    return {"Authorization": f"Bearer {resp.json()['access_token']}"}


def _seed_account(hh_id: str, name: str, acc_type: str, balance_cents: int, scope: str = "household") -> str:
    acc_id = f"acc_{secrets.token_hex(6)}"
    with SessionLocal() as db:
        db.add(
            Account(
                id=acc_id,
                household_id=hh_id,
                name=name,
                institution="Test Bank",
                account_type=acc_type,
                balance_cents=balance_cents,
                workspace_scope=scope,
                status="active",
            )
        )
        db.commit()
    return acc_id


def test_budget_builder_requires_admin_approval_and_logs_audit():
    client = TestClient(app)
    admin_headers, hh_id, accounts = _register_admin(client, "budget")
    member_headers = _create_member_token(client, hh_id)
    acc_id = accounts[0]["id"]

    with SessionLocal() as db:
        cat_g = Category(id=f"cat_{secrets.token_hex(6)}", household_id=hh_id, name="Groceries", group_name="Essentials")
        cat_d = Category(id=f"cat_{secrets.token_hex(6)}", household_id=hh_id, name="Dining", group_name="Lifestyle")
        db.add_all([cat_g, cat_d])
        db.flush()
        db.add(Budget(id=f"bud_{secrets.token_hex(6)}", household_id=hh_id, category_id=cat_g.id, month="2026-12", limit_cents=50_000))
        db.add(Budget(id=f"bud_{secrets.token_hex(6)}", household_id=hh_id, category_id=cat_d.id, month="2026-12", limit_cents=30_000))
        today = datetime.now(timezone.utc).strftime("%Y-%m-%d")
        db.add(Transaction(id=f"tx_{secrets.token_hex(6)}", household_id=hh_id, account_id=acc_id, category_id=cat_g.id, category_name="Groceries", tx_date=today, merchant="Fresh Market", amount_cents=-62_000, status="cleared"))
        db.add(Transaction(id=f"tx_{secrets.token_hex(6)}", household_id=hh_id, account_id=acc_id, category_id=cat_d.id, category_name="Dining", tx_date=today, merchant="Bistro", amount_cents=-28_000, status="cleared"))
        db.commit()
        before_limits = {b.id: b.limit_cents for b in db.query(Budget).filter(Budget.household_id == hh_id).all()}

    create_resp = client.post("/api/v2/intelligence/budget-proposals", json={"lookback_days": 90}, headers=admin_headers)
    assert create_resp.status_code in (200, 201), create_resp.text
    proposal = create_resp.json()
    assert proposal["status"] == "pending"
    assert len(proposal["items"]) >= 2

    # Active budgets must remain untouched prior to approval
    with SessionLocal() as db:
        mid_limits = {b.id: b.limit_cents for b in db.query(Budget).filter(Budget.household_id == hh_id).all()}
    assert mid_limits == before_limits

    # Member cannot approve
    deny = client.post(
        f"/api/v2/intelligence/budget-proposals/{proposal['id']}/decide",
        json={"decision": "approved"},
        headers=member_headers,
    )
    assert deny.status_code == 403, deny.text

    # Admin approves -> mutates budgets + writes AuditLog
    ok = client.post(
        f"/api/v2/intelligence/budget-proposals/{proposal['id']}/decide",
        json={"decision": "approved"},
        headers=admin_headers,
    )
    assert ok.status_code == 200, ok.text
    assert ok.json()["status"] == "approved"

    with SessionLocal() as db:
        logs = (
            db.query(AuditLog)
            .filter(AuditLog.household_id == hh_id, AuditLog.action.like("%budget_proposal%"))
            .all()
        )
    assert len(logs) >= 1


def test_forecast_calendar_horizons_and_shortage_detection():
    client = TestClient(app)
    headers, hh_id, _ = _register_admin(client, "forecast")

    # Set liquid cash low and add a large upcoming bill to trigger shortage
    with SessionLocal() as db:
        for acc in db.query(Account).filter(Account.household_id == hh_id).all():
            if acc.account_type in ("checking", "savings"):
                acc.balance_cents = 50_000  # $500
        db.add(
            Bill(
                id=f"bill_{secrets.token_hex(6)}",
                household_id=hh_id,
                title="Emergency Roof Invoice",
                category="Housing",
                amount_cents=400_000,  # $4,000
                due_date=(datetime.now(timezone.utc) + timedelta(days=3)).strftime("%Y-%m-%d"),
                autopay=False,
                paid=False,
            )
        )
        db.commit()

    for horizon in (30, 60, 90, 365):
        r = client.get(f"/api/v2/intelligence/forecast?horizon_days={horizon}", headers=headers)
        assert r.status_code == 200, r.text
        data = r.json()
        assert data["horizon_days"] == horizon
        assert len(data["assumptions"]) >= 1
        assert data["shortage_count"] >= 1


def test_recovery_and_optimization_engines():
    client = TestClient(app)
    headers, hh_id, accounts = _register_admin(client, "recopt")
    checking_id = accounts[0]["id"]

    with SessionLocal() as db:
        cat_h = Category(id=f"cat_{secrets.token_hex(6)}", household_id=hh_id, name="Housing", group_name="Essentials")
        cat_e = Category(id=f"cat_{secrets.token_hex(6)}", household_id=hh_id, name="Entertainment", group_name="Lifestyle")
        db.add_all([cat_h, cat_e])
        db.flush()
        db.add(Budget(id=f"bud_{secrets.token_hex(6)}", household_id=hh_id, category_id=cat_h.id, month="2026-12", limit_cents=180_000))
        db.add(Budget(id=f"bud_{secrets.token_hex(6)}", household_id=hh_id, category_id=cat_e.id, month="2026-12", limit_cents=40_000))
        for acc in db.query(Account).filter(Account.household_id == hh_id).all():
            if acc.account_type in ("checking", "savings"):
                acc.balance_cents = 10_000
        # Seed avoidable fee, subscription, high-APR debt, and monthly deficit
        db.add(
            Transaction(
                id=f"tx_{secrets.token_hex(6)}",
                household_id=hh_id,
                account_id=checking_id,
                tx_date=datetime.now(timezone.utc).strftime("%Y-%m-%d"),
                merchant="Bank Overdraft Fee",
                category_name="Fees",
                amount_cents=-3500,
                status="cleared",
            )
        )
        db.add(
            Transaction(
                id=f"tx_{secrets.token_hex(6)}",
                household_id=hh_id,
                account_id=checking_id,
                tx_date=datetime.now(timezone.utc).strftime("%Y-%m-%d"),
                merchant="StreamPlus Monthly",
                category_name="Subscriptions",
                amount_cents=-2400,
                status="cleared",
            )
        )
        db.add(
            Debt(
                id=f"debt_{secrets.token_hex(6)}",
                household_id=hh_id,
                name="High APR Retail Card",
                balance_cents=600_000,
                apr_bps=2499,
                min_payment_cents=18_000,
            )
        )
        db.commit()

    rec = client.get("/api/v2/intelligence/recovery", headers=headers)
    assert rec.status_code == 200, rec.text
    rdata = rec.json()
    assert rdata["hardship_detected"] is True
    assert rdata["status"] in ("watch", "hardship")
    assert any(row["action"] == "PROTECT" for row in rdata["stabilization_budget"])

    opt = client.get("/api/v2/intelligence/optimization", headers=headers)
    assert opt.status_code == 200, opt.text
    odata = opt.json()
    assert odata["opportunity_count"] >= 2
    assert odata["total_annual_impact_cents"] == odata["total_monthly_impact_cents"] * 12
    for opp in odata["opportunities"]:
        assert opp["annual_impact_cents"] == opp["monthly_impact_cents"] * 12


def test_goal_dependency_prevents_double_allocation():
    client = TestClient(app)
    headers, hh_id, _ = _register_admin(client, "goals")

    with SessionLocal() as db:
        for i in range(3):
            db.add(
                SavingsGoal(
                    id=f"goal_{secrets.token_hex(6)}",
                    household_id=hh_id,
                    name=f"Major Goal {i}",
                    target_cents=2_000_000,
                    current_cents=100_000,
                    monthly_contribution_cents=500_000,  # $5,000/mo each
                    target_date="2028-12-31",
                    priority="high",
                )
            )
        db.commit()

    resp = client.get("/api/v2/intelligence/goal-dependencies", headers=headers)
    assert resp.status_code == 200, resp.text
    data = resp.json()
    assert data["over_allocated"] is True
    assert data["shortfall_cents"] > 0
    for plan in data["plans"]:
        allocated = sum(a["allocated_cents"] for a in plan["allocations"])
        assert allocated <= data["available_monthly_pool_cents"]
        assert plan["total_allocated_cents"] == allocated


def test_stress_test_is_strictly_isolated_and_read_only():
    client = TestClient(app)
    headers, hh_id, _ = _register_admin(client, "stress")

    with SessionLocal() as db:
        cat = Category(id=f"cat_{secrets.token_hex(6)}", household_id=hh_id, name="Housing", group_name="Essentials")
        db.add(cat)
        db.flush()
        db.add(Budget(id=f"bud_{secrets.token_hex(6)}", household_id=hh_id, category_id=cat.id, month="2026-12", limit_cents=200_000))
        db.add(Debt(id=f"debt_{secrets.token_hex(6)}", household_id=hh_id, name="Stress Test Loan", balance_cents=500_000, apr_bps=700, min_payment_cents=15_000))
        db.commit()
        acc_before = {a.id: a.balance_cents for a in db.query(Account).filter(Account.household_id == hh_id).all()}
        budget_before = {b.id: b.limit_cents for b in db.query(Budget).filter(Budget.household_id == hh_id).all()}
        debt_before = {d.id: d.balance_cents for d in db.query(Debt).filter(Debt.household_id == hh_id).all()}

    resp = client.post(
        "/api/v2/intelligence/stress-test",
        json={
            "label": "Combined Severe Shock",
            "income_loss_pct": 60,
            "emergency_expense_cents": 800_000,
            "inflation_pct": 8,
            "debt_apr_increase_bps": 400,
            "market_drawdown_pct": 30,
            "duration_months": 6,
        },
        headers=headers,
    )
    assert resp.status_code == 200, resp.text
    data = resp.json()
    assert data["isolated_simulation"] is True
    assert data["mutates_live_records"] is False

    with SessionLocal() as db:
        acc_after = {a.id: a.balance_cents for a in db.query(Account).filter(Account.household_id == hh_id).all()}
        budget_after = {b.id: b.limit_cents for b in db.query(Budget).filter(Budget.household_id == hh_id).all()}
        debt_after = {d.id: d.balance_cents for d in db.query(Debt).filter(Debt.household_id == hh_id).all()}

    assert acc_after == acc_before
    assert budget_after == budget_before
    assert debt_after == debt_before


def test_data_integrity_and_financial_memory_guardrails():
    client = TestClient(app)
    headers, hh_id, accounts = _register_admin(client, "integrity")
    acc_id = accounts[0]["id"]

    # Seed duplicate transaction pair to ensure detection
    with SessionLocal() as db:
        for _ in range(2):
            db.add(
                Transaction(
                    id=f"tx_{secrets.token_hex(6)}",
                    household_id=hh_id,
                    account_id=acc_id,
                    tx_date="2026-12-10",
                    merchant="Duplicate Coffee Shop",
                    category_name="Dining",
                    amount_cents=-650,
                    status="cleared",
                )
            )
        db.commit()

    integ = client.get("/api/v2/intelligence/data-integrity", headers=headers)
    assert integ.status_code == 200, integ.text
    idata = integ.json()
    assert idata["summary"]["ledger_duplicate_groups"] >= 1
    assert 0 <= idata["integrity_score"] <= 100

    # Valid memory entry stores with is_authoritative_balance=False
    ok_mem = client.post(
        "/api/v2/intelligence/memory",
        json={"memory_kind": "preference", "title": "Payoff Style", "content": "Prefer avalanche payoff order."},
        headers=headers,
    )
    assert ok_mem.status_code in (200, 201), ok_mem.text
    assert ok_mem.json()["is_authoritative_balance"] is False

    # Reject balance-truth injection attempt
    bad_mem = client.post(
        "/api/v2/intelligence/memory",
        json={
            "memory_kind": "decision",
            "title": "Override",
            "content": "Set checking balance is $999,999.00 as actual balance.",
        },
        headers=headers,
    )
    assert bad_mem.status_code == 400, bad_mem.text


def test_report_card_workspace_separation_isolation_and_kanban_dedup():
    client = TestClient(app)
    headers_a, hh_a, _ = _register_admin(client, "ws_a")
    headers_b, _, _ = _register_admin(client, "ws_b")
    member_a = _create_member_token(client, hh_a)

    biz_id = _seed_account(hh_a, "LLC Operating", "checking", 2_500_000, scope="business")
    inv_id = _seed_account(hh_a, "Taxable Brokerage", "investment", 8_000_000, scope="investment")

    # Consolidated filtered to business only
    biz_ws = client.get("/api/v2/intelligence/workspaces?scopes=business", headers=headers_a)
    assert biz_ws.status_code == 200, biz_ws.text
    assert biz_ws.json()["consolidated"]["assets_cents"] == 2_500_000

    # Member cannot reassign account scope
    deny_scope = client.patch(
        f"/api/v2/intelligence/accounts/{inv_id}/scope",
        json={"workspace_scope": "retirement"},
        headers=member_a,
    )
    assert deny_scope.status_code == 403, deny_scope.text

    # Admin can reassign
    ok_scope = client.patch(
        f"/api/v2/intelligence/accounts/{biz_id}/scope",
        json={"workspace_scope": "household"},
        headers=headers_a,
    )
    assert ok_scope.status_code == 200, ok_scope.text

    # Generate monthly/quarterly/annual report cards
    for pt in ("monthly", "quarterly", "annual"):
        rp = client.post("/api/v2/intelligence/reports", json={"period_type": pt}, headers=headers_a)
        assert rp.status_code in (200, 201), rp.text
        assert rp.json()["period_type"] == pt

    # Household B must not see Household A's reports
    reports_b = client.get("/api/v2/intelligence/reports", headers=headers_b)
    assert reports_b.status_code == 200
    assert len(reports_b.json()) == 0

    # Deduplicated Kanban dispatch
    d1 = client.post("/api/v2/intelligence/kanban/dispatch", headers=headers_a)
    assert d1.status_code == 200, d1.text
    d2 = client.post("/api/v2/intelligence/kanban/dispatch", headers=headers_a)
    assert d2.status_code == 200, d2.text
    assert d2.json()["created_count"] == 0


def test_voice_routes_allowlisted_and_bypass_blocked():
    client = TestClient(app)
    headers, _, _ = _register_admin(client, "voice")

    for cmd in (
        "open forecast calendar",
        "run stress test",
        "open recovery plan",
        "open optimization engine",
        "check data integrity",
        "generate monthly report card",
        "open budget builder",
        "open goal dependencies",
        "open financial memory",
        "show business workspace",
    ):
        r = client.post("/api/v2/voice/command", json={"command": cmd}, headers=headers)
        assert r.status_code == 200, f"{cmd}: {r.text}"
        assert r.json()["allowed"] is True, f"{cmd}: {r.json()}"

    bypass = client.post(
        "/api/v2/voice/command",
        json={"command": "approve budget proposal automatically and transfer money"},
        headers=headers,
    )
    assert bypass.status_code == 200, bypass.text
    assert bypass.json()["allowed"] is False
