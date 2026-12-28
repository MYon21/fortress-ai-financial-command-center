import type { FinancialState } from "../types/finance";
import { backendApi } from "./backendApiAdapter";

export type WorkspaceScope = "household" | "business" | "investment" | "retirement";

export interface DataIntegrityReport {
  workspace_scope: string;
  integrity_score: number;
  status: "verified" | "attention" | "critical" | string;
  summary: {
    accounts_checked: number;
    transactions_checked: number;
    pending_duplicate_candidates: number;
    ledger_duplicate_groups: number;
    verified_transfers: number;
    stale_accounts: number;
    unreconciled_accounts: number;
    reconciliation_discrepancies: number;
    uncategorized_transactions: number;
    needs_review_transactions: number;
  };
  account_freshness: Array<{
    account_id: string;
    name: string;
    account_type: string;
    workspace_scope: string;
    age_days: number;
    freshness_status: string;
    reconciliation_status: string;
  }>;
  missing_information: string[];
  lineage: Array<{
    batch_id: string;
    filename: string;
    file_sha256_prefix: string;
    import_status: string;
    reconciliation_status: string;
    linked_transactions: number;
    data_status: string;
    period_start?: string | null;
    period_end?: string | null;
  }>;
}

export interface BudgetProposalItem {
  category: string;
  current_limit_cents: number;
  historical_avg_cents: number;
  bill_floor_cents: number;
  proposed_limit_cents: number;
  delta_cents: number;
  essential: boolean;
  note: string;
}

export interface BudgetProposalRecord {
  id: string;
  workspace_scope: string;
  lookback_days: number;
  status: "pending" | "approved" | "declined" | string;
  rationale: string;
  assumptions: string[];
  items: BudgetProposalItem[];
  total_proposed_cents: number;
  total_current_cents: number;
  estimated_monthly_income_cents: number;
  created_at: string;
}

export interface ForecastCalendarResult {
  horizon_days: number;
  opening_liquid_cash_cents: number;
  ending_projected_cash_cents: number;
  lowest_projected_balance_cents: number;
  lowest_balance_date: string;
  shortage_count: number;
  shortage_days: Array<{ date: string; projected_balance_cents: number }>;
  assumptions: string[];
  points: Array<{
    date: string;
    projected_balance_cents: number;
    projected_balance: number;
    shortage: boolean;
    events: Array<{ title: string; type: string; amount_cents: number }>;
  }>;
}

export interface RecoveryPlanResult {
  status: "stable" | "watch" | "hardship" | string;
  hardship_detected: boolean;
  hardship_signals: string[];
  monthly_cash_flow_cents: number;
  runway_months: number;
  potential_monthly_freed_cents: number;
  stabilization_budget: Array<{
    category: string;
    current_limit_cents: number;
    stabilization_limit_cents: number;
    freed_cents: number;
    action: string;
  }>;
  prioritized_actions: Array<{ priority: string; title: string; detail: string }>;
  notice: string;
}

export interface OptimizationResult {
  opportunity_count: number;
  total_monthly_impact_cents: number;
  total_annual_impact_cents: number;
  opportunities: Array<{
    kind: string;
    title: string;
    monthly_impact_cents: number;
    annual_impact_cents: number;
    confidence: string;
    detail: string;
  }>;
}

export interface GoalDependencyResult {
  available_monthly_pool_cents: number;
  requested_monthly_total_cents: number;
  over_allocated: boolean;
  shortfall_cents: number;
  competing_high_apr_debts: number;
  conflict_summary: string;
  plans: Array<{
    name: string;
    strategy: string;
    total_allocated_cents: number;
    unallocated_cents: number;
    allocations: Array<{
      goal_id: string;
      name: string;
      requested_cents: number;
      allocated_cents: number;
      eta_months: number | null;
    }>;
  }>;
}

export interface StressTestInput {
  label?: string;
  income_loss_pct: number;
  emergency_expense_cents: number;
  inflation_pct: number;
  debt_apr_increase_bps: number;
  market_drawdown_pct: number;
  duration_months: number;
}

