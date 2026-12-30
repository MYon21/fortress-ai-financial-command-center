"""FORTRESS FINANCIAL Phase 2 — FastAPI Financial Operating System."""

from __future__ import annotations

import json
import secrets
import time
from contextlib import asynccontextmanager
from datetime import datetime, timezone

from fastapi import Body, Depends, FastAPI, File, Form, HTTPException, Query, Request, Response, UploadFile, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse, PlainTextResponse, StreamingResponse
from sqlalchemy import inspect, select, text
from sqlalchemy.orm import Session

from .config import ALLOWED_ORIGINS, APP_ENV, DISABLE_EXTERNAL_TRANSMISSION, IMPORTS_DIR, MAX_IMPORT_BYTES
from .database import Base, engine, get_db, SessionLocal
from .engines import (
    KANBAN_TRANSITIONS,
    compute_household_snapshot,
    create_paycheck_proposal,
    evaluate_purchase,
    generate_tasks_from_risks_and_bills,
    run_digital_twin_simulation,
    run_early_warning_scan,
    transition_kanban_task,
)
from .financial_engine import (
    compute_budget_variance,
    compute_cash_flow,
    compute_cash_flow_forecast,
    compute_debt_payoff_schedule,
    compute_dti_ratio,
    compute_emergency_runway,
    compute_health_score,
    compute_net_worth,
    compute_retirement_scenario,
    compute_safe_to_spend,
)
from .import_export import (
    DATA_DICTIONARY,
    approve_and_commit_import,
    build_import_template_csv,
    build_import_template_xlsx,
    create_import_preview,
    export_statement_analysis_csv_safe,
    export_statement_analysis_xlsx_safe,
    export_transactions_csv_safe,
    export_transactions_xlsx_safe,
    rollback_import_batch,
)
from .statement_engine import (
    SUPPORTED_CATEGORIES,
    create_statement_preview,
    recalculate_batch_analysis,
    reconcile_account_balance,
)
from .advanced_intelligence import (
    VALID_SCOPES,
    approve_budget_proposal,
    build_automatic_budget_proposal,
    compute_data_integrity_report,
    compute_forecast_calendar,
    compute_goal_dependency_plan,
    compute_optimization_opportunities,
    compute_recovery_plan,
    compute_workspace_separation,
    delete_financial_memory,
    dispatch_intelligence_kanban_tasks,
    generate_report_card,
    list_budget_proposals,
    list_financial_memory,
    list_report_cards,
    run_stress_test,
    save_financial_memory,
)
from .models import (
    Account,
    Approval,
    AuditLog,
    Bill,
    Budget,
    Category,
    Debt,
    DuplicateCandidate,
    FinancialSummary,
    Household,
    ImportBatch,
    KanbanComment,
    KanbanTask,
    Member,
    MerchantRule,
    NetWorthSnapshot,
    PaycheckProposal,
    PurchaseEvaluation,
    ReconciliationRecord,
    RiskWarning,
    SavingsGoal,
    Simulation,
    StatementRecord,
    Transaction,
    TransferMatch,
)
from .money import cents_to_float
from .hermes_team import (
    HERMES_SKILLS,
    automation_controller,
    discover_capabilities,
    orchestrator,
    route_voice_command,
    send_telegram_alert,
)
from .schemas import (
    ApprovalDecisionRequest,
    AutomationRunRequest,
    AutomationToggleRequest,
    BillCreate,
    BudgetUpdateRequest,
    DebtCompareRequest,
    DigitalTwinRequest,
    GoalContributeRequest,
    GoalCreate,
    HermesInvokeRequest,
    KanbanCommentRequest,
    KanbanMoveRequest,
    KanbanTaskCreate,
    LoginRequest,
    PaycheckProposalRequest,
    PurchaseAdvisorRequest,
    RegisterRequest,
    RetirementRequest,
    SafetyToggleRequest,
    TelegramAlertRequest,
    TransactionCreate,
    VoiceCommandRequest,
)
from .security import (
    create_session_token,
    get_current_member,
    hash_password,
    record_audit,
    require_role,
    revoke_session_token,
    verify_password,
)

# Fixed-window rate stores for authentication endpoints (per IP + identifier).
# Prevents login brute force and registration spam without external dependencies.
_AUTH_RATE_WINDOWS: dict[str, list[float]] = {}


def _auth_rate_check(identifier: str, limit: int = 10, window: float = 60.0) -> bool:
    """Return True if the request is within the fixed-window rate budget."""
    now = time.time()
    window_start = now - window
    times = [t for t in _AUTH_RATE_WINDOWS.get(identifier, []) if t > window_start]
    if len(times) >= limit:
        return False
    times.append(now)
    _AUTH_RATE_WINDOWS[identifier] = times
    return True

from .seed import seed_demo_household


def _ensure_statement_columns() -> None:
    """Idempotently add migration 0002 nullable columns on pre-existing SQLite databases."""
    insp = inspect(engine)
    additions = {
        "accounts": [
            ("account_alias", "VARCHAR(64)"),
            ("currency", "VARCHAR(8)"),
            ("last_reconciled_at", "DATETIME"),
            ("reconciliation_status", "VARCHAR(24)"),
            ("workspace_scope", "VARCHAR(24)"),
        ],
        "import_batches": [
            ("institution", "VARCHAR(140)"),
            ("account_alias_masked", "VARCHAR(64)"),
            ("statement_start_date", "VARCHAR(10)"),
            ("statement_end_date", "VARCHAR(10)"),
            ("opening_balance_cents", "INTEGER"),
            ("closing_balance_cents", "INTEGER"),
            ("calculated_closing_cents", "INTEGER"),
            ("reconciliation_diff_cents", "INTEGER"),
            ("reconciliation_status", "VARCHAR(24)"),
            ("data_status", "VARCHAR(24)"),
            ("analysis_json", "TEXT"),
            ("external_ai_consent", "BOOLEAN"),
            ("rollback_reason", "TEXT"),
            ("rolled_back_at", "DATETIME"),
            ("rolled_back_by_member_id", "VARCHAR(64)"),
        ],
        "transactions": [
            ("posting_date", "VARCHAR(10)"),
            ("raw_description", "TEXT"),
            ("tx_reference", "VARCHAR(120)"),
            ("direction", "VARCHAR(10)"),
            ("fee_cents", "INTEGER"),
            ("interest_cents", "INTEGER"),
            ("running_balance_cents", "INTEGER"),
            ("confidence_bps", "INTEGER"),
            ("classification_source", "VARCHAR(40)"),
            ("needs_review", "BOOLEAN"),
            ("is_duplicate_candidate", "BOOLEAN"),
            ("duplicate_of_tx_id", "VARCHAR(64)"),
            ("is_cash_withdrawal", "BOOLEAN"),
            ("is_card_payment", "BOOLEAN"),
            ("source_row_number", "INTEGER"),
            ("data_status", "VARCHAR(24)"),
        ],
    }
    with engine.begin() as conn:
        for table, cols in additions.items():
            if table not in insp.get_table_names():
                continue
            existing = {c["name"] for c in insp.get_columns(table)}
            for col_name, col_type in cols:
                if col_name not in existing:
                    conn.execute(text(f"ALTER TABLE {table} ADD COLUMN {col_name} {col_type}"))


@asynccontextmanager
async def lifespan(_app: FastAPI):
    Base.metadata.create_all(bind=engine)
    _ensure_statement_columns()
    if APP_ENV in {"development", "test"}:
        with SessionLocal() as db:
            seed_demo_household(db)
    yield


app = FastAPI(
    title="FORTRESS FINANCIAL — Phase 2 Financial Operating System",
    version="2.0.0",
    description=(
        "Local-first deterministic financial backend powered by FastAPI, SQLite, SQLAlchemy, "
        "Alembic, Pydantic, pandas, and openpyxl. All monetary values use exact integer cents or Decimal."
    ),
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=ALLOWED_ORIGINS,
    allow_credentials=False,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE"],
    allow_headers=["Authorization", "Content-Type"],
)


@app.middleware("http")
async def security_headers_middleware(request: Request, call_next):
    response = await call_next(request)
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "DENY"
    response.headers["Referrer-Policy"] = "no-referrer"
    response.headers["Permissions-Policy"] = "camera=(), geolocation=(), microphone=()"
    response.headers[
        "Content-Security-Policy"
    ] = "default-src 'self'; frame-ancestors 'none'; base-uri 'self';"
    if request.headers.get("x-forwarded-proto") == "https" or request.url.scheme == "https":
        response.headers["Strict-Transport-Security"] = "max-age=31536000; includeSubDomains"
    return response


