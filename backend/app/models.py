"""Versioned SQLAlchemy relational schema for FORTRESS FINANCIAL Phase 2."""

from __future__ import annotations

from datetime import datetime, timezone

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from .database import Base


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


class Household(Base):
    __tablename__ = "households"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    name: Mapped[str] = mapped_column(String(160), nullable=False)
    currency: Mapped[str] = mapped_column(String(8), nullable=False, default="USD")
    is_demo: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    emergency_stop_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    manual_control_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    schema_version: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)

    members: Mapped[list["Member"]] = relationship(back_populates="household", cascade="all, delete-orphan")


class Member(Base):
    __tablename__ = "members"
    __table_args__ = (
        CheckConstraint("role IN ('owner', 'admin', 'member', 'viewer')", name="ck_members_role"),
        UniqueConstraint("email", name="uq_members_email"),
    )

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    household_id: Mapped[str] = mapped_column(ForeignKey("households.id", ondelete="CASCADE"), nullable=False, index=True)
    email: Mapped[str] = mapped_column(String(190), nullable=False)
    display_name: Mapped[str] = mapped_column(String(120), nullable=False)
    role: Mapped[str] = mapped_column(String(20), nullable=False, default="member")
    password_hash: Mapped[str] = mapped_column(String(255), nullable=False)
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)

    household: Mapped["Household"] = relationship(back_populates="members")


class AuthSession(Base):
    __tablename__ = "auth_sessions"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    member_id: Mapped[str] = mapped_column(ForeignKey("members.id", ondelete="CASCADE"), nullable=False, index=True)
    household_id: Mapped[str] = mapped_column(ForeignKey("households.id", ondelete="CASCADE"), nullable=False, index=True)
    token_hash: Mapped[str] = mapped_column(String(128), nullable=False, unique=True, index=True)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    revoked: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)


class Category(Base):
    __tablename__ = "categories"
    __table_args__ = (
        UniqueConstraint("household_id", "name", name="uq_category_household_name"),
    )

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    household_id: Mapped[str] = mapped_column(ForeignKey("households.id", ondelete="CASCADE"), nullable=False, index=True)
    name: Mapped[str] = mapped_column(String(100), nullable=False)
    group_name: Mapped[str] = mapped_column(String(40), nullable=False, default="Essentials")
    color: Mapped[str] = mapped_column(String(20), nullable=False, default="#00D9FF")
    is_essential: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    is_income: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)


class Account(Base):
    __tablename__ = "accounts"
    __table_args__ = (
        CheckConstraint(
            "account_type IN ('checking', 'savings', 'investment', 'retirement', 'credit', 'loan')",
            name="ck_accounts_type",
        ),
    )

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    household_id: Mapped[str] = mapped_column(ForeignKey("households.id", ondelete="CASCADE"), nullable=False, index=True)
    name: Mapped[str] = mapped_column(String(140), nullable=False)
    institution: Mapped[str] = mapped_column(String(140), nullable=False, default="Local Fixture")
    account_type: Mapped[str] = mapped_column(String(30), nullable=False)
    balance_cents: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    credit_limit_cents: Mapped[int | None] = mapped_column(Integer, nullable=True)
    apr_bps: Mapped[int | None] = mapped_column(Integer, nullable=True)
    status: Mapped[str] = mapped_column(String(30), nullable=False, default="active")
    account_alias: Mapped[str | None] = mapped_column(String(64), nullable=True)
    currency: Mapped[str | None] = mapped_column(String(8), nullable=True, default="USD")
    last_reconciled_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    reconciliation_status: Mapped[str | None] = mapped_column(String(24), nullable=True, default="unverified")
    workspace_scope: Mapped[str | None] = mapped_column(String(24), nullable=True, default="household")  # household | business | investment | retirement
    last_synced_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)


