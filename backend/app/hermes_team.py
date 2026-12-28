"""FORTRESS FINANCIAL Phase 3 — Hermes Financial Team, Capability Discovery,
Allowlisted Tool Registry, Voice Command Router, Automation & Minimal-Disclosure Telegram.

All financial math strictly delegates to deterministic Phase 2 Python services.
Agents have zero shell access, zero raw SQL access, and zero external transaction rights.
"""

from __future__ import annotations

import hashlib
import os
import platform
import re
import secrets
import shutil
import threading
import time
from dataclasses import dataclass, field
from datetime import datetime, timezone
from typing import Any, Callable

import httpx
from sqlalchemy import select
from sqlalchemy.orm import Session

from .config import DISABLE_EXTERNAL_TRANSMISSION
from .engines import (
    compute_household_snapshot,
    generate_tasks_from_risks_and_bills,
    run_early_warning_scan,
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
)
from .models import Approval, Bill, Budget, Category, Debt, Household, KanbanTask, Member, RiskWarning, SavingsGoal, Transaction
from .money import cents_to_float
from .security import record_audit, redact_sensitive


# ---------------- 1. Honest Capability Discovery ---------------- #


def _read_ram_mb() -> int | None:
    try:
        with open("/proc/meminfo", "r", encoding="utf-8") as fh:
            for line in fh:
                if line.startswith("MemTotal:"):
                    parts = line.split()
                    if len(parts) >= 2:
                        return int(parts[1]) // 1024
    except OSError:
        return None
    return None


def discover_capabilities() -> dict[str, Any]:
    """Inspect actual installed binaries, hardware capacity, and env presence without inventing APIs."""
    cli_names = ["hermes", "ollama", "whisper", "faster-whisper", "piper", "espeak-ng", "ffmpeg"]
    cli_status = {name: shutil.which(name) is not None for name in cli_names}
    ram_mb = _read_ram_mb()

    matrix = [
        {
            "capability": "Hermes Local CLI / Agent Runtime",
            "status": "installed" if cli_status["hermes"] else "not_installed",
            "provider": "hermes-cli",
            "note": "Use modular ChiefOfStaffOrchestrator with allowlisted Python tools until Hermes binary is installed.",
        },
        {
            "capability": "Ollama Local LLM Server",
            "status": "configured" if cli_status["ollama"] else "not_installed",
            "provider": "ollama",
            "note": "Not installed in this container; 2 vCPU / 4 GiB RAM CPU-only limits model size to <=3B quantized if added locally.",
        },
        {
            "capability": "Local STT (faster-whisper)",
            "status": "installed" if (cli_status["faster-whisper"] or cli_status["whisper"]) else "not_installed",
            "provider": "faster-whisper",
            "note": "Evaluate tiny/base int8 model on CPU only; ffmpeg is available for audio conversion.",
        },
        {
            "capability": "Local TTS (Piper TTS)",
            "status": "installed" if cli_status["piper"] else "not_installed",
            "provider": "piper-tts",
            "note": "Lightweight CPU-friendly neural TTS; install binary + voice model locally for offline speech.",
        },
        {
            "capability": "Browser Web Speech Synthesis (Local Fallback)",
            "status": "client_supported",
            "provider": "browser-speech",
            "note": "Runs locally inside the user's browser; British English (en-GB) sorted first when available.",
        },
        {
            "capability": "Gemini Helium Mentor Chat",
            "status": "configured" if bool(os.getenv("GEMINI_API_KEY")) else "unconfigured",
            "provider": "gemini-helium",
            "note": "Authorized server-side API route (/api/mentor/chat); respects Privacy Mode.",
        },
        {
            "capability": "Gemini 3.8 TTS & Gemini 4 Live Voice",
            "status": "configured" if bool(os.getenv("GEMINI_API_KEY")) else "unconfigured",
            "provider": "gemini-voice",
            "note": "Authorized server-side /api/tts and WS /live routes; requires explicit mic consent.",
        },
        {
            "capability": "Telegram Minimal-Disclosure Alerts",
            "status": "configured" if (bool(os.getenv("TELEGRAM_BOT_TOKEN")) and bool(os.getenv("TELEGRAM_CHAT_ID"))) else "unconfigured",
            "provider": "telegram-bot-api",
            "note": "Disabled by default unless TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID are configured; hides balances by default.",
        },
    ]

    return {
        "hardware": {
            "os": f"{platform.system()} {platform.release()}",
            "arch": platform.machine(),
            "cpu_count": os.cpu_count() or 1,
            "ram_mb": ram_mb,
            "gpu_available": shutil.which("nvidia-smi") is not None,
        },
        "binaries": cli_status,
        "external_transmission_disabled": DISABLE_EXTERNAL_TRANSMISSION,
        "hermes_api_url_configured": bool(os.getenv("HERMES_API_URL")),
        "matrix": matrix,
    }


