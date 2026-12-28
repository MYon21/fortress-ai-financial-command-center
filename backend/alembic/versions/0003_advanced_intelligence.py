"""Alembic migration 0003: Advanced Financial Intelligence Extension tables & Account.workspace_scope."""

from __future__ import annotations

from alembic import op
import sqlalchemy as sa

revision = "0003_advanced_intelligence"
down_revision = "0002_statement_intelligence"
branch_labels = None
depends_on = None


def upgrade() -> None:
    bind = op.get_bind()
    insp = sa.inspect(bind)
    cols = {c["name"] for c in insp.get_columns("accounts")} if insp.has_table("accounts") else set()
    if insp.has_table("accounts") and "workspace_scope" not in cols:
        op.add_column("accounts", sa.Column("workspace_scope", sa.String(24), nullable=True, server_default="household"))

    from app.database import Base
    from app import models  # noqa: F401
    Base.metadata.create_all(bind=bind)


def downgrade() -> None:
    bind = op.get_bind()
    insp = sa.inspect(bind)
    for table in ("report_snapshots", "financial_memory_entries", "budget_proposals"):
        if insp.has_table(table):
            op.drop_table(table)