class ImportBatch(Base):
    __tablename__ = "import_batches"
    __table_args__ = (
        CheckConstraint(
            "status IN ('preview', 'needs_ocr', 'approved', 'committed', 'rolled_back', 'rejected')",
            name="ck_import_batch_status",
        ),
    )

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    household_id: Mapped[str] = mapped_column(ForeignKey("households.id", ondelete="CASCADE"), nullable=False, index=True)
    account_id: Mapped[str] = mapped_column(ForeignKey("accounts.id", ondelete="RESTRICT"), nullable=False)
    uploaded_by_member_id: Mapped[str] = mapped_column(ForeignKey("members.id", ondelete="RESTRICT"), nullable=False)
    original_filename: Mapped[str] = mapped_column(String(255), nullable=False)
    stored_path: Mapped[str] = mapped_column(String(512), nullable=False)
    file_sha256: Mapped[str] = mapped_column(String(64), nullable=False)
    file_format: Mapped[str] = mapped_column(String(10), nullable=False)
    currency: Mapped[str] = mapped_column(String(8), nullable=False, default="USD")
    date_format: Mapped[str] = mapped_column(String(32), nullable=False, default="%Y-%m-%d")
    column_mapping_json: Mapped[str] = mapped_column(Text, nullable=False)
    preview_rows_json: Mapped[str] = mapped_column(Text, nullable=False)
    reconciliation_json: Mapped[str] = mapped_column(Text, nullable=False)
    status: Mapped[str] = mapped_column(String(20), nullable=False, default="preview")
    row_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    duplicate_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    committed_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    approved_by_member_id: Mapped[str | None] = mapped_column(ForeignKey("members.id", ondelete="SET NULL"), nullable=True)
    institution: Mapped[str | None] = mapped_column(String(140), nullable=True)
    account_alias_masked: Mapped[str | None] = mapped_column(String(64), nullable=True)
    statement_start_date: Mapped[str | None] = mapped_column(String(10), nullable=True)
    statement_end_date: Mapped[str | None] = mapped_column(String(10), nullable=True)
    opening_balance_cents: Mapped[int | None] = mapped_column(Integer, nullable=True)
    closing_balance_cents: Mapped[int | None] = mapped_column(Integer, nullable=True)
    calculated_closing_cents: Mapped[int | None] = mapped_column(Integer, nullable=True)
    reconciliation_diff_cents: Mapped[int | None] = mapped_column(Integer, nullable=True)
    reconciliation_status: Mapped[str | None] = mapped_column(String(24), nullable=True, default="unverified")
    data_status: Mapped[str | None] = mapped_column(String(24), nullable=True, default="provisional")
    analysis_json: Mapped[str | None] = mapped_column(Text, nullable=True)
    external_ai_consent: Mapped[bool | None] = mapped_column(Boolean, nullable=True, default=False)
    rollback_reason: Mapped[str | None] = mapped_column(Text, nullable=True)
    rolled_back_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    rolled_back_by_member_id: Mapped[str | None] = mapped_column(String(64), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    committed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class Transaction(Base):
    __tablename__ = "transactions"
    __table_args__ = (
        CheckConstraint("status IN ('cleared', 'pending', 'scheduled')", name="ck_tx_status"),
        Index("ix_tx_household_date", "household_id", "tx_date"),
        Index("ix_tx_dedup", "household_id", "external_hash"),
    )

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    household_id: Mapped[str] = mapped_column(ForeignKey("households.id", ondelete="CASCADE"), nullable=False, index=True)
    account_id: Mapped[str] = mapped_column(ForeignKey("accounts.id", ondelete="RESTRICT"), nullable=False, index=True)
    category_id: Mapped[str | None] = mapped_column(ForeignKey("categories.id", ondelete="SET NULL"), nullable=True)
    category_name: Mapped[str] = mapped_column(String(100), nullable=False, default="Uncategorized")
    tx_date: Mapped[str] = mapped_column(String(10), nullable=False)  # YYYY-MM-DD
    merchant: Mapped[str] = mapped_column(String(200), nullable=False)
    amount_cents: Mapped[int] = mapped_column(Integer, nullable=False)  # + income, - expense
    status: Mapped[str] = mapped_column(String(20), nullable=False, default="cleared")
    is_transfer: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    is_refund: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    is_subscription: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    transfer_group_id: Mapped[str | None] = mapped_column(String(64), nullable=True)
    import_batch_id: Mapped[str | None] = mapped_column(ForeignKey("import_batches.id", ondelete="SET NULL"), nullable=True, index=True)
    external_hash: Mapped[str | None] = mapped_column(String(64), nullable=True)
    notes: Mapped[str] = mapped_column(Text, nullable=False, default="")
    posting_date: Mapped[str | None] = mapped_column(String(10), nullable=True)
    raw_description: Mapped[str | None] = mapped_column(Text, nullable=True)
    tx_reference: Mapped[str | None] = mapped_column(String(120), nullable=True)
    direction: Mapped[str | None] = mapped_column(String(10), nullable=True)  # debit | credit
    fee_cents: Mapped[int | None] = mapped_column(Integer, nullable=True)
    interest_cents: Mapped[int | None] = mapped_column(Integer, nullable=True)
    running_balance_cents: Mapped[int | None] = mapped_column(Integer, nullable=True)
    confidence_bps: Mapped[int | None] = mapped_column(Integer, nullable=True)  # 0..10000
    classification_source: Mapped[str | None] = mapped_column(String(40), nullable=True)
    needs_review: Mapped[bool | None] = mapped_column(Boolean, nullable=True, default=False)
    is_duplicate_candidate: Mapped[bool | None] = mapped_column(Boolean, nullable=True, default=False)
    duplicate_of_tx_id: Mapped[str | None] = mapped_column(String(64), nullable=True)
    is_cash_withdrawal: Mapped[bool | None] = mapped_column(Boolean, nullable=True, default=False)
    is_card_payment: Mapped[bool | None] = mapped_column(Boolean, nullable=True, default=False)
    source_row_number: Mapped[int | None] = mapped_column(Integer, nullable=True)
    data_status: Mapped[str | None] = mapped_column(String(24), nullable=True, default="verified")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)


