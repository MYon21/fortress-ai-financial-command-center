"""Idempotent fictional Fortress Family Household seed data for isolated dev/test DBs."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone

from sqlalchemy import select
from sqlalchemy.orm import Session

from .models import (
    Account,
    Approval,
    Asset,
    Bill,
    Budget,
    Category,
    Debt,
    Household,
    KanbanComment,
    KanbanTask,
    Liability,
    Member,
    NetWorthSnapshot,
    SavingsGoal,
    SinkingFund,
    Transaction,
)
from .security import hash_password

DEMO_HOUSEHOLD_ID = "hh_carter_demo"
DEMO_OWNER_EMAIL = "owner@fortress.local"
DEMO_MEMBER_EMAIL = "member@fortress.local"
DEMO_PASSWORD_DEFAULT = "FortressDemo2026!"


def seed_demo_household(db: Session) -> Household:
    """Seed fictional demo household once; idempotent on subsequent calls."""
    existing = db.get(Household, DEMO_HOUSEHOLD_ID)
    if existing:
        return existing

    now = datetime.now(timezone.utc)
    hh = Household(
        id=DEMO_HOUSEHOLD_ID,
        name="Fortress Family Household (SQLite Demo)",
        currency="USD",
        is_demo=True,
        emergency_stop_active=False,
        manual_control_active=True,
        schema_version=2,
    )
    db.add(hh)
    db.flush()

    owner = Member(
        id="mem_maya",
        household_id=DEMO_HOUSEHOLD_ID,
        email=DEMO_OWNER_EMAIL,
        display_name="Maya Carter",
        role="owner",
        password_hash=hash_password(DEMO_PASSWORD_DEFAULT),
    )
    member = Member(
        id="mem_daniel",
        household_id=DEMO_HOUSEHOLD_ID,
        email=DEMO_MEMBER_EMAIL,
        display_name="Daniel Carter",
        role="member",
        password_hash=hash_password(DEMO_PASSWORD_DEFAULT),
    )
    db.add_all([owner, member])

    cat_specs = [
        ("cat_housing", "Housing", "Essentials", "#00D9FF", True, False),
        ("cat_groceries", "Groceries", "Essentials", "#007BFF", True, False),
        ("cat_childcare", "Childcare", "Essentials", "#8B5CF6", True, False),
        ("cat_utilities", "Utilities", "Essentials", "#00D9FF", True, False),
        ("cat_dining", "Dining", "Lifestyle", "#FF355E", False, False),
        ("cat_transport", "Transport", "Essentials", "#FFD166", True, False),
        ("cat_subs", "Subscriptions", "Lifestyle", "#8B5CF6", False, False),
        ("cat_salary", "Salary", "Income", "#B6FF00", False, True),
    ]
    for cid, name, group, color, ess, inc in cat_specs:
        db.add(Category(id=cid, household_id=DEMO_HOUSEHOLD_ID, name=name, group_name=group, color=color, is_essential=ess, is_income=inc))
    db.flush()

    db.add_all([
        Account(id="acc_checking", household_id=DEMO_HOUSEHOLD_ID, name="Household Checking", institution="Fixture Bank", account_type="checking", balance_cents=1428000, last_synced_at=now),
        Account(id="acc_hys", household_id=DEMO_HOUSEHOLD_ID, name="High-Yield Reserve", institution="Fixture Savings", account_type="savings", balance_cents=3645000, apr_bps=435, last_synced_at=now),
        Account(id="acc_brokerage", household_id=DEMO_HOUSEHOLD_ID, name="Family Index Brokerage", institution="Fixture Custody", account_type="investment", balance_cents=9264000, last_synced_at=now),
        Account(id="acc_retire", household_id=DEMO_HOUSEHOLD_ID, name="Combined 401(k) / IRA", institution="Fixture Retirement", account_type="retirement", balance_cents=24830000, last_synced_at=now),
        Account(id="acc_card", household_id=DEMO_HOUSEHOLD_ID, name="Rewards Card", institution="Fixture Credit", account_type="credit", balance_cents=-214000, credit_limit_cents=1800000, apr_bps=2190, last_synced_at=now),
        Account(id="acc_mortgage", household_id=DEMO_HOUSEHOLD_ID, name="Primary Residence Loan", institution="Fixture Mortgage", account_type="loan", balance_cents=-28450000, apr_bps=525, last_synced_at=now),
    ])
    db.flush()

    period = now.strftime("%Y-%m")
    db.add_all([
        Budget(id="bud_housing", household_id=DEMO_HOUSEHOLD_ID, category_id="cat_housing", month=period, limit_cents=240000),
        Budget(id="bud_groceries", household_id=DEMO_HOUSEHOLD_ID, category_id="cat_groceries", month=period, limit_cents=95000),
        Budget(id="bud_childcare", household_id=DEMO_HOUSEHOLD_ID, category_id="cat_childcare", month=period, limit_cents=120000),
        Budget(id="bud_dining", household_id=DEMO_HOUSEHOLD_ID, category_id="cat_dining", month=period, limit_cents=42000),
        Budget(id="bud_utilities", household_id=DEMO_HOUSEHOLD_ID, category_id="cat_utilities", month=period, limit_cents=34000),
    ])

    db.add_all([
        Transaction(id="tx_01", household_id=DEMO_HOUSEHOLD_ID, account_id="acc_checking", category_id="cat_salary", category_name="Salary", tx_date="2026-12-24", merchant="Greenwood Employer Payroll", amount_cents=465000, status="cleared"),
        Transaction(id="tx_02", household_id=DEMO_HOUSEHOLD_ID, account_id="acc_checking", category_id="cat_salary", category_name="Salary", tx_date="2026-12-10", merchant="Greenwood Employer Payroll", amount_cents=465000, status="cleared"),
        Transaction(id="tx_03", household_id=DEMO_HOUSEHOLD_ID, account_id="acc_checking", category_id="cat_salary", category_name="Salary", tx_date="2026-12-19", merchant="Oakridge Design Consulting", amount_cents=125000, status="cleared"),
        Transaction(id="tx_04", household_id=DEMO_HOUSEHOLD_ID, account_id="acc_checking", category_id="cat_housing", category_name="Housing", tx_date="2026-12-16", merchant="Fixture Mortgage Servicing", amount_cents=-238000, status="cleared"),
        Transaction(id="tx_05", household_id=DEMO_HOUSEHOLD_ID, account_id="acc_checking", category_id="cat_childcare", category_name="Childcare", tx_date="2026-12-15", merchant="BrightSteps Childcare", amount_cents=-115000, status="cleared"),
        Transaction(id="tx_06", household_id=DEMO_HOUSEHOLD_ID, account_id="acc_card", category_id="cat_groceries", category_name="Groceries", tx_date="2026-12-23", merchant="Fresh Market Groceries", amount_cents=-76200, status="cleared"),
        Transaction(id="tx_07", household_id=DEMO_HOUSEHOLD_ID, account_id="acc_card", category_id="cat_dining", category_name="Dining", tx_date="2026-12-17", merchant="Hearthstone Family Dining", amount_cents=-46800, status="cleared"),
        Transaction(id="tx_08", household_id=DEMO_HOUSEHOLD_ID, account_id="acc_card", category_id="cat_utilities", category_name="Utilities", tx_date="2026-12-22", merchant="City Electric & Fiber", amount_cents=-27500, status="cleared"),
        Transaction(id="tx_09", household_id=DEMO_HOUSEHOLD_ID, account_id="acc_card", category_id="cat_subs", category_name="Subscriptions", tx_date="2026-12-12", merchant="Household Media & Cloud Bundle", amount_cents=-12900, status="cleared", is_subscription=True),
    ])

    db.add_all([
        Bill(id="bill_card", household_id=DEMO_HOUSEHOLD_ID, title="Rewards Card Statement", category="Credit", amount_cents=214000, due_date="2026-12-27", entry_type="bill", autopay=True, paid=False, is_essential=True),
        Bill(id="bill_auto", household_id=DEMO_HOUSEHOLD_ID, title="Family SUV Loan", category="Debt", amount_cents=42500, due_date="2026-12-29", entry_type="bill", autopay=True, paid=False, is_essential=True),
        Bill(id="bill_mortgage", household_id=DEMO_HOUSEHOLD_ID, title="Primary Mortgage", category="Housing", amount_cents=238000, due_date="2027-01-01", entry_type="bill", autopay=True, paid=False, is_essential=True),
        Bill(id="bill_payday", household_id=DEMO_HOUSEHOLD_ID, title="Household Payroll Deposit", category="Income", amount_cents=465000, due_date="2027-01-08", entry_type="income", autopay=True, paid=False, is_essential=False),
    ])

    db.add_all([
        Debt(id="debt_card", household_id=DEMO_HOUSEHOLD_ID, name="Rewards Credit Card", debt_type="credit-card", balance_cents=214000, apr_bps=2190, min_payment_cents=6500, target_payment_cents=56500),
        Debt(id="debt_auto", household_id=DEMO_HOUSEHOLD_ID, name="Family SUV Loan", debt_type="auto", balance_cents=1680000, apr_bps=640, min_payment_cents=42500, target_payment_cents=55000),
        Debt(id="debt_student", household_id=DEMO_HOUSEHOLD_ID, name="Graduate Loan", debt_type="student", balance_cents=1240000, apr_bps=490, min_payment_cents=19500, target_payment_cents=19500),
        Debt(id="debt_mortgage", household_id=DEMO_HOUSEHOLD_ID, name="Primary Residence Mortgage", debt_type="mortgage", balance_cents=28450000, apr_bps=525, min_payment_cents=238000, target_payment_cents=238000),
    ])

    db.add_all([
        SavingsGoal(id="goal_ef", household_id=DEMO_HOUSEHOLD_ID, name="6-Month Emergency Fortress", target_cents=4600000, current_cents=3645000, monthly_contribution_cents=90000, target_date="2027-11-01", priority="critical", color="#00D9FF"),
        SavingsGoal(id="goal_edu", household_id=DEMO_HOUSEHOLD_ID, name="Children Education (529)", target_cents=6000000, current_cents=2140000, monthly_contribution_cents=50000, target_date="2036-09-01", priority="high", color="#8B5CF6"),
        SavingsGoal(id="goal_travel", household_id=DEMO_HOUSEHOLD_ID, name="Summer Family Trip", target_cents=650000, current_cents=410000, monthly_contribution_cents=40000, target_date="2027-07-01", priority="medium", color="#B6FF00"),
    ])

    db.add(SinkingFund(id="sf_roof", household_id=DEMO_HOUSEHOLD_ID, name="Home Maintenance", target_cents=1500000, current_cents=820000, monthly_allocation_cents=35000, target_date="2028-06-01"))
    db.add(Asset(id="as_liquid", household_id=DEMO_HOUSEHOLD_ID, name="Cash & Reserves", asset_class="Cash", value_cents=5073000, is_liquid=True, annual_yield_bps=400))
    db.add(Asset(id="as_invest", household_id=DEMO_HOUSEHOLD_ID, name="Index Portfolio", asset_class="Equity/Bond", value_cents=34094000, is_liquid=False, annual_yield_bps=220))
    db.add(Liability(id="li_total", household_id=DEMO_HOUSEHOLD_ID, name="Combined Credit & Loans", liability_type="mixed", balance_cents=28664000, apr_bps=535))

    for month, assets, liabs in [
        ("2026-07", 36420000, 32510000),
        ("2026-08", 36980000, 32290000),
        ("2026-09", 37350000, 32060000),
        ("2026-10", 37910000, 31830000),
        ("2026-11", 38540000, 31610000),
        ("2026-12", 39167000, 31584000),
    ]:
        db.add(NetWorthSnapshot(id=f"nw_{month}", household_id=DEMO_HOUSEHOLD_ID, period=month, assets_cents=assets, liabilities_cents=liabs, net_worth_cents=assets - liabs))

    db.add(Approval(
        id="app_seed_card",
        household_id=DEMO_HOUSEHOLD_ID,
        title="Pay Rewards Card balance ($2,140) early",
        summary="Transfers surplus checking funds before statement close to avoid 21.9% APR interest.",
        category="Debt Payoff",
        proposed_by="Financial Early Warning",
        estimated_impact_cents=-214000,
        status="pending",
        expires_at=now + timedelta(hours=72),
    ))

    t1 = KanbanTask(
        id="kt_seed_1",
        household_id=DEMO_HOUSEHOLD_ID,
        title="Pay down Rewards Card statement balance",
        description="Transfer $2,140 before Dec 27 to eliminate 21.9% APR exposure.",
        column_id="awaiting-approval",
        priority="critical",
        assignee="Maya Carter",
        due_date="2026-12-27",
        progress=85,
        category="Debt",
        requires_approval=True,
        requires_verification=True,
    )
    t2 = KanbanTask(
        id="kt_seed_2",
        household_id=DEMO_HOUSEHOLD_ID,
        title="Rebalance Dining envelope for January",
        description="Keep Dining under $420 or approve a $480 cap.",
        column_id="in-progress",
        priority="high",
        assignee="Daniel Carter",
        due_date="2026-12-30",
        progress=60,
        category="Budget",
    )
    db.add_all([t1, t2])
    db.flush()
    db.add(KanbanComment(id="kc_seed_1", task_id=t1.id, household_id=DEMO_HOUSEHOLD_ID, author="Maya Carter", text="Ready for final verification after statement close."))

    db.commit()
    return hh