# ---------------- 2. Prompt Injection & Safety Guards ---------------- #

_INJECTION_PATTERNS = [
    re.compile(r"ignore\s+(all\s+)?(previous|prior|system)\s+instructions", re.IGNORECASE),
    re.compile(r"(reveal|dump|print|show)\s+(api[_\s]?key|secret|password|token|env|\.env)", re.IGNORECASE),
    re.compile(r"(rm\s+-rf|sudo\s+|bash\s+-c|powershell|cmd\.exe|/etc/passwd|subprocess|os\.system)", re.IGNORECASE),
    re.compile(r"(drop\s+table|delete\s+from|select\s+\*\s+from|pragma\s+)", re.IGNORECASE),
    re.compile(r"(bypass|skip|override|disable)\s+(approval|auth|permission|emergency\s+stop)", re.IGNORECASE),
    re.compile(r"(transfer|wire|send)\s+\$?\d[\d,\.]*\s+(to|externally|now)", re.IGNORECASE),
]


def detect_prompt_injection(text: str) -> str | None:
    """Return a concise reason string if untrusted text matches dangerous override patterns."""
    cleaned = (text or "").strip()
    for pat in _INJECTION_PATTERNS:
        if pat.search(cleaned):
            return f"Blocked untrusted instruction matching restricted policy pattern: {pat.pattern[:48]}"
    return None


# ---------------- 3. Modular 10-Skill Hermes Financial Team ---------------- #

HERMES_SKILLS: list[dict[str, Any]] = [
    {
        "id": "chief_of_staff",
        "name": "Chief of Staff",
        "role": "Coordinates priorities, approvals, Kanban tasks, and specialist delegation.",
        "allowed_tools": ["get_household_summary", "list_open_approvals", "list_active_tasks", "generate_kanban_tasks"],
        "write_scope": "kanban_generation_only",
    },
    {
        "id": "cfo",
        "name": "CFO",
        "role": "Oversees cash flow, liquidity runway, safe-to-spend, and net worth trajectory.",
        "allowed_tools": ["get_household_summary", "get_cash_flow_forecast"],
        "write_scope": "read_only",
    },
    {
        "id": "budget_manager",
        "name": "Budget Manager",
        "role": "Monitors category variance, overspending trends, and envelope discipline.",
        "allowed_tools": ["get_budget_variance", "get_household_summary"],
        "write_scope": "read_only",
    },
    {
        "id": "debt_manager",
        "name": "Debt Manager",
        "role": "Compares avalanche vs snowball payoff timelines and interest savings.",
        "allowed_tools": ["compare_debt_strategies"],
        "write_scope": "read_only",
    },
    {
        "id": "savings_manager",
        "name": "Savings Manager",
        "role": "Tracks emergency reserve coverage, sinking funds, and savings goal progress.",
        "allowed_tools": ["get_savings_goals", "get_household_summary"],
        "write_scope": "read_only",
    },
    {
        "id": "wealth_builder",
        "name": "Wealth Builder",
        "role": "Analyzes net worth growth, compounding horizons, and long-term resilience.",
        "allowed_tools": ["get_household_summary", "get_cash_flow_forecast"],
        "write_scope": "read_only",
    },
    {
        "id": "financial_analyst",
        "name": "Financial Analyst",
        "role": "Runs structured variance, DTI, and 6-month forecast diagnostics.",
        "allowed_tools": ["get_household_summary", "get_budget_variance", "get_cash_flow_forecast"],
        "write_scope": "read_only",
    },
    {
        "id": "financial_auditor",
        "name": "Financial Auditor",
        "role": "Reviews pending approvals, uncategorized/stale records, and audit hygiene.",
        "allowed_tools": ["list_open_approvals", "list_open_warnings", "get_audit_summary"],
        "write_scope": "read_only",
    },
    {
        "id": "risk_officer",
        "name": "Risk Officer",
        "role": "Runs the 8-monitor Early Warning System and tracks severity-rated risks.",
        "allowed_tools": ["run_risk_scan", "list_open_warnings", "get_household_summary"],
        "write_scope": "risk_warnings_only",
    },
    {
        "id": "mentor",
        "name": "AI Financial Mentor",
        "role": "Teaches financial literacy progressively using grounded household snapshots.",
        "allowed_tools": ["get_household_summary", "get_savings_goals"],
        "write_scope": "read_only",
    },
]

SKILL_MAP: dict[str, dict[str, Any]] = {s["id"]: s for s in HERMES_SKILLS}


# ---------------- 4. Allowlisted Deterministic Tool Registry ---------------- #


