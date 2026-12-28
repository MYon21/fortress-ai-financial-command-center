"""FORTRESS FINANCIAL — Advanced Financial Intelligence Extension Engine.

Single centralized source of truth reusing existing SQLite models and exact
integer-cent / Decimal arithmetic from financial_engine.py. Never executes
autonomous money transfers, payments, or trades, and never mutates live
household records during stress tests or unapproved budget proposals.
"""

from __future__ import annotations

import calendar
import json
import re
import secrets
from datetime import date, datetime, timedelta, timezone
from decimal import Decimal, ROUND_HALF_UP
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from .financial_engine import (
    compute_budget_variance,
    compute_cash_flow,
    compute_dti_ratio,
    compute_emergency_runway,
    compute_health_score,
    compute_net_worth,
)
from .models import (
    Account,
    AuditLog,
    Bill,
    Budget,
    BudgetProposal,
    Category,
    Debt,
    DuplicateCandidate,
    FinancialMemoryEntry,
    ImportBatch,
    KanbanTask,
    MerchantRule,
    ReconciliationRecord,
    ReportSnapshot,
    RiskWarning,
    SavingsGoal,
    Transaction,
    TransferMatch,
)
from .money import cents_to_float
from .security import record_audit

VALID_SCOPES = ("household", "business", "investment", "retirement")
VALID_MEMORY_KINDS = ("preference", "merchant_rule", "commitment", "learning", "decision")
ESSENTIAL_CATEGORY_NAMES = {
    "Housing",
    "Utilities",
    "Groceries",
    "Transportation",
    "Fuel",
    "Healthcare",
    "Insurance",
    "Debt Payments",
    "Debt payments",
    "Taxes",
}

_BALANCE_TRUTH_INJECTION_RE = re.compile(
    r"\b(balance\s+is|account\s+has|override\s+balance|real\s+balance\s*=)\b",
    re.I,
)


def _utcnow() -> datetime:
    return datetime.now(timezone.utc)


def _default_scope_for_account(acc: Account) -> str:
    scope = (acc.workspace_scope or "").strip().lower()
    if scope in VALID_SCOPES:
        return scope
    if acc.account_type == "investment":
        return "investment"
    if acc.account_type == "retirement":
        return "retirement"
    return "household"


def _filter_accounts(db: Session, household_id: str, workspace_scope: str | None = None) -> list[Account]:
    accs = db.execute(select(Account).where(Account.household_id == household_id)).scalars().all()
    if not workspace_scope or workspace_scope in ("all", "consolidated"):
        return accs
    target = workspace_scope.lower()
    return [a for a in accs if _default_scope_for_account(a) == target]


def _sum_household_balances(accounts: list[Account]) -> dict[str, int]:
    assets = 0
    liabilities = 0
    liquid_cash = 0
    for a in accounts:
        if a.account_type in ("credit", "loan"):
            liabilities += abs(int(a.balance_cents))
        else:
            assets += max(0, int(a.balance_cents))
            if a.account_type in ("checking", "savings"):
                liquid_cash += max(0, int(a.balance_cents))
    return {"assets_cents": assets, "liabilities_cents": liabilities, "liquid_cash_cents": liquid_cash}


def _monthly_income_and_expenses(
    db: Session,
    household_id: str,
    account_ids: set[str],
    lookback_days: int = 90,
) -> dict[str, Any]:
    cutoff = (date.today() - timedelta(days=max(30, lookback_days))).isoformat()
    txs = db.execute(select(Transaction).where(Transaction.household_id == household_id)).scalars().all()
    scoped = [t for t in txs if t.account_id in account_ids and not t.is_transfer and not t.is_card_payment]
    recent = [t for t in scoped if (t.tx_date or "") >= cutoff]
    sample = recent if recent else scoped  # Fallback honestly flagged if history is older
    used_fallback = not bool(recent) and bool(scoped)

    months_span = max(1, round(lookback_days / 30)) if recent else max(1, len({(t.tx_date or "")[:7] for t in sample if t.tx_date}))
    income_total = sum(int(t.amount_cents) for t in sample if int(t.amount_cents) > 0 and not t.is_refund)
    expense_total = sum(abs(int(t.amount_cents)) for t in sample if int(t.amount_cents) < 0)
    refund_total = sum(int(t.amount_cents) for t in sample if int(t.amount_cents) > 0 and t.is_refund)

    by_cat: dict[str, int] = {}
    for t in sample:
        if int(t.amount_cents) < 0:
            cat = t.category_name or "Uncategorized"
            by_cat[cat] = by_cat.get(cat, 0) + abs(int(t.amount_cents))

    return {
        "monthly_income_cents": int(round(income_total / months_span)),
        "monthly_expense_cents": int(round(expense_total / months_span)),
        "monthly_refund_cents": int(round(refund_total / months_span)),
        "monthly_by_category_cents": {k: int(round(v / months_span)) for k, v in by_cat.items()},
        "tx_count": len(sample),
        "months_span": months_span,
        "used_fallback_window": used_fallback,
    }


# ---------------- Phase 2: Financial Data Integrity Center ---------------- #