@app.exception_handler(ValueError)
async def value_error_handler(_req: Request, exc: ValueError):
    return JSONResponse(status_code=400, content={"error": "validation_error", "detail": str(exc)})


@app.get("/api/v2/health")
def health():
    return {
        "status": "ok",
        "service": "fortress-financial-phase2",
        "environment": APP_ENV,
        "external_transmission_disabled": DISABLE_EXTERNAL_TRANSMISSION,
        "numeric_mode": "integer_cents_and_decimal",
    }


@app.get("/api/v2/data-dictionary")
def get_data_dictionary():
    return DATA_DICTIONARY


# ---------------- Authentication & Household Isolation ---------------- #


@app.post("/api/v2/auth/register", status_code=201)
def register(payload: RegisterRequest, request: Request, db: Session = Depends(get_db)):
    client = request.client.host if request.client else "unknown"
    if not _auth_rate_check(f"{client}:register", limit=60, window=60.0):
        raise HTTPException(status_code=429, detail="Too many registration attempts. Wait briefly and retry.")
    email = payload.email.strip().lower()
    existing = db.execute(select(Member).where(Member.email == email)).scalar_one_or_none()
    if existing:
        raise HTTPException(status_code=409, detail="Email is already registered.")

    hh_id = f"hh_{secrets.token_hex(8)}"
    hh = Household(id=hh_id, name=payload.household_name.strip(), is_demo=False)
    member = Member(
        id=f"mem_{secrets.token_hex(8)}",
        household_id=hh_id,
        email=email,
        display_name=payload.display_name.strip(),
        role="owner",
        password_hash=hash_password(payload.password),
    )
    db.add_all([hh, member])
    db.flush()
    db.add(Account(id=f"acc_{secrets.token_hex(6)}", household_id=hh_id, name="Primary Checking", institution="Manual Entry", account_type="checking", balance_cents=0))
    record_audit(db, hh_id, member.id, "auth.register", "member", member.id, {"email": email})
    db.commit()

    token, expires = create_session_token(db, member)
    return {
        "access_token": token,
        "token_type": "bearer",
        "expires_at": expires.isoformat(),
        "member": {"id": member.id, "email": member.email, "display_name": member.display_name, "role": member.role, "household_id": hh_id},
    }


@app.post("/api/v2/auth/login")
def login(payload: LoginRequest, request: Request, db: Session = Depends(get_db)):
    client = request.client.host if request.client else "unknown"
    email = payload.email.strip().lower()
    if not _auth_rate_check(f"{client}:login:{email}", limit=30, window=60.0):
        raise HTTPException(status_code=429, detail="Too many login attempts. Wait briefly and retry.")
    member = db.execute(select(Member).where(Member.email == email)).scalar_one_or_none()
    if not member or not member.is_active or not verify_password(payload.password, member.password_hash):
        raise HTTPException(status_code=401, detail="Invalid email or password.")

    token, expires = create_session_token(db, member)
    record_audit(db, member.household_id, member.id, "auth.login", "member", member.id, {})
    db.commit()
    return {
        "access_token": token,
        "token_type": "bearer",
        "expires_at": expires.isoformat(),
        "member": {"id": member.id, "email": member.email, "display_name": member.display_name, "role": member.role, "household_id": member.household_id},
    }


@app.post("/api/v2/auth/logout")
def logout(request: Request, member: Member = Depends(get_current_member), db: Session = Depends(get_db)):
    auth = request.headers.get("authorization", "")
    if auth.lower().startswith("bearer "):
        revoke_session_token(db, auth.split(" ", 1)[1].strip())
    record_audit(db, member.household_id, member.id, "auth.logout", "member", member.id, {})
    db.commit()
    return {"ok": True}


@app.get("/api/v2/me")
def get_me(member: Member = Depends(get_current_member), db: Session = Depends(get_db)):
    hh = db.get(Household, member.household_id)
    return {
        "member": {"id": member.id, "email": member.email, "display_name": member.display_name, "role": member.role},
        "household": {
            "id": hh.id,
            "name": hh.name,
            "is_demo": hh.is_demo,
            "emergency_stop_active": hh.emergency_stop_active,
            "manual_control_active": hh.manual_control_active,
        }
        if hh
        else None,
    }


# ---------------- Dashboard & Deterministic Engine ---------------- #


@app.get("/api/v2/dashboard")
def get_dashboard(member: Member = Depends(get_current_member), db: Session = Depends(get_db)):
    hh_id = member.household_id
    hh = db.get(Household, hh_id)
    snap = compute_household_snapshot(db, hh_id)
    cf = compute_cash_flow(snap["monthly_income_cents"], snap["monthly_expenses_cents"])
    nw = compute_net_worth(snap["assets_cents"], snap["liabilities_cents"])
    runway = compute_emergency_runway(snap["liquid_cash_cents"], snap["monthly_expenses_cents"])
    dti = compute_dti_ratio(snap["monthly_debt_min_cents"], snap["monthly_income_cents"])
    safe = compute_safe_to_spend(snap["liquid_cash_cents"], snap["unpaid_bills_cents"], committed_savings_cents=90000)
    health_score = compute_health_score(cf["savings_rate_pct"], runway["runway_months"], dti["dti_pct"], snap["assets_cents"], snap["liabilities_cents"])
    forecast = compute_cash_flow_forecast(snap["liquid_cash_cents"], snap["monthly_income_cents"], snap["monthly_expenses_cents"], months=6)

    accounts = db.execute(select(Account).where(Account.household_id == hh_id)).scalars().all()
    txs = db.execute(select(Transaction).where(Transaction.household_id == hh_id).order_by(Transaction.tx_date.desc())).scalars().all()
    bills = db.execute(select(Bill).where(Bill.household_id == hh_id).order_by(Bill.due_date.asc())).scalars().all()
    debts = db.execute(select(Debt).where(Debt.household_id == hh_id)).scalars().all()
    goals = db.execute(select(SavingsGoal).where(SavingsGoal.household_id == hh_id)).scalars().all()
    warnings = db.execute(select(RiskWarning).where(RiskWarning.household_id == hh_id).order_by(RiskWarning.detected_at.desc())).scalars().all()
    approvals = db.execute(select(Approval).where(Approval.household_id == hh_id).order_by(Approval.created_at.desc())).scalars().all()
    tasks = db.execute(select(KanbanTask).where(KanbanTask.household_id == hh_id)).scalars().all()
    nw_hist = db.execute(select(NetWorthSnapshot).where(NetWorthSnapshot.household_id == hh_id).order_by(NetWorthSnapshot.period.asc())).scalars().all()

    categories = {c.id: c for c in db.execute(select(Category).where(Category.household_id == hh_id)).scalars().all()}
    budgets = db.execute(select(Budget).where(Budget.household_id == hh_id)).scalars().all()
    spent_by_cat: dict[str, int] = {}
    for t in txs:
        if t.amount_cents < 0 and not t.is_transfer:
            spent_by_cat[t.category_name] = spent_by_cat.get(t.category_name, 0) + abs(t.amount_cents)
    budget_variance = compute_budget_variance([
        {
            "id": b.id,
            "name": categories[b.category_id].name if b.category_id in categories else "Uncategorized",
            "group": categories[b.category_id].group_name if b.category_id in categories else "Essentials",
            "color": categories[b.category_id].color if b.category_id in categories else "#00D9FF",
            "limit_cents": b.limit_cents,
            "spent_cents": spent_by_cat.get(categories[b.category_id].name if b.category_id in categories else "", 0),
        }
        for b in budgets
    ])

    return {
        "household": {
            "id": hh.id,
            "name": hh.name,
            "is_demo": hh.is_demo,
            "emergency_stop_active": hh.emergency_stop_active,
            "manual_control_active": hh.manual_control_active,
        },
        "metrics": {
            "cash_flow": cf,
            "net_worth": nw,
            "runway": runway,
            "dti": dti,
            "safe_to_spend": safe,
            "health_score": health_score,
            "forecast_6m": forecast,
        },
        "accounts": [
            {
                "id": a.id,
                "name": a.name,
                "institution": a.institution,
                "type": a.account_type,
                "balance_cents": a.balance_cents,
                "balance": cents_to_float(a.balance_cents),
                "apr": (a.apr_bps / 100.0) if a.apr_bps else None,
                "creditLimit": cents_to_float(a.credit_limit_cents) if a.credit_limit_cents else None,
                "status": a.status,
            }
            for a in accounts
        ],
        "transactions": [
            {
                "id": t.id,
                "date": t.tx_date,
                "merchant": t.merchant,
                "category": t.category_name,
                "accountId": t.account_id,
                "amount_cents": t.amount_cents,
                "amount": cents_to_float(t.amount_cents),
                "status": t.status,
                "is_transfer": t.is_transfer,
                "is_refund": t.is_refund,
                "notes": t.notes,
            }
            for t in txs
        ],
        "budgets": budget_variance,
        "bills": [
            {
                "id": b.id,
                "title": b.title,
                "amount_cents": b.amount_cents,
                "amount": cents_to_float(b.amount_cents),
                "dueDate": b.due_date,
                "category": b.category,
                "autopay": b.autopay,
                "paid": b.paid,
                "type": b.entry_type,
            }
            for b in bills
        ],
        "debts": [
            {
                "id": d.id,
                "name": d.name,
                "type": d.debt_type,
                "balance_cents": d.balance_cents,
                "balance": cents_to_float(d.balance_cents),
                "apr": d.apr_bps / 100.0,
                "minPayment": cents_to_float(d.min_payment_cents),
                "targetPayment": cents_to_float(d.target_payment_cents),
            }
            for d in debts
        ],
        "savings_goals": [
            {
                "id": g.id,
                "name": g.name,
                "targetAmount": cents_to_float(g.target_cents),
                "currentAmount": cents_to_float(g.current_cents),
                "monthlyContribution": cents_to_float(g.monthly_contribution_cents),
                "targetDate": g.target_date,
                "priority": g.priority,
                "color": g.color,
            }
            for g in goals
        ],
        "risk_warnings": [
            {
                "id": w.id,
                "title": w.title,
                "detail": w.explanation,
                "evidence": json.loads(w.evidence_json),
                "recommended_action": w.recommended_action,
                "recommendedWorkspace": w.recommended_workspace,
                "severity": w.severity,
                "amount": cents_to_float(w.amount_cents) if w.amount_cents is not None else None,
                "resolved": w.resolved,
                "detected_at": w.detected_at.isoformat(),
            }
            for w in warnings
        ],
        "approvals": [
            {
                "id": a.id,
                "title": a.title,
                "summary": a.summary,
                "category": a.category,
                "proposedBy": a.proposed_by,
                "estimatedImpact": cents_to_float(a.estimated_impact_cents),
                "status": a.status,
                "expires_at": a.expires_at.isoformat(),
            }
            for a in approvals
        ],
        "kanban_tasks": [
            {
                "id": t.id,
                "title": t.title,
                "description": t.description,
                "column": t.column_id,
                "priority": t.priority,
                "assignee": t.assignee,
                "dueDate": t.due_date,
                "progress": t.progress,
                "category": t.category,
                "requires_approval": t.requires_approval,
                "requires_verification": t.requires_verification,
                "approval_granted": t.approval_granted,
                "verified": t.verified,
                "comments": [
                    {"id": c.id, "author": c.author, "text": c.text, "timestamp": c.created_at.strftime("%Y-%m-%d %H:%M")}
                    for c in t.comments
                ],
            }
            for t in tasks
        ],
        "net_worth_history": [
            {
                "month": n.period,
                "assets": cents_to_float(n.assets_cents),
                "liabilities": cents_to_float(n.liabilities_cents),
                "netWorth": cents_to_float(n.net_worth_cents),
            }
            for n in nw_hist
        ],
    }