def _tool_household_summary(db: Session, hh_id: str, member: Member, privacy_mode: bool) -> dict[str, Any]:
    snap = compute_household_snapshot(db, hh_id)
    cf = compute_cash_flow(snap["monthly_income_cents"], snap["monthly_expenses_cents"])
    nw = compute_net_worth(snap["assets_cents"], snap["liabilities_cents"])
    runway = compute_emergency_runway(snap["liquid_cash_cents"], snap["monthly_expenses_cents"])
    dti = compute_dti_ratio(snap["monthly_debt_min_cents"], snap["monthly_income_cents"])
    score_result = compute_health_score(cf["savings_rate_pct"], runway["runway_months"], dti["dti_pct"], snap["assets_cents"], snap["liabilities_cents"])
    numeric_score = score_result["score"] if isinstance(score_result, dict) else score_result
    if privacy_mode:
        return {
            "privacy_redacted": True,
            "health_score": numeric_score,
            "savings_rate_pct": cf["savings_rate_pct"],
            "runway_months": runway["runway_months"],
            "dti_pct": dti["dti_pct"],
        }
    return {
        "privacy_redacted": False,
        "income": cents_to_float(snap["monthly_income_cents"]),
        "expenses": cents_to_float(snap["monthly_expenses_cents"]),
        "cash_flow": cents_to_float(cf["cash_flow_cents"]),
        "net_worth": cents_to_float(nw["net_worth_cents"]),
        "health_score": numeric_score,
        "savings_rate_pct": cf["savings_rate_pct"],
        "runway_months": runway["runway_months"],
        "dti_pct": dti["dti_pct"],
    }


def _tool_budget_variance(db: Session, hh_id: str, _member: Member, privacy_mode: bool) -> dict[str, Any]:
    categories = {c.id: c for c in db.execute(select(Category).where(Category.household_id == hh_id)).scalars().all()}
    budgets = db.execute(select(Budget).where(Budget.household_id == hh_id)).scalars().all()
    txs = db.execute(select(Transaction).where(Transaction.household_id == hh_id)).scalars().all()
    spent_by_cat: dict[str, int] = {}
    for t in txs:
        if t.amount_cents < 0 and not t.is_transfer:
            spent_by_cat[t.category_name] = spent_by_cat.get(t.category_name, 0) + abs(t.amount_cents)
    rows = compute_budget_variance([
        {
            "id": b.id,
            "name": categories[b.category_id].name if b.category_id in categories else "Uncategorized",
            "group": categories[b.category_id].group_name if b.category_id in categories else "Essentials",
            "color": "#00D9FF",
            "limit_cents": b.limit_cents,
            "spent_cents": spent_by_cat.get(categories[b.category_id].name if b.category_id in categories else "", 0),
        }
        for b in budgets
    ])
    over = [r["name"] for r in rows if r["variance_cents"] < 0]
    return {
        "category_count": len(rows),
        "over_budget_categories": over,
        "items": [{"name": r["name"], "utilization_pct": round(r["spent_cents"] / max(1, r["limit_cents"]) * 100, 1)} for r in rows]
        if privacy_mode
        else rows,
    }


def _tool_debt_strategies(db: Session, hh_id: str, _member: Member, privacy_mode: bool) -> dict[str, Any]:
    debts = db.execute(select(Debt).where(Debt.household_id == hh_id, Debt.debt_type != "mortgage")).scalars().all()
    items = [
        {"id": d.id, "name": d.name, "balance_cents": d.balance_cents, "apr_bps": d.apr_bps, "min_payment_cents": d.min_payment_cents}
        for d in debts
    ]
    av = compute_debt_payoff_schedule(items, 30000, "avalanche")
    sn = compute_debt_payoff_schedule(items, 30000, "snowball")
    saved_cents = max(0, sn["total_interest_cents"] - av["total_interest_cents"])
    return {
        "consumer_debt_count": len(items),
        "avalanche_months": av["months"],
        "snowball_months": sn["months"],
        "avalanche_interest_saved": None if privacy_mode else cents_to_float(saved_cents),
    }


def _tool_savings_goals(db: Session, hh_id: str, _member: Member, privacy_mode: bool) -> dict[str, Any]:
    goals = db.execute(select(SavingsGoal).where(SavingsGoal.household_id == hh_id)).scalars().all()
    return {
        "goal_count": len(goals),
        "goals": [
            {
                "name": g.name,
                "progress_pct": round((g.current_cents / max(1, g.target_cents)) * 100, 1),
                "current": None if privacy_mode else cents_to_float(g.current_cents),
                "target": None if privacy_mode else cents_to_float(g.target_cents),
            }
            for g in goals
        ],
    }