def compute_data_integrity_report(
    db: Session,
    household_id: str,
    workspace_scope: str | None = None,
) -> dict[str, Any]:
    """Validate records, reconciliation, duplicates, transfers, freshness, missing info, and lineage."""
    accounts = _filter_accounts(db, household_id, workspace_scope)
    acc_ids = {a.id for a in accounts}
    txs = [
        t for t in db.execute(select(Transaction).where(Transaction.household_id == household_id)).scalars().all()
        if t.account_id in acc_ids
    ]
    batches = [
        b for b in db.execute(select(ImportBatch).where(ImportBatch.household_id == household_id)).scalars().all()
        if b.account_id in acc_ids
    ]
    dups = db.execute(
        select(DuplicateCandidate).where(DuplicateCandidate.household_id == household_id, DuplicateCandidate.resolution == "pending")
    ).scalars().all()
    xfers = db.execute(select(TransferMatch).where(TransferMatch.household_id == household_id)).scalars().all()
    recons = {
        r.import_batch_id: r
        for r in db.execute(select(ReconciliationRecord).where(ReconciliationRecord.household_id == household_id)).scalars().all()
    }

    now = _utcnow()
    freshness: list[dict[str, Any]] = []
    stale_count = 0
    unreconciled_count = 0
    missing_info: list[str] = []

    if not accounts:
        missing_info.append("No accounts registered for this workspace scope.")

    for a in accounts:
        synced = a.last_synced_at
        if synced.tzinfo is None:
            synced = synced.replace(tzinfo=timezone.utc)
        age_days = max(0, (now - synced).days)
        is_stale = age_days > 30
        if is_stale:
            stale_count += 1
        rec_status = a.reconciliation_status or "unverified"
        if rec_status != "verified":
            unreconciled_count += 1
        freshness.append({
            "account_id": a.id,
            "name": a.name,
            "account_type": a.account_type,
            "workspace_scope": _default_scope_for_account(a),
            "age_days": age_days,
            "freshness_status": "stale" if is_stale else "fresh",
            "reconciliation_status": rec_status,
            "last_synced_at": synced.isoformat(),
        })

    # Detect ledger-level potential duplicate pairs (same account, date, amount)
    seen_sig: dict[tuple[str, str, int], list[str]] = {}
    for t in txs:
        sig = (t.account_id, t.tx_date, int(t.amount_cents))
        seen_sig.setdefault(sig, []).append(t.id)
    ledger_dup_groups = [
        {"account_id": k[0], "tx_date": k[1], "amount_cents": k[2], "tx_ids": v}
        for k, v in seen_sig.items()
        if len(v) > 1
    ]

    uncategorized_count = sum(1 for t in txs if (t.category_name or "Uncategorized") == "Uncategorized")
    needs_review_count = sum(1 for t in txs if bool(t.needs_review))
    if uncategorized_count > 0:
        missing_info.append(f"{uncategorized_count} transaction(s) are still uncategorized.")
    if not any(a.account_type == "checking" for a in accounts) and (workspace_scope in (None, "all", "consolidated", "household")):
        missing_info.append("No checking account found — liquid runway may be understated.")

    # Complete lineage: batch -> reconciliation -> original hash -> transaction count
    batch_tx_counts: dict[str, int] = {}
    for t in txs:
        if t.import_batch_id:
            batch_tx_counts[t.import_batch_id] = batch_tx_counts.get(t.import_batch_id, 0) + 1

    lineage = [
        {
            "batch_id": b.id,
            "filename": b.original_filename,
            "account_id": b.account_id,
            "file_sha256_prefix": (b.file_sha256 or "")[:12],
            "import_status": b.status,
            "reconciliation_status": recons[b.id].status if b.id in recons else (b.reconciliation_status or "unverified"),
            "difference_cents": recons[b.id].difference_cents if b.id in recons else b.reconciliation_diff_cents,
            "period_start": b.statement_start_date,
            "period_end": b.statement_end_date,
            "linked_transactions": batch_tx_counts.get(b.id, 0),
            "data_status": b.data_status or "provisional",
            "created_at": b.created_at.isoformat(),
        }
        for b in sorted(batches, key=lambda x: x.created_at, reverse=True)[:30]
    ]

    discrepancy_count = sum(1 for l in lineage if l["reconciliation_status"] == "discrepancy")
    score = 100
    score -= min(30, discrepancy_count * 15)
    score -= min(20, len(dups) * 5 + len(ledger_dup_groups) * 4)
    score -= min(20, unreconciled_count * 5)
    score -= min(15, stale_count * 5)
    score -= min(15, uncategorized_count * 2)
    score = max(0, score)

    return {
        "workspace_scope": workspace_scope or "consolidated",
        "integrity_score": score,
        "status": "verified" if score >= 90 and discrepancy_count == 0 else ("attention" if score >= 65 else "critical"),
        "summary": {
            "accounts_checked": len(accounts),
            "transactions_checked": len(txs),
            "pending_duplicate_candidates": len(dups),
            "ledger_duplicate_groups": len(ledger_dup_groups),
            "verified_transfers": len(xfers),
            "stale_accounts": stale_count,
            "unreconciled_accounts": unreconciled_count,
            "reconciliation_discrepancies": discrepancy_count,
            "uncategorized_transactions": uncategorized_count,
            "needs_review_transactions": needs_review_count,
        },
        "account_freshness": freshness,
        "ledger_duplicate_groups": ledger_dup_groups[:20],
        "missing_information": missing_info,
        "lineage": lineage,
        "generated_at": now.isoformat(),
    }


# ---------------- Phase 3: Automatic Budget Builder & Forecast Calendar ---------------- #


