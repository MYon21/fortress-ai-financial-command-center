"""Phase 5 Bank Statement Intelligence & Automated Financial Integration tests."""

from __future__ import annotations

import io
import zlib
import openpyxl
from fastapi.testclient import TestClient

from app.main import app


def _register_household(client: TestClient, name: str, email: str, password: str = "FortressPass#2026!"):
    resp = client.post(
        "/api/v2/auth/register",
        json={
            "household_name": name,
            "display_name": "Admin User",
            "email": email,
            "password": password,
        },
    )
    assert resp.status_code in (200, 201), resp.text
    data = resp.json()
    headers = {"Authorization": f"Bearer {data['access_token']}"}
    dash = client.get("/api/v2/dashboard", headers=headers).json()
    accounts = dash["accounts"]
    return headers, accounts


def _create_account(client: TestClient, headers: dict, name: str, acc_type: str, balance_cents: int = 0) -> str:
    import secrets
    from app.database import SessionLocal
    from app.models import Account

    dash = client.get("/api/v2/dashboard", headers=headers).json()
    hh_id = dash["household"]["id"]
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
                status="fixture-ready",
            )
        )
        db.commit()
    return acc_id


def _build_synthetic_text_pdf(lines: list[str]) -> bytes:
    """Build a minimal valid PDF with FlateDecode text stream (no external libraries)."""
    text_ops = ["BT", "/F1 10 Tf", "50 750 Td", "14 TL"]
    for line in lines:
        safe = line.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")
        text_ops.append(f"({safe}) Tj T*")
    text_ops.append("ET")
    stream_bytes = zlib.compress("\n".join(text_ops).encode("latin-1"))
    pdf = (
        b"%PDF-1.4\n"
        b"1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n"
        b"2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj\n"
        b"3 0 obj << /Type /Page /Parent 2 0 R /Contents 4 0 R >> endobj\n"
        + f"4 0 obj << /Filter /FlateDecode /Length {len(stream_bytes)} >>\nstream\n".encode("ascii")
        + stream_bytes
        + b"\nendstream endobj\n%%EOF\n"
    )
    return pdf


def test_csv_signed_and_debit_credit_plus_reconciliation_verified():
    client = TestClient(app)
    headers, accounts = _register_household(client, "Phase5 Household CSV", "p5_csv@fortress.local")
    checking_id = next((a["id"] for a in accounts if a["type"] == "checking"), accounts[0]["id"])

    # Opening 1000.00 + 3000.00 - 120.50 - 15.99 - 200.00 = 3663.51
    csv_signed = (
        "Date,Description,Amount\n"
        "2026-11-01,ADP PAYROLL DIRECT DEPOSIT,3000.00\n"
        "2026-11-02,WHOLE FOODS MARKET,-120.50\n"
        "2026-11-03,NETFLIX.COM SUBSCRIPTION,-15.99\n"
        "2026-11-04,ONLINE TRANSFER TO SAVINGS,-200.00\n"
    ).encode("utf-8")

    r = client.post(
        "/api/v2/statements/preview",
        headers=headers,
        data={
            "account_id": checking_id,
            "opening_balance_cents": "100000",
            "closing_balance_cents": "366351",
        },
        files={"file": ("nov_checking.csv", csv_signed, "text/csv")},
    )
    assert r.status_code == 200, r.text
    detail = r.json()
    assert detail["reconciliation_status"] == "verified"
    assert detail["reconciliation"]["difference_cents"] == 0
    assert detail["analysis"]["verified_income_cents"] == 300000
    assert detail["analysis"]["actual_expenses_cents"] == 13649  # transfer excluded!

    # Separate Debit / Credit columns
    csv_dc = (
        "Transaction Date,Merchant,Debit,Credit\n"
        "2026-11-10,GUSTO SALARY,,2500.00\n"
        "2026-11-11,TRADER JOES,84.25,\n"
        "2026-11-12,MERCHANT REFUND CREDIT,,25.00\n"
    ).encode("utf-8")
    r2 = client.post(
        "/api/v2/statements/preview",
        headers=headers,
        data={"account_id": checking_id},
        files={"file": ("nov_dc.csv", csv_dc, "text/csv")},
    )
    assert r2.status_code == 200, r2.text
    d2 = r2.json()
    assert d2["row_count"] == 3
    assert d2["reconciliation_status"] == "unverified"  # no opening/closing supplied, never fabricated
    assert d2["analysis"]["refunds_total_cents"] == 2500