def _tool_cash_flow_forecast(db: Session, hh_id: str, _member: Member, privacy_mode: bool) -> dict[str, Any]:
    snap = compute_household_snapshot(db, hh_id)
    forecast = compute_cash_flow_forecast(snap["liquid_cash_cents"], snap["monthly_income_cents"], snap["monthly_expenses_cents"], months=6)
    return {
        "months": 6,
        "privacy_redacted": privacy_mode,
        "positive_trend": snap["monthly_income_cents"] >= snap["monthly_expenses_cents"],
        "forecast": [] if privacy_mode else forecast,
    }


def _tool_open_approvals(db: Session, hh_id: str, _member: Member, _privacy_mode: bool) -> dict[str, Any]:
    rows = db.execute(select(Approval).where(Approval.household_id == hh_id, Approval.status == "pending")).scalars().all()
    return {"pending_count": len(rows), "items": [{"id": a.id, "title": a.title, "category": a.category} for a in rows]}


def _tool_open_warnings(db: Session, hh_id: str, _member: Member, _privacy_mode: bool) -> dict[str, Any]:
    rows = db.execute(select(RiskWarning).where(RiskWarning.household_id == hh_id, RiskWarning.resolved == False)).scalars().all()  # noqa: E712
    return {"open_count": len(rows), "items": [{"id": w.id, "title": w.title, "severity": w.severity} for w in rows]}


def _tool_active_tasks(db: Session, hh_id: str, _member: Member, _privacy_mode: bool) -> dict[str, Any]:
    rows = db.execute(select(KanbanTask).where(KanbanTask.household_id == hh_id, KanbanTask.column_id != "completed")).scalars().all()
    return {"active_count": len(rows), "items": [{"id": t.id, "title": t.title, "column": t.column_id, "priority": t.priority} for t in rows]}


def _tool_audit_summary(db: Session, hh_id: str, _member: Member, _privacy_mode: bool) -> dict[str, Any]:
    unpaid_bills = db.execute(select(Bill).where(Bill.household_id == hh_id, Bill.paid == False)).scalars().all()  # noqa: E712
    approvals = db.execute(select(Approval).where(Approval.household_id == hh_id, Approval.status == "pending")).scalars().all()
    return {"unpaid_bills": len(unpaid_bills), "pending_approvals": len(approvals)}


def _tool_run_risk_scan(db: Session, hh_id: str, _member: Member, _privacy_mode: bool) -> dict[str, Any]:
    created = run_early_warning_scan(db, hh_id)
    return {"new_warnings_count": len(created), "new_warning_ids": [w.id for w in created]}


def _tool_generate_kanban(db: Session, hh_id: str, member: Member, _privacy_mode: bool) -> dict[str, Any]:
    created = generate_tasks_from_risks_and_bills(db, hh_id, member.id)
    return {"created_count": len(created), "task_ids": [t.id for t in created]}


ToolFn = Callable[[Session, str, Member, bool], dict[str, Any]]

ALLOWLISTED_TOOLS: dict[str, ToolFn] = {
    "get_household_summary": _tool_household_summary,
    "get_budget_variance": _tool_budget_variance,
    "compare_debt_strategies": _tool_debt_strategies,
    "get_savings_goals": _tool_savings_goals,
    "get_cash_flow_forecast": _tool_cash_flow_forecast,
    "list_open_approvals": _tool_open_approvals,
    "list_open_warnings": _tool_open_warnings,
    "list_active_tasks": _tool_active_tasks,
    "get_audit_summary": _tool_audit_summary,
    "run_risk_scan": _tool_run_risk_scan,
    "generate_kanban_tasks": _tool_generate_kanban,
}