def build_automatic_budget_proposal(
    db: Session,
    household_id: str,
    member_id: str,
    lookback_days: int = 90,
    workspace_scope: str | None = None,
) -> dict[str, Any]:
    """Generate a BudgetProposal from historical spending, bills, and goals. Requires approval to activate."""
    scope = workspace_scope if workspace_scope in VALID_SCOPES else "household"
    accounts = _filter_accounts(db, household_id, scope)
    acc_ids = {a.id for a in accounts}
    hist = _monthly_income_and_expenses(db, household_id, acc_ids, lookback_days=lookback_days)

    categories = db.execute(select(Category).where(Category.household_id == household_id)).scalars().all()
    cat_by_id = {c.id: c.name for c in categories}
    existing_budgets = db.execute(select(Budget).where(Budget.household_id == household_id)).scalars().all()
    bills = db.execute(select(Bill).where(Bill.household_id == household_id, Bill.entry_type == "bill")).scalars().all()
    goals = db.execute(select(SavingsGoal).where(SavingsGoal.household_id == household_id)).scalars().all()

    bill_floors: dict[str, int] = {}
    for bill in bills:
        bill_floors[bill.category] = bill_floors.get(bill.category, 0) + abs(int(bill.amount_cents))

    goal_monthly_total = sum(max(0, int(g.monthly_contribution_cents)) for g in goals)
    current_map = {cat_by_id[b.category_id]: b for b in existing_budgets if b.category_id in cat_by_id}
    all_cats = sorted(set(current_map.keys()) | set(hist["monthly_by_category_cents"].keys()) | set(bill_floors.keys()))

    items: list[dict[str, Any]] = []
    assumptions: list[str] = [
        f"Based on {hist['tx_count']} historical non-transfer transaction(s) across ~{hist['months_span']} month(s).",
        "Existing approved budgets are NEVER modified until an admin explicitly approves this proposal.",
    ]
    if hist["used_fallback_window"]:
        assumptions.append("No transactions inside requested lookback window; used full available ledger history.")
    if hist["monthly_income_cents"] == 0:
        assumptions.append("No verified income deposits found in window — income figure shown as unavailable/zero.")

    total_current = 0
    total_proposed = 0
    for cat in all_cats:
        if cat in ("Income", "Refunds", "Credit Card Payments", "Savings Transfers", "Internal transfers"):
            continue
        cur = int(current_map[cat].limit_cents) if cat in current_map else 0
        avg_spend = int(hist["monthly_by_category_cents"].get(cat, 0))
        floor = int(bill_floors.get(cat, 0))
        base = max(floor, avg_spend) if (floor or avg_spend) else cur
        # Protect essential categories; trim pure discretionary > avg slightly if spending exceeds income
        if cat in ESSENTIAL_CATEGORY_NAMES:
            proposed = max(floor, int(round(base * 1.03 / 100) * 100) if base >= 100 else base)
            note = "Protected essential envelope (with 3% buffer)."
        else:
            proposed = int(round(base * 0.92 / 100) * 100) if base >= 100 else base
            note = "Discretionary target trimmed 8% to free goal capacity."
        total_current += cur
        total_proposed += proposed
        items.append({
            "category": cat,
            "current_limit_cents": cur,
            "historical_avg_cents": avg_spend,
            "bill_floor_cents": floor,
            "proposed_limit_cents": proposed,
            "delta_cents": proposed - cur,
            "essential": cat in ESSENTIAL_CATEGORY_NAMES,
            "note": note,
        })

    if goal_monthly_total > 0:
        assumptions.append(f"Tracked savings goals require ~${cents_to_float(goal_monthly_total):,.2f}/mo in planned contributions.")

    proposal = BudgetProposal(
        id=f"bprop_{secrets.token_hex(8)}",
        household_id=household_id,
        created_by_member_id=member_id,
        workspace_scope=scope,
        lookback_days=lookback_days,
        status="pending",
        rationale=(
            f"Proposed {len(items)} category envelope(s) totaling ${cents_to_float(total_proposed):,.2f}/mo "
            f"(vs ${cents_to_float(total_current):,.2f}/mo currently). Requires admin approval."
        ),
        assumptions_json=json.dumps(assumptions),
        items_json=json.dumps(items),
        total_proposed_cents=total_proposed,
        total_current_cents=total_current,
        estimated_monthly_income_cents=hist["monthly_income_cents"],
    )
    db.add(proposal)
    record_audit(
        db,
        household_id,
        member_id,
        "budget.proposal_created",
        "budget_proposal",
        proposal.id,
        {"total_proposed_cents": total_proposed, "item_count": len(items)},
    )
    db.commit()
    db.refresh(proposal)
    return _serialize_budget_proposal(proposal)


def _serialize_budget_proposal(p: BudgetProposal) -> dict[str, Any]:
    return {
        "id": p.id,
        "workspace_scope": p.workspace_scope,
        "lookback_days": p.lookback_days,
        "status": p.status,
        "rationale": p.rationale,
        "assumptions": json.loads(p.assumptions_json or "[]"),
        "items": json.loads(p.items_json or "[]"),
        "total_proposed_cents": p.total_proposed_cents,
        "total_current_cents": p.total_current_cents,
        "estimated_monthly_income_cents": p.estimated_monthly_income_cents,
        "created_at": p.created_at.isoformat(),
        "decided_at": p.decided_at.isoformat() if p.decided_at else None,
    }


def list_budget_proposals(db: Session, household_id: str) -> list[dict[str, Any]]:
    rows = db.execute(
        select(BudgetProposal).where(BudgetProposal.household_id == household_id).order_by(BudgetProposal.created_at.desc())
    ).scalars().all()
    return [_serialize_budget_proposal(r) for r in rows]


def approve_budget_proposal(
    db: Session,
    household_id: str,
    member_id: str,
    proposal_id: str,
    decision: str,
) -> dict[str, Any]:
    """Explicit admin approval activates proposed budget limits transactionally."""
    proposal = db.get(BudgetProposal, proposal_id)
    if not proposal or proposal.household_id != household_id:
        raise ValueError("Budget proposal not found.")
    if proposal.status != "pending":
        raise ValueError(f"Budget proposal is already {proposal.status}.")
    if decision not in ("approved", "declined"):
        raise ValueError("Decision must be 'approved' or 'declined'.")

    proposal.status = decision
    proposal.approved_by_member_id = member_id
    proposal.decided_at = _utcnow()

    updated_count = 0
    if decision == "approved":
        categories = db.execute(select(Category).where(Category.household_id == household_id)).scalars().all()
        cat_by_id = {c.id: c.name for c in categories}
        cat_by_name = {c.name: c for c in categories}
        existing = {
            cat_by_id[b.category_id]: b
            for b in db.execute(select(Budget).where(Budget.household_id == household_id)).scalars().all()
            if b.category_id in cat_by_id
        }
        month_str = _utcnow().strftime("%Y-%m")
        items = json.loads(proposal.items_json or "[]")
        for item in items:
            cat = str(item["category"])
            new_limit = max(0, int(item["proposed_limit_cents"]))
            if cat in existing:
                existing[cat].limit_cents = new_limit
                updated_count += 1
            else:
                cat_obj = cat_by_name.get(cat)
                if not cat_obj:
                    cat_obj = Category(
                        id=f"cat_{secrets.token_hex(6)}",
                        household_id=household_id,
                        name=cat,
                        group_name="Essentials" if item.get("essential") else "Lifestyle",
                    )
                    db.add(cat_obj)
                    db.flush()
                    cat_by_name[cat] = cat_obj
                db.add(Budget(
                    id=f"bud_{secrets.token_hex(6)}",
                    household_id=household_id,
                    category_id=cat_obj.id,
                    month=month_str,
                    limit_cents=new_limit,
                ))
                updated_count += 1

    record_audit(
        db,
        household_id,
        member_id,
        f"budget.proposal_{decision}",
        "budget_proposal",
        proposal.id,
        {"updated_categories": updated_count},
    )
    db.commit()
    db.refresh(proposal)
    return {**_serialize_budget_proposal(proposal), "updated_categories": updated_count}


def _add_months(d: date, months: int) -> date:
    """Shift a date by whole months, clamping the day to the target month's last day."""
    total = d.year * 12 + (d.month - 1) + months
    year, month0 = divmod(total, 12)
    month = month0 + 1
    last_day = calendar.monthrange(year, month)[1]
    return date(year, month, min(d.day, last_day))