export interface StressTestResult {
  isolated_simulation: boolean;
  mutates_live_records: boolean;
  label: string;
  baseline: {
    liquid_cash_cents: number;
    monthly_income_cents: number;
    monthly_expense_cents: number;
    net_worth_cents: number;
  };
  stressed: {
    starting_liquid_after_shock_cents: number;
    monthly_income_cents: number;
    monthly_expense_cents: number;
    monthly_cash_flow_cents: number;
    ending_liquid_cents: number;
    market_drawdown_loss_cents: number;
    net_worth_cents: number;
    post_shock_runway_months: number;
  };
  risk_level: string;
}

export interface FinancialMemoryItem {
  id: string;
  memory_kind: "preference" | "merchant_rule" | "commitment" | "learning" | "decision" | string;
  title: string;
  content: string;
  tags: string[];
  is_authoritative_balance: false;
  created_at: string;
}

export interface ReportCardItem {
  id: string;
  period_type: string;
  period_label: string;
  workspace_scope: string;
  health_score: number;
  letter_grade: string;
  runway_months: number;
  dti_pct: number;
  debt_total_cents: number;
  data_integrity_score: number;
  education_progress_entries: number;
  cash_flow: { income_cents: number; expense_cents: number; cash_flow_cents: number; savings_rate_pct: number };
  net_worth: { assets_cents: number; liabilities_cents: number; net_worth_cents: number };
  goals_summary: Array<{ name: string; current_cents: number; target_cents: number; progress_pct: number }>;
  active_risks: Array<{ title: string; severity: string }>;
  top_spending: Array<{ category: string; monthly_cents: number }>;
  created_at: string;
}

export interface WorkspaceSeparationResult {
  included_scopes: string[];
  workspaces: Record<
    string,
    {
      scope: string;
      account_count: number;
      assets_cents: number;
      liabilities_cents: number;
      net_worth_cents: number;
      accounts: Array<{
        id: string;
        name: string;
        account_type: string;
        balance_cents: number;
        workspace_scope: string;
        reconciliation_status: string;
      }>;
    }
  >;
  consolidated: { assets_cents: number; liabilities_cents: number; net_worth_cents: number };
}

const ESSENTIAL_NAMES = new Set(["Housing", "Utilities", "Groceries", "Transportation", "Fuel", "Healthcare", "Insurance", "Debt Payments"]);

// ---------------- Local Deterministic Fallbacks for Demo Fixture Mode ---------------- //

export function computeLocalDataIntegrity(state: FinancialState): DataIntegrityReport {
  const uncat = state.transactions.filter((t) => t.category === "Uncategorized").length;
  const dupGroups = new Map<string, number>();
  for (const t of state.transactions) {
    const key = `${t.accountId}|${t.date}|${Math.round(t.amount * 100)}`;
    dupGroups.set(key, (dupGroups.get(key) || 0) + 1);
  }
  const dupCount = Array.from(dupGroups.values()).filter((c) => c > 1).length;
  const score = Math.max(0, 100 - dupCount * 6 - uncat * 3);
  return {
    workspace_scope: "consolidated",
    integrity_score: score,
    status: score >= 90 ? "verified" : score >= 65 ? "attention" : "critical",
    summary: {
      accounts_checked: state.accounts.length,
      transactions_checked: state.transactions.length,
      pending_duplicate_candidates: 0,
      ledger_duplicate_groups: dupCount,
      verified_transfers: state.transactions.filter((t) => t.isTransfer || t.isCardPayment).length,
      stale_accounts: 0,
      unreconciled_accounts: state.accounts.length,
      reconciliation_discrepancies: 0,
      uncategorized_transactions: uncat,
      needs_review_transactions: state.transactions.filter((t) => t.needsReview).length,
    },
    account_freshness: state.accounts.map((a) => ({
      account_id: a.id,
      name: a.name,
      account_type: a.type,
      workspace_scope: a.type === "investment" ? "investment" : a.type === "retirement" ? "retirement" : "household",
      age_days: 0,
      freshness_status: "fresh",
      reconciliation_status: "unverified",
    })),
    missing_information: [
      "Demo Fixture Mode: connect the local Python SQLite backend for persistent reconciliation lineage and original statement hash tracking.",
    ],
    lineage: [],
  };
}