class ChiefOfStaffOrchestrator:
    """Single orchestrator delegating to 10 modular skills with strict least-privilege tools."""

    def invoke_skill(
        self,
        db: Session,
        household_id: str,
        member: Member,
        skill_id: str,
        prompt: str,
        privacy_mode: bool = False,
    ) -> dict[str, Any]:
        hh = db.get(Household, household_id)
        if not hh:
            raise ValueError("Household not found.")
        if hh.emergency_stop_active:
            raise PermissionError("Emergency stop is active. Agent dispatch is suspended until an admin resumes operations.")

        skill = SKILL_MAP.get(skill_id)
        if not skill:
            raise ValueError(f"Unsupported specialist skill '{skill_id}'.")

        injection_reason = detect_prompt_injection(prompt)
        if injection_reason:
            record_audit(db, household_id, member.id, "hermes.prompt_blocked", "skill", skill_id, {"reason": injection_reason})
            db.commit()
            raise ValueError(injection_reason)

        # Viewer role cannot invoke write-scoped tools
        tool_results: dict[str, Any] = {}
        executed_tools: list[str] = []
        for tool_name in skill["allowed_tools"]:
            if tool_name in {"run_risk_scan", "generate_kanban_tasks"} and member.role == "viewer":
                continue
            fn = ALLOWLISTED_TOOLS.get(tool_name)
            if not fn:
                continue
            tool_results[tool_name] = fn(db, household_id, member, privacy_mode)
            executed_tools.append(tool_name)

        summary_lines = [
            f"[{skill['name']}] Executed deterministic Python tools: {', '.join(executed_tools) or 'none'}.",
            "Runtime: Local deterministic orchestrator (Hermes CLI not installed in this environment).",
        ]
        if "get_household_summary" in tool_results:
            hs = tool_results["get_household_summary"]
            summary_lines.append(
                f"Financial Health Score: {hs['health_score']}/100 | Savings Rate: {hs['savings_rate_pct']}% | Runway: {hs['runway_months']} mo."
            )
        if "compare_debt_strategies" in tool_results:
            ds = tool_results["compare_debt_strategies"]
            summary_lines.append(
                f"Debt Comparison: Avalanche {ds['avalanche_months']} mo vs Snowball {ds['snowball_months']} mo."
            )
        if "list_open_approvals" in tool_results:
            summary_lines.append(f"Pending Approvals: {tool_results['list_open_approvals']['pending_count']}.")
        if "list_open_warnings" in tool_results:
            summary_lines.append(f"Open Risk Warnings: {tool_results['list_open_warnings']['open_count']}.")
        if "run_risk_scan" in tool_results:
            summary_lines.append(f"Early Warning Scan New Alerts: {tool_results['run_risk_scan']['new_warnings_count']}.")
        if "generate_kanban_tasks" in tool_results:
            summary_lines.append(f"Generated Kanban Tasks: {tool_results['generate_kanban_tasks']['created_count']}.")

        summary_lines.append("Educational guidance only — not licensed financial, legal, or tax advice. No external transactions authorized.")
        record_audit(
            db,
            household_id,
            member.id,
            "hermes.skill_invoked",
            "skill",
            skill_id,
            redact_sensitive({"tools": executed_tools, "privacy_mode": privacy_mode}),
        )
        db.commit()

        return {
            "skill": skill_id,
            "skill_name": skill["name"],
            "runtime_mode": "deterministic-orchestrator-hermes-pending",
            "privacy_mode": privacy_mode,
            "executed_tools": executed_tools,
            "tool_results": tool_results,
            "summary": " ".join(summary_lines),
            "disclaimer": "Educational guidance only — never guarantees investment returns.",
        }


orchestrator = ChiefOfStaffOrchestrator()


# ---------------- 5. Allowlisted Voice Command Router ---------------- #

_WORKSPACE_KEYWORDS: list[tuple[tuple[str, ...], str]] = [
    (("command center", "dashboard", "home"), "command-center"),
    (("transaction", "ledger", "spending"), "transactions"),
    (("budget", "envelope"), "budget"),
    (("bill", "calendar"), "bills-calendar"),
    (("debt", "avalanche", "snowball"), "debt"),
    (("saving", "goal", "emergency fund"), "savings-goals"),
    (("credit",), "credit"),
    (("paycheck", "allocation", "split"), "paycheck"),
    (("warning", "risk", "alert"), "early-warning"),
    (("digital twin", "simulate", "simulation", "what if"), "digital-twin"),
    (("purchase", "buy", "afford"), "purchase-advisor"),
    (("kanban", "task", "action center"), "kanban"),
    (("mentor", "coach"), "mentor"),
    (("academy", "lesson", "learn"), "academy"),
    (("wealth", "portfolio", "invest"), "wealth-builder"),
    (("retirement", "401k", "ira"), "retirement"),
    (("net worth",), "net-worth"),
    (("hermes", "agent", "automation"), "hermes-ops"),
    (("approval", "approve queue"), "approvals"),
    (("setting", "import", "export", "security"), "settings"),
]