@app.post("/api/v2/transactions", status_code=201)
def create_transaction(
    payload: TransactionCreate,
    member: Member = Depends(require_role("member")),
    db: Session = Depends(get_db),
):
    account = db.get(Account, payload.account_id)
    if not account or account.household_id != member.household_id:
        raise HTTPException(status_code=404, detail="Account not found in your household.")

    tx = Transaction(
        id=f"tx_{secrets.token_hex(8)}",
        household_id=member.household_id,
        account_id=account.id,
        tx_date=payload.tx_date,
        merchant=payload.merchant.strip(),
        category_name=payload.category_name.strip(),
        amount_cents=payload.amount_cents,
        status=payload.status,
        is_transfer=payload.is_transfer,
        is_refund=payload.is_refund,
        is_subscription=payload.is_subscription,
        notes=payload.notes.strip(),
    )
    account.balance_cents += payload.amount_cents
    db.add(tx)
    record_audit(db, member.household_id, member.id, "transaction.created", "transaction", tx.id, {"amount_cents": payload.amount_cents})
    db.commit()
    return {"id": tx.id, "balance_cents": account.balance_cents}


@app.patch("/api/v2/budgets/{budget_id}")
def update_budget(
    budget_id: str,
    payload: BudgetUpdateRequest,
    member: Member = Depends(require_role("member")),
    db: Session = Depends(get_db),
):
    b = db.get(Budget, budget_id)
    if not b or b.household_id != member.household_id:
        raise HTTPException(status_code=404, detail="Budget not found.")
    b.limit_cents = payload.limit_cents
    record_audit(db, member.household_id, member.id, "budget.updated", "budget", b.id, {"limit_cents": payload.limit_cents})
    db.commit()
    return {"id": b.id, "limit_cents": b.limit_cents}


@app.post("/api/v2/bills", status_code=201)
def create_bill(payload: BillCreate, member: Member = Depends(require_role("member")), db: Session = Depends(get_db)):
    bill = Bill(
        id=f"bill_{secrets.token_hex(8)}",
        household_id=member.household_id,
        title=payload.title.strip(),
        category=payload.category.strip(),
        amount_cents=payload.amount_cents,
        due_date=payload.due_date,
        entry_type=payload.entry_type,
        autopay=payload.autopay,
        is_essential=payload.is_essential,
    )
    db.add(bill)
    record_audit(db, member.household_id, member.id, "bill.created", "bill", bill.id, {"amount_cents": bill.amount_cents})
    db.commit()
    return {"id": bill.id}


@app.post("/api/v2/bills/{bill_id}/toggle-paid")
def toggle_bill_paid(bill_id: str, member: Member = Depends(require_role("member")), db: Session = Depends(get_db)):
    bill = db.get(Bill, bill_id)
    if not bill or bill.household_id != member.household_id:
        raise HTTPException(status_code=404, detail="Bill not found.")
    bill.paid = not bill.paid
    record_audit(db, member.household_id, member.id, "bill.toggled", "bill", bill.id, {"paid": bill.paid})
    db.commit()
    return {"id": bill.id, "paid": bill.paid}


@app.post("/api/v2/goals", status_code=201)
def create_goal(payload: GoalCreate, member: Member = Depends(require_role("member")), db: Session = Depends(get_db)):
    goal = SavingsGoal(
        id=f"goal_{secrets.token_hex(8)}",
        household_id=member.household_id,
        name=payload.name.strip(),
        target_cents=payload.target_cents,
        current_cents=payload.current_cents,
        monthly_contribution_cents=payload.monthly_contribution_cents,
        target_date=payload.target_date,
        priority=payload.priority,
        color=payload.color,
    )
    db.add(goal)
    db.commit()
    return {"id": goal.id}


@app.post("/api/v2/goals/{goal_id}/contribute")
def contribute_goal(goal_id: str, payload: GoalContributeRequest, member: Member = Depends(require_role("member")), db: Session = Depends(get_db)):
    goal = db.get(SavingsGoal, goal_id)
    if not goal or goal.household_id != member.household_id:
        raise HTTPException(status_code=404, detail="Goal not found.")
    goal.current_cents += payload.amount_cents
    record_audit(db, member.household_id, member.id, "goal.contributed", "savings_goal", goal.id, {"amount_cents": payload.amount_cents})
    db.commit()
    return {"id": goal.id, "current_cents": goal.current_cents}


@app.post("/api/v2/debts/compare")
def compare_debts(payload: DebtCompareRequest, member: Member = Depends(get_current_member), db: Session = Depends(get_db)):
    debts = db.execute(select(Debt).where(Debt.household_id == member.household_id, Debt.debt_type != "mortgage")).scalars().all()
    debt_dicts = [
        {"id": d.id, "name": d.name, "balance_cents": d.balance_cents, "apr_bps": d.apr_bps, "min_payment_cents": d.min_payment_cents}
        for d in debts
    ]
    avalanche = compute_debt_payoff_schedule(debt_dicts, payload.extra_monthly_cents, "avalanche")
    snowball = compute_debt_payoff_schedule(debt_dicts, payload.extra_monthly_cents, "snowball")
    return {
        "avalanche": avalanche,
        "snowball": snowball,
        "interest_saved_with_avalanche_cents": max(0, snowball["total_interest_cents"] - avalanche["total_interest_cents"]),
    }


