"""Domain engines: Early Warning, Digital Twin, Paycheck Allocation, Purchase Advisor, Kanban State Machine."""

from __future__ import annotations

import json
import secrets
from datetime import datetime, timedelta, timezone
from decimal import Decimal, ROUND_HALF_UP

from sqlalchemy import select
from sqlalchemy.orm import Session

from .config import APPROVAL_TTL_HOURS
from .financial_engine import (
    compute_budget_variance,
    compute_cash_flow_forecast,
    compute_compound_projection,
    compute_emergency_runway,
    compute_monthly_loan_payment_cents,
)
from .models import (
    Account,
    Approval,
    Bill,
    Budget,
    Category,
    Debt,
    KanbanTask,
    PaycheckProposal,
    PurchaseEvaluation,
    RiskWarning,
    SavingsGoal,
    Simulation,
    Transaction,
)
from .money import cents_to_float
from .security import record_audit

# Strict validated Kanban state machine transitions
KANBAN_TRANSITIONS: dict[str, set[str]] = {
    "backlog": {"todo", "blocked"},
    "todo": {"backlog", "in-progress", "blocked", "awaiting-approval"},
    "in-progress": {"todo", "awaiting-approval", "blocked", "verification", "completed"},
    "awaiting-approval": {"in-progress", "blocked", "verification", "completed", "todo"},
    "blocked": {"backlog", "todo", "in-progress"},
    "verification": {"in-progress", "blocked", "completed"},
    "completed": {"verification", "in-progress"},
}


def compute_household_snapshot(db: Session, household_id: str) -> dict:
    """Build a read-only point-in-time financial snapshot for engines and Digital Twin."""
    accounts = db.execute(select(Account).where(Account.household_id == household_id)).scalars().all()
    txs = db.execute(select(Transaction).where(Transaction.household_id == household_id)).scalars().all()
    debts = db.execute(select(Debt).where(Debt.household_id == household_id)).scalars().all()
    goals = db.execute(select(SavingsGoal).where(SavingsGoal.household_id == household_id)).scalars().all()
    bills = db.execute(select(Bill).where(Bill.household_id == household_id)).scalars().all()

    assets_cents = sum(max(0, a.balance_cents) for a in accounts)
    liabilities_cents = sum(abs(a.balance_cents) for a in accounts if a.balance_cents < 0)
    liquid_cash_cents = sum(max(0, a.balance_cents) for a in accounts if a.account_type in {"checking", "savings"})

    non_transfer = [t for t in txs if not t.is_transfer]
    monthly_income_cents = sum(t.amount_cents for t in non_transfer if t.amount_cents > 0)
    monthly_expenses_cents = sum(abs(t.amount_cents) for t in non_transfer if t.amount_cents < 0)
    monthly_debt_min_cents = sum(d.min_payment_cents for d in debts)

    return {
        "captured_at": datetime.now(timezone.utc).isoformat(),
        "assets_cents": assets_cents,
        "liabilities_cents": liabilities_cents,
        "net_worth_cents": assets_cents - liabilities_cents,
        "liquid_cash_cents": liquid_cash_cents,
        "monthly_income_cents": monthly_income_cents,
        "monthly_expenses_cents": monthly_expenses_cents,
        "monthly_debt_min_cents": monthly_debt_min_cents,
        "total_debt_cents": sum(d.balance_cents for d in debts),
        "goals_count": len(goals),
        "unpaid_bills_cents": sum(b.amount_cents for b in bills if b.entry_type == "bill" and not b.paid),
    }