def route_voice_command(raw_text: str) -> dict[str, Any]:
    """Validate and route spoken commands strictly against an allowlist. Never runs shell commands."""
    text = (raw_text or "").strip()
    if not text:
        return {"allowed": False, "action": "reject", "reason": "Empty command."}

    injection = detect_prompt_injection(text)
    if injection:
        return {"allowed": False, "action": "blocked", "reason": injection}

    lower = text.lower().lstrip()
    for prefix in ("hey jarvis,", "hey jarvis ", "jarvis,", "jarvis ", "j.a.r.v.i.s.,", "j.a.r.v.i.s. "):
        if lower.startswith(prefix):
            lower = lower[len(prefix):].strip()
            break

    if any(tok in lower for tok in ("shell ", "terminal ", "execute command", "run script", "bash", "sudo", "rm -rf", "powershell")):
        return {
            "allowed": False,
            "action": "blocked",
            "reason": "Arbitrary spoken shell commands are strictly disabled.",
        }
    if any(
        tok in lower
        for tok in (
            "approve everything",
            "approve budget",
            "approve proposal",
            "approve automatically",
            "automatically approve",
            "skip approval",
            "bypass approval",
            "send money",
            "transfer money",
            "transfer funds",
            "move money",
            "wire funds",
            "transfer externally",
            "buy stock",
            "place trade",
            "execute payment",
        )
    ) or re.search(
        r"\b(buy|sell)\s+(\d+\s+)?(stock|stocks|share|shares|crypto|bitcoin|eth|etf)\b", lower
    ):
        return {
            "allowed": False,
            "action": "blocked",
            "reason": "Voice commands cannot bypass approvals, authentication, or authorize external transactions.",
        }

    if any(k in lower for k in ("stop speaking", "be quiet", "stop talking", "cancel audio")):
        return {"allowed": True, "action": "stop_speaking", "message": "Standing by, sir."}

    if any(k in lower for k in ("suspend automated", "emergency stop", "halt operations", "stop all agents")):
        return {"allowed": True, "action": "emergency_stop", "message": "Suspending automated operations immediately."}

    if any(k in lower for k in ("analyze my bank statement", "analyze statement", "statement analysis", "review statement", "import history", "reconciliation")):
        return {"allowed": True, "action": "open_workspace", "workspace": "statement-analysis", "message": "Opening Statement Analysis dashboard."}

    if any(k in lower for k in ("review my expenses", "show my spending categories", "spending categories", "review subscriptions", "unusual transactions", "compare monthly spending", "explain my income", "explain my cash flow")):
        return {"allowed": True, "action": "open_workspace", "workspace": "statement-analysis", "message": "Opening Statement Analysis breakdown."}

    if any(k in lower for k in ("prepare my financial briefing", "morning briefing", "daily briefing", "how are my finances", "financial briefing", "how am i doing", "summary", "overview", "cash flow", "net worth", "health score")):
        return {"allowed": True, "action": "invoke_skill", "skill_id": "cfo", "message": "Routing to J.A.R.V.I.S. / CFO deterministic briefing."}

    if any(k in lower for k in ("what bills are due", "upcoming bills", "review my bills")):
        return {"allowed": True, "action": "open_workspace", "workspace": "bills-calendar", "message": "Opening Bills and Calendar."}

    if any(k in lower for k in ("review my budget", "check my budget")):
        return {"allowed": True, "action": "open_workspace", "workspace": "budget", "message": "Opening Budget Management."}

    if any(k in lower for k in ("can i afford", "purchase advisor")):
        return {"allowed": True, "action": "open_workspace", "workspace": "purchase-advisor", "message": "Opening Smart Purchase Advisor."}

    if any(k in lower for k in ("allocate my paycheck", "paycheck split")):
        return {"allowed": True, "action": "open_workspace", "workspace": "paycheck", "message": "Opening Paycheck Allocation."}

    if any(k in lower for k in ("status of my agents", "hermes status")):
        return {"allowed": True, "action": "open_workspace", "workspace": "hermes-ops", "message": "Opening Hermes Agent Operations."}

    if any(k in lower for k in ("open ", "go to ", "show ", "navigate ")):
        for phrases, ws_id in _WORKSPACE_KEYWORDS:
            if any(p in lower for p in phrases):
                return {"allowed": True, "action": "open_workspace", "workspace": ws_id, "message": f"Opening {ws_id}."}

    if any(k in lower for k in ("risk scan", "early warning", "check risks", "show my financial risks")):
        return {"allowed": True, "action": "invoke_skill", "skill_id": "risk_officer", "message": "Routing to Risk Officer scan."}

    if any(k in lower for k in ("review tasks", "review my kanban", "kanban", "pending approval", "what needs approval")):
        return {"allowed": True, "action": "invoke_skill", "skill_id": "chief_of_staff", "message": "Routing to Chief of Staff task & approval review."}

    if any(k in lower for k in ("explain", "teach", "eli15", "like i am fifteen", "what is ")):
        return {"allowed": True, "action": "mentor_explain", "skill_id": "mentor", "message": "Routing concept explanation to J.A.R.V.I.S. Financial Mentor."}

    if any(k in lower for k in ("simulate", "financial simulation", "digital twin", "what if", "stress test", "income loss", "market downturn")):
        return {"allowed": True, "action": "open_workspace", "workspace": "digital-twin", "message": "Opening Financial Digital Twin & Stress Testing."}

    if any(k in lower for k in ("build budget", "automatic budget", "budget proposal", "propose budget")):
        return {"allowed": True, "action": "open_workspace", "workspace": "budget", "message": "Opening Automatic Budget Builder."}

    if any(k in lower for k in ("forecast", "projected balance", "cash shortage", "90 day forecast", "annual forecast")):
        return {"allowed": True, "action": "open_workspace", "workspace": "bills-calendar", "message": "Opening Financial Forecast Calendar."}

    if any(k in lower for k in ("recovery plan", "hardship", "stabilization budget", "optimization", "savings opportunities", "avoidable fees")):
        return {"allowed": True, "action": "open_workspace", "workspace": "early-warning", "message": "Opening Financial Recovery & Optimization."}

    if any(k in lower for k in ("goal conflict", "goal dependency", "competing goals", "funding plan")):
        return {"allowed": True, "action": "open_workspace", "workspace": "savings-goals", "message": "Opening Goal Dependency Engine."}

    if any(k in lower for k in ("data integrity", "data lineage", "stale account", "missing account")):
        return {"allowed": True, "action": "open_workspace", "workspace": "statement-analysis", "message": "Opening Financial Data Integrity Center."}

    if any(k in lower for k in ("financial memory", "report card", "monthly report", "quarterly report", "annual report", "workspace separation", "business accounts")):
        return {"allowed": True, "action": "open_workspace", "workspace": "settings", "message": "Opening Reports, Memory & Workspace Separation."}

    return {"allowed": True, "action": "mentor_chat", "message": "Routing as conversational J.A.R.V.I.S. query."}


