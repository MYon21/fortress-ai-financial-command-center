"""Pydantic v2 request/response validation schemas for FORTRESS FINANCIAL Phase 2."""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field


class RegisterRequest(BaseModel):
    email: str = Field(min_length=5, max_length=190)
    password: str = Field(min_length=8, max_length=128)
    display_name: str = Field(min_length=2, max_length=120)
    household_name: str = Field(min_length=2, max_length=160)


class LoginRequest(BaseModel):
    email: str = Field(min_length=5, max_length=190)
    password: str = Field(min_length=1, max_length=128)


class TransactionCreate(BaseModel):
    account_id: str
    tx_date: str = Field(pattern=r"^\d{4}-\d{2}-\d{2}$")
    merchant: str = Field(min_length=1, max_length=200)
    category_name: str = Field(min_length=1, max_length=100)
    amount_cents: int
    status: Literal["cleared", "pending", "scheduled"] = "cleared"
    is_transfer: bool = False
    is_refund: bool = False
    is_subscription: bool = False
    notes: str = Field(default="", max_length=500)


class BudgetUpdateRequest(BaseModel):
    limit_cents: int = Field(ge=0)


class BillCreate(BaseModel):
    title: str = Field(min_length=1, max_length=160)
    category: str = Field(default="Bills", max_length=80)
    amount_cents: int = Field(ge=0)
    due_date: str = Field(pattern=r"^\d{4}-\d{2}-\d{2}$")
    entry_type: Literal["bill", "income", "review"] = "bill"
    autopay: bool = False
    is_essential: bool = True


class GoalCreate(BaseModel):
    name: str = Field(min_length=1, max_length=160)
    target_cents: int = Field(gt=0)
    current_cents: int = Field(default=0, ge=0)
    monthly_contribution_cents: int = Field(default=0, ge=0)
    target_date: str = Field(pattern=r"^\d{4}-\d{2}-\d{2}$")
    priority: Literal["critical", "high", "medium", "low"] = "medium"
    color: str = "#00D9FF"


class GoalContributeRequest(BaseModel):
    amount_cents: int = Field(gt=0)


class KanbanTaskCreate(BaseModel):
    title: str = Field(min_length=1, max_length=200)
    description: str = Field(default="", max_length=1500)
    column_id: Literal[
        "backlog",
        "todo",
        "in-progress",
        "awaiting-approval",
        "blocked",
        "verification",
        "completed",
    ] = "todo"
    priority: Literal["critical", "high", "medium", "low"] = "medium"
    assignee: str = Field(default="Unassigned", max_length=120)
    due_date: str = Field(pattern=r"^\d{4}-\d{2}-\d{2}$")
    category: str = Field(default="Planning", max_length=60)
    requires_approval: bool = False
    requires_verification: bool = False
    dependencies: list[str] = Field(default_factory=list)


class KanbanMoveRequest(BaseModel):
    target_column: Literal[
        "backlog",
        "todo",
        "in-progress",
        "awaiting-approval",
        "blocked",
        "verification",
        "completed",
    ]
    approval_granted: bool | None = None
    verified: bool | None = None


class KanbanCommentRequest(BaseModel):
    text: str = Field(min_length=1, max_length=1000)


class ApprovalDecisionRequest(BaseModel):
    decision: Literal["approved", "declined", "info-requested"]


class DigitalTwinRequest(BaseModel):
    name: str = Field(default="10-Year Household Plan", max_length=160)
    years: int = Field(default=10, ge=1, le=40)
    monthly_contribution_cents: int = Field(ge=0)
    income_change_pct: float = Field(default=0.0, ge=-80.0, le=200.0)
    emergency_shock_cents: int = Field(default=0, ge=0)
    major_purchase_cents: int = Field(default=0, ge=0)
    extra_debt_payment_cents: int = Field(default=0, ge=0)
    annual_return_pct: float = Field(default=7.0, ge=0.0, le=18.0)
    annual_inflation_pct: float = Field(default=2.5, ge=0.0, le=12.0)


class PaycheckProposalRequest(BaseModel):
    source_period_key: str = Field(min_length=3, max_length=80)
    frequency: Literal["weekly", "biweekly", "semimonthly", "monthly", "irregular"] = "biweekly"
    paycheck_cents: int = Field(gt=0)
    extra_savings_pct: float = Field(default=15.0, ge=0.0, le=60.0)
    extra_invest_pct: float = Field(default=15.0, ge=0.0, le=60.0)
    extra_debt_pct: float = Field(default=8.0, ge=0.0, le=60.0)


class PurchaseAdvisorRequest(BaseModel):
    item_name: str = Field(min_length=1, max_length=160)
    price_cents: int = Field(gt=0)
    down_payment_cents: int = Field(default=0, ge=0)
    fees_cents: int = Field(default=0, ge=0)
    apr_bps: int = Field(default=0, ge=0, le=4000)
    term_months: int = Field(default=36, ge=1, le=360)
    monthly_ownership_cost_cents: int = Field(default=0, ge=0)
    opportunity_return_pct: float = Field(default=7.0, ge=0.0, le=15.0)
    horizon_years: int = Field(default=5, ge=1, le=30)


class SafetyToggleRequest(BaseModel):
    active: bool
    confirmed: bool = False


class HermesInvokeRequest(BaseModel):
    skill_id: str = Field(min_length=2, max_length=60)
    prompt: str = Field(min_length=1, max_length=1500)
    privacy_mode: bool = False


class VoiceCommandRequest(BaseModel):
    command: str = Field(min_length=1, max_length=500)


class AutomationToggleRequest(BaseModel):
    enabled: bool


class AutomationRunRequest(BaseModel):
    idempotency_key: str = Field(min_length=4, max_length=100)
    force: bool = False


class TelegramAlertRequest(BaseModel):
    title: str = Field(min_length=1, max_length=120)
    body: str = Field(min_length=1, max_length=600)
    include_amounts: bool = False


class DebtCompareRequest(BaseModel):
    extra_monthly_cents: int = Field(default=40000, ge=0)


class RetirementRequest(BaseModel):
    current_age: int = Field(default=37, ge=18, le=80)
    retirement_age: int = Field(default=62, ge=30, le=90)
    monthly_contribution_cents: int = Field(default=180000, ge=0)
    annual_return_pct: float = Field(default=7.0, ge=0.0, le=15.0)
    annual_inflation_pct: float = Field(default=2.5, ge=0.0, le=10.0)
    safe_withdrawal_pct: float = Field(default=4.0, ge=1.0, le=8.0)