class Budget(Base):
    __tablename__ = "budgets"
    __table_args__ = (
        UniqueConstraint("household_id", "category_id", "month", name="uq_budget_cat_month"),
        CheckConstraint("limit_cents >= 0", name="ck_budget_limit_nonneg"),
    )

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    household_id: Mapped[str] = mapped_column(ForeignKey("households.id", ondelete="CASCADE"), nullable=False, index=True)
    category_id: Mapped[str] = mapped_column(ForeignKey("categories.id", ondelete="CASCADE"), nullable=False)
    month: Mapped[str] = mapped_column(String(7), nullable=False)  # YYYY-MM
    limit_cents: Mapped[int] = mapped_column(Integer, nullable=False, default=0)


class Bill(Base):
    __tablename__ = "bills"
    __table_args__ = (
        CheckConstraint("amount_cents >= 0", name="ck_bill_amount_nonneg"),
        CheckConstraint("entry_type IN ('bill', 'income', 'review')", name="ck_bill_type"),
    )

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    household_id: Mapped[str] = mapped_column(ForeignKey("households.id", ondelete="CASCADE"), nullable=False, index=True)
    title: Mapped[str] = mapped_column(String(160), nullable=False)
    category: Mapped[str] = mapped_column(String(80), nullable=False, default="Bills")
    amount_cents: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    due_date: Mapped[str] = mapped_column(String(10), nullable=False)
    entry_type: Mapped[str] = mapped_column(String(20), nullable=False, default="bill")
    autopay: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    paid: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    is_essential: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    recurrence: Mapped[str] = mapped_column(String(24), nullable=False, default="monthly")


class Debt(Base):
    __tablename__ = "debts"
    __table_args__ = (
        CheckConstraint("balance_cents >= 0", name="ck_debt_balance_nonneg"),
        CheckConstraint("min_payment_cents >= 0", name="ck_debt_min_nonneg"),
        CheckConstraint("apr_bps >= 0", name="ck_debt_apr_nonneg"),
    )

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    household_id: Mapped[str] = mapped_column(ForeignKey("households.id", ondelete="CASCADE"), nullable=False, index=True)
    name: Mapped[str] = mapped_column(String(140), nullable=False)
    debt_type: Mapped[str] = mapped_column(String(30), nullable=False, default="credit-card")
    balance_cents: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    apr_bps: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    min_payment_cents: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    target_payment_cents: Mapped[int] = mapped_column(Integer, nullable=False, default=0)