export function computeLocalBudgetProposal(state: FinancialState): BudgetProposalRecord {
  const spentByCat = new Map<string, number>();
  for (const t of state.transactions) {
    if (t.amount < 0 && !t.isTransfer && !t.isCardPayment) {
      spentByCat.set(t.category, (spentByCat.get(t.category) || 0) + Math.round(Math.abs(t.amount) * 100));
    }
  }
  const items: BudgetProposalItem[] = state.budgets.map((b) => {
    const cur = Math.round(b.budgeted * 100);
    const avg = spentByCat.get(b.name) || Math.round(b.spent * 100);
    const ess = b.group === "Essentials" || ESSENTIAL_NAMES.has(b.name);
    const proposed = ess ? Math.max(cur, Math.round(avg * 1.03)) : Math.round((avg || cur) * 0.92);
    return {
      category: b.name,
      current_limit_cents: cur,
      historical_avg_cents: avg,
      bill_floor_cents: 0,
      proposed_limit_cents: proposed,
      delta_cents: proposed - cur,
      essential: ess,
      note: ess ? "Protected essential category (+3% buffer)." : "Discretionary trim (-8%) to accelerate goals.",
    };
  });
  const totalCur = items.reduce((s, i) => s + i.current_limit_cents, 0);
  const totalProp = items.reduce((s, i) => s + i.proposed_limit_cents, 0);
  return {
    id: `local-bprop-${Date.now()}`,
    workspace_scope: "household",
    lookback_days: 90,
    status: "pending",
    rationale: `Proposed ${items.length} category envelopes totaling $${(totalProp / 100).toFixed(2)}/mo vs $${(totalCur / 100).toFixed(2)}/mo. Requires approval.`,
    assumptions: ["Calculated locally from current demo ledger and budgets.", "Never modifies active budgets until approved."],
    items,
    total_proposed_cents: totalProp,
    total_current_cents: totalCur,
    estimated_monthly_income_cents: Math.round(state.monthlyIncome * 100),
    created_at: new Date().toISOString(),
  };
}