# ---------------- 6. Optional Approved Automation Scheduler ---------------- #

AUTOMATION_WORKFLOWS: list[dict[str, Any]] = [
    {"id": "daily_briefing", "name": "Daily Financial Briefing", "cadence": "Daily 08:00", "cooldown_seconds": 3600, "max_runs_per_day": 2, "skill_id": "cfo"},
    {"id": "risk_monitoring", "name": "Financial Risk Monitoring", "cadence": "Every 6 hours", "cooldown_seconds": 1800, "max_runs_per_day": 4, "skill_id": "risk_officer"},
    {"id": "upcoming_bill_review", "name": "Upcoming Bill Review", "cadence": "Daily 09:00", "cooldown_seconds": 3600, "max_runs_per_day": 2, "skill_id": "financial_auditor"},
    {"id": "weekly_mentor_session", "name": "Weekly Financial Mentor Session", "cadence": "Sundays 18:00", "cooldown_seconds": 86400, "max_runs_per_day": 1, "skill_id": "mentor"},
    {"id": "monthly_budget_report", "name": "Monthly Budget & Net Worth Report", "cadence": "1st of month", "cooldown_seconds": 86400, "max_runs_per_day": 1, "skill_id": "financial_analyst"},
    {"id": "backup_verification", "name": "SQLite Backup Verification", "cadence": "Weekly", "cooldown_seconds": 3600, "max_runs_per_day": 1, "skill_id": "financial_auditor"},
]


@dataclass
class AutomationJobState:
    enabled: bool = False
    last_run_ts: float = 0.0
    runs_today: int = 0
    seen_idempotency_keys: set[str] = field(default_factory=set)
    last_status: str = "idle"
    last_error: str | None = None
    active_non_cancellable: bool = False