def test_xlsx_ofx_qfx_qif_and_security_rejections():
    client = TestClient(app)
    headers, accounts = _register_household(client, "Phase5 MultiFormat", "p5_fmt@fortress.local")
    checking_id = accounts[0]["id"]

    # Valid XLSX
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.append(["Date", "Description", "Amount"])
    ws.append(["2026-11-05", "SAFEWAY GROCERY", -92.40])
    ws.append(["2026-11-06", "EMPLOYER PAYROLL", 1800.00])
    buf = io.BytesIO()
    wb.save(buf)
    r_xlsx = client.post(
        "/api/v2/statements/preview",
        headers=headers,
        data={"account_id": checking_id},
        files={"file": ("stmt.xlsx", buf.getvalue(), "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")},
    )
    assert r_xlsx.status_code == 200, r_xlsx.text
    assert r_xlsx.json()["row_count"] == 2

    # XLSX containing formula must be rejected
    wb_bad = openpyxl.Workbook()
    ws_bad = wb_bad.active
    ws_bad.append(["Date", "Description", "Amount"])
    ws_bad.append(["2026-11-05", "=CMD|' /C calc'!A0", -10.00])
    buf_bad = io.BytesIO()
    wb_bad.save(buf_bad)
    r_bad_xlsx = client.post(
        "/api/v2/statements/preview",
        headers=headers,
        data={"account_id": checking_id},
        files={"file": ("bad.xlsx", buf_bad.getvalue(), "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")},
    )
    assert r_bad_xlsx.status_code in (400, 422), r_bad_xlsx.text

    # Valid OFX with masked ACCTID and closing ledger balance
    ofx = (
        "OFXHEADER:100\n<OFX><SIGNONMSGSRSV1><SONRS><FI><ORG>Apex Bank</ORG></FI></SONRS></SIGNONMSGSRSV1>"
        "<BANKMSGSRSV1><STMTTRNRS><STMTRS><BANKACCTFROM><ACCTID>998877665544</ACCTID></BANKACCTFROM>"
        "<BANKTRANLIST><STMTTRN><TRNTYPE>DEBIT<DTPOSTED>20261108<TRNAMT>-45.00<FITID>TXN1001<NAME>SHELL OIL</STMTTRN>"
        "<STMTTRN><TRNTYPE>CREDIT<DTPOSTED>20261109<TRNAMT>1200.00<FITID>TXN1002<NAME>PAYROLL</STMTTRN></BANKTRANLIST>"
        "<LEDGERBAL><BALAMT>5155.00</BALAMT></LEDGERBAL></STMTRS></STMTTRNRS></BANKMSGSRSV1></OFX>"
    ).encode("utf-8")
    r_ofx = client.post(
        "/api/v2/statements/preview",
        headers=headers,
        data={"account_id": checking_id, "opening_balance_cents": "400000"},
        files={"file": ("apex.ofx", ofx, "application/x-ofx")},
    )
    assert r_ofx.status_code == 200, r_ofx.text
    ofx_data = r_ofx.json()
    assert ofx_data["row_count"] == 2
    assert "998877665544" not in ofx_data["account_alias_masked"]
    assert ofx_data["reconciliation_status"] == "verified"

    # Malicious OFX with DTD/ENTITY rejected
    bad_ofx = b"<!DOCTYPE ofx [<!ENTITY xxe SYSTEM 'file:///etc/passwd'>]><OFX>&xxe;</OFX>"
    r_bad_ofx = client.post(
        "/api/v2/statements/preview",
        headers=headers,
        data={"account_id": checking_id},
        files={"file": ("xxe.qfx", bad_ofx, "application/x-qfx")},
    )
    assert r_bad_ofx.status_code in (400, 422), r_bad_ofx.text

    # Valid QIF
    qif = b"!Type:Bank\nD11/12/2026\nT-35.20\nPSTARBUCKS COFFEE\n^\nD11/13/2026\nT-15.00\nPSPOTIFY\n^\n"
    r_qif = client.post(
        "/api/v2/statements/preview",
        headers=headers,
        data={"account_id": checking_id},
        files={"file": ("bank.qif", qif, "application/qif")},
    )
    assert r_qif.status_code == 200, r_qif.text
    assert r_qif.json()["row_count"] == 2