def run_early_warning_scan(db: Session, household_id: str, today_iso: str | None = None) -> list[RiskWarning]:
    """Scan all 8 early-warning categories with strict dedup keys and evidence."""
    today = today_iso or datetime.now(timezone.utc).strftime("%Y-%m-%d")
    period = today[:7]
    snap = compute_household_snapshot(db, household_id)
    created: list[RiskWarning] = []

    def _upsert(
        dedup_key: str,
        warning_type: str,
        title: str,
        explanation: str,
        evidence: dict,
        action: str,
        workspace: str,
        severity: str,
        amount_cents: int | None = None,
    ):
        existing = db.execute(
            select(RiskWarning).where(
                RiskWarning.household_id == household_id,
                RiskWarning.dedup_key == dedup_key,
            )
        ).scalar_one_or_none()
        if existing:
            return
        w = RiskWarning(
            id=f"risk_{secrets.token_hex(8)}",
            household_id=household_id,
            dedup_key=dedup_key,
            warning_type=warning_type,
            title=title,
            explanation=explanation,
            evidence_json=json.dumps(evidence),
            recommended_action=action,
            recommended_workspace=workspace,
            amount_cents=amount_cents,
            severity=severity,
            resolved=False,
        )
        db.add(w)
        created.append(w)

    # 1. Emergency reserve coverage
    runway = compute_emergency_runway(snap["liquid_cash_cents"], snap["monthly_expenses_cents"])
    if snap["monthly_expenses_cents"] > 0 and runway["runway_months"] < 3.0:
        _upsert(
            f"reserve_low_{period}",
            "emergency_reserve",
            "Emergency reserve below 3-month safety threshold",
            f"Liquid cash covers only {runway['runway_months']} months of household expenses.",
            {"runway_months": runway["runway_months"], "liquid_cash": cents_to_float(snap["liquid_cash_cents"])},
            "Redirect discretionary surplus to High-Yield Reserve until reaching 3–6 months coverage.",
            "savings-goals",
            "critical",
            snap["liquid_cash_cents"],
        )

    # 2. Projected cash-flow shortage
    forecast = compute_cash_flow_forecast(
        snap["liquid_cash_cents"], snap["monthly_income_cents"], snap["monthly_expenses_cents"], months=6
    )
    shortage = next((f for f in forecast if f["shortage_risk"]), None)
    if shortage:
        _upsert(
            f"cash_shortage_{period}",
            "projected_shortage",
            f"Projected cash shortage in month {shortage['month']}",
            "At the current net burn rate, liquid balances dip below zero inside the 6-month forecast.",
            shortage,
            "Review recurring expenses and delay non-essential purchases immediately.",
            "early-warning",
            "critical",
            shortage["projected_cash_cents"],
        )

    # 3. Overdue unpaid bills
    overdue_bills = db.execute(
        select(Bill).where(
            Bill.household_id == household_id,
            Bill.entry_type == "bill",
            Bill.paid.is_(False),
            Bill.due_date < today,
        )
    ).scalars().all()
    for b in overdue_bills:
        _upsert(
            f"bill_overdue_{b.id}",
            "overdue_bill",
            f"Overdue bill: {b.title}",
            f"Bill due on {b.due_date} remains unpaid.",
            {"bill_id": b.id, "due_date": b.due_date, "amount": cents_to_float(b.amount_cents)},
            "Settle bill promptly or verify autopay posting status.",
            "bills-calendar",
            "critical",
            b.amount_cents,
        )

    # 4. High-APR debt risks
    high_apr_debts = db.execute(
        select(Debt).where(Debt.household_id == household_id, Debt.apr_bps >= 1800, Debt.balance_cents > 0)
    ).scalars().all()
    for d in high_apr_debts:
        _upsert(
            f"debt_high_apr_{d.id}_{period}",
            "debt_risk",
            f"High-APR balance on {d.name}",
            f"APR of {d.apr_bps / 100:.2f}% creates compounding interest drag.",
            {"debt_id": d.id, "apr_pct": d.apr_bps / 100, "balance": cents_to_float(d.balance_cents)},
            "Prioritize payoff under the Avalanche schedule before allocating excess discretionary funds.",
            "debt",
            "critical",
            d.balance_cents,
        )

    # 5. Category overspending
    budgets = db.execute(select(Budget).where(Budget.household_id == household_id)).scalars().all()
    categories = {c.id: c.name for c in db.execute(select(Category).where(Category.household_id == household_id)).scalars().all()}
    txs = db.execute(select(Transaction).where(Transaction.household_id == household_id)).scalars().all()
    spent_by_cat: dict[str, int] = {}
    for t in txs:
        if t.amount_cents < 0 and not t.is_transfer:
            spent_by_cat[t.category_name] = spent_by_cat.get(t.category_name, 0) + abs(t.amount_cents)
    variance_rows = compute_budget_variance([
        {
            "category_name": categories.get(b.category_id, "Uncategorized"),
            "limit_cents": b.limit_cents,
            "spent_cents": spent_by_cat.get(categories.get(b.category_id, ""), 0),
        }
        for b in budgets
    ])
    for row in variance_rows:
        if row["variance_cents"] < 0:
            over_cents = abs(row["variance_cents"])
            _upsert(
                f"budget_over_{row['category_name']}_{period}",
                "overspending",
                f"{row['category_name']} exceeded monthly budget",
                f"Spent ${row['spent']:.2f} against a ${row['limit']:.2f} envelope.",
                row,
                "Adjust the envelope limit or pause non-essential spending in this category.",
                "budget",
                "warning",
                over_cents,
            )

    # 6. Missing income check
    if snap["monthly_income_cents"] == 0:
        _upsert(
            f"missing_income_{period}",
            "missing_income",
            "No income recorded in current ledger",
            "Household ledger shows zero inflows for the active dataset.",
            {"period": period},
            "Verify payroll imports or record expected income deposits.",
            "transactions",
            "warning",
            0,
        )

    # 7. Subscription cluster check
    subs = [t for t in txs if t.is_subscription and t.amount_cents < 0]
    if subs:
        sub_total = sum(abs(t.amount_cents) for t in subs)
        if sub_total >= 10000:
            _upsert(
                f"subs_review_{period}",
                "subscription_creep",
                "Recurring subscriptions exceed $100/mo",
                f"{len(subs)} recurring charges total ${cents_to_float(sub_total):.2f}.",
                {"count": len(subs), "total": cents_to_float(sub_total)},
                "Audit unused streaming or software subscriptions before renewal.",
                "transactions",
                "info",
                sub_total,
            )

    # 8. Stale account records (>14 days)
    cutoff = datetime.now(timezone.utc) - timedelta(days=14)
    stale_accounts = db.execute(select(Account).where(Account.household_id == household_id)).scalars().all()
    for a in stale_accounts:
        synced = a.last_synced_at
        if synced.tzinfo is None:
            synced = synced.replace(tzinfo=timezone.utc)
        if synced < cutoff:
            _upsert(
                f"stale_account_{a.id}_{period}",
                "stale_record",
                f"Stale balance on {a.name}",
                "Account balance has not been updated or reconciled in over 14 days.",
                {"account_id": a.id, "last_synced": synced.isoformat()},
                "Import a fresh statement CSV/XLSX to reconcile.",
                "settings",
                "info",
                None,
            )

    db.commit()
    return created