@app.post("/api/v2/retirement/project")
def project_retirement(payload: RetirementRequest, member: Member = Depends(get_current_member), db: Session = Depends(get_db)):
    ret_accounts = db.execute(
        select(Account).where(Account.household_id == member.household_id, Account.account_type == "retirement")
    ).scalars().all()
    starting_cents = sum(max(0, a.balance_cents) for a in ret_accounts)
    return compute_retirement_scenario(
        starting_cents=starting_cents,
        monthly_contribution_cents=payload.monthly_contribution_cents,
        current_age=payload.current_age,
        retirement_age=payload.retirement_age,
        annual_return_pct=payload.annual_return_pct,
        annual_inflation_pct=payload.annual_inflation_pct,
        safe_withdrawal_pct=payload.safe_withdrawal_pct,
    )


# ---------------- Imports & Safe Exports ---------------- #


@app.post("/api/v2/imports/preview")
async def preview_import(
    account_id: str = Form(...),
    column_mapping_json: str = Form(...),
    date_format: str = Form("%Y-%m-%d"),
    currency: str = Form("USD"),
    file: UploadFile = File(...),
    member: Member = Depends(require_role("member")),
    db: Session = Depends(get_db),
):
    content = await file.read(MAX_IMPORT_BYTES + 1)
    if len(content) > MAX_IMPORT_BYTES:
        raise HTTPException(status_code=413, detail=f"Uploaded file exceeds maximum allowed size ({MAX_IMPORT_BYTES} bytes).")
    try:
        mapping = json.loads(column_mapping_json)
    except json.JSONDecodeError as exc:
        raise HTTPException(status_code=400, detail="column_mapping_json must be valid JSON.") from exc

    batch = create_import_preview(
        db=db,
        household_id=member.household_id,
        member_id=member.id,
        account_id=account_id,
        filename=file.filename or "upload.csv",
        file_bytes=content,
        column_mapping=mapping,
        date_format=date_format,
        currency=currency,
    )
    return {
        "batch_id": batch.id,
        "status": batch.status,
        "file_sha256": batch.file_sha256,
        "reconciliation": json.loads(batch.reconciliation_json),
        "preview_rows": json.loads(batch.preview_rows_json),
    }


@app.post("/api/v2/imports/{batch_id}/commit")
def commit_import(batch_id: str, member: Member = Depends(require_role("admin")), db: Session = Depends(get_db)):
    batch = approve_and_commit_import(db, member.household_id, member.id, batch_id)
    return {"batch_id": batch.id, "status": batch.status, "committed_count": batch.committed_count}


@app.post("/api/v2/imports/{batch_id}/rollback")
def rollback_import(
    batch_id: str,
    payload: dict | None = Body(default=None),
    member: Member = Depends(require_role("admin")),
    db: Session = Depends(get_db),
):
    reason = str((payload or {}).get("reason") or "User requested rollback")
    batch = rollback_import_batch(db, member.household_id, member.id, batch_id, reason=reason)
    return {"batch_id": batch.id, "status": batch.status, "rollback_reason": batch.rollback_reason}


def _serialize_batch_detail(db: Session, batch: ImportBatch) -> dict:
    acc = db.get(Account, batch.account_id)
    uploader = db.get(Member, batch.uploaded_by_member_id)
    approver = db.get(Member, batch.approved_by_member_id) if batch.approved_by_member_id else None
    dups = db.execute(
        select(DuplicateCandidate).where(DuplicateCandidate.household_id == batch.household_id, DuplicateCandidate.import_batch_id == batch.id)
    ).scalars().all()
    xfers = db.execute(
        select(TransferMatch).where(TransferMatch.household_id == batch.household_id, TransferMatch.import_batch_id == batch.id)
    ).scalars().all()
    return {
        "batch_id": batch.id,
        "id": batch.id,
        "filename": batch.original_filename,
        "format": batch.file_format,
        "account_id": batch.account_id,
        "account_name": acc.name if acc else batch.account_id,
        "account_type": acc.account_type if acc else "checking",
        "institution": batch.institution or "Unknown Institution",
        "account_alias_masked": batch.account_alias_masked or "Account",
        "currency": batch.currency,
        "statement_start_date": batch.statement_start_date,
        "statement_end_date": batch.statement_end_date,
        "status": batch.status,
        "data_status": batch.data_status or "provisional",
        "reconciliation_status": batch.reconciliation_status or "unverified",
        "row_count": batch.row_count,
        "duplicate_count": batch.duplicate_count,
        "committed_count": batch.committed_count,
        "file_sha256": batch.file_sha256,
        "uploaded_by": uploader.display_name if uploader else batch.uploaded_by_member_id,
        "approved_by": approver.display_name if approver else None,
        "created_at": batch.created_at.isoformat(),
        "committed_at": batch.committed_at.isoformat() if batch.committed_at else None,
        "rollback_reason": batch.rollback_reason,
        "rolled_back_at": batch.rolled_back_at.isoformat() if batch.rolled_back_at else None,
        "reconciliation": json.loads(batch.reconciliation_json or "{}"),
        "analysis": json.loads(batch.analysis_json or "{}"),
        "preview_rows": json.loads(batch.preview_rows_json or "[]"),
        "duplicate_candidates": [
            {
                "id": d.id,
                "row_number": d.row_number,
                "candidate_kind": d.candidate_kind,
                "existing_tx_id": d.existing_tx_id,
                "reason": d.reason,
                "similarity_bps": d.similarity_bps,
                "resolution": d.resolution,
            }
            for d in dups
        ],
        "transfer_matches": [
            {
                "id": t.id,
                "source_tx_ref": t.source_tx_ref,
                "counterparty_tx_id": t.counterparty_tx_id,
                "counterparty_account_id": t.counterparty_account_id,
                "match_kind": t.match_kind,
                "amount_cents": t.amount_cents,
                "confidence_bps": t.confidence_bps,
                "notes": t.notes,
            }
            for t in xfers
        ],
    }


@app.post("/api/v2/statements/preview")
async def preview_statement_upload(
    account_id: str = Form(...),
    column_mapping_json: str = Form("{}"),
    date_format: str = Form(""),
    currency: str = Form("USD"),
    opening_balance_cents: str = Form(""),
    closing_balance_cents: str = Form(""),
    external_ai_consent: bool = Form(False),
    file: UploadFile = File(...),
    member: Member = Depends(require_role("member")),
    db: Session = Depends(get_db),
):
    content = await file.read(MAX_IMPORT_BYTES + 1)
    if len(content) > MAX_IMPORT_BYTES:
        raise HTTPException(status_code=413, detail=f"Uploaded file exceeds maximum allowed size ({MAX_IMPORT_BYTES} bytes).")
    try:
        mapping = json.loads(column_mapping_json or "{}")
    except json.JSONDecodeError as exc:
        raise HTTPException(status_code=400, detail="column_mapping_json must be valid JSON.") from exc

    open_override = int(opening_balance_cents) if opening_balance_cents.strip().lstrip("-").isdigit() else None
    close_override = int(closing_balance_cents) if closing_balance_cents.strip().lstrip("-").isdigit() else None

    batch = create_statement_preview(
        db=db,
        household_id=member.household_id,
        member_id=member.id,
        account_id=account_id,
        filename=file.filename or "statement.csv",
        file_bytes=content,
        column_mapping=mapping,
        date_format=date_format.strip() or None,
        currency=currency,
        opening_balance_override_cents=open_override,
        closing_balance_override_cents=close_override,
        external_ai_consent=external_ai_consent,
    )
    return _serialize_batch_detail(db, batch)


@app.get("/api/v2/statements/categories")
def list_supported_statement_categories():
    return {"categories": SUPPORTED_CATEGORIES}


@app.get("/api/v2/statements/{batch_id}")
def get_statement_detail(batch_id: str, member: Member = Depends(get_current_member), db: Session = Depends(get_db)):
    batch = db.get(ImportBatch, batch_id)
    if not batch or batch.household_id != member.household_id:
        raise HTTPException(status_code=404, detail="Statement batch not found.")
    return _serialize_batch_detail(db, batch)