def compute_forecast_calendar(
    db: Session,
    household_id: str,
    horizon_days: int = 30,
    workspace_scope: str | None = None,
) -> dict[str, Any]:
    """Daily projected account balances for 30, 60, 90, or 365 days."""
    horizon = horizon_days if horizon_days in (30, 60, 90, 365) else 30
    accounts = _filter_accounts(db, household_id, workspace_scope)
    acc_ids = {a.id for a in accounts}
    balances = _sum_household_balances(accounts)
    opening_cash = balances["liquid_cash_cents"]

    bills = db.execute(select(Bill).where(Bill.household_id == household_id)).scalars().all()
    hist = _monthly_income_and_expenses(db, household_id, acc_ids, lookback_days=90)

    # Scheduled bills / income entries
    recurring_bills = [b for b in bills if b.entry_type == "bill"]
    recurring_income = [b for b in bills if b.entry_type == "income"]
    inferred_biweekly_income = int(round(hist["monthly_income_cents"] / 2)) if not recurring_income else 0

    # Baseline non-bill daily variable spend estimate
    bill_monthly_sum = sum(abs(int(b.amount_cents)) for b in recurring_bills)
    variable_monthly_est = max(0, hist["monthly_expense_cents"] - bill_monthly_sum)
    daily_variable_est = int(round(variable_monthly_est / 30))

    today = date.today()
    horizon_end = today + timedelta(days=horizon)
    month_end = _add_months(today.replace(day=1), 1) - timedelta(days=1)

    def _occurrences(entry: Bill) -> list[date]:
        """Schedule an entry on its real due date, then repeat monthly.

        Past-due unpaid bills are still owed and land as overdue on tomorrow;
        income and already-arrived entries roll forward to the next monthly date.
        The paid flag suppresses only occurrences inside the current month.
        """
        try:
            due = datetime.strptime(str(entry.due_date or "")[:10], "%Y-%m-%d").date()
        except ValueError:
            due = today.replace(day=1)
        dates: list[date] = []
        if due < today:
            if entry.entry_type == "bill" and not entry.paid:
                dates.append(today + timedelta(days=1))
            due = _add_months(due, 1)
            while due <= today:
                due = _add_months(due, 1)
        while due <= horizon_end:
            if not (entry.paid and due <= month_end):
                dates.append(due)
            due = _add_months(due, 1)
        return dates

    scheduled_events: dict[date, list[dict[str, Any]]] = {}
    for b in recurring_bills:
        amt = abs(int(b.amount_cents))
        for when in _occurrences(b):
            scheduled_events.setdefault(when, []).append({"title": b.title, "type": "bill", "amount_cents": -amt})
    for inc in recurring_income:
        amt = abs(int(inc.amount_cents))
        for when in _occurrences(inc):
            scheduled_events.setdefault(when, []).append({"title": inc.title, "type": "income", "amount_cents": amt})

    running = opening_cash
    points: list[dict[str, Any]] = []
    shortage_days: list[dict[str, Any]] = []
    lowest_balance = running
    lowest_date = today.isoformat()

    for offset in range(1, horizon + 1):
        day = today + timedelta(days=offset)
        day_events: list[dict[str, Any]] = list(scheduled_events.get(day, []))
        delta = -daily_variable_est + sum(int(e["amount_cents"]) for e in day_events)

        if not recurring_income and inferred_biweekly_income > 0 and offset % 15 == 0:
            delta += inferred_biweekly_income
            day_events.append({"title": "Estimated Income Deposit", "type": "income", "amount_cents": inferred_biweekly_income})

        running += delta
        if running < lowest_balance:
            lowest_balance = running
            lowest_date = day.isoformat()

        is_shortage = running < 0
        if is_shortage:
            shortage_days.append({"date": day.isoformat(), "projected_balance_cents": running})

        # Downsample daily points cleanly only for 365-day chart clarity (keep shortages intact)
        if horizon <= 90 or offset % 7 == 0 or is_shortage or offset == horizon:
            points.append({
                "date": day.isoformat(),
                "projected_balance_cents": running,
                "projected_balance": cents_to_float(running),
                "delta_cents": delta,
                "events": day_events,
                "shortage": is_shortage,
            })

    return {
        "horizon_days": horizon,
        "workspace_scope": workspace_scope or "consolidated",
        "opening_liquid_cash_cents": opening_cash,
        "ending_projected_cash_cents": running,
        "lowest_projected_balance_cents": lowest_balance,
        "lowest_balance_date": lowest_date,
        "shortage_count": len(shortage_days),
        "shortage_days": shortage_days[:15],
        "daily_variable_spend_est_cents": daily_variable_est,
        "assumptions": [
            "Projects liquid checking + savings cash starting from current SQLite account balances.",
            "Schedules bills and income on their actual due dates, then repeats monthly (clamped to each month's last day); paid entries skip the current month and past-due unpaid bills land tomorrow.",
            "Uses scheduled income entries when present, otherwise splits historical average income semi-monthly.",
            f"Includes estimated ${cents_to_float(daily_variable_est):,.2f}/day non-bill variable spending.",
        ],
        "points": points,
    }


# ---------------- Phase 4: Recovery & Optimization Engines ---------------- #


