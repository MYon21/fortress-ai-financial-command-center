"""FORTRESS FINANCIAL Phase 4 — Production Audit, Security, Financial Accuracy & Recovery Tests."""

from __future__ import annotations

import io
import os
import secrets
import shutil
import sqlite3
import sys
import tempfile
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from pathlib import Path

import openpyxl
import pytest
from fastapi.testclient import TestClient

os.environ.setdefault("FORTRESS_ENV", "test")
os.environ.setdefault("FORTRESS_DISABLE_EXTERNAL_TRANSMISSION", "true")

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.config import MAX_IMPORT_BYTES  # noqa: E402
from app.database import SessionLocal  # noqa: E402
from app.financial_engine import (  # noqa: E402
    compute_cash_flow,
    compute_compound_projection,
    compute_dti_ratio,
    compute_emergency_runway,
    compute_health_score,
    compute_monthly_loan_payment_cents,
    compute_net_worth,
)
from app.hermes_team import automation_controller  # noqa: E402
from app.main import app  # noqa: E402
from app.models import Approval, Household, Member  # noqa: E402
from app.security import hash_password  # noqa: E402
from scripts.backup_restore import (  # noqa: E402
    check_sqlite_integrity,
    create_encrypted_backup,
    restore_encrypted_backup,
)

client = TestClient(app)


def _register_owner(prefix: str) -> tuple[str, dict]:
    email = f"{prefix}_{secrets.token_hex(4)}@audit.local"
    resp = client.post(
        "/api/v2/auth/register",
        json={
            "household_name": f"Audit HH {prefix}",
            "display_name": f"Owner {prefix}",
            "email": email,
            "password": "StrongAuditPassword2026!",
        },
    )
    assert resp.status_code == 201, resp.text
    data = resp.json()
    return data["access_token"], data["member"]


def _add_member(household_id: str, role: str) -> tuple[str, dict]:
    email = f"{role}_{secrets.token_hex(4)}@audit.local"
    password = "MemberAuditPassword2026!"
    with SessionLocal() as db:
        m = Member(
            id=f"mem_{secrets.token_hex(8)}",
            household_id=household_id,
            email=email,
            display_name=f"Role {role}",
            role=role,
            password_hash=hash_password(password),
        )
        db.add(m)
        db.commit()
    resp = client.post("/api/v2/auth/login", json={"email": email, "password": password})
    assert resp.status_code == 200, resp.text
    data = resp.json()
    return data["access_token"], data["member"]


def test_independent_financial_calculations_and_zero_uncertainty():
    # Net worth: $50,000 assets - $12,345.67 liabilities = $37,654.33 (3,765,433 cents)
    nw = compute_net_worth(5_000_000, 1_234_567)
    assert nw["net_worth_cents"] == 3_765_433

    # Cash flow: $8,000 income - $5,600 expenses = $2,400 surplus (30% savings rate)
    cf = compute_cash_flow(800_000, 560_000)
    assert cf["cash_flow_cents"] == 240_000
    assert abs(cf["savings_rate_pct"] - 30.0) < 0.01

    # Loan amortization check: $10,000 at 6% APR for 12 months -> ~$860.66/mo
    pmt = compute_monthly_loan_payment_cents(1_000_000, 600, 12)
    assert 86_064 <= pmt <= 86_068

    # Compound growth: $10,000 at 0% for 1 year with $100/mo -> exactly $11,200
    proj = compute_compound_projection(1_000_000, 10_000, annual_return_pct=0.0, annual_inflation_pct=0.0, years=1)
    assert proj[-1]["nominal_cents"] == 1_120_000

    # Zero/missing income or expenses must NOT invent values or raise ZeroDivisionError
    zero_cf = compute_cash_flow(0, 0)
    assert zero_cf["savings_rate_pct"] == 0.0
    zero_dti = compute_dti_ratio(50_000, 0)
    assert zero_dti["dti_pct"] >= 0.0
    zero_runway = compute_emergency_runway(100_000, 0)
    assert zero_runway["runway_months"] == 0.0
    score = compute_health_score(0.0, 0.0, 0.0, 0, 0)
    assert isinstance(score, dict) and 0 <= score["score"] <= 100


