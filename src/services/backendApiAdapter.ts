import type {
  ApprovalItem,
  BillCalendarEvent,
  FinancialState,
  KanbanColumnId,
  KanbanTask,
  MerchantRuleItem,
  SavingsGoal,
  ServerStatus,
  StatementBatchDetail,
  Transaction,
} from "../types/finance";
import { API_BASE_URL, IS_VERCEL_DEMO_MODE } from "../config/appMode";
import { INITIAL_FINANCIAL_STATE } from "./mockData";

function normalizeStatementDetail(raw: Record<string, unknown>): StatementBatchDetail {
  const rec = (raw.reconciliation as Record<string, unknown>) || {};
  const ana = (raw.analysis as Record<string, unknown>) || {};
  const rawRows = (raw.preview_rows as Array<Record<string, unknown>>) || [];
  const rawStatus = String(raw.status || "preview");
  const normalizedStatus = rawStatus === "rejected" ? "cancelled" : rawStatus;

  const preview_rows = rawRows.map((r) => {
    const amtCents = Number(r.amount_cents ?? 0);
    return {
      row_number: Number(r.row_number ?? 0),
      tx_date: String(r.tx_date || ""),
      posting_date: (r.posting_date as string | null) ?? null,
      merchant: String(r.merchant || "Unknown"),
      raw_description: String(r.raw_description || r.description || r.merchant || ""),
      tx_reference: (r.tx_reference as string | null) ?? null,
      amount_cents: amtCents,
      amount: amtCents / 100,
      direction: (amtCents >= 0 ? "credit" : "debit") as "credit" | "debit",
      status: String(r.status || "cleared"),
      category: String(r.category_name || r.category || "Uncategorized"),
      confidence_bps: Number(r.confidence_bps ?? 5000),
      needs_review: Boolean(r.needs_review),
      classification_source: String(r.classification_source || "rule"),
      is_duplicate: Boolean(r.is_duplicate),
      is_possible_duplicate: Boolean(r.is_possible_duplicate),
      duplicate_kind: (r.duplicate_kind as string | null) ?? null,
      duplicate_reason: (r.duplicate_reason as string | null) ?? null,
      duplicate_resolution: String(r.duplicate_resolution || (r.is_duplicate ? "skip" : "pending")),
      is_transfer: Boolean(r.is_transfer),
      is_card_payment: Boolean(r.is_card_payment),
      is_refund: Boolean(r.is_refund),
      is_subscription: Boolean(r.is_subscription),
      is_cash_withdrawal: Boolean(r.is_cash_withdrawal),
      skip_commit: Boolean(r.skip_commit),
      notes: r.notes ? String(r.notes) : undefined,
      data_status: (r.data_status as StatementBatchDetail["data_status"]) || "provisional",
    };
  });

  const verifiedIncome = Number(ana.verified_income_cents ?? 0);
  const actualExpenses = Number(ana.actual_expenses_cents ?? 0);
  const netOperating = Number(ana.net_operating_cash_flow_cents ?? verifiedIncome - actualExpenses);
  const rawCats = (ana.spending_by_category as Array<Record<string, unknown>>) || [];
  const rawSubs = (ana.subscriptions as Array<Record<string, unknown>>) || [];
  const rawAnoms = (ana.anomalies as Array<Record<string, unknown>>) || [];
  const rawRoles = (ana.hermes_roles as Array<Record<string, unknown>>) || [];
  const rawBudgetVar = (ana.budget_variance as Array<Record<string, unknown>>) || [];
  const rawNotes = (rec.notes as string[]) || [];
  const reconStatus = String(rec.status || raw.reconciliation_status || "unverified");
  const transferExcluded = preview_rows
    .filter((r) => !r.skip_commit && r.is_transfer)
    .reduce((s, r) => s + Math.abs(r.amount_cents), 0);
  const cardPaymentExcluded = preview_rows
    .filter((r) => !r.skip_commit && r.is_card_payment)
    .reduce((s, r) => s + Math.abs(r.amount_cents), 0);

  return {
    batch_id: String(raw.batch_id || raw.id || ""),
    id: String(raw.id || raw.batch_id || ""),
    filename: String(raw.filename || "statement"),
    format: String(raw.format || "csv"),
    account_id: String(raw.account_id || ""),
    account_name: String(raw.account_name || raw.account_id || ""),
    account_type: String(raw.account_type || rec.account_type || "checking"),
    institution: String(raw.institution || "Unknown Institution"),
    account_alias_masked: String(raw.account_alias_masked || "Account"),
    currency: String(raw.currency || "USD"),
    statement_start_date: (raw.statement_start_date as string | null) ?? null,
    statement_end_date: (raw.statement_end_date as string | null) ?? null,
    status: normalizedStatus,
    data_status: (raw.data_status as StatementBatchDetail["data_status"]) || "provisional",
    reconciliation_status: reconStatus as StatementBatchDetail["reconciliation_status"],
    row_count: Number(raw.row_count ?? preview_rows.length),
    duplicate_count: Number(raw.duplicate_count ?? 0),
    committed_count: Number(raw.committed_count ?? 0),
    file_sha256: String(raw.file_sha256 || ""),
    uploaded_by: String(raw.uploaded_by || "Household Member"),
    approved_by: (raw.approved_by as string | null) ?? null,
    created_at: String(raw.created_at || new Date().toISOString()),
    committed_at: (raw.committed_at as string | null) ?? null,
    rollback_reason: (raw.rollback_reason as string | null) ?? null,
    rolled_back_at: (raw.rolled_back_at as string | null) ?? null,
    reconciliation: {
      row_count: Number(rec.row_count ?? preview_rows.length),
      valid_count: Number(rec.valid_count ?? preview_rows.filter((r) => !r.skip_commit).length),
      duplicate_count: Number(rec.duplicate_count ?? raw.duplicate_count ?? 0),
      transfer_count: Number(rec.transfer_count ?? preview_rows.filter((r) => r.is_transfer).length),
      refund_count: Number(rec.refund_count ?? preview_rows.filter((r) => r.is_refund).length),
      credits_cents: Number(rec.total_credits_cents ?? ana.total_deposits_cents ?? 0),
      debits_cents: Number(rec.total_debits_cents ?? ana.total_withdrawals_cents ?? 0),
      opening_balance_cents: rec.opening_balance_cents != null ? Number(rec.opening_balance_cents) : null,
      reported_closing_balance_cents: rec.reported_closing_cents != null ? Number(rec.reported_closing_cents) : null,
      calculated_closing_balance_cents: rec.calculated_closing_cents != null ? Number(rec.calculated_closing_cents) : null,
      difference_cents: rec.difference_cents != null ? Number(rec.difference_cents) : null,
      reconciliation_status: reconStatus,
      explanation: rawNotes.join(" ") || "Reconciliation status calculated from available statement balances.",
      currency: String(raw.currency || "USD"),
      account_type: String(rec.account_type || raw.account_type || "checking"),
      balance_convention:
        raw.account_type === "credit" || raw.account_type === "loan"
          ? "credit/liability convention"
          : "deposit convention",
      warnings: (rec.warnings as string[]) || [],
      errors: (rec.errors as string[]) || [],
      skipped_rows: (rec.skipped_rows as Array<{ row_number: number; reason: string }>) || [],
    },
    analysis: {
      data_status: (ana.data_status as StatementBatchDetail["data_status"]) || "provisional",
      metrics: {
        total_deposits_cents: Number(ana.total_deposits_cents ?? 0),
        total_withdrawals_cents: Number(ana.total_withdrawals_cents ?? 0),
        verified_income_cents: verifiedIncome,
        actual_expenses_cents: actualExpenses,
        net_operating_cash_flow_cents: netOperating,
        savings_rate_pct:
          verifiedIncome > 0 ? Math.round(((verifiedIncome - actualExpenses) / verifiedIncome) * 1000) / 10 : null,
        fixed_expenses_cents: Number(ana.fixed_expenses_cents ?? 0),
        variable_expenses_cents: Number(ana.variable_expenses_cents ?? 0),
        essential_expenses_cents: Number(ana.essential_spending_cents ?? 0),
        discretionary_expenses_cents: Number(ana.discretionary_spending_cents ?? 0),
        recurring_monthly_total_cents: Number(ana.recurring_subscriptions_cents ?? 0),
        debt_payments_cents: Number(ana.debt_payments_cents ?? 0),
        refund_credits_cents: Number(ana.refunds_total_cents ?? 0),
        transfer_excluded_cents: transferExcluded,
        card_payment_excluded_cents: cardPaymentExcluded,
        pending_count: preview_rows.filter((r) => r.status === "pending").length,
        needs_review_count: Number(ana.needs_review_count ?? 0),
      },
      categories: rawCats.map((c) => {
        const amt = Number(c.amount_cents ?? 0);
        return {
          category: String(c.category || "Uncategorized"),
          amount_cents: amt,
          count: 1,
          share_pct: actualExpenses > 0 ? Math.round((amt / actualExpenses) * 1000) / 10 : 0,
        };
      }),
      subscriptions: rawSubs.map((s) => ({
        merchant: String(s.merchant || "Subscription"),
        category: "Subscriptions",
        amount_cents: Number(s.amount_cents ?? 0),
        tx_date: String(s.date || ""),
      })),
      anomalies: rawAnoms.map((a) => ({
        severity: String(a.severity || "info"),
        title: String(a.title || "Anomaly"),
        detail: String(a.detail || ""),
        amount_cents: a.amount_cents != null ? Number(a.amount_cents) : undefined,
      })),
      budget_variance: rawBudgetVar.map((b) => ({
        category: String(b.name || ""),
        budgeted_cents: Number(b.limit_cents ?? 0),
        actual_cents: Number(b.statement_spent_cents ?? 0),
        variance_cents: Number(b.variance_cents ?? 0),
        over_budget: b.status === "over",
      })),
      missing_information: (ana.missing_information as string[]) || [],
      hermes_role_notes: rawRoles.map((rn, idx) => ({
        role: String(rn.role || "Agent"),
        skill_id: String(rn.skill_id || `role_${idx}`),
        summary: String(rn.note || rn.summary || ""),
      })),
      kanban_proposals: [
        ...(reconStatus === "discrepancy"
          ? [
              {
                title: `Verify statement balance discrepancy (${String(raw.filename || "statement")})`,
                severity: "critical",
                assignee: "Financial Auditor",
                reason: rawNotes.join(" ") || "Reconciliation difference detected.",
              },
            ]
          : []),
        ...(Number(ana.needs_review_count ?? 0) > 0
          ? [
              {
                title: `Review ${Number(ana.needs_review_count)} flagged statement row(s)`,
                severity: "medium",
                assignee: "Budget Manager",
                reason: "Uncertain merchants flagged in Statement Analysis review queue.",
              },
            ]
          : []),
      ],
    },
    preview_rows,
    duplicate_candidates: (raw.duplicate_candidates as StatementBatchDetail["duplicate_candidates"]) || [],
    transfer_matches: (raw.transfer_matches as StatementBatchDetail["transfer_matches"]) || [],
    is_local_demo: false,
  };
}

