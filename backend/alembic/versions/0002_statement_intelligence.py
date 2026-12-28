"""Statement Intelligence & Automated Financial Integration Schema Migration.

Revision ID: 0002_statement_intelligence
Revises: 0001_initial
Create Date: 2026-12-26
"""

from __future__ import annotations

from alembic import op
import sqlalchemy as sa

revision = "0002_statement_intelligence"
down_revision = "0001_initial"
branch_labels = None
depends_on = None


def _has_column(insp: sa.Inspector, table: str, column: str) -> bool:
    return any(col["name"] == column for col in insp.get_columns(table))


def _has_table(insp: sa.Inspector, table: str) -> bool:
    return table in insp.get_table_names()


def upgrade() -> None:
    bind = op.get_bind()
    insp = sa.inspect(bind)

    # Extend accounts
    account_cols = [
        ("account_alias", sa.String(64)),
        ("currency", sa.String(8)),
        ("last_reconciled_at", sa.DateTime(timezone=True)),
        ("reconciliation_status", sa.String(24)),
    ]
    for name, col_type in account_cols:
        if _has_table(insp, "accounts") and not _has_column(insp, "accounts", name):
            op.add_column("accounts", sa.Column(name, col_type, nullable=True))

    # Extend import_batches
    batch_cols = [
        ("institution", sa.String(140)),
        ("account_alias_masked", sa.String(64)),
        ("statement_start_date", sa.String(10)),
        ("statement_end_date", sa.String(10)),
        ("opening_balance_cents", sa.Integer()),
        ("closing_balance_cents", sa.Integer()),
        ("calculated_closing_cents", sa.Integer()),
        ("reconciliation_diff_cents", sa.Integer()),
        ("reconciliation_status", sa.String(24)),
        ("data_status", sa.String(24)),
        ("analysis_json", sa.Text()),
        ("external_ai_consent", sa.Boolean()),
        ("rollback_reason", sa.Text()),
        ("rolled_back_at", sa.DateTime(timezone=True)),
        ("rolled_back_by_member_id", sa.String(64)),
    ]
    for name, col_type in batch_cols:
        if _has_table(insp, "import_batches") and not _has_column(insp, "import_batches", name):
            op.add_column("import_batches", sa.Column(name, col_type, nullable=True))

    # Extend transactions
    tx_cols = [
        ("posting_date", sa.String(10)),
        ("raw_description", sa.Text()),
        ("tx_reference", sa.String(120)),
        ("direction", sa.String(10)),
        ("fee_cents", sa.Integer()),
        ("interest_cents", sa.Integer()),
        ("running_balance_cents", sa.Integer()),
        ("confidence_bps", sa.Integer()),
        ("classification_source", sa.String(40)),
        ("needs_review", sa.Boolean()),
        ("is_duplicate_candidate", sa.Boolean()),
        ("duplicate_of_tx_id", sa.String(64)),
        ("is_cash_withdrawal", sa.Boolean()),
        ("is_card_payment", sa.Boolean()),
        ("source_row_number", sa.Integer()),
        ("data_status", sa.String(24)),
    ]
    for name, col_type in tx_cols:
        if _has_table(insp, "transactions") and not _has_column(insp, "transactions", name):
            op.add_column("transactions", sa.Column(name, col_type, nullable=True))

    # Create new tables via metadata (idempotent for SQLite)
    from app.database import Base
    from app import models  # noqa: F401

    Base.metadata.create_all(bind=bind)


def downgrade() -> None:
    bind = op.get_bind()
    insp = sa.inspect(bind)
    for table in (
        "financial_summaries",
        "transfer_matches",
        "duplicate_candidates",
        "reconciliation_records",
        "statement_records",
        "merchant_rules",
    ):
        if _has_table(insp, table):
            op.drop_table(table)