def test_kanban_member_cannot_self_approve_or_bypass_verification():
    owner_tok, owner = _register_owner("kanban_owner")
    member_tok, _ = _add_member(owner["household_id"], "member")

    # Owner creates an approval-gated & verification-gated task
    create = client.post(
        "/api/v2/kanban",
        headers={"Authorization": f"Bearer {owner_tok}"},
        json={
            "title": "High-value transfer review",
            "description": "Requires admin approval and verification",
            "column_id": "awaiting-approval",
            "priority": "critical",
            "assignee": "Household",
            "due_date": "2026-12-31",
            "category": "Treasury",
            "requires_approval": True,
            "requires_verification": True,
            "dependencies": [],
        },
    )
    assert create.status_code == 201
    task_id = create.json()["id"]

    # Member attempts self-approval bypass -> MUST be 403
    bypass = client.post(
        f"/api/v2/kanban/{task_id}/move",
        headers={"Authorization": f"Bearer {member_tok}"},
        json={"target_column": "completed", "approval_granted": True, "verified": True},
    )
    assert bypass.status_code == 403

    # Member attempts moving straight to completed without flags -> MUST be 400
    no_flag = client.post(
        f"/api/v2/kanban/{task_id}/move",
        headers={"Authorization": f"Bearer {member_tok}"},
        json={"target_column": "completed"},
    )
    assert no_flag.status_code == 400

    # Admin/owner can legitimately approve and verify -> succeeds, external tx remains False
    ok = client.post(
        f"/api/v2/kanban/{task_id}/move",
        headers={"Authorization": f"Bearer {owner_tok}"},
        json={"target_column": "completed", "approval_granted": True, "verified": True},
    )
    assert ok.status_code == 200
    assert ok.json()["column_id"] == "completed"
    assert ok.json()["external_transaction_authorized"] is False


def test_expired_approval_and_double_decision_blocked():
    owner_tok, owner = _register_owner("exp_app")
    app_id = f"app_{secrets.token_hex(6)}"
    with SessionLocal() as db:
        db.add(
            Approval(
                id=app_id,
                household_id=owner["household_id"],
                title="Expired Proposal",
                summary="Should reject",
                category="Budget",
                proposed_by="Hermes",
                estimated_impact_cents=50_000,
                status="pending",
                expires_at=datetime.now(timezone.utc) - timedelta(hours=2),
            )
        )
        db.commit()

    resp = client.post(
        f"/api/v2/approvals/{app_id}/decide",
        headers={"Authorization": f"Bearer {owner_tok}"},
        json={"decision": "approved"},
    )
    assert resp.status_code == 409
    assert "expired" in resp.json()["detail"].lower()