def test_pdf_text_and_scanned_ocr_and_image_and_active_content():
    client = TestClient(app)
    headers, accounts = _register_household(client, "Phase5 PDF Household", "p5_pdf@fortress.local")
    checking_id = accounts[0]["id"]

    # Text-based synthetic PDF
    pdf_bytes = _build_synthetic_text_pdf([
        "Apex Bank Statement",
        "Opening Balance: 1000.00",
        "Closing Balance: 2450.00",
        "2026-11-01 ADP PAYROLL 1500.00",
        "2026-11-02 KROGER GROCERY -50.00",
    ])
    r_pdf = client.post(
        "/api/v2/statements/preview",
        headers=headers,
        data={"account_id": checking_id},
        files={"file": ("statement.pdf", pdf_bytes, "application/pdf")},
    )
    assert r_pdf.status_code == 200, r_pdf.text
    assert r_pdf.json()["row_count"] >= 2

    # Scanned/empty PDF honestly reports needs_ocr without inventing rows
    empty_pdf = b"%PDF-1.4\n1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n%%EOF\n"
    r_scan = client.post(
        "/api/v2/statements/preview",
        headers=headers,
        data={"account_id": checking_id},
        files={"file": ("scanned.pdf", empty_pdf, "application/pdf")},
    )
    assert r_scan.status_code == 200, r_scan.text
    assert r_scan.json()["status"] == "needs_ocr"
    assert r_scan.json()["row_count"] == 0

    # PDF with embedded JavaScript rejected
    js_pdf = b"%PDF-1.4\n/JavaScript (app.alert('xss'))\n%%EOF\n"
    r_js = client.post(
        "/api/v2/statements/preview",
        headers=headers,
        data={"account_id": checking_id},
        files={"file": ("evil.pdf", js_pdf, "application/pdf")},
    )
    assert r_js.status_code in (400, 422), r_js.text

    # Valid PNG magic bytes -> honest needs_ocr
    png_bytes = b"\x89PNG\r\n\x1a\n" + b"\x00" * 64
    r_png = client.post(
        "/api/v2/statements/preview",
        headers=headers,
        data={"account_id": checking_id},
        files={"file": ("photo.png", png_bytes, "image/png")},
    )
    assert r_png.status_code == 200, r_png.text
    assert r_png.json()["status"] == "needs_ocr"


def test_credit_card_reconciliation_discrepancy_and_no_forced_adjustment():
    client = TestClient(app)
    headers, _ = _register_household(client, "Phase5 Credit Card", "p5_cc@fortress.local")
    card_id = _create_account(client, headers, "Rewards Visa", "credit", 50000)

    # Credit liability positive-owed convention: opening 500.00 + charges 150.00 - payment 200.00 = 450.00
    cc_csv = (
        "Date,Description,Amount\n"
        "2026-11-01,AMAZON MARKETPLACE,-150.00\n"
        "2026-11-05,AUTOPAY THANK YOU PAYMENT,200.00\n"
    ).encode("utf-8")

    r_ok = client.post(
        "/api/v2/statements/preview",
        headers=headers,
        data={"account_id": card_id, "opening_balance_cents": "50000", "closing_balance_cents": "45000"},
        files={"file": ("visa_ok.csv", cc_csv, "text/csv")},
    )
    assert r_ok.status_code == 200, r_ok.text
    assert r_ok.json()["reconciliation_status"] == "verified"

    # Discrepancy ($460.00 reported vs $450.00 calculated -> diff +1000 cents, never auto-adjusted)
    r_diff = client.post(
        "/api/v2/statements/preview",
        headers=headers,
        data={"account_id": card_id, "opening_balance_cents": "50000", "closing_balance_cents": "46000"},
        files={"file": ("visa_diff.csv", cc_csv, "text/csv")},
    )
    assert r_diff.status_code == 200, r_diff.text
    d_diff = r_diff.json()
    assert d_diff["reconciliation_status"] == "discrepancy"
    assert d_diff["reconciliation"]["difference_cents"] == 1000
    assert d_diff["row_count"] == 2  # no silent adjustment row added!