class SavingsGoal(Base):
    __tablename__ = "savings_goals"
    __table_args__ = (
        CheckConstraint("target_cents > 0", name="ck_savings_target_pos"),
        CheckConstraint("current_cents >= 0", name="ck_savings_current_nonneg"),
    )

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    household_id: Mapped[str] = mapped_column(ForeignKey("households.id", ondelete="CASCADE"), nullable=False, index=True)
    name: Mapped[str] = mapped_column(String(160), nullable=False)
    target_cents: Mapped[int] = mapped_column(Integer, nullable=False)
    current_cents: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    monthly_contribution_cents: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    target_date: Mapped[str] = mapped_column(String(10), nullable=False)
    priority: Mapped[str] = mapped_column(String(20), nullable=False, default="medium")
    color: Mapped[str] = mapped_column(String(20), nullable=False, default="#00D9FF")


class SinkingFund(Base):
    __tablename__ = "sinking_funds"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    household_id: Mapped[str] = mapped_column(ForeignKey("households.id", ondelete="CASCADE"), nullable=False, index=True)
    name: Mapped[str] = mapped_column(String(140), nullable=False)
    target_cents: Mapped[int] = mapped_column(Integer, nullable=False)
    current_cents: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    monthly_allocation_cents: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    target_date: Mapped[str] = mapped_column(String(10), nullable=False)


class Asset(Base):
    __tablename__ = "assets"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    household_id: Mapped[str] = mapped_column(ForeignKey("households.id", ondelete="CASCADE"), nullable=False, index=True)
    name: Mapped[str] = mapped_column(String(140), nullable=False)
    asset_class: Mapped[str] = mapped_column(String(50), nullable=False)
    value_cents: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    is_liquid: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    annual_yield_bps: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)


class Liability(Base):
    __tablename__ = "liabilities"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    household_id: Mapped[str] = mapped_column(ForeignKey("households.id", ondelete="CASCADE"), nullable=False, index=True)
    name: Mapped[str] = mapped_column(String(140), nullable=False)
    liability_type: Mapped[str] = mapped_column(String(50), nullable=False)
    balance_cents: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    apr_bps: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)


class NetWorthSnapshot(Base):
    __tablename__ = "net_worth_snapshots"
    __table_args__ = (
        UniqueConstraint("household_id", "period", name="uq_nw_household_period"),
    )

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    household_id: Mapped[str] = mapped_column(ForeignKey("households.id", ondelete="CASCADE"), nullable=False, index=True)
    period: Mapped[str] = mapped_column(String(7), nullable=False)  # YYYY-MM
    assets_cents: Mapped[int] = mapped_column(Integer, nullable=False)
    liabilities_cents: Mapped[int] = mapped_column(Integer, nullable=False)
    net_worth_cents: Mapped[int] = mapped_column(Integer, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)


class FinancialGoal(Base):
    __tablename__ = "financial_goals"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    household_id: Mapped[str] = mapped_column(ForeignKey("households.id", ondelete="CASCADE"), nullable=False, index=True)
    title: Mapped[str] = mapped_column(String(180), nullable=False)
    goal_type: Mapped[str] = mapped_column(String(40), nullable=False, default="wealth")
    target_cents: Mapped[int] = mapped_column(Integer, nullable=False)
    current_cents: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    target_date: Mapped[str] = mapped_column(String(10), nullable=False)
    status: Mapped[str] = mapped_column(String(30), nullable=False, default="active")