def compute_recovery_plan(
    db: Session,
    household_id: str,
    workspace_scope: str | None = None,
) -> dict[str, Any]:
    """Detect negative cash flow or reserve hardship and build an essential-first stabilization plan."""
    accounts = _filter_accounts(db, household_id, workspace_scope)
    acc_ids = {a.id for a in accounts}
    balances = _sum_household_balances(accounts)
    hist = _monthly_income_and_expenses(db, household_id, acc_ids, lookback_days=90)
    cat_by_id = {
        c.id: c.name
        for c in db.execute(select(Category).where(Category.household_id == household_id)).scalars().all()
    }
    budgets = db.execute(select(Budget).where(Budget.household_id == household_id)).scalars().all()

    cf = compute_cash_flow(hist["monthly_income_cents"], hist["monthly_expense_cents"])
    runway = compute_emergency_runway(balances["liquid_cash_cents"], hist["monthly_expense_cents"])

    hardship_signals: list[str] = []
    if cf["cash_flow_cents"] < 0:
        hardship_signals.append(f"Negative monthly cash flow of ${cents_to_float(cf['cash_flow_cents']):,.2f}.")
    if isinstance(runway["runway_months"], (int, float)) and hist["monthly_expense_cents"] > 0 and runway["runway_months"] < 3.0:
        hardship_signals.append(f"Liquid emergency runway is {runway['runway_months']} months (below 3-month floor).")
    if balances["liquid_cash_cents"] <= 0:
        hardship_signals.append("Liquid cash balance is zero or negative.")

    status = "hardship" if len(hardship_signals) >= 2 else ("watch" if hardship_signals else "stable")

    stabilization_budget: list[dict[str, Any]] = []
    monthly_freed_cents = 0
    for b in budgets:
        b_name = cat_by_id.get(b.category_id, "Other")
        is_ess = b_name in ESSENTIAL_CATEGORY_NAMES
        if is_ess:
            stab = int(b.limit_cents)
            action = "PROTECT"
        else:
            stab = int(round(int(b.limit_cents) * (0.55 if status == "hardship" else 0.75)))
            action = "REDUCE"
            monthly_freed_cents += max(0, int(b.limit_cents) - stab)
        stabilization_budget.append({
            "category": b_name,
            "current_limit_cents": int(b.limit_cents),
            "stabilization_limit_cents": stab,
            "freed_cents": max(0, int(b.limit_cents) - stab),
            "action": action,
        })

    actions = [
        {"priority": "critical", "title": "Protect housing, utilities, food, healthcare & minimum debt payments", "detail": "Never miss minimums; defer non-essential upgrades first."},
        {"priority": "high", "title": "Pause discretionary subscriptions and dining creep", "detail": f"Potential stabilization savings: ${cents_to_float(monthly_freed_cents):,.2f}/mo."},
        {"priority": "medium", "title": "Build a starter $1,500–$2,000 cash buffer before extra debt payoff", "detail": "Prevents unexpected repairs from compounding credit card APR."},
    ] if status != "stable" else [
        {"priority": "low", "title": "Cash flow is stable — maintain automated reserve contributions", "detail": "Continue reviewing variances after each statement import."},
    ]

    return {
        "status": status,
        "hardship_detected": status != "stable",
        "hardship_signals": hardship_signals,
        "monthly_cash_flow_cents": cf["cash_flow_cents"],
        "runway_months": runway["runway_months"],
        "potential_monthly_freed_cents": monthly_freed_cents,
        "stabilization_budget": stabilization_budget,
        "prioritized_actions": actions,
        "notice": "Advisory stabilization plan only — no autonomous transfers, pauses, or payments are executed.",
    }


def compute_optimization_opportunities(
    db: Session,
    household_id: str,
    workspace_scope: str | None = None,
) -> dict[str, Any]:
    """Identify avoidable fees, recurring subscriptions, high-APR interest drag, and discretionary trims."""
    accounts = _filter_accounts(db, household_id, workspace_scope)
    acc_ids = {a.id for a in accounts}
    txs = [
        t for t in db.execute(select(Transaction).where(Transaction.household_id == household_id)).scalars().all()
        if t.account_id in acc_ids
    ]
    debts = db.execute(select(Debt).where(Debt.household_id == household_id)).scalars().all()

    opportunities: list[dict[str, Any]] = []

    fees_total = sum(abs(int(t.amount_cents)) for t in txs if (t.category_name or "").lower() in ("bank fees", "fees") and int(t.amount_cents) < 0)
    if fees_total > 0:
        opportunities.append({
            "kind": "avoidable_fees",
            "title": "Eliminate avoidable bank & overdraft fees",
            "monthly_impact_cents": fees_total,
            "annual_impact_cents": fees_total * 12,
            "confidence": "high",
            "detail": "Detected fee charges in ledger; consider fee-waiver request or low-balance alerts.",
        })

    sub_txs = [t for t in txs if (t.is_subscription or (t.category_name or "").lower() == "subscriptions") and int(t.amount_cents) < 0]
    sub_total = sum(abs(int(t.amount_cents)) for t in sub_txs)
    if sub_total > 0:
        est_cut = int(round(sub_total * 0.25))
        opportunities.append({
            "kind": "subscriptions",
            "title": f"Audit {len(sub_txs)} recurring subscription charge(s)",
            "monthly_impact_cents": est_cut,
            "annual_impact_cents": est_cut * 12,
            "confidence": "medium",
            "detail": f"Trimming 25% of ${cents_to_float(sub_total):,.2f}/mo recurring spend frees ${cents_to_float(est_cut):,.2f}/mo.",
        })

    high_apr_debts = [d for d in debts if int(d.apr_bps) >= 1800 and int(d.balance_cents) > 0]
    if high_apr_debts:
        est_monthly_int = sum(int(round(int(d.balance_cents) * (int(d.apr_bps) / 10000.0) / 12)) for d in high_apr_debts)
        opportunities.append({
            "kind": "high_apr_debt",
            "title": f"High-APR debt drag ({len(high_apr_debts)} account(s) ≥ 18% APR)",
            "monthly_impact_cents": est_monthly_int,
            "annual_impact_cents": est_monthly_int * 12,
            "confidence": "high",
            "detail": "Prioritizing highest-APR balances (Avalanche) directly reduces ongoing interest cost.",
        })

    disc_spend = sum(
        abs(int(t.amount_cents))
        for t in txs
        if int(t.amount_cents) < 0 and not t.is_transfer and not t.is_card_payment and (t.category_name or "") not in ESSENTIAL_CATEGORY_NAMES
    )
    if disc_spend > 0:
        trim = int(round(disc_spend * 0.10))
        opportunities.append({
            "kind": "discretionary_trim",
            "title": "Trim 10% discretionary spending drift",
            "monthly_impact_cents": trim,
            "annual_impact_cents": trim * 12,
            "confidence": "estimated",
            "detail": f"Redirecting 10% of non-essential spend accelerates savings goals and reserve coverage.",
        })

    total_monthly = sum(o["monthly_impact_cents"] for o in opportunities)
    return {
        "opportunity_count": len(opportunities),
        "total_monthly_impact_cents": total_monthly,
        "total_annual_impact_cents": total_monthly * 12,
        "opportunities": opportunities,
        "notice": "Savings estimates are deterministic planning figures based on current records.",
    }


# ---------------- Phase 5: Goal Dependency Engine & Stress Testing ---------------- #