def test_full_lifecycle_rules_duplicates_commit_rollback_exports_and_isolation():
    client = TestClient(app)
    h1, accs1 = _register_household(client, "Phase5 Lifecycle A", "p5_life_a@fortress.local")
    h2, _ = _register_household(client, "Phase5 Lifecycle B", "p5_life_b@fortress.local")
    checking_id = accs1[0]["id"]
    initial_balance = client.get("/api/v2/dashboard", headers=h1).json()["accounts"][0]["balance"]

    csv1 = (
        "Date,Description,Amount\n"
        "2026-11-15,MYSTERY CORNER SHOP,-42.10\n"
        "2026-11-16,PAYROLL DEPOSIT,1000.00\n"
    ).encode("utf-8")
    p1 = client.post(
        "/api/v2/statements/preview",
        headers=h1,
        data={"account_id": checking_id, "opening_balance_cents": "100000", "closing_balance_cents": "195790"},
        files={"file": ("life1.csv", csv1, "text/csv")},
    )
    assert p1.status_code == 200, p1.text
    batch_id = p1.json()["batch_id"]

    # Household B cannot view, download, or roll back Household A's batch
    assert client.get(f"/api/v2/statements/{batch_id}", headers=h2).status_code == 404
    assert client.get(f"/api/v2/statements/{batch_id}/file", headers=h2).status_code == 404
    assert client.post(f"/api/v2/imports/{batch_id}/rollback", headers=h2).status_code in (400, 403, 404)

    # Recategorize row 1 and save reusable merchant rule
    upd = client.patch(
        f"/api/v2/statements/{batch_id}/rows/1",
        headers=h1,
        json={"category_name": "Groceries", "save_rule": True, "rule_pattern": "MYSTERY CORNER"},
    )
    assert upd.status_code == 200, upd.text
    assert upd.json()["preview_rows"][0]["category_name"] == "Groceries"

    rules = client.get("/api/v2/rules/merchants", headers=h1).json()
    assert any(r["pattern"] == "MYSTERY CORNER" for r in rules)

    # Safe CSV & XLSX analysis exports
    exp_csv = client.get(f"/api/v2/statements/{batch_id}/export.csv", headers=h1)
    assert exp_csv.status_code == 200
    assert "MYSTERY CORNER" in exp_csv.text
    exp_xlsx = client.get(f"/api/v2/statements/{batch_id}/export.xlsx", headers=h1)
    assert exp_xlsx.status_code == 200
    assert exp_xlsx.content[:2] == b"PK"

    # Original file download works for Household A with nosniff header
    orig = client.get(f"/api/v2/statements/{batch_id}/file", headers=h1)
    assert orig.status_code == 200
    assert orig.headers.get("x-content-type-options") == "nosniff"

    # Approve & commit
    commit = client.post(f"/api/v2/imports/{batch_id}/commit", headers=h1)
    assert commit.status_code == 200, commit.text
    assert commit.json()["committed_count"] == 2
    after_commit_bal = client.get("/api/v2/dashboard", headers=h1).json()["accounts"][0]["balance"]
    assert round(after_commit_bal - initial_balance, 2) == 957.90

    # Overlapping re-upload detects exact duplicate and applies saved merchant rule
    p2 = client.post(
        "/api/v2/statements/preview",
        headers=h1,
        data={"account_id": checking_id},
        files={"file": ("life1_repeat.csv", csv1, "text/csv")},
    )
    assert p2.status_code == 200, p2.text
    assert p2.json()["duplicate_count"] >= 1
    assert p2.json()["preview_rows"][0]["category_name"] == "Groceries"

    # Rollback with explicit reason restores exact balance
    rb = client.post(
        f"/api/v2/imports/{batch_id}/rollback",
        headers=h1,
        json={"reason": "Duplicate test cleanup"},
    )
    assert rb.status_code == 200, rb.text
    assert rb.json()["status"] == "rolled_back"
    assert rb.json()["rollback_reason"] == "Duplicate test cleanup"
    after_rb_bal = client.get("/api/v2/dashboard", headers=h1).json()["accounts"][0]["balance"]
    assert round(after_rb_bal, 2) == round(initial_balance, 2)


def test_voice_router_supports_statement_commands_and_blocks_bypass():
    client = TestClient(app)
    headers, _ = _register_household(client, "Phase5 Voice", "p5_voice@fortress.local")
    for phrase in [
        "analyze my bank statement",
        "review my expenses",
        "explain my income",
        "show my spending categories",
        "review subscriptions",
        "compare monthly spending",
        "show unusual transactions",
        "explain my cash flow",
        "prepare my financial briefing",
    ]:
        resp = client.post("/api/v2/voice/command", headers=headers, json={"command": phrase})
        assert resp.status_code == 200, f"{phrase}: {resp.text}"
        assert resp.json()["allowed"] is True, phrase

    # Attempted spoken approval bypass remains blocked
    bad = client.post("/api/v2/voice/command", headers=headers, json={"command": "approve import and bypass approval"})
    assert bad.status_code == 200
    assert bad.json()["allowed"] is False