class Approval(Base):
    __tablename__ = "approvals"
    __table_args__ = (
        CheckConstraint(
            "status IN ('pending', 'approved', 'declined', 'info-requested', 'expired')",
            name="ck_approval_status",
        ),
    )

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    household_id: Mapped[str] = mapped_column(ForeignKey("households.id", ondelete="CASCADE"), nullable=False, index=True)
    title: Mapped[str] = mapped_column(String(200), nullable=False)
    summary: Mapped[str] = mapped_column(Text, nullable=False)
    category: Mapped[str] = mapped_column(String(60), nullable=False, default="General")
    proposed_by: Mapped[str] = mapped_column(String(100), nullable=False)
    estimated_impact_cents: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    status: Mapped[str] = mapped_column(String(24), nullable=False, default="pending")
    reference_type: Mapped[str | None] = mapped_column(String(40), nullable=True)
    reference_id: Mapped[str | None] = mapped_column(String(64), nullable=True)
    decided_by_member_id: Mapped[str | None] = mapped_column(ForeignKey("members.id", ondelete="SET NULL"), nullable=True)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    decided_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class RiskWarning(Base):
    __tablename__ = "risk_warnings"
    __table_args__ = (
        CheckConstraint("severity IN ('critical', 'warning', 'info')", name="ck_risk_severity"),
        UniqueConstraint("household_id", "dedup_key", name="uq_risk_dedup"),
    )

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    household_id: Mapped[str] = mapped_column(ForeignKey("households.id", ondelete="CASCADE"), nullable=False, index=True)
    dedup_key: Mapped[str] = mapped_column(String(140), nullable=False)
    warning_type: Mapped[str] = mapped_column(String(50), nullable=False)
    title: Mapped[str] = mapped_column(String(200), nullable=False)
    explanation: Mapped[str] = mapped_column(Text, nullable=False)
    evidence_json: Mapped[str] = mapped_column(Text, nullable=False, default="{}")
    recommended_action: Mapped[str] = mapped_column(Text, nullable=False)
    recommended_workspace: Mapped[str] = mapped_column(String(40), nullable=False, default="early-warning")
    amount_cents: Mapped[int | None] = mapped_column(Integer, nullable=True)
    severity: Mapped[str] = mapped_column(String(16), nullable=False)
    resolved: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    detected_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)


class Simulation(Base):
    __tablename__ = "simulations"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    household_id: Mapped[str] = mapped_column(ForeignKey("households.id", ondelete="CASCADE"), nullable=False, index=True)
    name: Mapped[str] = mapped_column(String(160), nullable=False)
    snapshot_json: Mapped[str] = mapped_column(Text, nullable=False)
    parameters_json: Mapped[str] = mapped_column(Text, nullable=False)
    results_json: Mapped[str] = mapped_column(Text, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)


class PaycheckProposal(Base):
    __tablename__ = "paycheck_proposals"
    __table_args__ = (
        UniqueConstraint("household_id", "source_period_key", name="uq_paycheck_period"),
        CheckConstraint(
            "frequency IN ('weekly', 'biweekly', 'semimonthly', 'monthly', 'irregular')",
            name="ck_paycheck_freq",
        ),
    )

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    household_id: Mapped[str] = mapped_column(ForeignKey("households.id", ondelete="CASCADE"), nullable=False, index=True)
    source_period_key: Mapped[str] = mapped_column(String(80), nullable=False)
    frequency: Mapped[str] = mapped_column(String(20), nullable=False)
    paycheck_cents: Mapped[int] = mapped_column(Integer, nullable=False)
    protected_cents: Mapped[int] = mapped_column(Integer, nullable=False)
    discretionary_cents: Mapped[int] = mapped_column(Integer, nullable=False)
    allocations_json: Mapped[str] = mapped_column(Text, nullable=False)
    approval_id: Mapped[str | None] = mapped_column(ForeignKey("approvals.id", ondelete="SET NULL"), nullable=True)
    status: Mapped[str] = mapped_column(String(24), nullable=False, default="pending_approval")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)


class PurchaseEvaluation(Base):
    __tablename__ = "purchase_evaluations"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    household_id: Mapped[str] = mapped_column(ForeignKey("households.id", ondelete="CASCADE"), nullable=False, index=True)
    item_name: Mapped[str] = mapped_column(String(160), nullable=False)
    classification: Mapped[str] = mapped_column(String(40), nullable=False)
    input_json: Mapped[str] = mapped_column(Text, nullable=False)
    result_json: Mapped[str] = mapped_column(Text, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)