def compute_goal_dependency_plan(
    db: Session,
    household_id: str,
    available_monthly_cents: int | None = None,
    workspace_scope: str | None = None,
) -> dict[str, Any]:
    """Detect competing goal commitments, prevent double allocation, and offer 3 funding plans."""
    accounts = _filter_accounts(db, household_id, workspace_scope)
    acc_ids = {a.id for a in accounts}
    hist = _monthly_income_and_expenses(db, household_id, acc_ids, lookback_days=90)
    goals = db.execute(select(SavingsGoal).where(SavingsGoal.household_id == household_id)).scalars().all()
    debts = db.execute(select(Debt).where(Debt.household_id == household_id, Debt.debt_type != "mortgage")).scalars().all()

    inferred_surplus = max(0, hist["monthly_income_cents"] - hist["monthly_expense_cents"])
    pool = max(0, int(available_monthly_cents)) if available_monthly_cents is not None else inferred_surplus
    requested_total = sum(max(0, int(g.monthly_contribution_cents)) for g in goals)
    over_allocated = requested_total > pool
    shortfall = max(0, requested_total - pool)

    def _allocate_plan(name: str, strategy: str, sorted_goals: list[SavingsGoal]) -> dict[str, Any]:
        remaining = pool
        allocs = []
        for g in sorted_goals:
            req = max(0, int(g.monthly_contribution_cents))
            grant = min(req, remaining) if strategy != "balanced" else (
                int(round(req * (pool / requested_total))) if requested_total > pool and requested_total > 0 else req
            )
            grant = min(grant, remaining)
            remaining -= grant
            gap = max(0, int(g.target_cents) - int(g.current_cents))
            eta_months = int(round(gap / grant)) if grant > 0 and gap > 0 else (0 if gap == 0 else None)
            allocs.append({
                "goal_id": g.id,
                "name": g.name,
                "requested_cents": req,
                "allocated_cents": grant,
                "eta_months": eta_months,
            })
        assert sum(a["allocated_cents"] for a in allocs) <= pool
        return {
            "name": name,
            "strategy": strategy,
            "total_allocated_cents": sum(a["allocated_cents"] for a in allocs),
            "unallocated_cents": remaining,
            "allocations": allocs,
        }

    priority_rank = {"critical": 0, "high": 1, "medium": 2, "low": 3}
    reserve_first = sorted(goals, key=lambda g: (0 if "emerg" in g.name.lower() or "reserve" in g.name.lower() else 1, priority_rank.get(g.priority, 2)))
    balanced = sorted(goals, key=lambda g: priority_rank.get(g.priority, 2))
    high_apr_count = sum(1 for d in debts if int(d.apr_bps) >= 1500 and int(d.balance_cents) > 0)
    debt_first_goals = sorted(goals, key=lambda g: (0 if "emerg" in g.name.lower() else 1, g.target_cents - g.current_cents))

    return {
        "available_monthly_pool_cents": pool,
        "requested_monthly_total_cents": requested_total,
        "over_allocated": over_allocated,
        "shortfall_cents": shortfall,
        "competing_high_apr_debts": high_apr_count,
        "conflict_summary": (
            f"Goals request ${cents_to_float(requested_total):,.2f}/mo but only ${cents_to_float(pool):,.2f}/mo is available "
            f"(shortfall: ${cents_to_float(shortfall):,.2f}/mo). Strict non-double-allocation enforced."
            if over_allocated
            else "All goal contributions fit cleanly inside available monthly cash flow without double allocation."
        ),
        "plans": [
            _allocate_plan("Balanced Pro-Rata", "balanced", balanced),
            _allocate_plan("Reserve-First (Safety Priority)", "reserve_first", reserve_first),
            _allocate_plan("Starter Reserve + Debt Focus", "debt_first", debt_first_goals),
        ],
    }


def run_stress_test(
    db: Session,
    household_id: str,
    scenario: dict[str, Any],
    workspace_scope: str | None = None,
) -> dict[str, Any]:
    """Isolated read-only stress test. NEVER mutates live accounts, budgets, or debts."""
    accounts = _filter_accounts(db, household_id, workspace_scope)
    acc_ids = {a.id for a in accounts}
    balances = _sum_household_balances(accounts)
    hist = _monthly_income_and_expenses(db, household_id, acc_ids, lookback_days=90)
    debts = db.execute(select(Debt).where(Debt.household_id == household_id)).scalars().all()

    income_loss_pct = max(0.0, min(100.0, float(scenario.get("income_loss_pct", 0))))
    emergency_expense_cents = max(0, int(scenario.get("emergency_expense_cents", 0)))
    inflation_pct = max(0.0, min(25.0, float(scenario.get("inflation_pct", 0))))
    debt_apr_increase_bps = max(0, min(2000, int(scenario.get("debt_apr_increase_bps", 0))))
    market_drawdown_pct = max(0.0, min(70.0, float(scenario.get("market_drawdown_pct", 0))))
    duration_months = max(1, min(36, int(scenario.get("duration_months", 6))))

    invest_assets = sum(max(0, int(a.balance_cents)) for a in accounts if a.account_type in ("investment", "retirement"))
    base_liquid = balances["liquid_cash_cents"]
    stressed_liquid = base_liquid - emergency_expense_cents

    stressed_income = int(round(hist["monthly_income_cents"] * (1.0 - income_loss_pct / 100.0)))
    base_extra_interest = sum(int(round(int(d.balance_cents) * (debt_apr_increase_bps / 10000.0) / 12)) for d in debts)
    stressed_expenses = int(round(hist["monthly_expense_cents"] * (1.0 + inflation_pct / 100.0))) + base_extra_interest
    monthly_delta = stressed_income - stressed_expenses
    end_liquid = stressed_liquid + monthly_delta * duration_months

    market_loss_cents = int(round(invest_assets * (market_drawdown_pct / 100.0)))
    base_nw = balances["assets_cents"] - balances["liabilities_cents"]
    stressed_nw = base_nw - emergency_expense_cents - market_loss_cents + min(0, monthly_delta * duration_months)
    runway = compute_emergency_runway(max(0, stressed_liquid), stressed_expenses)

    return {
        "isolated_simulation": True,
        "mutates_live_records": False,
        "label": str(scenario.get("label") or "Custom Stress Scenario"),
        "inputs": {
            "income_loss_pct": income_loss_pct,
            "emergency_expense_cents": emergency_expense_cents,
            "inflation_pct": inflation_pct,
            "debt_apr_increase_bps": debt_apr_increase_bps,
            "market_drawdown_pct": market_drawdown_pct,
            "duration_months": duration_months,
        },
        "baseline": {
            "liquid_cash_cents": base_liquid,
            "monthly_income_cents": hist["monthly_income_cents"],
            "monthly_expense_cents": hist["monthly_expense_cents"],
            "net_worth_cents": base_nw,
        },
        "stressed": {
            "starting_liquid_after_shock_cents": stressed_liquid,
            "monthly_income_cents": stressed_income,
            "monthly_expense_cents": stressed_expenses,
            "monthly_cash_flow_cents": monthly_delta,
            "ending_liquid_cents": end_liquid,
            "market_drawdown_loss_cents": market_loss_cents,
            "net_worth_cents": stressed_nw,
            "post_shock_runway_months": runway["runway_months"],
        },
        "risk_level": "critical" if end_liquid < 0 else ("elevated" if runway["runway_months"] < 3 else "resilient"),
    }