@app.patch("/api/v2/statements/{batch_id}/rows/{row_number}")
def update_statement_preview_row(
    batch_id: str,
    row_number: int,
    payload: dict = Body(...),
    member: Member = Depends(require_role("member")),
    db: Session = Depends(get_db),
):
    batch = db.get(ImportBatch, batch_id)
    if not batch or batch.household_id != member.household_id:
        raise HTTPException(status_code=404, detail="Statement batch not found.")
    if batch.status != "preview":
        raise HTTPException(status_code=409, detail="Only preview batches can be modified before approval.")

    rows = json.loads(batch.preview_rows_json or "[]")
    target = next((r for r in rows if int(r.get("row_number", 0)) == row_number), None)
    if not target:
        raise HTTPException(status_code=404, detail="Row not found in statement preview.")

    if "category_name" in payload and str(payload["category_name"]).strip():
        new_cat = str(payload["category_name"]).strip()[:100]
        target["category_name"] = new_cat
        target["classification_source"] = "user_override"
        target["confidence_bps"] = 10000
        target["needs_review"] = False
        if new_cat in {"Internal transfers", "Savings", "Investments"}:
            target["is_transfer"] = True
        if new_cat == "Subscriptions":
            target["is_subscription"] = True
        if payload.get("save_rule"):
            pattern = str(payload.get("rule_pattern") or target["merchant"]).strip()[:160]
            if pattern:
                existing_rule = db.execute(
                    select(MerchantRule).where(MerchantRule.household_id == member.household_id, MerchantRule.pattern == pattern)
                ).scalar_one_or_none()
                if existing_rule:
                    existing_rule.category_name = new_cat
                    existing_rule.is_transfer = bool(target.get("is_transfer"))
                    existing_rule.is_subscription = bool(target.get("is_subscription"))
                else:
                    db.add(MerchantRule(
                        id=f"mr_{secrets.token_hex(6)}",
                        household_id=member.household_id,
                        pattern=pattern,
                        match_type="contains",
                        category_name=new_cat,
                        is_transfer=bool(target.get("is_transfer")),
                        is_subscription=bool(target.get("is_subscription")),
                        source="correction",
                    ))
    if "skip_commit" in payload:
        target["skip_commit"] = bool(payload["skip_commit"])

    batch.preview_rows_json = json.dumps(rows)
    recalculate_batch_analysis(db, batch)
    record_audit(db, member.household_id, member.id, "statement.row_updated", "import_batch", batch.id, {"row": row_number, "category": target["category_name"], "skip_commit": target.get("skip_commit")})
    db.commit()
    db.refresh(batch)
    return _serialize_batch_detail(db, batch)


@app.post("/api/v2/statements/{batch_id}/duplicates/{candidate_id}")
def resolve_statement_duplicate(
    batch_id: str,
    candidate_id: str,
    payload: dict = Body(...),
    member: Member = Depends(require_role("member")),
    db: Session = Depends(get_db),
):
    batch = db.get(ImportBatch, batch_id)
    if not batch or batch.household_id != member.household_id:
        raise HTTPException(status_code=404, detail="Statement batch not found.")
    cand = db.get(DuplicateCandidate, candidate_id)
    if not cand or cand.household_id != member.household_id or cand.import_batch_id != batch.id:
        raise HTTPException(status_code=404, detail="Duplicate candidate not found.")
    resolution = str(payload.get("resolution") or "").lower()
    if resolution not in {"keep", "skip"}:
        raise HTTPException(status_code=400, detail="resolution must be 'keep' or 'skip'.")

    cand.resolution = resolution
    cand.resolved_by_member_id = member.id
    rows = json.loads(batch.preview_rows_json or "[]")
    for r in rows:
        if int(r.get("row_number", 0)) == cand.row_number:
            r["skip_commit"] = resolution == "skip"
            if resolution == "keep":
                r["needs_review"] = False
            break
    batch.preview_rows_json = json.dumps(rows)
    recalculate_batch_analysis(db, batch)
    record_audit(db, member.household_id, member.id, "statement.duplicate_resolved", "duplicate_candidate", cand.id, {"resolution": resolution})
    db.commit()
    db.refresh(batch)
    return _serialize_batch_detail(db, batch)


@app.patch("/api/v2/statements/{batch_id}/account")
def update_statement_account_and_balances(
    batch_id: str,
    payload: dict = Body(...),
    member: Member = Depends(require_role("member")),
    db: Session = Depends(get_db),
):
    batch = db.get(ImportBatch, batch_id)
    if not batch or batch.household_id != member.household_id:
        raise HTTPException(status_code=404, detail="Statement batch not found.")
    if batch.status != "preview":
        raise HTTPException(status_code=409, detail="Cannot remap account after import commit.")
    account_id = str(payload.get("account_id") or batch.account_id)
    acc = db.get(Account, account_id)
    if not acc or acc.household_id != member.household_id:
        raise HTTPException(status_code=404, detail="Target account not found.")

    batch.account_id = acc.id
    if "opening_balance_cents" in payload and payload["opening_balance_cents"] is not None:
        batch.opening_balance_cents = int(payload["opening_balance_cents"])
    if "closing_balance_cents" in payload and payload["closing_balance_cents"] is not None:
        batch.closing_balance_cents = int(payload["closing_balance_cents"])

    rows = json.loads(batch.preview_rows_json or "[]")
    total_credits = sum(int(r["amount_cents"]) for r in rows if int(r["amount_cents"]) >= 0)
    total_debits = sum(abs(int(r["amount_cents"])) for r in rows if int(r["amount_cents"]) < 0)
    recon = json.loads(batch.reconciliation_json or "{}")
    new_rec = reconcile_account_balance(acc.account_type, batch.opening_balance_cents, batch.closing_balance_cents, total_credits, total_debits)
    recon.update(new_rec)
    batch.calculated_closing_cents = new_rec["calculated_closing_cents"]
    batch.reconciliation_diff_cents = new_rec["difference_cents"]
    batch.reconciliation_status = new_rec["status"]
    batch.reconciliation_json = json.dumps(recon)
    recalculate_batch_analysis(db, batch)
    rec_row = db.execute(select(ReconciliationRecord).where(ReconciliationRecord.import_batch_id == batch.id)).scalar_one_or_none()
    if rec_row:
        rec_row.account_id = acc.id
        rec_row.account_type = acc.account_type
        rec_row.opening_balance_cents = batch.opening_balance_cents
        rec_row.reported_closing_cents = batch.closing_balance_cents
        rec_row.calculated_closing_cents = new_rec["calculated_closing_cents"]
        rec_row.difference_cents = new_rec["difference_cents"]
        rec_row.status = new_rec["status"]
        rec_row.notes_json = json.dumps(new_rec["notes"])
    record_audit(db, member.household_id, member.id, "statement.reconciled", "import_batch", batch.id, {"status": new_rec["status"], "account_id": acc.id})
    db.commit()
    db.refresh(batch)
    return _serialize_batch_detail(db, batch)


@app.post("/api/v2/statements/{batch_id}/cancel")
def cancel_statement_preview(batch_id: str, member: Member = Depends(require_role("member")), db: Session = Depends(get_db)):
    batch = db.get(ImportBatch, batch_id)
    if not batch or batch.household_id != member.household_id:
        raise HTTPException(status_code=404, detail="Statement batch not found.")
    if batch.status != "preview":
        raise HTTPException(status_code=409, detail="Only preview imports can be cancelled.")
    batch.status = "rejected"
    record_audit(db, member.household_id, member.id, "statement.cancelled", "import_batch", batch.id, {})
    db.commit()
    return {"batch_id": batch.id, "status": batch.status}


@app.get("/api/v2/statements/{batch_id}/file")
def download_original_statement(batch_id: str, member: Member = Depends(require_role("member")), db: Session = Depends(get_db)):
    batch = db.get(ImportBatch, batch_id)
    if not batch or batch.household_id != member.household_id:
        raise HTTPException(status_code=404, detail="Statement batch not found.")
    from pathlib import Path as _Path
    resolved_base = IMPORTS_DIR.resolve()
    target = _Path(batch.stored_path).resolve()
    if not target.is_relative_to(resolved_base) or not target.exists():
        raise HTTPException(status_code=404, detail="Original statement file is unavailable.")
    return FileResponse(
        path=str(target),
        filename=batch.original_filename,
        media_type="application/octet-stream",
        headers={"X-Content-Type-Options": "nosniff"},
    )


@app.get("/api/v2/statements/{batch_id}/export.csv")
def export_statement_csv(batch_id: str, member: Member = Depends(get_current_member), db: Session = Depends(get_db)):
    batch = db.get(ImportBatch, batch_id)
    if not batch or batch.household_id != member.household_id:
        raise HTTPException(status_code=404, detail="Statement batch not found.")
    return PlainTextResponse(
        content=export_statement_analysis_csv_safe(batch),
        media_type="text/csv",
        headers={"Content-Disposition": f'attachment; filename="fortress-statement-{batch.id}.csv"'},
    )