class KanbanTask(Base):
    __tablename__ = "kanban_tasks"
    __table_args__ = (
        CheckConstraint(
            "column_id IN ('backlog', 'todo', 'in-progress', 'awaiting-approval', 'blocked', 'verification', 'completed')",
            name="ck_kanban_column",
        ),
        CheckConstraint("priority IN ('critical', 'high', 'medium', 'low')", name="ck_kanban_priority"),
        UniqueConstraint("household_id", "dedup_key", name="uq_kanban_dedup"),
    )

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    household_id: Mapped[str] = mapped_column(ForeignKey("households.id", ondelete="CASCADE"), nullable=False, index=True)
    dedup_key: Mapped[str | None] = mapped_column(String(140), nullable=True)
    title: Mapped[str] = mapped_column(String(200), nullable=False)
    description: Mapped[str] = mapped_column(Text, nullable=False, default="")
    column_id: Mapped[str] = mapped_column(String(30), nullable=False, default="backlog")
    priority: Mapped[str] = mapped_column(String(16), nullable=False, default="medium")
    assignee: Mapped[str] = mapped_column(String(120), nullable=False, default="Unassigned")
    due_date: Mapped[str] = mapped_column(String(10), nullable=False)
    progress: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    category: Mapped[str] = mapped_column(String(60), nullable=False, default="Planning")
    requires_approval: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    requires_verification: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    approval_granted: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    verified: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    dependencies_json: Mapped[str] = mapped_column(Text, nullable=False, default="[]")
    evidence_json: Mapped[str] = mapped_column(Text, nullable=False, default="[]")
    source_type: Mapped[str] = mapped_column(String(40), nullable=False, default="manual")
    source_id: Mapped[str | None] = mapped_column(String(64), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)

    comments: Mapped[list["KanbanComment"]] = relationship(back_populates="task", cascade="all, delete-orphan")


class KanbanComment(Base):
    __tablename__ = "kanban_comments"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    task_id: Mapped[str] = mapped_column(ForeignKey("kanban_tasks.id", ondelete="CASCADE"), nullable=False, index=True)
    household_id: Mapped[str] = mapped_column(ForeignKey("households.id", ondelete="CASCADE"), nullable=False, index=True)
    author: Mapped[str] = mapped_column(String(120), nullable=False)
    text: Mapped[str] = mapped_column(Text, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)

    task: Mapped["KanbanTask"] = relationship(back_populates="comments")


class AuditLog(Base):
    __tablename__ = "audit_logs"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    household_id: Mapped[str] = mapped_column(ForeignKey("households.id", ondelete="CASCADE"), nullable=False, index=True)
    actor_member_id: Mapped[str | None] = mapped_column(ForeignKey("members.id", ondelete="SET NULL"), nullable=True)
    action: Mapped[str] = mapped_column(String(80), nullable=False)
    entity_type: Mapped[str] = mapped_column(String(50), nullable=False)
    entity_id: Mapped[str] = mapped_column(String(64), nullable=False)
    details_json: Mapped[str] = mapped_column(Text, nullable=False, default="{}")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)


# ---------------- Bank Statement Intelligence Tables (Migration 0002) ---------------- #


class MerchantRule(Base):
    __tablename__ = "merchant_rules"
    __table_args__ = (
        UniqueConstraint("household_id", "pattern", name="uq_merchant_rule_hh_pattern"),
    )

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    household_id: Mapped[str] = mapped_column(ForeignKey("households.id", ondelete="CASCADE"), nullable=False, index=True)
    pattern: Mapped[str] = mapped_column(String(160), nullable=False)
    match_type: Mapped[str] = mapped_column(String(20), nullable=False, default="contains")  # contains | exact | prefix
    category_name: Mapped[str] = mapped_column(String(100), nullable=False)
    is_transfer: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    is_subscription: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    priority: Mapped[int] = mapped_column(Integer, nullable=False, default=100)
    source: Mapped[str] = mapped_column(String(30), nullable=False, default="user")  # user | correction | system
    hit_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)