/**
 * Typed HTTP error preserving FastAPI status codes and detail messages.
 */
export class BackendApiError extends Error {
  status: number;
  detail: string;

  constructor(status: number, detail: string) {
    super(detail);
    this.name = "BackendApiError";
    this.status = status;
    this.detail = detail;
  }
}

export interface AuthMember {
  id: string;
  email: string;
  display_name: string;
  role: "owner" | "admin" | "member" | "viewer" | string;
  household_id?: string;
}

export interface BackendHealth {
  status: string;
  service: string;
  environment: string;
  external_transmission_disabled: boolean;
  numeric_mode: string;
}

export interface ImportBatchSummary {
  id: string;
  filename: string;
  format: string;
  account_id?: string;
  account_name?: string;
  statement_start_date?: string | null;
  statement_end_date?: string | null;
  status: string;
  data_status?: string;
  reconciliation_status?: string;
  row_count: number;
  duplicate_count: number;
  committed_count: number;
  uploaded_by?: string;
  approved_by?: string | null;
  rollback_reason?: string | null;
  sha256: string;
  created_at: string;
}

export interface ImportPreviewResult {
  batch_id: string;
  status: string;
  file_sha256: string;
  reconciliation: {
    row_count?: number;
    valid_count?: number;
    duplicate_count?: number;
    transfer_count?: number;
    refund_count?: number;
    net_amount_cents?: number;
    net_amount?: number;
    currency?: string;
    date_format?: string;
    warnings?: string[];
  };
  preview_rows: Array<Record<string, unknown>>;
}