@app.get("/api/v2/statements/{batch_id}/export.xlsx")
def export_statement_xlsx(batch_id: str, member: Member = Depends(get_current_member), db: Session = Depends(get_db)):
    batch = db.get(ImportBatch, batch_id)
    if not batch or batch.household_id != member.household_id:
        raise HTTPException(status_code=404, detail="Statement batch not found.")
    return Response(
        content=export_statement_analysis_xlsx_safe(batch),
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f'attachment; filename="fortress-statement-{batch.id}.xlsx"'},
    )


@app.get("/api/v2/rules/merchants")
def list_merchant_rules(member: Member = Depends(get_current_member), db: Session = Depends(get_db)):
    rules = db.execute(select(MerchantRule).where(MerchantRule.household_id == member.household_id).order_by(MerchantRule.priority.asc())).scalars().all()
    return [
        {
            "id": r.id,
            "pattern": r.pattern,
            "match_type": r.match_type,
            "category_name": r.category_name,
            "is_transfer": r.is_transfer,
            "is_subscription": r.is_subscription,
            "source": r.source,
            "priority": r.priority,
        }
        for r in rules
    ]


@app.post("/api/v2/rules/merchants", status_code=201)
def create_merchant_rule(payload: dict = Body(...), member: Member = Depends(require_role("member")), db: Session = Depends(get_db)):
    pattern = str(payload.get("pattern") or "").strip()[:160]
    category_name = str(payload.get("category_name") or "").strip()[:100]
    if not pattern or not category_name:
        raise HTTPException(status_code=400, detail="pattern and category_name are required.")
    existing = db.execute(
        select(MerchantRule).where(MerchantRule.household_id == member.household_id, MerchantRule.pattern == pattern)
    ).scalar_one_or_none()
    if existing:
        existing.category_name = category_name
        existing.is_transfer = bool(payload.get("is_transfer"))
        existing.is_subscription = bool(payload.get("is_subscription"))
        rule = existing
    else:
        rule = MerchantRule(
            id=f"mr_{secrets.token_hex(6)}",
            household_id=member.household_id,
            pattern=pattern,
            match_type=str(payload.get("match_type") or "contains"),
            category_name=category_name,
            is_transfer=bool(payload.get("is_transfer")),
            is_subscription=bool(payload.get("is_subscription")),
            source="user",
        )
        db.add(rule)
    record_audit(db, member.household_id, member.id, "rule.saved", "merchant_rule", rule.id, {"pattern": pattern, "category": category_name})
    db.commit()
    return {"id": rule.id, "pattern": rule.pattern, "category_name": rule.category_name}


@app.delete("/api/v2/rules/merchants/{rule_id}")
def delete_merchant_rule(rule_id: str, member: Member = Depends(require_role("member")), db: Session = Depends(get_db)):
    rule = db.get(MerchantRule, rule_id)
    if not rule or rule.household_id != member.household_id:
        raise HTTPException(status_code=404, detail="Rule not found.")
    db.delete(rule)
    record_audit(db, member.household_id, member.id, "rule.deleted", "merchant_rule", rule_id, {})
    db.commit()
    return {"deleted": True}


@app.get("/api/v2/imports")
def list_imports(member: Member = Depends(get_current_member), db: Session = Depends(get_db)):
    batches = db.execute(select(ImportBatch).where(ImportBatch.household_id == member.household_id).order_by(ImportBatch.created_at.desc())).scalars().all()
    accounts = {a.id: a.name for a in db.execute(select(Account).where(Account.household_id == member.household_id)).scalars().all()}
    members = {m.id: m.display_name for m in db.execute(select(Member).where(Member.household_id == member.household_id)).scalars().all()}
    return [
        {
            "id": b.id,
            "filename": b.original_filename,
            "format": b.file_format,
            "account_id": b.account_id,
            "account_name": accounts.get(b.account_id, b.account_id),
            "institution": b.institution or "Local Statement",
            "statement_start_date": b.statement_start_date,
            "statement_end_date": b.statement_end_date,
            "status": b.status,
            "reconciliation_status": b.reconciliation_status or "unverified",
            "data_status": b.data_status or "provisional",
            "row_count": b.row_count,
            "duplicate_count": b.duplicate_count,
            "committed_count": b.committed_count,
            "uploaded_by": members.get(b.uploaded_by_member_id, b.uploaded_by_member_id),
            "approved_by": members.get(b.approved_by_member_id, None) if b.approved_by_member_id else None,
            "rollback_reason": b.rollback_reason,
            "rolled_back_at": b.rolled_back_at.isoformat() if b.rolled_back_at else None,
            "sha256": b.file_sha256,
            "created_at": b.created_at.isoformat(),
        }
        for b in batches
    ]


@app.get("/api/v2/exports/transactions.csv")
def export_csv(member: Member = Depends(get_current_member), db: Session = Depends(get_db)):
    txs = db.execute(select(Transaction).where(Transaction.household_id == member.household_id).order_by(Transaction.tx_date.desc())).scalars().all()
    csv_text = export_transactions_csv_safe(txs)
    return PlainTextResponse(
        content=csv_text,
        media_type="text/csv",
        headers={"Content-Disposition": 'attachment; filename="fortress-transactions-safe.csv"'},
    )


@app.get("/api/v2/exports/transactions.xlsx")
def export_xlsx(member: Member = Depends(get_current_member), db: Session = Depends(get_db)):
    txs = db.execute(select(Transaction).where(Transaction.household_id == member.household_id).order_by(Transaction.tx_date.desc())).scalars().all()
    data = export_transactions_xlsx_safe(txs)
    return Response(
        content=data,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": 'attachment; filename="fortress-transactions-safe.xlsx"'},
    )


@app.get("/api/v2/templates/import.csv")
def template_csv():
    return PlainTextResponse(
        content=build_import_template_csv(),
        media_type="text/csv",
        headers={"Content-Disposition": 'attachment; filename="fortress-import-template.csv"'},
    )


@app.get("/api/v2/templates/import.xlsx")
def template_xlsx():
    return Response(
        content=build_import_template_xlsx(),
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": 'attachment; filename="fortress-import-template.xlsx"'},
    )


# ---------------- Early Warning, Digital Twin, Paycheck, Purchase ---------------- #


@app.post("/api/v2/risks/scan")
def scan_risks(member: Member = Depends(require_role("member")), db: Session = Depends(get_db)):
    created = run_early_warning_scan(db, member.household_id)
    return {"new_warnings_count": len(created), "new_warning_ids": [w.id for w in created]}


@app.post("/api/v2/risks/{warning_id}/resolve")
def resolve_risk(warning_id: str, member: Member = Depends(require_role("member")), db: Session = Depends(get_db)):
    w = db.get(RiskWarning, warning_id)
    if not w or w.household_id != member.household_id:
        raise HTTPException(status_code=404, detail="Warning not found.")
    w.resolved = True
    record_audit(db, member.household_id, member.id, "risk.resolved", "risk_warning", w.id, {})
    db.commit()
    return {"id": w.id, "resolved": True}


@app.post("/api/v2/simulations", status_code=201)
def create_simulation(payload: DigitalTwinRequest, member: Member = Depends(require_role("member")), db: Session = Depends(get_db)):
    sim = run_digital_twin_simulation(
        db=db,
        household_id=member.household_id,
        name=payload.name,
        years=payload.years,
        monthly_contribution_cents=payload.monthly_contribution_cents,
        income_change_pct=payload.income_change_pct,
        emergency_shock_cents=payload.emergency_shock_cents,
        major_purchase_cents=payload.major_purchase_cents,
        extra_debt_payment_cents=payload.extra_debt_payment_cents,
        annual_return_pct=payload.annual_return_pct,
        annual_inflation_pct=payload.annual_inflation_pct,
    )
    return {"id": sim.id, "name": sim.name, "results": json.loads(sim.results_json)}


@app.get("/api/v2/simulations")
def list_simulations(member: Member = Depends(get_current_member), db: Session = Depends(get_db)):
    sims = db.execute(select(Simulation).where(Simulation.household_id == member.household_id).order_by(Simulation.created_at.desc())).scalars().all()
    return [{"id": s.id, "name": s.name, "results": json.loads(s.results_json), "created_at": s.created_at.isoformat()} for s in sims]


@app.post("/api/v2/paychecks/propose", status_code=201)
def propose_paycheck(payload: PaycheckProposalRequest, member: Member = Depends(require_role("member")), db: Session = Depends(get_db)):
    p = create_paycheck_proposal(
        db=db,
        household_id=member.household_id,
        member_id=member.id,
        source_period_key=payload.source_period_key,
        frequency=payload.frequency,
        paycheck_cents=payload.paycheck_cents,
        extra_savings_pct=payload.extra_savings_pct,
        extra_invest_pct=payload.extra_invest_pct,
        extra_debt_pct=payload.extra_debt_pct,
    )
    return {
        "id": p.id,
        "approval_id": p.approval_id,
        "protected_cents": p.protected_cents,
        "discretionary_cents": p.discretionary_cents,
        "allocations": json.loads(p.allocations_json),
        "status": p.status,
    }