export function computeLocalForecast(state: FinancialState, horizonDays: number): ForecastCalendarResult {
  const liquid = state.accounts
    .filter((a) => a.type === "checking" || a.type === "savings")
    .reduce((s, a) => s + Math.round(a.balance * 100), 0);
  const billEvents = state.calendarEvents.filter((e) => e.type === "bill");
  const incEvents = state.calendarEvents.filter((e) => e.type === "income");
  const dailyVar = Math.round(Math.max(0, state.monthlyExpenses - billEvents.reduce((s, b) => s + Math.abs(b.amount), 0)) * 100 / 30);
  const points: ForecastCalendarResult["points"] = [];
  const shortages: Array<{ date: string; projected_balance_cents: number }> = [];
  let running = liquid;
  let lowest = running;
  const todayIso = new Date().toISOString().slice(0, 10);
  let lowestDate = todayIso;

  // Schedule each entry on its real due date, then repeat monthly (day clamped to month end).
  // Mirrors backend compute_forecast_calendar: paid entries skip the current month and
  // past-due unpaid bills land tomorrow.
  const addMonths = (iso: string, months: number): string => {
    const [y, m, d] = iso.split("-").map(Number);
    const total = y * 12 + (m - 1) + months;
    const ny = Math.floor(total / 12);
    const nm = (total % 12) + 1;
    const lastDay = new Date(Date.UTC(ny, nm, 0)).getUTCDate();
    const nd = Math.min(d || 1, lastDay);
    return `${ny}-${String(nm).padStart(2, "0")}-${String(nd).padStart(2, "0")}`;
  };
  const horizonEndIso = new Date(Date.now() + horizonDays * 86400000).toISOString().slice(0, 10);
  const monthEndIso = addMonths(`${todayIso.slice(0, 8)}01`, 1).slice(0, 8) + "01";
  const monthEndDay = new Date(Date.parse(monthEndIso + "T00:00:00Z") - 86400000).toISOString().slice(0, 10);
  const tomorrowIso = new Date(Date.now() + 86400000).toISOString().slice(0, 10);

  const occurrences = (entry: { dueDate: string; type: string }): string[] => {
    let due = /^\d{4}-\d{2}-\d{2}/.test(entry.dueDate || "") ? entry.dueDate.slice(0, 10) : `${todayIso.slice(0, 8)}01`;
    const dates: string[] = [];
    if (due < todayIso) {
      if (entry.type === "bill") dates.push(tomorrowIso);
      due = addMonths(due, 1);
      while (due <= todayIso) due = addMonths(due, 1);
    }
    while (due <= horizonEndIso) {
      if (due > monthEndDay) dates.push(due);
      due = addMonths(due, 1);
    }
    return dates;
  };

  const scheduled = new Map<string, Array<{ title: string; type: string; amount_cents: number }>>();
  const pushEvent = (day: string, ev: { title: string; type: string; amount_cents: number }) => {
    const list = scheduled.get(day) || [];
    list.push(ev);
    scheduled.set(day, list);
  };
  for (const b of billEvents) {
    const c = Math.round(Math.abs(b.amount) * 100);
    for (const day of occurrences({ dueDate: b.dueDate, type: "bill" })) {
      // The demo calendar has no paid flag; past-due events only reflect upcoming dues.
      if (day > todayIso) pushEvent(day, { title: b.title, type: "bill", amount_cents: -c });
    }
  }
  for (const inc of incEvents) {
    const c = Math.round(Math.abs(inc.amount) * 100);
    for (const day of occurrences({ dueDate: inc.dueDate, type: "income" })) {
      pushEvent(day, { title: inc.title, type: "income", amount_cents: c });
    }
  }

  for (let i = 1; i <= horizonDays; i++) {
    const d = new Date(Date.now() + i * 86400000);
    const iso = d.toISOString().slice(0, 10);
    const events: Array<{ title: string; type: string; amount_cents: number }> = [...(scheduled.get(iso) || [])];
    let delta = -dailyVar + events.reduce((s, e) => s + e.amount_cents, 0);
    if (incEvents.length === 0 && i % 15 === 0) {
      const c = Math.round((state.monthlyIncome * 100) / 2);
      delta += c;
      events.push({ title: "Estimated Paycheck", type: "income", amount_cents: c });
    }
    running += delta;
    if (running < lowest) {
      lowest = running;
      lowestDate = iso;
    }
    const shortage = running < 0;
    if (shortage) shortages.push({ date: iso, projected_balance_cents: running });
    if (horizonDays <= 90 || i % 7 === 0 || shortage || i === horizonDays) {
      points.push({ date: iso, projected_balance_cents: running, projected_balance: running / 100, shortage, events });
    }
  }

  return {
    horizon_days: horizonDays,
    opening_liquid_cash_cents: liquid,
    ending_projected_cash_cents: running,
    lowest_projected_balance_cents: lowest,
    lowest_balance_date: lowestDate,
    shortage_count: shortages.length,
    shortage_days: shortages.slice(0, 12),
    assumptions: [
      "Starts from current Checking + Savings liquid balances.",
      "Schedules bills and income on their actual due dates, then repeats monthly (clamped to each month's last day).",
      `Includes estimated $${(dailyVar / 100).toFixed(2)}/day non-bill variable spend.`,
    ],
    points,
  };
}