export interface AuditLogEntry {
  id: string;
  action: string;
  entity_type: string;
  entity_id: string;
  details: Record<string, unknown>;
  created_at: string;
}

interface BackendDashboardResponse {
  household: {
    id: string;
    name: string;
    is_demo: boolean;
    emergency_stop_active: boolean;
    manual_control_active: boolean;
  };
  metrics: {
    cash_flow: { income_cents: number; expenses_cents: number };
  };
  accounts: Array<{
    id: string;
    name: string;
    institution: string;
    type: FinancialState["accounts"][number]["type"];
    balance: number;
    apr?: number | null;
    creditLimit?: number | null;
    status?: string;
  }>;
  transactions: Array<{
    id: string;
    date: string;
    merchant: string;
    category: string;
    accountId: string;
    amount: number;
    status: Transaction["status"];
    notes?: string;
  }>;
  budgets: Array<{
    id: string;
    name: string;
    group: FinancialState["budgets"][number]["group"];
    color: string;
    limit_cents: number;
    spent_cents: number;
  }>;
  bills: Array<{
    id: string;
    title: string;
    amount: number;
    dueDate: string;
    category: string;
    autopay: boolean;
    paid: boolean;
    type: BillCalendarEvent["type"];
  }>;
  debts: Array<{
    id: string;
    name: string;
    type: FinancialState["debts"][number]["type"];
    balance: number;
    apr: number;
    minPayment: number;
    targetPayment: number;
  }>;
  savings_goals: Array<{
    id: string;
    name: string;
    targetAmount: number;
    currentAmount: number;
    monthlyContribution: number;
    targetDate: string;
    priority: SavingsGoal["priority"];
    color: string;
  }>;
  risk_warnings: Array<{
    id: string;
    title: string;
    detail: string;
    severity: FinancialState["riskAlerts"][number]["severity"];
    amount?: number | null;
    recommendedWorkspace: FinancialState["riskAlerts"][number]["recommendedWorkspace"];
    resolved: boolean;
    detected_at: string;
  }>;
  approvals: Array<{
    id: string;
    title: string;
    summary: string;
    category: string;
    proposedBy: string;
    estimatedImpact: number;
    status: string;
    expires_at: string;
  }>;
  kanban_tasks: Array<{
    id: string;
    title: string;
    description: string;
    column: KanbanColumnId;
    priority: KanbanTask["priority"];
    assignee: string;
    dueDate: string;
    progress: number;
    category: string;
    comments: KanbanTask["comments"];
  }>;
  net_worth_history: FinancialState["netWorthHistory"];
}