# ---------------- Phase 6: Financial Memory & Report Cards ---------------- #


def save_financial_memory(
    db: Session,
    household_id: str,
    member_id: str,
    memory_kind: str,
    title: str,
    content: str,
    tags: list[str] | None = None,
) -> dict[str, Any]:
    kind = memory_kind.strip().lower()
    if kind not in VALID_MEMORY_KINDS:
        raise ValueError(f"memory_kind must be one of: {', '.join(VALID_MEMORY_KINDS)}")
    clean_content = content.strip()[:2000]
    if _BALANCE_TRUTH_INJECTION_RE.search(clean_content):
        raise ValueError(
            "Financial memory cannot store authoritative account balances. Use the verified SQLite ledger and statement imports instead."
        )
    entry = FinancialMemoryEntry(
        id=f"mem_{secrets.token_hex(8)}",
        household_id=household_id,
        created_by_member_id=member_id,
        memory_kind=kind,
        title=title.strip()[:160],
        content=clean_content,
        tags_json=json.dumps((tags or [])[:10]),
        is_authoritative_balance=False,
        status="active",
    )
    db.add(entry)
    record_audit(db, household_id, member_id, "memory.saved", "financial_memory", entry.id, {"kind": kind, "title": entry.title})
    db.commit()
    db.refresh(entry)
    return _serialize_memory(entry)


def _serialize_memory(m: FinancialMemoryEntry) -> dict[str, Any]:
    return {
        "id": m.id,
        "memory_kind": m.memory_kind,
        "title": m.title,
        "content": m.content,
        "tags": json.loads(m.tags_json or "[]"),
        "is_authoritative_balance": False,
        "status": m.status,
        "created_at": m.created_at.isoformat(),
    }


def list_financial_memory(db: Session, household_id: str) -> list[dict[str, Any]]:
    rows = db.execute(
        select(FinancialMemoryEntry)
        .where(FinancialMemoryEntry.household_id == household_id, FinancialMemoryEntry.status == "active")
        .order_by(FinancialMemoryEntry.created_at.desc())
    ).scalars().all()
    return [_serialize_memory(r) for r in rows]


def delete_financial_memory(db: Session, household_id: str, member_id: str, entry_id: str) -> bool:
    entry = db.get(FinancialMemoryEntry, entry_id)
    if not entry or entry.household_id != household_id:
        return False
    db.delete(entry)
    record_audit(db, household_id, member_id, "memory.deleted", "financial_memory", entry_id, {})
    db.commit()
    return True


def _letter_grade(score: int) -> str:
    if score >= 93:
        return "A"
    if score >= 85:
        return "A-"
    if score >= 80:
        return "B+"
    if score >= 73:
        return "B"
    if score >= 65:
        return "C+"
    if score >= 55:
        return "C"
    return "D"


def generate_report_card(
    db: Session,
    household_id: str,
    member_id: str,
    period_type: str = "monthly",
    period_label: str | None = None,
    workspace_scope: str | None = None,
) -> dict[str, Any]:
    ptype = period_type if period_type in ("monthly", "quarterly", "annual") else "monthly"
    lookback = 30 if ptype == "monthly" else (90 if ptype == "quarterly" else 365)
    label = period_label or f"{date.today().strftime('%Y-%m')} ({ptype.title()})"
    accounts = _filter_accounts(db, household_id, workspace_scope)
    acc_ids = {a.id for a in accounts}
    balances = _sum_household_balances(accounts)
    hist = _monthly_income_and_expenses(db, household_id, acc_ids, lookback_days=lookback)
    debts = db.execute(select(Debt).where(Debt.household_id == household_id)).scalars().all()
    goals = db.execute(select(SavingsGoal).where(SavingsGoal.household_id == household_id)).scalars().all()
    risks = db.execute(select(RiskWarning).where(RiskWarning.household_id == household_id, RiskWarning.resolved == False)).scalars().all()  # noqa: E712
    mem_learning = db.execute(
        select(FinancialMemoryEntry).where(FinancialMemoryEntry.household_id == household_id, FinancialMemoryEntry.memory_kind == "learning")
    ).scalars().all()

    cf = compute_cash_flow(hist["monthly_income_cents"], hist["monthly_expense_cents"])
    nw = compute_net_worth(balances["assets_cents"], balances["liabilities_cents"])
    runway = compute_emergency_runway(balances["liquid_cash_cents"], hist["monthly_expense_cents"])
    monthly_debt_mins = sum(int(d.min_payment_cents) for d in debts)
    dti = compute_dti_ratio(monthly_debt_mins, hist["monthly_income_cents"])
    health = compute_health_score(
        savings_rate_pct=float(cf["savings_rate_pct"]),
        runway_months=float(runway["runway_months"]),
        dti_pct=float(dti["dti_pct"]),
        assets_cents=balances["assets_cents"],
        liabilities_cents=balances["liabilities_cents"],
    )
    score = int(health["score"])
    grade = _letter_grade(score)
    integrity = compute_data_integrity_report(db, household_id, workspace_scope)

    payload = {
        "period_type": ptype,
        "period_label": label,
        "workspace_scope": workspace_scope or "consolidated",
        "health_score": score,
        "letter_grade": grade,
        "components": health["components"],
        "cash_flow": cf,
        "net_worth": nw,
        "runway_months": runway["runway_months"],
        "dti_pct": dti["dti_pct"],
        "debt_total_cents": sum(int(d.balance_cents) for d in debts),
        "goals_summary": [
            {
                "name": g.name,
                "current_cents": int(g.current_cents),
                "target_cents": int(g.target_cents),
                "progress_pct": round((g.current_cents / g.target_cents) * 100, 1) if g.target_cents > 0 else 0,
            }
            for g in goals
        ],
        "active_risks": [{"title": r.title, "severity": r.severity} for r in risks[:8]],
        "education_progress_entries": len(mem_learning),
        "data_integrity_score": integrity["integrity_score"],
        "top_spending": sorted(
            [{"category": k, "monthly_cents": v} for k, v in hist["monthly_by_category_cents"].items()],
            key=lambda x: x["monthly_cents"],
            reverse=True,
        )[:6],
    }

    snap = ReportSnapshot(
        id=f"rpt_{secrets.token_hex(8)}",
        household_id=household_id,
        generated_by_member_id=member_id,
        workspace_scope=workspace_scope or "consolidated",
        period_type=ptype,
        period_label=label,
        letter_grade=grade,
        health_score=score,
        report_json=json.dumps(payload),
    )
    db.add(snap)
    record_audit(db, household_id, member_id, "report.generated", "report_snapshot", snap.id, {"period_type": ptype, "grade": grade})
    db.commit()
    db.refresh(snap)
    return {"id": snap.id, "created_at": snap.created_at.isoformat(), **payload}