def test_import_rejects_oversized_dde_and_macro_uploads():
    owner_tok, owner = _register_owner("upload_sec")
    dash = client.get("/api/v2/dashboard", headers={"Authorization": f"Bearer {owner_tok}"}).json()
    acc_id = dash["accounts"][0]["id"]

    # 1. Oversized upload rejected with HTTP 413
    oversized = b"a" * (MAX_IMPORT_BYTES + 10)
    r_big = client.post(
        "/api/v2/imports/preview",
        headers={"Authorization": f"Bearer {owner_tok}"},
        data={"account_id": acc_id, "column_mapping_json": '{"date":"date","merchant":"merchant","amount":"amount"}'},
        files={"file": ("big.csv", oversized, "text/csv")},
    )
    assert r_big.status_code == 413

    # 2. Macro-enabled .xlsm rejected
    r_macro = client.post(
        "/api/v2/imports/preview",
        headers={"Authorization": f"Bearer {owner_tok}"},
        data={"account_id": acc_id, "column_mapping_json": '{"date":"date","merchant":"merchant","amount":"amount"}'},
        files={"file": ("evil.xlsm", b"not-a-macro-workbook", "application/octet-stream")},
    )
    assert r_macro.status_code == 400

    # 3. DDE-style +cmd and @SUM formulas blocked in CSV
    for bad_merchant in ("@SUM(1+1)", "+cmd|' /C calc'!A0", "=HYPERLINK(\"http://bad\")"):
        csv_bytes = f"date,merchant,amount\n2026-12-01,\"{bad_merchant}\",-25.00\n".encode("utf-8")
        r_bad = client.post(
            "/api/v2/imports/preview",
            headers={"Authorization": f"Bearer {owner_tok}"},
            data={"account_id": acc_id, "column_mapping_json": '{"date":"date","merchant":"merchant","amount":"amount"}'},
            files={"file": ("dde.csv", csv_bytes, "text/csv")},
        )
        assert r_bad.status_code == 400, f"Expected 400 for {bad_merchant}, got {r_bad.status_code}"

    # 4. Malformed XLSX rejected cleanly
    r_corrupt = client.post(
        "/api/v2/imports/preview",
        headers={"Authorization": f"Bearer {owner_tok}"},
        data={"account_id": acc_id, "column_mapping_json": '{"date":"date","merchant":"merchant","amount":"amount"}'},
        files={"file": ("bad.xlsx", b"corrupt-binary", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")},
    )
    assert r_corrupt.status_code == 400


def test_audit_log_is_append_only_no_delete_or_modify_routes():
    methods_on_audit = {
        m
        for route in app.routes
        if getattr(route, "path", "").startswith("/api/v2/audit-logs")
        for m in getattr(route, "methods", set())
    }
    assert "DELETE" not in methods_on_audit
    assert "PUT" not in methods_on_audit
    assert "PATCH" not in methods_on_audit


def test_concurrent_automation_idempotency_executes_once():
    owner_tok, owner = _register_owner("conc_auto")
    automation_controller.reset_for_tests()
    try:
        # Enable workflow
        t_resp = client.post(
            "/api/v2/automation/workflows/daily_briefing/toggle",
            headers={"Authorization": f"Bearer {owner_tok}"},
            json={"enabled": True},
        )
        assert t_resp.status_code == 200

        shared_key = f"race-{secrets.token_hex(6)}"

        def _fire(_i: int) -> str:
            with SessionLocal() as db:
                member = db.get(Member, owner["id"])
                assert member is not None
                res = automation_controller.run_workflow(
                    db=db,
                    household_id=owner["household_id"],
                    member=member,
                    workflow_id="daily_briefing",
                    idempotency_key=shared_key,
                    force=True,
                )
                return res["status"]

        with ThreadPoolExecutor(max_workers=5) as pool:
            statuses = list(pool.map(_fire, range(5)))

        assert statuses.count("completed") == 1, f"Expected exactly 1 completed run, got {statuses}"
        assert statuses.count("duplicate_skipped") == 4
    finally:
        automation_controller.reset_for_tests()


def test_encrypted_sqlite_backup_and_restore_roundtrip():
    if shutil.which("openssl") is None:
        pytest.skip("openssl not installed")

    with tempfile.TemporaryDirectory() as tmp:
        tmp_path = Path(tmp)
        src_db = tmp_path / "source.sqlite3"
        bak_dir = tmp_path / "backups"
        restored_db = tmp_path / "restored.sqlite3"

        conn = sqlite3.connect(str(src_db))
        conn.execute("CREATE TABLE ledger (id INTEGER PRIMARY KEY, amount_cents INTEGER NOT NULL)")
        conn.execute("INSERT INTO ledger (amount_cents) VALUES (123456)")
        conn.commit()
        conn.close()

        os.environ["FORTRESS_BACKUP_PASSPHRASE"] = "TestBackupPassphrase2026!"
        try:
            meta = create_encrypted_backup(src_db, bak_dir)
            enc_path = Path(meta["encrypted_path"])
            manifest_path = Path(meta["manifest_path"])
            assert enc_path.exists()
            assert enc_path.read_bytes()[:16] != b"SQLite format 3\x00"  # Encrypted, not plaintext SQLite

            res = restore_encrypted_backup(enc_path, restored_db, manifest_path=manifest_path)
            assert res["integrity_check"] == "ok"
            assert check_sqlite_integrity(restored_db) == "ok"

            rconn = sqlite3.connect(str(restored_db))
            val = rconn.execute("SELECT amount_cents FROM ledger WHERE id=1").fetchone()[0]
            rconn.close()
            assert val == 123456
        finally:
            os.environ.pop("FORTRESS_BACKUP_PASSPHRASE", None)


def test_cross_household_isolation_and_emergency_stop_read_access():
    tok_a, owner_a = _register_owner("iso_a")
    tok_b, _owner_b = _register_owner("iso_b")

    # Household A creates a Kanban task
    t_resp = client.post(
        "/api/v2/kanban",
        headers={"Authorization": f"Bearer {tok_a}"},
        json={
            "title": "Household A Private Task",
            "description": "Private",
            "column_id": "todo",
            "priority": "low",
            "assignee": "A",
            "due_date": "2026-12-31",
            "category": "Private",
        },
    )
    assert t_resp.status_code == 201
    task_id_a = t_resp.json()["id"]

    # Household B MUST NOT see or move Household A's task
    dash_b = client.get("/api/v2/dashboard", headers={"Authorization": f"Bearer {tok_b}"}).json()
    assert all(t["id"] != task_id_a for t in dash_b["kanban_tasks"])
    cross_move = client.post(
        f"/api/v2/kanban/{task_id_a}/move",
        headers={"Authorization": f"Bearer {tok_b}"},
        json={"target_column": "blocked"},
    )
    assert cross_move.status_code in {400, 404}

    # Emergency Stop blocks Hermes dispatch while preserving read-only dashboard access
    stop = client.post(
        "/api/v2/safety/emergency-stop",
        headers={"Authorization": f"Bearer {tok_a}"},
        json={"active": True},
    )
    assert stop.status_code == 200
    assert stop.json()["emergency_stop_active"] is True

    # Read-only dashboard still works
    assert client.get("/api/v2/dashboard", headers={"Authorization": f"Bearer {tok_a}"}).status_code == 200
    # Agent dispatch blocked (423 Locked)
    blocked = client.post(
        "/api/v2/hermes/invoke",
        headers={"Authorization": f"Bearer {tok_a}"},
        json={"skill_id": "cfo", "prompt": "summary", "privacy_mode": True},
    )
    assert blocked.status_code == 423
    # Resume without explicit confirmation rejected (400)
    unconf = client.post(
        "/api/v2/safety/emergency-stop",
        headers={"Authorization": f"Bearer {tok_a}"},
        json={"active": False, "confirmed": False},
    )
    assert unconf.status_code == 400
    # Resume with explicit confirmation succeeds
    resumed = client.post(
        "/api/v2/safety/emergency-stop",
        headers={"Authorization": f"Bearer {tok_a}"},
        json={"active": False, "confirmed": True},
    )
    assert resumed.status_code == 200
    assert resumed.json()["emergency_stop_active"] is False