// Bearer token is stored strictly in JS memory (never localStorage or sessionStorage).
let memoryAuthToken: string | null = null;

export function setBackendAuthToken(token: string | null) {
  memoryAuthToken = token;
}

export function getBackendAuthToken(): string | null {
  return memoryAuthToken;
}

function toCents(amount: number): number {
  return Math.round(Number(amount || 0) * 100);
}

async function parseErrorDetail(res: Response): Promise<string> {
  try {
    const body = (await res.json()) as { detail?: unknown; error?: unknown };
    if (typeof body.detail === "string" && body.detail.trim()) return body.detail;
    if (Array.isArray(body.detail)) {
      return body.detail
        .map((item) => {
          if (item && typeof item === "object" && "msg" in item) {
            return String((item as { msg: unknown }).msg);
          }
          return String(item);
        })
        .join("; ");
    }
    if (typeof body.error === "string" && body.error.trim()) return body.error;
  } catch {
    // Fallback to HTTP status text
  }
  return `Request failed (${res.status})`;
}

async function requestJson<T>(path: string, init: RequestInit = {}): Promise<T> {
  if (IS_VERCEL_DEMO_MODE) {
    throw new BackendApiError(403, "Live backend access is disabled in the public Vercel demo build.");
  }
  const headers = new Headers(init.headers);
  if (memoryAuthToken && !headers.has("Authorization")) {
    headers.set("Authorization", `Bearer ${memoryAuthToken}`);
  }
  if (init.body && !(init.body instanceof FormData) && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  const res = await fetch(`${API_BASE_URL}${path}`, { ...init, headers });
  if (!res.ok) {
    throw new BackendApiError(res.status, await parseErrorDetail(res));
  }
  return (await res.json()) as T;
}

function mapDashboardToState(dash: BackendDashboardResponse, base: FinancialState): FinancialState {
  const mapApprovalStatus = (s: string): ApprovalItem["status"] => {
    if (s === "approved" || s === "declined" || s === "info-requested" || s === "pending") return s;
    return "pending";
  };

  return {
    ...base,
    householdName: dash.household.name,
    monthlyIncome: Math.round(dash.metrics.cash_flow.income_cents / 100),
    monthlyExpenses: Math.round(dash.metrics.cash_flow.expenses_cents / 100),
    emergencyStopActive: dash.household.emergency_stop_active,
    manualControlActive: dash.household.manual_control_active,
    accounts: dash.accounts.map((a) => ({
      id: a.id,
      name: a.name,
      institution: a.institution,
      type: a.type,
      balance: a.balance,
      status:
        a.status === "attention" || a.status === "sync-pending" || a.status === "fixture-ready"
          ? a.status
          : "fixture-ready",
      lastUpdated: "Live SQLite",
      apr: a.apr ?? undefined,
      creditLimit: a.creditLimit ?? undefined,
    })),
    transactions: dash.transactions.map((t) => ({
      id: t.id,
      date: t.date,
      merchant: t.merchant,
      category: t.category,
      accountId: t.accountId,
      amount: t.amount,
      status: t.status,
      notes: t.notes,
    })),
    budgets: dash.budgets.map((b) => ({
      id: b.id,
      name: b.name,
      group: b.group,
      color: b.color,
      budgeted: Math.round(b.limit_cents / 100),
      spent: Math.round(b.spent_cents / 100),
    })),
    calendarEvents: dash.bills.map((b) => ({
      id: b.id,
      title: b.title,
      amount: b.amount,
      dueDate: b.dueDate,
      category: b.category,
      autopay: b.autopay,
      paid: b.paid,
      type: b.type,
    })),
    debts: dash.debts.map((d) => ({
      id: d.id,
      name: d.name,
      type: d.type,
      balance: d.balance,
      apr: d.apr,
      minPayment: d.minPayment,
      targetPayment: d.targetPayment,
    })),
    savingsGoals: dash.savings_goals.map((g) => ({
      id: g.id,
      name: g.name,
      targetAmount: g.targetAmount,
      currentAmount: g.currentAmount,
      monthlyContribution: g.monthlyContribution,
      targetDate: g.targetDate,
      priority: g.priority,
      color: g.color,
    })),
    riskAlerts: dash.risk_warnings.map((w) => ({
      id: w.id,
      title: w.title,
      detail: w.detail,
      severity: w.severity,
      amount: w.amount ?? undefined,
      recommendedWorkspace: w.recommendedWorkspace,
      resolved: w.resolved,
      date: w.detected_at.slice(0, 10),
    })),
    approvals: dash.approvals.map((a) => ({
      id: a.id,
      title: a.title,
      summary: a.summary,
      category: a.category,
      proposedBy: a.proposedBy,
      estimatedImpact: a.estimatedImpact,
      status: mapApprovalStatus(a.status),
      createdAt: a.expires_at.slice(0, 10),
    })),
    kanbanTasks: dash.kanban_tasks.map((t) => ({
      id: t.id,
      title: t.title,
      description: t.description,
      column: t.column,
      priority: t.priority,
      assignee: t.assignee,
      dueDate: t.dueDate,
      progress: t.progress,
      category: t.category,
      comments: t.comments,
    })),
    netWorthHistory: dash.net_worth_history.length > 0 ? dash.net_worth_history : base.netWorthHistory,
    lastUpdated: new Date().toISOString(),
  };
}

export const backendApi = {
  async health(): Promise<BackendHealth> {
    return requestJson<BackendHealth>("/api/v2/health");
  },

  async login(email: string, password: string): Promise<{ access_token: string; member: AuthMember }> {
    const data = await requestJson<{ access_token: string; member: AuthMember }>("/api/v2/auth/login", {
      method: "POST",
      body: JSON.stringify({ email, password }),
    });
    setBackendAuthToken(data.access_token);
    return data;
  },

  async register(payload: {
    household_name: string;
    display_name: string;
    email: string;
    password: string;
  }): Promise<{ access_token: string; member: AuthMember }> {
    const data = await requestJson<{ access_token: string; member: AuthMember }>("/api/v2/auth/register", {
      method: "POST",
      body: JSON.stringify(payload),
    });
    setBackendAuthToken(data.access_token);
    return data;
  },

  async logout(): Promise<void> {
    try {
      await requestJson("/api/v2/auth/logout", { method: "POST" });
    } finally {
      setBackendAuthToken(null);
    }
  },

  async loadDashboard(baseState: FinancialState = INITIAL_FINANCIAL_STATE): Promise<FinancialState> {
    const dash = await requestJson<BackendDashboardResponse>("/api/v2/dashboard");
    return mapDashboardToState(dash, baseState);
  },

  async addTransaction(tx: Omit<Transaction, "id">): Promise<void> {
    await requestJson("/api/v2/transactions", {
      method: "POST",
      body: JSON.stringify({
        account_id: tx.accountId,
        tx_date: tx.date,
        merchant: tx.merchant,
        category_name: tx.category,
        amount_cents: toCents(tx.amount),
        status: tx.status,
        notes: tx.notes || "",
      }),
    });
  },

  async updateBudgetLimit(id: string, newLimit: number): Promise<void> {
    await requestJson(`/api/v2/budgets/${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: JSON.stringify({ limit_cents: toCents(newLimit) }),
    });
  },

  async toggleBillPaid(id: string): Promise<void> {
    await requestJson(`/api/v2/bills/${encodeURIComponent(id)}/toggle-paid`, { method: "POST" });
  },

  async addBillEvent(event: Omit<BillCalendarEvent, "id">): Promise<void> {
    await requestJson("/api/v2/bills", {
      method: "POST",
      body: JSON.stringify({
        title: event.title,
        category: event.category,
        amount_cents: toCents(event.amount),
        due_date: event.dueDate,
        entry_type: event.type,
        autopay: event.autopay,
        is_essential: true,
      }),
    });
  },

  async contributeToGoal(id: string, amount: number): Promise<void> {
    await requestJson(`/api/v2/goals/${encodeURIComponent(id)}/contribute`, {
      method: "POST",
      body: JSON.stringify({ amount_cents: toCents(amount) }),
    });
  },

  async addSavingsGoal(goal: Omit<SavingsGoal, "id">): Promise<void> {
    await requestJson("/api/v2/goals", {
      method: "POST",
      body: JSON.stringify({
        name: goal.name,
        target_cents: toCents(goal.targetAmount),
        current_cents: toCents(goal.currentAmount),
        monthly_contribution_cents: toCents(goal.monthlyContribution),
        target_date: goal.targetDate,
        priority: goal.priority,
        color: goal.color,
      }),
    });
  },

  async addKanbanTask(task: Omit<KanbanTask, "id" | "comments">): Promise<void> {
    await requestJson("/api/v2/kanban", {
      method: "POST",
      body: JSON.stringify({
        title: task.title,
        description: task.description,
        column_id: task.column,
        priority: task.priority,
        assignee: task.assignee,
        due_date: task.dueDate,
        category: task.category,
        requires_approval: false,
        requires_verification: false,
        dependencies: [],
      }),
    });
  },

  async moveKanbanTask(
    id: string,
    targetColumn: KanbanColumnId,
    options?: { approvalGranted?: boolean; verified?: boolean }
  ): Promise<void> {
    await requestJson(`/api/v2/kanban/${encodeURIComponent(id)}/move`, {
      method: "POST",
      body: JSON.stringify({
        target_column: targetColumn,
        approval_granted: Boolean(options?.approvalGranted),
        verified: Boolean(options?.verified),
      }),
    });
  },

  async addKanbanComment(taskId: string, text: string): Promise<void> {
    await requestJson(`/api/v2/kanban/${encodeURIComponent(taskId)}/comments`, {
      method: "POST",
      body: JSON.stringify({ text }),
    });
  },

  async generateKanbanTasks(): Promise<{ created_count: number; task_ids: string[] }> {
    return requestJson("/api/v2/kanban/generate", { method: "POST" });
  },

  async resolveApproval(id: string, status: ApprovalItem["status"]): Promise<void> {
    const decision = status === "approved" ? "approved" : status === "declined" ? "declined" : "info-requested";
    await requestJson(`/api/v2/approvals/${encodeURIComponent(id)}/decide`, {
      method: "POST",
      body: JSON.stringify({ decision }),
    });
  },

  async resolveRiskAlert(id: string): Promise<void> {
    await requestJson(`/api/v2/risks/${encodeURIComponent(id)}/resolve`, { method: "POST" });
  },

  async scanRisks(): Promise<{ new_warnings_count: number; new_warning_ids: string[] }> {
    return requestJson("/api/v2/risks/scan", { method: "POST" });
  },

  async setEmergencyStop(
    active: boolean,
    confirmed = false
  ): Promise<{
    emergency_stop_active: boolean;
    manual_control_active: boolean;
    cancelled_workflows: string[];
    non_cancellable_jobs: string[];
  }> {
    return requestJson("/api/v2/safety/emergency-stop", {
      method: "POST",
      body: JSON.stringify({ active, confirmed }),
    });
  },

  async previewImport(params: {
    file: File;
    accountId: string;
    columnMapping: Record<string, string>;
    dateFormat: string;
    currency: string;
  }): Promise<ImportPreviewResult> {
    const form = new FormData();
    form.append("file", params.file);
    form.append("account_id", params.accountId);
    form.append("column_mapping_json", JSON.stringify(params.columnMapping));
    form.append("date_format", params.dateFormat);
    form.append("currency", params.currency);
    return requestJson<ImportPreviewResult>("/api/v2/imports/preview", {
      method: "POST",
      body: form,
    });
  },

  async commitImport(batchId: string): Promise<{ batch_id: string; status: string; committed_count: number }> {
    return requestJson(`/api/v2/imports/${encodeURIComponent(batchId)}/commit`, { method: "POST" });
  },

  async rollbackImport(batchId: string, reason = "User requested rollback"): Promise<{ batch_id: string; status: string; rollback_reason?: string }> {
    return requestJson(`/api/v2/imports/${encodeURIComponent(batchId)}/rollback`, {
      method: "POST",
      body: JSON.stringify({ reason }),
    });
  },

  async listImports(): Promise<ImportBatchSummary[]> {
    return requestJson<ImportBatchSummary[]>("/api/v2/imports");
  },

  async previewStatement(params: {
    file: File;
    accountId: string;
    openingBalanceCents?: number | null;
    closingBalanceCents?: number | null;
    currency?: string;
  }): Promise<StatementBatchDetail> {
    const form = new FormData();
    form.append("file", params.file);
    form.append("account_id", params.accountId);
    form.append("currency", params.currency || "USD");
    if (params.openingBalanceCents !== undefined && params.openingBalanceCents !== null) {
      form.append("opening_balance_cents", String(params.openingBalanceCents));
    }
    if (params.closingBalanceCents !== undefined && params.closingBalanceCents !== null) {
      form.append("closing_balance_cents", String(params.closingBalanceCents));
    }
    const raw = await requestJson<Record<string, unknown>>("/api/v2/statements/preview", {
      method: "POST",
      body: form,
    });
    return normalizeStatementDetail(raw);
  },

  async getStatementDetail(batchId: string): Promise<StatementBatchDetail> {
    const raw = await requestJson<Record<string, unknown>>(`/api/v2/statements/${encodeURIComponent(batchId)}`);
    return normalizeStatementDetail(raw);
  },

  async updateStatementRow(
    batchId: string,
    rowNumber: number,
    patch: { category?: string; skip_commit?: boolean; save_rule?: boolean; notes?: string }
  ): Promise<StatementBatchDetail> {
    const body: Record<string, unknown> = {};
    if (patch.category !== undefined) body.category_name = patch.category;
    if (patch.skip_commit !== undefined) body.skip_commit = patch.skip_commit;
    if (patch.save_rule !== undefined) body.save_rule = patch.save_rule;
    if (patch.notes !== undefined) body.notes = patch.notes;
    const raw = await requestJson<Record<string, unknown>>(
      `/api/v2/statements/${encodeURIComponent(batchId)}/rows/${encodeURIComponent(String(rowNumber))}`,
      { method: "PATCH", body: JSON.stringify(body) }
    );
    return normalizeStatementDetail(raw);
  },

  async resolveStatementDuplicate(
    batchId: string,
    candidateId: string,
    resolution: "keep" | "skip"
  ): Promise<StatementBatchDetail> {
    const raw = await requestJson<Record<string, unknown>>(
      `/api/v2/statements/${encodeURIComponent(batchId)}/duplicates/${encodeURIComponent(candidateId)}`,
      { method: "POST", body: JSON.stringify({ resolution }) }
    );
    return normalizeStatementDetail(raw);
  },

  async updateStatementAccount(
    batchId: string,
    patch: { account_id?: string; opening_balance_cents?: number | null; closing_balance_cents?: number | null }
  ): Promise<StatementBatchDetail> {
    const raw = await requestJson<Record<string, unknown>>(
      `/api/v2/statements/${encodeURIComponent(batchId)}/account`,
      { method: "PATCH", body: JSON.stringify(patch) }
    );
    return normalizeStatementDetail(raw);
  },

  async cancelStatement(batchId: string): Promise<{ batch_id: string; status: string }> {
    return requestJson(`/api/v2/statements/${encodeURIComponent(batchId)}/cancel`, { method: "POST" });
  },

  async listMerchantRules(): Promise<MerchantRuleItem[]> {
    const rows = await requestJson<Array<Record<string, unknown>>>("/api/v2/rules/merchants");
    return rows.map((r) => ({
      id: String(r.id || ""),
      merchant_pattern: String(r.pattern || r.merchant_pattern || ""),
      category: String(r.category_name || r.category || "Uncategorized"),
      is_subscription: Boolean(r.is_subscription),
      priority: r.priority != null ? Number(r.priority) : undefined,
    }));
  },

  async saveMerchantRule(payload: {
    merchant_pattern: string;
    category: string;
    is_subscription?: boolean;
  }): Promise<MerchantRuleItem> {
    const r = await requestJson<Record<string, unknown>>("/api/v2/rules/merchants", {
      method: "POST",
      body: JSON.stringify({
        pattern: payload.merchant_pattern,
        category_name: payload.category,
        is_subscription: Boolean(payload.is_subscription),
      }),
    });
    return {
      id: String(r.id || ""),
      merchant_pattern: String(r.pattern || payload.merchant_pattern),
      category: String(r.category_name || payload.category),
      is_subscription: Boolean(r.is_subscription ?? payload.is_subscription),
    };
  },

  async deleteMerchantRule(ruleId: string): Promise<void> {
    await requestJson(`/api/v2/rules/merchants/${encodeURIComponent(ruleId)}`, { method: "DELETE" });
  },

  async getAuditLogs(limit = 30): Promise<AuditLogEntry[]> {
    return requestJson<AuditLogEntry[]>(`/api/v2/audit-logs?limit=${encodeURIComponent(String(limit))}`);
  },

  async getDataDictionary(): Promise<Array<{ table?: string; field?: string; type?: string; description?: string } | Record<string, unknown>>> {
    return requestJson("/api/v2/data-dictionary");
  },

  async downloadFile(path: string, filename: string): Promise<void> {
    if (IS_VERCEL_DEMO_MODE) {
      throw new BackendApiError(403, "Private exports are disabled in the public Vercel demo build.");
    }
    const headers = new Headers();
    if (memoryAuthToken) headers.set("Authorization", `Bearer ${memoryAuthToken}`);
    const res = await fetch(`${API_BASE_URL}${path}`, { headers });
    if (!res.ok) {
      throw new BackendApiError(res.status, await parseErrorDetail(res));
    }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  },

  async fetchServerStatus(): Promise<ServerStatus | null> {
    if (IS_VERCEL_DEMO_MODE) {
      return {
        geminiConfigured: false,
        providers: {
          geminiChat: { name: "Gemini Mentor", status: "unconfigured", model: "demo-only" },
          geminiTts: { name: "Gemini TTS", status: "unconfigured", model: "demo-only" },
          geminiLive: { name: "Gemini Live Voice", status: "unconfigured", model: "demo-only" },
          ollama: { name: "Ollama Local LLM", status: "pending", detail: "Disabled in Vercel demo" },
          hermes: { name: "Hermes Agent Runtime", status: "pending", detail: "Simulated demo state only" },
        },
        backend: {
          pythonApi: "offline",
          sqliteLedger: "offline",
          hermesOrchestrator: "pending",
          ollamaRuntime: "pending",
          mockFixtureMode: true,
        },
      };
    }
    try {
      const res = await fetch(`${API_BASE_URL}/api/status`);
      if (!res.ok) return null;
      return (await res.json()) as ServerStatus;
    } catch {
      return null;
    }
  },
};