def list_report_cards(db: Session, household_id: str) -> list[dict[str, Any]]:
    rows = db.execute(
        select(ReportSnapshot).where(ReportSnapshot.household_id == household_id).order_by(ReportSnapshot.created_at.desc())
    ).scalars().all()
    return [{"id": r.id, "created_at": r.created_at.isoformat(), **json.loads(r.report_json or "{}")} for r in rows]


# ---------------- Phase 7: Financial Workspace Separation ---------------- #


def compute_workspace_separation(
    db: Session,
    household_id: str,
    include_scopes: list[str] | None = None,
) -> dict[str, Any]:
    all_accounts = db.execute(select(Account).where(Account.household_id == household_id)).scalars().all()
    allowed = [s for s in (include_scopes or list(VALID_SCOPES)) if s in VALID_SCOPES]

    buckets: dict[str, dict[str, Any]] = {}
    for scope in VALID_SCOPES:
        scoped_accs = [a for a in all_accounts if _default_scope_for_account(a) == scope]
        bal = _sum_household_balances(scoped_accs)
        buckets[scope] = {
            "scope": scope,
            "account_count": len(scoped_accs),
            "assets_cents": bal["assets_cents"],
            "liabilities_cents": bal["liabilities_cents"],
            "net_worth_cents": bal["assets_cents"] - bal["liabilities_cents"],
            "accounts": [
                {
                    "id": a.id,
                    "name": a.name,
                    "account_type": a.account_type,
                    "balance_cents": int(a.balance_cents),
                    "workspace_scope": _default_scope_for_account(a),
                    "reconciliation_status": a.reconciliation_status or "unverified",
                }
                for a in scoped_accs
            ],
        }

    cons_assets = sum(buckets[s]["assets_cents"] for s in allowed)
    cons_liabs = sum(buckets[s]["liabilities_cents"] for s in allowed)
    return {
        "included_scopes": allowed,
        "workspaces": buckets,
        "consolidated": {
            "assets_cents": cons_assets,
            "liabilities_cents": cons_liabs,
            "net_worth_cents": cons_assets - cons_liabs,
        },
    }


# ---------------- Phase 8: Deduplicated Kanban Dispatch ---------------- #


def dispatch_intelligence_kanban_tasks(db: Session, household_id: str, member_id: str) -> dict[str, Any]:
    integrity = compute_data_integrity_report(db, household_id)
    recovery = compute_recovery_plan(db, household_id)
    forecast = compute_forecast_calendar(db, household_id, horizon_days=30)
    goals = compute_goal_dependency_plan(db, household_id)
    opt = compute_optimization_opportunities(db, household_id)

    candidates: list[tuple[str, str, str, str, str]] = []
    if integrity["summary"]["reconciliation_discrepancies"] > 0:
        candidates.append((
            "intel_recon_disc",
            "Resolve statement reconciliation discrepancy",
            f"Data Integrity Center found {integrity['summary']['reconciliation_discrepancies']} discrepancy(ies).",
            "critical",
            "Financial Auditor",
        ))
    if forecast["shortage_count"] > 0:
        candidates.append((
            "intel_forecast_shortage",
            "Address projected 30-day cash shortage",
            f"Forecast Calendar projects {forecast['shortage_count']} negative balance day(s) starting {forecast['shortage_days'][0]['date']}.",
            "critical",
            "CFO",
        ))
    if recovery["hardship_detected"]:
        candidates.append((
            "intel_recovery_plan",
            "Review Financial Recovery stabilization budget",
            f"Recovery Engine detected {recovery['status']} state with ${cents_to_float(recovery['potential_monthly_freed_cents']):,.2f}/mo adjustable.",
            "high",
            "Budget Manager",
        ))
    if goals["over_allocated"]:
        candidates.append((
            "intel_goal_conflict",
            "Rebalance competing financial goal contributions",
            goals["conflict_summary"],
            "high",
            "Savings Manager",
        ))
    if opt["total_monthly_impact_cents"] >= 5000:
        candidates.append((
            "intel_opt_savings",
            "Capture identified recurring savings opportunities",
            f"Optimization Engine identified ~${cents_to_float(opt['total_monthly_impact_cents']):,.2f}/mo potential impact.",
            "medium",
            "Financial Analyst",
        ))

    existing_keys = {
        t.dedup_key
        for t in db.execute(select(KanbanTask).where(KanbanTask.household_id == household_id)).scalars().all()
        if t.dedup_key
    }
    created_ids: list[str] = []
    for key, title, desc, prio, assignee in candidates:
        if key in existing_keys:
            continue
        task = KanbanTask(
            id=f"kb_{secrets.token_hex(8)}",
            household_id=household_id,
            title=title,
            description=desc,
            column_id="verification" if prio == "critical" else "todo",
            priority=prio,
            assignee=assignee,
            due_date=(date.today() + timedelta(days=7)).isoformat(),
            category="Intelligence Engine",
            dedup_key=key,
            requires_verification=(prio == "critical"),
            requires_approval=False,
        )
        db.add(task)
        created_ids.append(task.id)

    record_audit(db, household_id, member_id, "intelligence.kanban_dispatched", "kanban", "batch", {"created_count": len(created_ids)})
    db.commit()
    return {"created_count": len(created_ids), "task_ids": created_ids}