def run_digital_twin_simulation(
    db: Session,
    household_id: str,
    name: str,
    years: int,
    monthly_contribution_cents: int,
    income_change_pct: float,
    emergency_shock_cents: int,
    major_purchase_cents: int,
    extra_debt_payment_cents: int,
    annual_return_pct: float,
    annual_inflation_pct: float,
) -> Simulation:
    """Run isolated conservative/baseline/optimistic projections from a read-only snapshot."""
    snapshot = compute_household_snapshot(db, household_id)
    start_net_worth = max(0, snapshot["net_worth_cents"] - emergency_shock_cents - major_purchase_cents)

    income_delta_monthly = int(
        (Decimal(snapshot["monthly_income_cents"]) * (Decimal(str(income_change_pct)) / Decimal("100"))).quantize(
            Decimal("1"), rounding=ROUND_HALF_UP
        )
    )
    adjusted_monthly = max(0, monthly_contribution_cents + income_delta_monthly - extra_debt_payment_cents)

    conservative = compute_compound_projection(
        starting_cents=start_net_worth,
        monthly_contribution_cents=int(adjusted_monthly * 0.85),
        annual_return_pct=max(1.0, annual_return_pct - 2.0),
        annual_inflation_pct=annual_inflation_pct + 0.5,
        years=years,
    )
    baseline = compute_compound_projection(
        starting_cents=start_net_worth,
        monthly_contribution_cents=adjusted_monthly,
        annual_return_pct=annual_return_pct,
        annual_inflation_pct=annual_inflation_pct,
        years=years,
    )
    optimistic = compute_compound_projection(
        starting_cents=start_net_worth,
        monthly_contribution_cents=int(adjusted_monthly * 1.15),
        annual_return_pct=min(16.0, annual_return_pct + 2.0),
        annual_inflation_pct=max(0.5, annual_inflation_pct - 0.5),
        years=years,
    )

    series = [
        {
            "year": f"Y{i}",
            "conservative": conservative[i]["real"],
            "baseline": baseline[i]["real"],
            "optimistic": optimistic[i]["real"],
            "conservative_nominal": conservative[i]["nominal"],
            "baseline_nominal": baseline[i]["nominal"],
            "optimistic_nominal": optimistic[i]["nominal"],
        }
        for i in range(years + 1)
    ]

    results = {
        "starting_net_worth_after_shocks": cents_to_float(start_net_worth),
        "adjusted_monthly_contribution": cents_to_float(adjusted_monthly),
        "year_final_conservative_real": conservative[-1]["real"],
        "year_final_baseline_real": baseline[-1]["real"],
        "year_final_optimistic_real": optimistic[-1]["real"],
        "series": series,
        "read_only_isolated": True,
    }

    sim = Simulation(
        id=f"sim_{secrets.token_hex(8)}",
        household_id=household_id,
        name=name,
        snapshot_json=json.dumps(snapshot),
        parameters_json=json.dumps({
            "years": years,
            "monthly_contribution_cents": monthly_contribution_cents,
            "income_change_pct": income_change_pct,
            "emergency_shock_cents": emergency_shock_cents,
            "major_purchase_cents": major_purchase_cents,
            "extra_debt_payment_cents": extra_debt_payment_cents,
            "annual_return_pct": annual_return_pct,
            "annual_inflation_pct": annual_inflation_pct,
        }),
        results_json=json.dumps(results),
    )
    db.add(sim)
    db.commit()
    db.refresh(sim)
    return sim