@app.post("/api/v2/purchases/evaluate", status_code=201)
def evaluate_purchase_route(payload: PurchaseAdvisorRequest, member: Member = Depends(require_role("member")), db: Session = Depends(get_db)):
    ev = evaluate_purchase(
        db=db,
        household_id=member.household_id,
        item_name=payload.item_name,
        price_cents=payload.price_cents,
        down_payment_cents=payload.down_payment_cents,
        fees_cents=payload.fees_cents,
        apr_bps=payload.apr_bps,
        term_months=payload.term_months,
        monthly_ownership_cost_cents=payload.monthly_ownership_cost_cents,
        opportunity_return_pct=payload.opportunity_return_pct,
        horizon_years=payload.horizon_years,
    )
    return {"id": ev.id, "item_name": ev.item_name, "classification": ev.classification, "result": json.loads(ev.result_json)}


# ---------------- Approvals, Kanban State Machine & Audit ---------------- #


@app.post("/api/v2/approvals/{approval_id}/decide")
def decide_approval(approval_id: str, payload: ApprovalDecisionRequest, member: Member = Depends(require_role("admin")), db: Session = Depends(get_db)):
    app_row = db.get(Approval, approval_id)
    if not app_row or app_row.household_id != member.household_id:
        raise HTTPException(status_code=404, detail="Approval not found.")

    expires = app_row.expires_at
    if expires.tzinfo is None:
        expires = expires.replace(tzinfo=timezone.utc)
    if expires <= datetime.now(timezone.utc):
        app_row.status = "expired"
        db.commit()
        raise HTTPException(status_code=409, detail="Approval has expired and cannot be executed.")

    if app_row.status != "pending":
        raise HTTPException(status_code=409, detail=f"Approval already resolved as '{app_row.status}'.")

    app_row.status = payload.decision
    app_row.decided_by_member_id = member.id
    app_row.decided_at = datetime.now(timezone.utc)
    if app_row.reference_type == "paycheck_proposal" and app_row.reference_id:
        prop = db.get(PaycheckProposal, app_row.reference_id)
        if prop:
            prop.status = payload.decision

    record_audit(db, member.household_id, member.id, "approval.decided", "approval", app_row.id, {"decision": payload.decision})
    db.commit()
    return {"id": app_row.id, "status": app_row.status}


@app.get("/api/v2/kanban/transitions")
def get_kanban_transitions():
    return {k: sorted(v) for k, v in KANBAN_TRANSITIONS.items()}


@app.post("/api/v2/kanban", status_code=201)
def create_kanban_task(payload: KanbanTaskCreate, member: Member = Depends(require_role("member")), db: Session = Depends(get_db)):
    task = KanbanTask(
        id=f"kt_{secrets.token_hex(8)}",
        household_id=member.household_id,
        title=payload.title.strip(),
        description=payload.description.strip(),
        column_id=payload.column_id,
        priority=payload.priority,
        assignee=payload.assignee.strip(),
        due_date=payload.due_date,
        category=payload.category.strip(),
        requires_approval=payload.requires_approval,
        requires_verification=payload.requires_verification,
        dependencies_json=json.dumps(payload.dependencies),
    )
    db.add(task)
    record_audit(db, member.household_id, member.id, "kanban.created", "kanban_task", task.id, {"column": task.column_id})
    db.commit()
    return {"id": task.id, "column_id": task.column_id}


@app.post("/api/v2/kanban/{task_id}/move")
def move_kanban_task(task_id: str, payload: KanbanMoveRequest, member: Member = Depends(require_role("member")), db: Session = Depends(get_db)):
    try:
        task = transition_kanban_task(
            db=db,
            household_id=member.household_id,
            member_id=member.id,
            task_id=task_id,
            target_column=payload.target_column,
            approval_granted=payload.approval_granted,
            verified=payload.verified,
            actor_role=member.role,
        )
    except PermissionError as exc:
        raise HTTPException(status_code=403, detail=str(exc)) from exc
    return {
        "id": task.id,
        "column_id": task.column_id,
        "progress": task.progress,
        "external_transaction_authorized": False,
    }


@app.post("/api/v2/kanban/{task_id}/comments", status_code=201)
def comment_kanban(task_id: str, payload: KanbanCommentRequest, member: Member = Depends(require_role("member")), db: Session = Depends(get_db)):
    task = db.get(KanbanTask, task_id)
    if not task or task.household_id != member.household_id:
        raise HTTPException(status_code=404, detail="Kanban task not found.")
    comment = KanbanComment(
        id=f"kc_{secrets.token_hex(8)}",
        task_id=task.id,
        household_id=member.household_id,
        author=member.display_name,
        text=payload.text.strip(),
    )
    db.add(comment)
    db.commit()
    return {"id": comment.id}


@app.post("/api/v2/kanban/generate")
def auto_generate_tasks(member: Member = Depends(require_role("member")), db: Session = Depends(get_db)):
    created = generate_tasks_from_risks_and_bills(db, member.household_id, member.id)
    return {"created_count": len(created), "task_ids": [t.id for t in created]}


@app.post("/api/v2/safety/emergency-stop")
def toggle_emergency_stop(payload: SafetyToggleRequest, member: Member = Depends(require_role("admin")), db: Session = Depends(get_db)):
    hh = db.get(Household, member.household_id)
    if not payload.active and hh.emergency_stop_active and not payload.confirmed:
        raise HTTPException(
            status_code=400,
            detail="Explicit admin confirmation (confirmed=true) is required before resuming automated operations.",
        )
    hh.emergency_stop_active = payload.active
    suspension_report = {"cancelled_workflows": [], "non_cancellable_jobs": []}
    if payload.active:
        hh.manual_control_active = True
        suspension_report = automation_controller.suspend_all()
    record_audit(
        db,
        member.household_id,
        member.id,
        "safety.emergency_stop",
        "household",
        hh.id,
        {"active": payload.active, **suspension_report},
    )
    db.commit()
    return {
        "emergency_stop_active": hh.emergency_stop_active,
        "manual_control_active": hh.manual_control_active,
        **suspension_report,
    }


@app.get("/api/v2/audit-logs")
def get_audit_logs(limit: int = Query(default=50, ge=1, le=200), member: Member = Depends(require_role("admin")), db: Session = Depends(get_db)):
    logs = db.execute(
        select(AuditLog).where(AuditLog.household_id == member.household_id).order_by(AuditLog.created_at.desc()).limit(limit)
    ).scalars().all()
    return [
        {
            "id": l.id,
            "action": l.action,
            "entity_type": l.entity_type,
            "entity_id": l.entity_id,
            "details": json.loads(l.details_json),
            "created_at": l.created_at.isoformat(),
        }
        for l in logs
    ]


# ---------------- Phase 3: Capabilities, Hermes Team, Voice Router, Automation & Telegram ---------------- #


@app.get("/api/v2/capabilities")
def get_capabilities():
    return discover_capabilities()


@app.get("/api/v2/hermes/skills")
def list_hermes_skills():
    return {
        "runtime": "deterministic-orchestrator-hermes-pending",
        "skills": HERMES_SKILLS,
    }


@app.post("/api/v2/hermes/invoke")
def invoke_hermes_skill(payload: HermesInvokeRequest, member: Member = Depends(get_current_member), db: Session = Depends(get_db)):
    try:
        return orchestrator.invoke_skill(
            db=db,
            household_id=member.household_id,
            member=member,
            skill_id=payload.skill_id,
            prompt=payload.prompt,
            privacy_mode=payload.privacy_mode,
        )
    except PermissionError as exc:
        raise HTTPException(status_code=423, detail=str(exc)) from exc


@app.post("/api/v2/voice/command")
def route_voice_command_endpoint(payload: VoiceCommandRequest, member: Member = Depends(get_current_member), db: Session = Depends(get_db)):
    routed = route_voice_command(payload.command)
    record_audit(
        db,
        member.household_id,
        member.id,
        "voice.command_routed",
        "voice",
        "router",
        {"allowed": routed.get("allowed"), "action": routed.get("action")},
    )
    db.commit()
    return routed