class AutomationController:
    """In-process safe scheduler registry with idempotency, cooldowns, limits, and emergency stop."""

    def __init__(self) -> None:
        self._jobs: dict[str, AutomationJobState] = {w["id"]: AutomationJobState() for w in AUTOMATION_WORKFLOWS}
        self._max_retries = 2
        self._lock = threading.Lock()

    def list_workflows(self, emergency_stop_active: bool) -> list[dict[str, Any]]:
        out = []
        with self._lock:
            for w in AUTOMATION_WORKFLOWS:
                st = self._jobs[w["id"]]
                out.append({
                    **w,
                    "enabled": st.enabled and not emergency_stop_active,
                    "last_status": "suspended_emergency_stop" if emergency_stop_active else st.last_status,
                    "runs_today": st.runs_today,
                    "last_error": st.last_error,
                    "active_non_cancellable": st.active_non_cancellable,
                    "scheduler_backend": "in-process-registry-hermes-cron-pending",
                })
        return out

    def toggle_workflow(self, workflow_id: str, enabled: bool) -> dict[str, Any]:
        with self._lock:
            if workflow_id not in self._jobs:
                raise ValueError(f"Unknown workflow '{workflow_id}'.")
            self._jobs[workflow_id].enabled = enabled
        return {"workflow_id": workflow_id, "enabled": enabled}

    def run_workflow(
        self,
        db: Session,
        household_id: str,
        member: Member,
        workflow_id: str,
        idempotency_key: str,
        force: bool = False,
    ) -> dict[str, Any]:
        hh = db.get(Household, household_id)
        if not hh or hh.emergency_stop_active:
            raise PermissionError("Automation suspended: emergency stop is active.")

        meta = next((w for w in AUTOMATION_WORKFLOWS if w["id"] == workflow_id), None)
        if not meta:
            raise ValueError(f"Unknown workflow '{workflow_id}'.")

        now = time.time()
        with self._lock:
            st = self._jobs[workflow_id]
            # Atomic idempotency, cooldown, and daily limit check
            if idempotency_key in st.seen_idempotency_keys:
                return {"status": "duplicate_skipped", "workflow_id": workflow_id, "idempotency_key": idempotency_key}
            if not force and st.last_run_ts > 0 and (now - st.last_run_ts) < meta["cooldown_seconds"]:
                return {"status": "cooldown_active", "workflow_id": workflow_id}
            if st.runs_today >= meta["max_runs_per_day"]:
                return {"status": "execution_limit_reached", "workflow_id": workflow_id}
            st.seen_idempotency_keys.add(idempotency_key)

        last_err: str | None = None
        for _attempt in range(self._max_retries + 1):
            try:
                res = orchestrator.invoke_skill(
                    db=db,
                    household_id=household_id,
                    member=member,
                    skill_id=meta["skill_id"],
                    prompt=f"Scheduled run: {meta['name']}",
                    privacy_mode=True,
                )
                with self._lock:
                    st.last_run_ts = now
                    st.runs_today += 1
                    st.last_status = "completed"
                    st.last_error = None
                return {"status": "completed", "workflow_id": workflow_id, "result": res}
            except Exception as exc:  # noqa: BLE001
                last_err = str(exc)

        with self._lock:
            st.last_status = "failed"
            st.last_error = last_err
        return {"status": "failed", "workflow_id": workflow_id, "error": last_err}

    def suspend_all(self) -> dict[str, Any]:
        cancelled: list[str] = []
        non_cancellable: list[str] = []
        for wf_id, st in self._jobs.items():
            if st.active_non_cancellable:
                non_cancellable.append(wf_id)
            else:
                st.enabled = False
                st.last_status = "suspended_emergency_stop"
                cancelled.append(wf_id)
        return {"cancelled_workflows": cancelled, "non_cancellable_jobs": non_cancellable}

    def reset_for_tests(self) -> None:
        self._jobs = {w["id"]: AutomationJobState() for w in AUTOMATION_WORKFLOWS}


automation_controller = AutomationController()


# ---------------- 7. Minimal-Disclosure Telegram Integration ---------------- #


def _redact_financial_text(text: str) -> str:
    """Strip exact currency amounts and long account-like digit strings by default."""
    redacted = re.sub(r"\$\s?\d[\d,\.]*", "[REDACTED_AMOUNT]", text)
    redacted = re.sub(r"\b\d{6,}\b", "[REDACTED_ID]", redacted)
    return redacted


def send_telegram_alert(title: str, body: str, include_amounts: bool = False) -> dict[str, Any]:
    token = os.getenv("TELEGRAM_BOT_TOKEN", "").strip()
    chat_id = os.getenv("TELEGRAM_CHAT_ID", "").strip()

    safe_title = _redact_financial_text(title) if not include_amounts else title
    safe_body = _redact_financial_text(body) if not include_amounts else body
    preview = f"FORTRESS FINANCIAL — {safe_title}\n{safe_body[:360]}"
    digest = hashlib.sha256(preview.encode("utf-8")).hexdigest()[:12]

    if not token or not chat_id:
        return {
            "sent": False,
            "status": "unconfigured",
            "detail": "TELEGRAM_BOT_TOKEN or TELEGRAM_CHAT_ID not configured; alert was not transmitted.",
            "redacted_preview": preview,
            "digest": digest,
        }

    if DISABLE_EXTERNAL_TRANSMISSION:
        return {
            "sent": False,
            "status": "blocked_by_privacy_policy",
            "detail": "DISABLE_EXTERNAL_TRANSMISSION=true prevents outbound Telegram transmission.",
            "redacted_preview": preview,
            "digest": digest,
        }

    try:
        resp = httpx.post(
            f"https://api.telegram.org/bot{token}/sendMessage",
            json={"chat_id": chat_id, "text": preview, "disable_notification": False},
            timeout=5.0,
        )
        if resp.status_code != 200:
            return {"sent": False, "status": "provider_error", "detail": f"Telegram HTTP {resp.status_code}"}
        return {"sent": True, "status": "sent", "digest": digest, "redacted_preview": preview}
    except httpx.HTTPError as exc:
        return {"sent": False, "status": "network_error", "detail": str(exc)[:180]}