def create_paycheck_proposal(
    db: Session,
    household_id: str,
    member_id: str,
    source_period_key: str,
    frequency: str,
    paycheck_cents: int,
    extra_savings_pct: float,
    extra_invest_pct: float,
    extra_debt_pct: float,
) -> PaycheckProposal:
    """Protect obligations first, prevent double allocation, and gate approval."""
    existing = db.execute(
        select(PaycheckProposal).where(
            PaycheckProposal.household_id == household_id,
            PaycheckProposal.source_period_key == source_period_key,
        )
    ).scalar_one_or_none()
    if existing:
        raise ValueError(f"Paycheck period '{source_period_key}' has already been allocated.")

    divisor_map = {"weekly": 4, "biweekly": 2, "semimonthly": 2, "monthly": 1, "irregular": 1}
    divisor = divisor_map[frequency]

    essential_bills = db.execute(
        select(Bill).where(
            Bill.household_id == household_id,
            Bill.entry_type == "bill",
            Bill.is_essential.is_(True),
            Bill.paid.is_(False),
        )
    ).scalars().all()
    debts = db.execute(select(Debt).where(Debt.household_id == household_id)).scalars().all()

    protected_bills_cents = sum(b.amount_cents for b in essential_bills) // divisor
    protected_debt_cents = sum(d.min_payment_cents for d in debts if d.debt_type != "mortgage") // divisor
    total_protected = min(paycheck_cents, protected_bills_cents + protected_debt_cents)
    remaining = max(0, paycheck_cents - total_protected)

    savings_cents = int((Decimal(remaining) * (Decimal(str(extra_savings_pct)) / Decimal("100"))).quantize(Decimal("1"), rounding=ROUND_HALF_UP))
    invest_cents = int((Decimal(remaining) * (Decimal(str(extra_invest_pct)) / Decimal("100"))).quantize(Decimal("1"), rounding=ROUND_HALF_UP))
    debt_extra_cents = int((Decimal(remaining) * (Decimal(str(extra_debt_pct)) / Decimal("100"))).quantize(Decimal("1"), rounding=ROUND_HALF_UP))

    allocated_extra = savings_cents + invest_cents + debt_extra_cents
    if allocated_extra > remaining:
        scale = Decimal(remaining) / Decimal(allocated_extra)
        savings_cents = int((Decimal(savings_cents) * scale).quantize(Decimal("1")))
        invest_cents = int((Decimal(invest_cents) * scale).quantize(Decimal("1")))
        debt_extra_cents = remaining - savings_cents - invest_cents
    discretionary_cents = max(0, remaining - savings_cents - invest_cents - debt_extra_cents)

    allocations = [
        {"bucket": "Protected Essential Bills", "amount_cents": min(paycheck_cents, protected_bills_cents), "protected": True},
        {"bucket": "Protected Debt Minimums", "amount_cents": max(0, total_protected - min(paycheck_cents, protected_bills_cents)), "protected": True},
        {"bucket": "Savings & Emergency Reserve", "amount_cents": savings_cents, "protected": False},
        {"bucket": "Long-Term Investments", "amount_cents": invest_cents, "protected": False},
        {"bucket": "Extra Debt Acceleration", "amount_cents": debt_extra_cents, "protected": False},
        {"bucket": "Flexible Household Spending", "amount_cents": discretionary_cents, "protected": False},
    ]

    # Exact conservation invariant
    assert sum(a["amount_cents"] for a in allocations) == paycheck_cents

    approval = Approval(
        id=f"app_{secrets.token_hex(8)}",
        household_id=household_id,
        title=f"Approve paycheck allocation ({source_period_key})",
        summary=f"Splits ${cents_to_float(paycheck_cents):,.2f} ({frequency}) protecting ${cents_to_float(total_protected):,.2f} in obligations.",
        category="Paycheck Allocation",
        proposed_by="Paycheck Allocation Engine",
        estimated_impact_cents=paycheck_cents,
        status="pending",
        reference_type="paycheck_proposal",
        expires_at=datetime.now(timezone.utc) + timedelta(hours=APPROVAL_TTL_HOURS),
    )
    db.add(approval)
    db.flush()

    proposal = PaycheckProposal(
        id=f"pay_{secrets.token_hex(8)}",
        household_id=household_id,
        source_period_key=source_period_key,
        frequency=frequency,
        paycheck_cents=paycheck_cents,
        protected_cents=total_protected,
        discretionary_cents=discretionary_cents,
        allocations_json=json.dumps(allocations),
        approval_id=approval.id,
        status="pending_approval",
    )
    approval.reference_id = proposal.id
    db.add(proposal)
    record_audit(db, household_id, member_id, "paycheck.proposal_created", "paycheck_proposal", proposal.id, {"period": source_period_key, "cents": paycheck_cents})
    db.commit()
    db.refresh(proposal)
    return proposal