@app.get("/api/v2/automation/workflows")
def list_automation_workflows(member: Member = Depends(get_current_member), db: Session = Depends(get_db)):
    hh = db.get(Household, member.household_id)
    return {
        "emergency_stop_active": bool(hh.emergency_stop_active) if hh else False,
        "workflows": automation_controller.list_workflows(bool(hh.emergency_stop_active) if hh else False),
    }


@app.post("/api/v2/automation/workflows/{workflow_id}/toggle")
def toggle_automation_workflow(
    workflow_id: str,
    payload: AutomationToggleRequest,
    member: Member = Depends(require_role("admin")),
    db: Session = Depends(get_db),
):
    hh = db.get(Household, member.household_id)
    if payload.enabled and hh and hh.emergency_stop_active:
        raise HTTPException(status_code=423, detail="Cannot enable workflows while Emergency Stop is active.")
    res = automation_controller.toggle_workflow(workflow_id, payload.enabled)
    record_audit(db, member.household_id, member.id, "automation.toggled", "workflow", workflow_id, res)
    db.commit()
    return res


@app.post("/api/v2/automation/workflows/{workflow_id}/run")
def run_automation_workflow(
    workflow_id: str,
    payload: AutomationRunRequest,
    member: Member = Depends(require_role("admin")),
    db: Session = Depends(get_db),
):
    try:
        return automation_controller.run_workflow(
            db=db,
            household_id=member.household_id,
            member=member,
            workflow_id=workflow_id,
            idempotency_key=payload.idempotency_key,
            force=payload.force,
        )
    except PermissionError as exc:
        raise HTTPException(status_code=423, detail=str(exc)) from exc


@app.post("/api/v2/telegram/test")
def test_telegram_alert(payload: TelegramAlertRequest, member: Member = Depends(require_role("admin")), db: Session = Depends(get_db)):
    result = send_telegram_alert(payload.title, payload.body, include_amounts=payload.include_amounts)
    record_audit(
        db,
        member.household_id,
        member.id,
        "telegram.test_alert",
        "telegram",
        "alert",
        {"status": result.get("status"), "sent": result.get("sent"), "include_amounts": payload.include_amounts},
    )
    db.commit()
    return result


# ---------------- Advanced Financial Intelligence Extension (Phases 2–8) ---------------- #


@app.get("/api/v2/intelligence/data-integrity")
def get_data_integrity_report(
    workspace_scope: str | None = Query(default=None),
    member: Member = Depends(get_current_member),
    db: Session = Depends(get_db),
):
    return compute_data_integrity_report(db, member.household_id, workspace_scope)


@app.get("/api/v2/intelligence/budget-proposals")
def get_budget_proposals(member: Member = Depends(get_current_member), db: Session = Depends(get_db)):
    return list_budget_proposals(db, member.household_id)


@app.post("/api/v2/intelligence/budget-proposals", status_code=201)
def create_budget_proposal_route(
    payload: dict | None = Body(default=None),
    member: Member = Depends(require_role("member")),
    db: Session = Depends(get_db),
):
    body = payload or {}
    lookback = int(body.get("lookback_days") or 90)
    scope = body.get("workspace_scope")
    return build_automatic_budget_proposal(db, member.household_id, member.id, lookback_days=lookback, workspace_scope=scope)


@app.post("/api/v2/intelligence/budget-proposals/{proposal_id}/decide")
def decide_budget_proposal_route(
    proposal_id: str,
    payload: dict = Body(...),
    member: Member = Depends(require_role("admin")),
    db: Session = Depends(get_db),
):
    decision = str(payload.get("decision") or "").lower()
    try:
        return approve_budget_proposal(db, member.household_id, member.id, proposal_id, decision)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.get("/api/v2/intelligence/forecast")
def get_forecast_calendar_route(
    horizon_days: int = Query(default=30),
    workspace_scope: str | None = Query(default=None),
    member: Member = Depends(get_current_member),
    db: Session = Depends(get_db),
):
    return compute_forecast_calendar(db, member.household_id, horizon_days=horizon_days, workspace_scope=workspace_scope)


@app.get("/api/v2/intelligence/recovery")
def get_recovery_plan_route(
    workspace_scope: str | None = Query(default=None),
    member: Member = Depends(get_current_member),
    db: Session = Depends(get_db),
):
    return compute_recovery_plan(db, member.household_id, workspace_scope=workspace_scope)


@app.get("/api/v2/intelligence/optimization")
def get_optimization_route(
    workspace_scope: str | None = Query(default=None),
    member: Member = Depends(get_current_member),
    db: Session = Depends(get_db),
):
    return compute_optimization_opportunities(db, member.household_id, workspace_scope=workspace_scope)


@app.get("/api/v2/intelligence/goal-dependencies")
def get_goal_dependencies_route(
    available_monthly_cents: int | None = Query(default=None),
    workspace_scope: str | None = Query(default=None),
    member: Member = Depends(get_current_member),
    db: Session = Depends(get_db),
):
    return compute_goal_dependency_plan(db, member.household_id, available_monthly_cents=available_monthly_cents, workspace_scope=workspace_scope)


@app.post("/api/v2/intelligence/stress-test")
def run_stress_test_route(
    payload: dict = Body(...),
    member: Member = Depends(get_current_member),
    db: Session = Depends(get_db),
):
    return run_stress_test(db, member.household_id, payload, workspace_scope=payload.get("workspace_scope"))


@app.get("/api/v2/intelligence/memory")
def list_memory_route(member: Member = Depends(get_current_member), db: Session = Depends(get_db)):
    return list_financial_memory(db, member.household_id)


@app.post("/api/v2/intelligence/memory", status_code=201)
def create_memory_route(
    payload: dict = Body(...),
    member: Member = Depends(require_role("member")),
    db: Session = Depends(get_db),
):
    try:
        return save_financial_memory(
            db=db,
            household_id=member.household_id,
            member_id=member.id,
            memory_kind=str(payload.get("memory_kind") or "preference"),
            title=str(payload.get("title") or "").strip(),
            content=str(payload.get("content") or "").strip(),
            tags=list(payload.get("tags") or []),
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.delete("/api/v2/intelligence/memory/{entry_id}")
def delete_memory_route(
    entry_id: str,
    member: Member = Depends(require_role("admin")),
    db: Session = Depends(get_db),
):
    if not delete_financial_memory(db, member.household_id, member.id, entry_id):
        raise HTTPException(status_code=404, detail="Memory entry not found.")
    return {"deleted": True, "id": entry_id}


@app.get("/api/v2/intelligence/reports")
def list_reports_route(member: Member = Depends(get_current_member), db: Session = Depends(get_db)):
    return list_report_cards(db, member.household_id)


@app.post("/api/v2/intelligence/reports", status_code=201)
def generate_report_route(
    payload: dict | None = Body(default=None),
    member: Member = Depends(require_role("member")),
    db: Session = Depends(get_db),
):
    body = payload or {}
    return generate_report_card(
        db=db,
        household_id=member.household_id,
        member_id=member.id,
        period_type=str(body.get("period_type") or "monthly"),
        period_label=body.get("period_label"),
        workspace_scope=body.get("workspace_scope"),
    )


@app.get("/api/v2/intelligence/workspaces")
def get_workspace_separation_route(
    scopes: str | None = Query(default=None),
    member: Member = Depends(get_current_member),
    db: Session = Depends(get_db),
):
    include = [s.strip() for s in scopes.split(",") if s.strip()] if scopes else None
    return compute_workspace_separation(db, member.household_id, include_scopes=include)


@app.patch("/api/v2/intelligence/accounts/{account_id}/scope")
def update_account_scope_route(
    account_id: str,
    payload: dict = Body(...),
    member: Member = Depends(require_role("admin")),
    db: Session = Depends(get_db),
):
    new_scope = str(payload.get("workspace_scope") or "").strip().lower()
    if new_scope not in VALID_SCOPES:
        raise HTTPException(status_code=400, detail=f"workspace_scope must be one of: {', '.join(VALID_SCOPES)}")
    acc = db.get(Account, account_id)
    if not acc or acc.household_id != member.household_id:
        raise HTTPException(status_code=404, detail="Account not found.")
    acc.workspace_scope = new_scope
    record_audit(db, member.household_id, member.id, "account.scope_updated", "account", acc.id, {"workspace_scope": new_scope})
    db.commit()
    return {"id": acc.id, "workspace_scope": acc.workspace_scope}


@app.post("/api/v2/intelligence/kanban/dispatch")
def dispatch_intelligence_kanban_route(
    member: Member = Depends(require_role("member")),
    db: Session = Depends(get_db),
):
    return dispatch_intelligence_kanban_tasks(db, member.household_id, member.id)