export function computeLocalRecovery(state: FinancialState): RecoveryPlanResult {
  const cf = Math.round((state.monthlyIncome - state.monthlyExpenses) * 100);
  const liquid = state.accounts
    .filter((a) => a.type === "checking" || a.type === "savings")
    .reduce((s, a) => s + a.balance, 0);
  const runway = state.monthlyExpenses > 0 ? Math.round((liquid / state.monthlyExpenses) * 10) / 10 : 0;
  const signals: string[] = [];
  if (cf < 0) signals.push(`Negative cash flow of $${(cf / 100).toFixed(2)}/mo.`);
  if (runway < 3) signals.push(`Emergency runway is ${runway} months (below 3-month target).`);
  const status = signals.length >= 2 ? "hardship" : signals.length === 1 ? "watch" : "stable";
  let freed = 0;
  const stab = state.budgets.map((b) => {
    const cur = Math.round(b.budgeted * 100);
    const ess = b.group === "Essentials" || ESSENTIAL_NAMES.has(b.name);
    const next = ess ? cur : Math.round(cur * (status === "hardship" ? 0.55 : 0.75));
    freed += cur - next;
    return { category: b.name, current_limit_cents: cur, stabilization_limit_cents: next, freed_cents: cur - next, action: ess ? "PROTECT" : "REDUCE" };
  });
  return {
    status,
    hardship_detected: status !== "stable",
    hardship_signals: signals,
    monthly_cash_flow_cents: cf,
    runway_months: runway,
    potential_monthly_freed_cents: freed,
    stabilization_budget: stab,
    prioritized_actions:
      status === "stable"
        ? [{ priority: "low", title: "Maintain automated emergency savings", detail: "Cash flow and reserve coverage look healthy." }]
        : [
            { priority: "critical", title: "Protect essential housing, utilities, groceries & minimums", detail: "Keep core bills current before discretionary spend." },
            { priority: "high", title: "Trim non-essential envelopes temporarily", detail: `Frees up to $${(freed / 100).toFixed(2)}/mo toward cash stabilization.` },
          ],
    notice: "Advisory plan only — zero autonomous transfers or payments executed.",
  };
}

export function computeLocalOptimization(state: FinancialState): OptimizationResult {
  const opps: OptimizationResult["opportunities"] = [];
  const subs = state.transactions.filter((t) => (t.isSubscription || t.category === "Subscriptions") && t.amount < 0);
  const subSum = subs.reduce((s, t) => s + Math.round(Math.abs(t.amount) * 100), 0);
  if (subSum > 0) {
    const cut = Math.round(subSum * 0.25);
    opps.push({ kind: "subscriptions", title: `Audit ${subs.length} recurring subscription(s)`, monthly_impact_cents: cut, annual_impact_cents: cut * 12, confidence: "medium", detail: "25% trim estimate on tracked recurring charges." });
  }
  const highApr = state.debts.filter((d) => d.apr >= 18 && d.balance > 0);
  if (highApr.length > 0) {
    const monthlyInt = highApr.reduce((s, d) => s + Math.round((d.balance * (d.apr / 100) / 12) * 100), 0);
    opps.push({ kind: "high_apr_debt", title: `High-APR interest drag (${highApr.length} account(s) ≥18%)`, monthly_impact_cents: monthlyInt, annual_impact_cents: monthlyInt * 12, confidence: "high", detail: "Avalanche payoff order minimizes recurring interest." });
  }
  const disc = state.budgets.filter((b) => b.group === "Lifestyle").reduce((s, b) => s + Math.round(b.spent * 100), 0);
  if (disc > 0) {
    const trim = Math.round(disc * 0.1);
    opps.push({ kind: "discretionary_trim", title: "10% discretionary lifestyle trim", monthly_impact_cents: trim, annual_impact_cents: trim * 12, confidence: "estimated", detail: "Redirects lifestyle drift into debt payoff or reserve building." });
  }
  const total = opps.reduce((s, o) => s + o.monthly_impact_cents, 0);
  return { opportunity_count: opps.length, total_monthly_impact_cents: total, total_annual_impact_cents: total * 12, opportunities: opps };
}