def evaluate_purchase(
    db: Session,
    household_id: str,
    item_name: str,
    price_cents: int,
    down_payment_cents: int,
    fees_cents: int,
    apr_bps: int,
    term_months: int,
    monthly_ownership_cost_cents: int,
    opportunity_return_pct: float,
    horizon_years: int,
) -> PurchaseEvaluation:
    """Evaluate total cost, financing, cash-flow strain, reserve impact, and opportunity cost."""
    snap = compute_household_snapshot(db, household_id)
    total_upfront_cents = down_payment_cents + fees_cents
    financed_cents = max(0, price_cents - down_payment_cents)
    monthly_payment_cents = compute_monthly_loan_payment_cents(financed_cents, apr_bps, term_months)
    total_interest_cents = max(0, monthly_payment_cents * term_months - financed_cents)
    total_monthly_burden_cents = monthly_payment_cents + monthly_ownership_cost_cents

    current_cash_flow = snap["monthly_income_cents"] - snap["monthly_expenses_cents"]
    post_cash_flow = current_cash_flow - total_monthly_burden_cents
    post_liquid = max(0, snap["liquid_cash_cents"] - total_upfront_cents)
    post_runway = compute_emergency_runway(post_liquid, snap["monthly_expenses_cents"] + total_monthly_burden_cents)["runway_months"]

    opp_curve = compute_compound_projection(
        starting_cents=total_upfront_cents,
        monthly_contribution_cents=total_monthly_burden_cents,
        annual_return_pct=opportunity_return_pct,
        annual_inflation_pct=2.5,
        years=horizon_years,
    )
    opportunity_cost_cents = opp_curve[-1]["nominal_cents"]

    if post_runway >= 4.0 and post_cash_flow >= 80000:
        classification = "Affordable"
    elif post_runway >= 2.5 and post_cash_flow >= 20000:
        classification = "Manageable with Tradeoffs"
    elif post_runway >= 1.0 and post_cash_flow >= 0:
        classification = "Stretch — Delay Recommended"
    else:
        classification = "High Risk — Not Recommended"

    result = {
        "total_upfront_cents": total_upfront_cents,
        "financed_cents": financed_cents,
        "monthly_payment_cents": monthly_payment_cents,
        "total_interest_cents": total_interest_cents,
        "total_ownership_cost_cents": price_cents + fees_cents + total_interest_cents + monthly_ownership_cost_cents * term_months,
        "post_cash_flow_cents": post_cash_flow,
        "post_runway_months": post_runway,
        "opportunity_cost_cents": opportunity_cost_cents,
        "classification": classification,
        "alternatives": [
            f"Wait 6 months and add ${cents_to_float(max(0, financed_cents // 6)):,.2f} to down payment to cut financing interest.",
            f"Source a comparable option 20% lower (${cents_to_float(int(price_cents * 0.8)):,.2f}).",
        ],
    }

    ev = PurchaseEvaluation(
        id=f"pur_{secrets.token_hex(8)}",
        household_id=household_id,
        item_name=item_name,
        classification=classification,
        input_json=json.dumps({
            "price_cents": price_cents,
            "down_payment_cents": down_payment_cents,
            "fees_cents": fees_cents,
            "apr_bps": apr_bps,
            "term_months": term_months,
            "monthly_ownership_cost_cents": monthly_ownership_cost_cents,
        }),
        result_json=json.dumps(result),
    )
    db.add(ev)
    db.commit()
    db.refresh(ev)
    return ev