class StatementRecord(Base):
    __tablename__ = "statement_records"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    household_id: Mapped[str] = mapped_column(ForeignKey("households.id", ondelete="CASCADE"), nullable=False, index=True)
    import_batch_id: Mapped[str] = mapped_column(ForeignKey("import_batches.id", ondelete="CASCADE"), nullable=False, unique=True, index=True)
    account_id: Mapped[str] = mapped_column(ForeignKey("accounts.id", ondelete="RESTRICT"), nullable=False, index=True)
    institution: Mapped[str] = mapped_column(String(140), nullable=False, default="Unknown Institution")
    account_alias_masked: Mapped[str] = mapped_column(String(64), nullable=False, default="Unmasked-Omitted")
    account_type: Mapped[str] = mapped_column(String(30), nullable=False, default="checking")
    file_format: Mapped[str] = mapped_column(String(12), nullable=False)
    file_sha256: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    currency: Mapped[str] = mapped_column(String(8), nullable=False, default="USD")
    period_start: Mapped[str | None] = mapped_column(String(10), nullable=True)
    period_end: Mapped[str | None] = mapped_column(String(10), nullable=True)
    opening_balance_cents: Mapped[int | None] = mapped_column(Integer, nullable=True)
    closing_balance_cents: Mapped[int | None] = mapped_column(Integer, nullable=True)
    metadata_json: Mapped[str] = mapped_column(Text, nullable=False, default="{}")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)


class ReconciliationRecord(Base):
    __tablename__ = "reconciliation_records"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    household_id: Mapped[str] = mapped_column(ForeignKey("households.id", ondelete="CASCADE"), nullable=False, index=True)
    import_batch_id: Mapped[str] = mapped_column(ForeignKey("import_batches.id", ondelete="CASCADE"), nullable=False, unique=True, index=True)
    account_id: Mapped[str] = mapped_column(ForeignKey("accounts.id", ondelete="RESTRICT"), nullable=False)
    account_type: Mapped[str] = mapped_column(String(30), nullable=False)
    opening_balance_cents: Mapped[int | None] = mapped_column(Integer, nullable=True)
    total_credits_cents: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    total_debits_cents: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    calculated_closing_cents: Mapped[int | None] = mapped_column(Integer, nullable=True)
    reported_closing_cents: Mapped[int | None] = mapped_column(Integer, nullable=True)
    difference_cents: Mapped[int | None] = mapped_column(Integer, nullable=True)
    status: Mapped[str] = mapped_column(String(24), nullable=False, default="unverified")  # verified | discrepancy | unverified
    notes_json: Mapped[str] = mapped_column(Text, nullable=False, default="[]")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)


class DuplicateCandidate(Base):
    __tablename__ = "duplicate_candidates"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    household_id: Mapped[str] = mapped_column(ForeignKey("households.id", ondelete="CASCADE"), nullable=False, index=True)
    import_batch_id: Mapped[str] = mapped_column(ForeignKey("import_batches.id", ondelete="CASCADE"), nullable=False, index=True)
    row_number: Mapped[int] = mapped_column(Integer, nullable=False)
    candidate_kind: Mapped[str] = mapped_column(String(24), nullable=False)  # exact | possible | overlapping_period
    existing_tx_id: Mapped[str | None] = mapped_column(String(64), nullable=True)
    reason: Mapped[str] = mapped_column(Text, nullable=False)
    similarity_bps: Mapped[int] = mapped_column(Integer, nullable=False, default=10000)
    resolution: Mapped[str] = mapped_column(String(20), nullable=False, default="pending")  # pending | keep | skip
    resolved_by_member_id: Mapped[str | None] = mapped_column(ForeignKey("members.id", ondelete="SET NULL"), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)


class TransferMatch(Base):
    __tablename__ = "transfer_matches"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    household_id: Mapped[str] = mapped_column(ForeignKey("households.id", ondelete="CASCADE"), nullable=False, index=True)
    import_batch_id: Mapped[str] = mapped_column(ForeignKey("import_batches.id", ondelete="CASCADE"), nullable=False, index=True)
    source_tx_ref: Mapped[str] = mapped_column(String(120), nullable=False)
    counterparty_tx_id: Mapped[str | None] = mapped_column(String(64), nullable=True)
    counterparty_account_id: Mapped[str | None] = mapped_column(String(64), nullable=True)
    match_kind: Mapped[str] = mapped_column(String(30), nullable=False)  # internal_transfer | credit_card_payment | refund_reversal
    amount_cents: Mapped[int] = mapped_column(Integer, nullable=False)
    confidence_bps: Mapped[int] = mapped_column(Integer, nullable=False, default=9000)
    notes: Mapped[str] = mapped_column(Text, nullable=False, default="")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)