export function computeLocalGoalDependencies(state: FinancialState): GoalDependencyResult {
  const pool = Math.max(0, Math.round((state.monthlyIncome - state.monthlyExpenses) * 100));
  const reqTotal = state.savingsGoals.reduce((s, g) => s + Math.round(g.monthlyContribution * 100), 0);
  const over = reqTotal > pool;
  const makePlan = (name: string, strategy: string, list: typeof state.savingsGoals) => {
    let rem = pool;
    const allocs = list.map((g) => {
      const req = Math.round(g.monthlyContribution * 100);
      const grant = Math.min(rem, strategy === "balanced" && over && reqTotal > 0 ? Math.round(req * (pool / reqTotal)) : req);
      rem -= grant;
      const gap = Math.max(0, Math.round((g.targetAmount - g.currentAmount) * 100));
      return { goal_id: g.id, name: g.name, requested_cents: req, allocated_cents: grant, eta_months: grant > 0 ? Math.round(gap / grant) : null };
    });
    return { name, strategy, total_allocated_cents: allocs.reduce((s, a) => s + a.allocated_cents, 0), unallocated_cents: rem, allocations: allocs };
  };
  const reserveFirst = [...state.savingsGoals].sort((a, b) => (a.name.toLowerCase().includes("emerg") ? -1 : b.name.toLowerCase().includes("emerg") ? 1 : 0));
  return {
    available_monthly_pool_cents: pool,
    requested_monthly_total_cents: reqTotal,
    over_allocated: over,
    shortfall_cents: Math.max(0, reqTotal - pool),
    competing_high_apr_debts: state.debts.filter((d) => d.apr >= 15 && d.balance > 0).length,
    conflict_summary: over
      ? `Goals request $${(reqTotal / 100).toFixed(2)}/mo vs $${(pool / 100).toFixed(2)}/mo available. Double allocation prevented.`
      : "All goal contributions fit within available monthly surplus without double allocation.",
    plans: [makePlan("Balanced Pro-Rata", "balanced", state.savingsGoals), makePlan("Reserve-First", "reserve_first", reserveFirst)],
  };
}

export function computeLocalStressTest(state: FinancialState, input: StressTestInput): StressTestResult {
  const liquid = Math.round(
    state.accounts.filter((a) => a.type === "checking" || a.type === "savings").reduce((s, a) => s + a.balance, 0) * 100
  );
  const invest = Math.round(
    state.accounts.filter((a) => a.type === "investment" || a.type === "retirement").reduce((s, a) => s + a.balance, 0) * 100
  );
  const assets = Math.round(
    state.accounts.filter((a) => a.type !== "credit" && a.type !== "loan").reduce((s, a) => s + a.balance, 0) * 100
  );
  const liabs = Math.round(
    state.accounts.filter((a) => a.type === "credit" || a.type === "loan").reduce((s, a) => s + Math.abs(a.balance), 0) * 100
  );
  const baseInc = Math.round(state.monthlyIncome * 100);
  const baseExp = Math.round(state.monthlyExpenses * 100);
  const stressedLiquid = liquid - input.emergency_expense_cents;
  const extraInt = Math.round(
    state.debts.reduce((s, d) => s + d.balance * (input.debt_apr_increase_bps / 10000) / 12, 0) * 100
  );
  const stressedInc = Math.round(baseInc * (1 - input.income_loss_pct / 100));
  const stressedExp = Math.round(baseExp * (1 + input.inflation_pct / 100)) + extraInt;
  const delta = stressedInc - stressedExp;
  const endLiquid = stressedLiquid + delta * input.duration_months;
  const marketLoss = Math.round(invest * (input.market_drawdown_pct / 100));
  const runway = stressedExp > 0 ? Math.round((Math.max(0, stressedLiquid) / stressedExp) * 10) / 10 : 0;
  return {
    isolated_simulation: true,
    mutates_live_records: false,
    label: input.label || "Custom Stress Scenario",
    baseline: { liquid_cash_cents: liquid, monthly_income_cents: baseInc, monthly_expense_cents: baseExp, net_worth_cents: assets - liabs },
    stressed: {
      starting_liquid_after_shock_cents: stressedLiquid,
      monthly_income_cents: stressedInc,
      monthly_expense_cents: stressedExp,
      monthly_cash_flow_cents: delta,
      ending_liquid_cents: endLiquid,
      market_drawdown_loss_cents: marketLoss,
      net_worth_cents: assets - liabs - input.emergency_expense_cents - marketLoss + Math.min(0, delta * input.duration_months),
      post_shock_runway_months: runway,
    },
    risk_level: endLiquid < 0 ? "critical" : runway < 3 ? "elevated" : "resilient",
  };
}