def transition_kanban_task(
    db: Session,
    household_id: str,
    member_id: str,
    task_id: str,
    target_column: str,
    approval_granted: bool | None = None,
    verified: bool | None = None,
    actor_role: str = "member",
) -> KanbanTask:
    """Validated Kanban state machine. Moving to Completed NEVER executes external transfers."""
    task = db.get(KanbanTask, task_id)
    if not task or task.household_id != household_id:
        raise ValueError("Kanban task not found.")

    is_privileged = actor_role in {"admin", "owner"}
    if approval_granted is True and not is_privileged:
        raise PermissionError("Only an admin or owner can grant approval on a Kanban task.")
    if verified is True and not is_privileged:
        raise PermissionError("Only an admin or owner can mark a gated Kanban task as verified.")

    if approval_granted is not None:
        task.approval_granted = approval_granted if is_privileged else False
    if verified is not None:
        task.verified = verified if is_privileged else False

    if target_column != task.column_id:
        allowed = KANBAN_TRANSITIONS.get(task.column_id, set())
        if target_column not in allowed:
            raise ValueError(f"Invalid transition from '{task.column_id}' to '{target_column}'. Allowed: {sorted(allowed)}")

    if target_column in {"verification", "completed"} and task.requires_approval and not task.approval_granted:
        raise ValueError("Task requires approval before entering verification or completed.")

    if target_column == "completed" and task.requires_verification and not task.verified:
        raise ValueError("Task requires verification before moving to completed.")

    old_col = task.column_id
    task.column_id = target_column
    if target_column == "completed":
        task.progress = 100
    elif target_column == "verification":
        task.progress = max(task.progress, 90)
    elif target_column == "in-progress":
        task.progress = max(task.progress, 25)

    record_audit(
        db,
        household_id,
        member_id,
        "kanban.transition",
        "kanban_task",
        task.id,
        {"from": old_col, "to": target_column, "external_tx_authorized": False},
    )
    db.commit()
    db.refresh(task)
    return task