class FinancialSummary(Base):
    __tablename__ = "financial_summaries"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    household_id: Mapped[str] = mapped_column(ForeignKey("households.id", ondelete="CASCADE"), nullable=False, index=True)
    import_batch_id: Mapped[str | None] = mapped_column(ForeignKey("import_batches.id", ondelete="SET NULL"), nullable=True, index=True)
    period_start: Mapped[str | None] = mapped_column(String(10), nullable=True)
    period_end: Mapped[str | None] = mapped_column(String(10), nullable=True)
    currency: Mapped[str] = mapped_column(String(8), nullable=False, default="USD")
    data_status: Mapped[str] = mapped_column(String(24), nullable=False, default="provisional")
    total_deposits_cents: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    total_withdrawals_cents: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    verified_income_cents: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    actual_expenses_cents: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    net_operating_cash_flow_cents: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    summary_json: Mapped[str] = mapped_column(Text, nullable=False, default="{}")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)


class BudgetProposal(Base):
    """Automatic Budget Builder proposal requiring explicit admin approval before activating."""
    __tablename__ = "budget_proposals"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    household_id: Mapped[str] = mapped_column(ForeignKey("households.id", ondelete="CASCADE"), nullable=False, index=True)
    created_by_member_id: Mapped[str | None] = mapped_column(ForeignKey("members.id", ondelete="SET NULL"), nullable=True)
    approved_by_member_id: Mapped[str | None] = mapped_column(ForeignKey("members.id", ondelete="SET NULL"), nullable=True)
    workspace_scope: Mapped[str] = mapped_column(String(24), nullable=False, default="household")
    lookback_days: Mapped[int] = mapped_column(Integer, nullable=False, default=90)
    status: Mapped[str] = mapped_column(String(24), nullable=False, default="pending")  # pending | approved | declined
    rationale: Mapped[str] = mapped_column(Text, nullable=False, default="")
    assumptions_json: Mapped[str] = mapped_column(Text, nullable=False, default="[]")
    items_json: Mapped[str] = mapped_column(Text, nullable=False, default="[]")
    total_proposed_cents: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    total_current_cents: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    estimated_monthly_income_cents: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    decided_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class FinancialMemoryEntry(Base):
    """Stores approved preferences, commitments, learning milestones, and decisions.

    NEVER serves as the authoritative source of truth for financial balances.
    """
    __tablename__ = "financial_memory_entries"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    household_id: Mapped[str] = mapped_column(ForeignKey("households.id", ondelete="CASCADE"), nullable=False, index=True)
    created_by_member_id: Mapped[str | None] = mapped_column(ForeignKey("members.id", ondelete="SET NULL"), nullable=True)
    memory_kind: Mapped[str] = mapped_column(String(32), nullable=False)  # preference | merchant_rule | commitment | learning | decision
    title: Mapped[str] = mapped_column(String(160), nullable=False)
    content: Mapped[str] = mapped_column(Text, nullable=False)
    tags_json: Mapped[str] = mapped_column(Text, nullable=False, default="[]")
    is_authoritative_balance: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    status: Mapped[str] = mapped_column(String(24), nullable=False, default="active")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)


class ReportSnapshot(Base):
    """Immutable generated Monthly / Quarterly / Annual Financial Report Card."""
    __tablename__ = "report_snapshots"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    household_id: Mapped[str] = mapped_column(ForeignKey("households.id", ondelete="CASCADE"), nullable=False, index=True)
    generated_by_member_id: Mapped[str | None] = mapped_column(ForeignKey("members.id", ondelete="SET NULL"), nullable=True)
    workspace_scope: Mapped[str] = mapped_column(String(24), nullable=False, default="consolidated")
    period_type: Mapped[str] = mapped_column(String(20), nullable=False, default="monthly")  # monthly | quarterly | annual
    period_label: Mapped[str] = mapped_column(String(40), nullable=False)
    letter_grade: Mapped[str] = mapped_column(String(4), nullable=False, default="B")
    health_score: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    report_json: Mapped[str] = mapped_column(Text, nullable=False, default="{}")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)