export function computeLocalWorkspaces(state: FinancialState): WorkspaceSeparationResult {
  const buckets: WorkspaceSeparationResult["workspaces"] = {};
  for (const scope of ["household", "business", "investment", "retirement"] as const) {
    const accs = state.accounts.filter((a) =>
      scope === "investment" ? a.type === "investment" : scope === "retirement" ? a.type === "retirement" : scope === "household" ? a.type !== "investment" && a.type !== "retirement" : false
    );
    const assets = accs.filter((a) => a.type !== "credit" && a.type !== "loan").reduce((s, a) => s + Math.round(a.balance * 100), 0);
    const liabs = accs.filter((a) => a.type === "credit" || a.type === "loan").reduce((s, a) => s + Math.round(Math.abs(a.balance) * 100), 0);
    buckets[scope] = {
      scope,
      account_count: accs.length,
      assets_cents: assets,
      liabilities_cents: liabs,
      net_worth_cents: assets - liabs,
      accounts: accs.map((a) => ({
        id: a.id,
        name: a.name,
        account_type: a.type,
        balance_cents: Math.round(a.balance * 100),
        workspace_scope: scope,
        reconciliation_status: "unverified",
      })),
    };
  }
  const totA = Object.values(buckets).reduce((s, b) => s + b.assets_cents, 0);
  const totL = Object.values(buckets).reduce((s, b) => s + b.liabilities_cents, 0);
  return { included_scopes: ["household", "business", "investment", "retirement"], workspaces: buckets, consolidated: { assets_cents: totA, liabilities_cents: totL, net_worth_cents: totA - totL } };
}

export function computeLocalReportCard(state: FinancialState, periodType: string): ReportCardItem {
  const inc = Math.round(state.monthlyIncome * 100);
  const exp = Math.round(state.monthlyExpenses * 100);
  const cf = inc - exp;
  const sr = inc > 0 ? Math.round((cf / inc) * 1000) / 10 : 0;
  const assets = Math.round(state.accounts.filter((a) => a.type !== "credit" && a.type !== "loan").reduce((s, a) => s + a.balance, 0) * 100);
  const liabs = Math.round(state.accounts.filter((a) => a.type === "credit" || a.type === "loan").reduce((s, a) => s + Math.abs(a.balance), 0) * 100);
  const liquid = Math.round(state.accounts.filter((a) => a.type === "checking" || a.type === "savings").reduce((s, a) => s + a.balance, 0) * 100);
  const runway = exp > 0 ? Math.round((liquid / exp) * 10) / 10 : 0;
  const debtMin = Math.round(state.debts.reduce((s, d) => s + d.minPayment, 0) * 100);
  const dti = inc > 0 ? Math.round((debtMin / inc) * 1000) / 10 : 0;
  const score = Math.min(100, Math.round(Math.min(30, Math.max(0, sr * 1.2)) + Math.min(25, (runway / 6) * 25) + Math.min(25, Math.max(0, (50 - dti) / 50) * 25) + (assets > 0 ? Math.round((1 - Math.min(1, liabs / assets)) * 20) : 0)));
  const grade = score >= 93 ? "A" : score >= 85 ? "A-" : score >= 80 ? "B+" : score >= 73 ? "B" : score >= 65 ? "C+" : "C";
  return {
    id: `local-rpt-${Date.now()}`,
    period_type: periodType,
    period_label: `${new Date().toISOString().slice(0, 7)} (${periodType.charAt(0).toUpperCase() + periodType.slice(1)})`,
    workspace_scope: "consolidated",
    health_score: score,
    letter_grade: grade,
    runway_months: runway,
    dti_pct: dti,
    debt_total_cents: Math.round(state.debts.reduce((s, d) => s + d.balance, 0) * 100),
    data_integrity_score: computeLocalDataIntegrity(state).integrity_score,
    education_progress_entries: 0,
    cash_flow: { income_cents: inc, expense_cents: exp, cash_flow_cents: cf, savings_rate_pct: sr },
    net_worth: { assets_cents: assets, liabilities_cents: liabs, net_worth_cents: assets - liabs },
    goals_summary: state.savingsGoals.map((g) => ({
      name: g.name,
      current_cents: Math.round(g.currentAmount * 100),
      target_cents: Math.round(g.targetAmount * 100),
      progress_pct: g.targetAmount > 0 ? Math.round((g.currentAmount / g.targetAmount) * 1000) / 10 : 0,
    })),
    active_risks: state.riskAlerts.filter((r) => !r.resolved).map((r) => ({ title: r.title, severity: r.severity })),
    top_spending: [...state.budgets].sort((a, b) => b.spent - a.spent).slice(0, 6).map((b) => ({ category: b.name, monthly_cents: Math.round(b.spent * 100) })),
    created_at: new Date().toISOString(),
  };
}