def generate_tasks_from_risks_and_bills(db: Session, household_id: str, member_id: str) -> list[KanbanTask]:
    """Generate deduplicated Kanban tasks from unresolved risk warnings and unpaid bills."""
    created: list[KanbanTask] = []

    warnings = db.execute(
        select(RiskWarning).where(RiskWarning.household_id == household_id, RiskWarning.resolved.is_(False))
    ).scalars().all()
    for w in warnings:
        dkey = f"risk:{w.dedup_key}"
        exists = db.execute(
            select(KanbanTask).where(KanbanTask.household_id == household_id, KanbanTask.dedup_key == dkey)
        ).scalar_one_or_none()
        if exists:
            continue
        t = KanbanTask(
            id=f"kt_{secrets.token_hex(8)}",
            household_id=household_id,
            dedup_key=dkey,
            title=w.title,
            description=w.recommended_action,
            column_id="awaiting-approval" if w.severity == "critical" else "todo",
            priority=w.severity if w.severity in {"critical"} else ("high" if w.severity == "warning" else "low"),
            assignee="Household Owner",
            due_date=(datetime.now(timezone.utc) + timedelta(days=5)).strftime("%Y-%m-%d"),
            progress=10,
            category="Early Warning",
            requires_approval=(w.severity == "critical"),
            requires_verification=(w.severity == "critical"),
            source_type="risk_warning",
            source_id=w.id,
        )
        db.add(t)
        created.append(t)

    bills = db.execute(
        select(Bill).where(Bill.household_id == household_id, Bill.entry_type == "bill", Bill.paid.is_(False))
    ).scalars().all()
    for b in bills:
        dkey = f"bill:{b.id}"
        exists = db.execute(
            select(KanbanTask).where(KanbanTask.household_id == household_id, KanbanTask.dedup_key == dkey)
        ).scalar_one_or_none()
        if exists:
            continue
        t = KanbanTask(
            id=f"kt_{secrets.token_hex(8)}",
            household_id=household_id,
            dedup_key=dkey,
            title=f"Review & pay bill: {b.title}",
            description=f"Scheduled bill due {b.due_date} for ${cents_to_float(b.amount_cents):,.2f}.",
            column_id="todo",
            priority="high" if b.is_essential else "medium",
            assignee="Household Member",
            due_date=b.due_date,
            progress=0,
            category="Bills",
            requires_approval=False,
            requires_verification=True,
            source_type="bill",
            source_id=b.id,
        )
        db.add(t)
        created.append(t)

    if created:
        record_audit(db, household_id, member_id, "kanban.auto_generated", "kanban_task", "batch", {"count": len(created)})
    db.commit()
    return created