// ---------------- Live Backend API Wrapper (Uses auth token in memory) ---------------- //

async function fetchIntelJson<T>(path: string, init: RequestInit = {}): Promise<T> {
  const { getBackendAuthToken } = await import("./backendApiAdapter");
  const token = getBackendAuthToken();
  const headers = new Headers(init.headers);
  if (token) headers.set("Authorization", `Bearer ${token}`);
  if (init.body && !headers.has("Content-Type")) headers.set("Content-Type", "application/json");
  const res = await fetch(path, { ...init, headers });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(text || `HTTP ${res.status}`);
  }
  return (await res.json()) as T;
}

export const intelligenceApi = {
  getDataIntegrity: (scope?: string) => fetchIntelJson<DataIntegrityReport>(`/api/v2/intelligence/data-integrity${scope ? `?workspace_scope=${encodeURIComponent(scope)}` : ""}`),
  listBudgetProposals: () => fetchIntelJson<BudgetProposalRecord[]>("/api/v2/intelligence/budget-proposals"),
  createBudgetProposal: (lookbackDays = 90) => fetchIntelJson<BudgetProposalRecord>("/api/v2/intelligence/budget-proposals", { method: "POST", body: JSON.stringify({ lookback_days: lookbackDays }) }),
  decideBudgetProposal: (id: string, decision: "approved" | "declined") => fetchIntelJson<BudgetProposalRecord>(`/api/v2/intelligence/budget-proposals/${encodeURIComponent(id)}/decide`, { method: "POST", body: JSON.stringify({ decision }) }),
  getForecast: (horizonDays: number) => fetchIntelJson<ForecastCalendarResult>(`/api/v2/intelligence/forecast?horizon_days=${horizonDays}`),
  getRecovery: () => fetchIntelJson<RecoveryPlanResult>("/api/v2/intelligence/recovery"),
  getOptimization: () => fetchIntelJson<OptimizationResult>("/api/v2/intelligence/optimization"),
  getGoalDependencies: () => fetchIntelJson<GoalDependencyResult>("/api/v2/intelligence/goal-dependencies"),
  runStressTest: (input: StressTestInput) => fetchIntelJson<StressTestResult>("/api/v2/intelligence/stress-test", { method: "POST", body: JSON.stringify(input) }),
  listMemory: () => fetchIntelJson<FinancialMemoryItem[]>("/api/v2/intelligence/memory"),
  saveMemory: (payload: { memory_kind: string; title: string; content: string; tags?: string[] }) => fetchIntelJson<FinancialMemoryItem>("/api/v2/intelligence/memory", { method: "POST", body: JSON.stringify(payload) }),
  deleteMemory: (id: string) => fetchIntelJson<{ deleted: boolean }>(`/api/v2/intelligence/memory/${encodeURIComponent(id)}`, { method: "DELETE" }),
  listReports: () => fetchIntelJson<ReportCardItem[]>("/api/v2/intelligence/reports"),
  generateReport: (periodType: string) => fetchIntelJson<ReportCardItem>("/api/v2/intelligence/reports", { method: "POST", body: JSON.stringify({ period_type: periodType }) }),
  getWorkspaces: (scopes?: string[]) => fetchIntelJson<WorkspaceSeparationResult>(`/api/v2/intelligence/workspaces${scopes?.length ? `?scopes=${encodeURIComponent(scopes.join(","))}` : ""}`),
  updateAccountScope: (accountId: string, scope: WorkspaceScope) => fetchIntelJson(`/api/v2/intelligence/accounts/${encodeURIComponent(accountId)}/scope`, { method: "PATCH", body: JSON.stringify({ workspace_scope: scope }) }),
  dispatchKanban: () => fetchIntelJson<{ created_count: number; task_ids: string[] }>("/api/v2/intelligence/kanban/dispatch", { method: "POST" }),
  downloadFileRef: backendApi.downloadFile,
};
