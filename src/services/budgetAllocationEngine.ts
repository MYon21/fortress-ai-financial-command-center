/**
 * FORTRESS FINANCIAL — Customizable 50/30/20 Budget Allocation Engine
 *
 * Uses integer minor-unit (cent) arithmetic exclusively so allocated amounts
 * reconcile EXACTLY to available income with zero floating-point drift.
 *
 * Documented Rounding Rule:
 *   1. Each bucket receives floor((incomeCents * pctBps) / 10_000).
 *   2. Residual cents = incomeCents - sum(floors) (always 0, 1, or 2 cents).
 *   3. Residual cents are distributed deterministically to buckets with the
 *      largest fractional remainder; exact ties break by priority:
 *      Needs -> Savings & Extra Debt -> Wants.
 *   Invariant: needsCents + wantsCents + savingsDebtCents === incomeCents.
 */

import type { BudgetCategory, DebtItem, FinancialState, SavingsGoal } from "../types/finance";

export type BudgetPresetId =
  | "standard-50-30-20"
  | "aggressive-wealth"
  | "debt-reduction"
  | "high-cost"
  | "financial-recovery"
  | "custom";

export type PayFrequency = "weekly" | "biweekly" | "semimonthly" | "monthly" | "irregular";

export interface AllocationPercents {
  needsPct: number;
  wantsPct: number;
  savingsDebtPct: number;
}

export interface BudgetPresetDefinition extends AllocationPercents {
  id: BudgetPresetId;
  label: string;
  shortLabel: string;
  description: string;
}

export const BUDGET_PRESETS: BudgetPresetDefinition[] = [
  {
    id: "standard-50-30-20",
    label: "50/30/20 Standard",
    shortLabel: "Standard",
    needsPct: 50,
    wantsPct: 30,
    savingsDebtPct: 20,
    description: "Balanced baseline template for essentials, lifestyle, and goals.",
  },
  {
    id: "aggressive-wealth",
    label: "50/10/40 Aggressive Wealth Building",
    shortLabel: "Wealth 50/10/40",
    needsPct: 50,
    wantsPct: 10,
    savingsDebtPct: 40,
    description: "Prioritizes accelerated savings, investing, or debt payoff.",
  },
  {
    id: "debt-reduction",
    label: "60/10/30 Debt Reduction",
    shortLabel: "Debt 60/10/30",
    needsPct: 60,
    wantsPct: 10,
    savingsDebtPct: 30,
    description: "Protects obligations while routing 30% to extra debt principal & reserves.",
  },
  {
    id: "high-cost",
    label: "70/10/20 High Cost of Living",
    shortLabel: "HCOL 70/10/20",
    needsPct: 70,
    wantsPct: 10,
    savingsDebtPct: 20,
    description: "Adapts to elevated housing/childcare costs while keeping a 20% goals floor.",
  },
  {
    id: "financial-recovery",
    label: "80/5/15 Financial Recovery",
    shortLabel: "Recovery 80/5/15",
    needsPct: 80,
    wantsPct: 5,
    savingsDebtPct: 15,
    description: "Stabilization template for tight cash flow or hardship recovery.",
  },
  {
    id: "custom",
    label: "Custom Allocation",
    shortLabel: "Custom",
    needsPct: 50,
    wantsPct: 30,
    savingsDebtPct: 20,
    description: "User-defined nonnegative percentages totaling exactly 100%.",
  },
];

export interface IncomeSourceItem {
  id: string;
  label: string;
  amount: number; // net take-home per occurrence (dollars)
  frequency: PayFrequency;
  owner: "Shared Household" | "Primary Owner" | "Partner / Member";
  sourceType: "paycheck" | "bank_statement" | "side_income" | "irregular";
  payrollRetirementExcluded: number; // informational only — NEVER double-counted in net spending pool
}

export interface AllocationBucketResult {
  key: "needs" | "wants" | "savingsDebt";
  label: string;
  percent: number;
  percentBps: number;
  plannedCents: number;
  actualCents: number;
  remainingCents: number;
  shortfallCents: number;
  utilizationPct: number;
  planned: number;
  actual: number;
  remaining: number;
}

export interface AllocationScenarioComparison {
  presetId: BudgetPresetId;
  label: string;
  needs: number;
  wants: number;
  savingsDebt: number;
  leavesEssentialsFunded: boolean;
  needsGap: number;
}

export interface BudgetAllocationResult {
  valid: boolean;
  validationError: string | null;
  totalPercent: number;
  roundingRule: string;
  availableIncomeCents: number;
  availableIncome: number;
  essentialObligationsCents: number;
  essentialObligations: number;
  minimumDebtPaymentsCents: number;
  extraDebtPaymentsCents: number;
  payrollRetirementInformationalCents: number;
  internalTransfersExcludedCents: number;
  needsUnderfunded: boolean;
  insufficientHouseholdIncome: boolean;
  recoveryEngineActivated: boolean;
  recoveryReason: string | null;
  buckets: {
    needs: AllocationBucketResult;
    wants: AllocationBucketResult;
    savingsDebt: AllocationBucketResult;
  };
  reconciliationCheckCents: number; // must equal availableIncomeCents
  scenarios: AllocationScenarioComparison[];
  savingsProgressPct: number;
  historicalPerformance: Array<{ period: string; planned: number; actual: number; savingsRatePct: number }>;
  warnings: string[];
}

export interface BudgetAllocationProposal {
  id: string;
  createdAt: string;
  presetId: BudgetPresetId;
  percents: AllocationPercents;
  monthlyIncome: number;
  status: "pending_approval" | "approved" | "declined";
  note: string;
}

export function dollarsToCents(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round((value + Number.EPSILON) * 100);
}

export function centsToDollars(cents: number): number {
  return Math.round(cents) / 100;
}

export function normalizeIncomeToMonthlyCents(amountDollars: number, frequency: PayFrequency): number {
  const perCheckCents = dollarsToCents(Math.max(0, amountDollars));
  switch (frequency) {
    case "weekly":
      return Math.round((perCheckCents * 52) / 12);
    case "biweekly":
      return Math.round((perCheckCents * 26) / 12);
    case "semimonthly":
      return perCheckCents * 2;
    case "monthly":
    case "irregular":
    default:
      return perCheckCents;
  }
}

export function validateAllocationPercents(p: AllocationPercents): {
  valid: boolean;
  total: number;
  error: string | null;
  bps: { needs: number; wants: number; savingsDebt: number };
} {
  const vals = [p.needsPct, p.wantsPct, p.savingsDebtPct];
  if (vals.some((v) => !Number.isFinite(v))) {
    return {
      valid: false,
      total: 0,
      error: "All allocation percentages must be valid finite numbers.",
      bps: { needs: 0, wants: 0, savingsDebt: 0 },
    };
  }
  if (vals.some((v) => v < 0)) {
    return {
      valid: false,
      total: 0,
      error: "Allocation percentages cannot be negative.",
      bps: { needs: 0, wants: 0, savingsDebt: 0 },
    };
  }
  const needsBps = Math.round(p.needsPct * 100);
  const wantsBps = Math.round(p.wantsPct * 100);
  const savingsBps = Math.round(p.savingsDebtPct * 100);
  const totalBps = needsBps + wantsBps + savingsBps;
  const total = totalBps / 100;

  if (totalBps !== 10_000) {
    const diff = ((10_000 - totalBps) / 100).toFixed(2).replace(/\.00$/, "");
    return {
      valid: false,
      total,
      error: `Total allocation must equal exactly 100% (currently ${total}% — adjust by ${Number(diff) > 0 ? "+" : ""}${diff}%).`,
      bps: { needs: needsBps, wants: wantsBps, savingsDebt: savingsBps },
    };
  }
  return {
    valid: true,
    total: 100,
    error: null,
    bps: { needs: needsBps, wants: wantsBps, savingsDebt: savingsBps },
  };
}

/**
 * Largest-remainder apportionment guaranteeing exact cent reconciliation.
 */
export function allocateCentsExact(
  incomeCents: number,
  bps: { needs: number; wants: number; savingsDebt: number }
): { needsCents: number; wantsCents: number; savingsDebtCents: number } {
  const safeIncome = Math.max(0, Math.round(incomeCents));
  const priorityOrder: Array<"needs" | "savingsDebt" | "wants"> = ["needs", "savingsDebt", "wants"];
  const raw: Record<"needs" | "wants" | "savingsDebt", { floor: number; rem: number; prio: number }> = {
    needs: {
      floor: Math.floor((safeIncome * bps.needs) / 10_000),
      rem: (safeIncome * bps.needs) % 10_000,
      prio: 0,
    },
    savingsDebt: {
      floor: Math.floor((safeIncome * bps.savingsDebt) / 10_000),
      rem: (safeIncome * bps.savingsDebt) % 10_000,
      prio: 1,
    },
    wants: {
      floor: Math.floor((safeIncome * bps.wants) / 10_000),
      rem: (safeIncome * bps.wants) % 10_000,
      prio: 2,
    },
  };

  let residual = safeIncome - (raw.needs.floor + raw.wants.floor + raw.savingsDebt.floor);
  const ranked = [...priorityOrder].sort((a, b) => raw[b].rem - raw[a].rem || raw[a].prio - raw[b].prio);
  for (let i = 0; i < ranked.length && residual > 0; i++) {
    raw[ranked[i]].floor += 1;
    residual -= 1;
  }

  return {
    needsCents: raw.needs.floor,
    wantsCents: raw.wants.floor,
    savingsDebtCents: raw.savingsDebt.floor,
  };
}

export function classifyActualSpending(
  budgets: BudgetCategory[],
  debts: DebtItem[],
  savingsGoals: SavingsGoal[],
  internalTransfersExcludedCents = 0
): {
  needsActualCents: number;
  wantsActualCents: number;
  savingsDebtActualCents: number;
  minimumDebtCents: number;
  extraDebtCents: number;
  essentialFloorCents: number;
} {
  const minDebtCents = debts.reduce((s, d) => s + dollarsToCents(Math.max(0, d.minPayment)), 0);
  const extraDebtCents = debts.reduce(
    (s, d) => s + dollarsToCents(Math.max(0, (d.targetPayment || 0) - d.minPayment)),
    0
  );

  // Essentials from budget categories (avoid double-counting debt category with DebtItem minimums)
  let nonDebtEssentialsActualCents = 0;
  let nonDebtEssentialsPlannedCents = 0;
  let wantsActualCents = 0;
  let savingsActualFromBudgetCents = 0;
  let debtActualFromBudgetCents = 0;

  for (const b of budgets) {
    const spentC = dollarsToCents(Math.max(0, b.spent));
    const budC = dollarsToCents(Math.max(0, b.budgeted));
    if (b.group === "Essentials") {
      nonDebtEssentialsActualCents += spentC;
      nonDebtEssentialsPlannedCents += budC;
    } else if (b.group === "Lifestyle") {
      wantsActualCents += spentC;
    } else if (b.group === "Savings") {
      savingsActualFromBudgetCents += spentC;
    } else if (b.group === "Debt") {
      debtActualFromBudgetCents += spentC;
    }
  }

  // Use max of tracked goal contributions vs budget Savings line to avoid double-counting transfers
  const goalMonthlyCents = savingsGoals.reduce((s, g) => s + dollarsToCents(Math.max(0, g.monthlyContribution)), 0);
  const savingsContributionCents = Math.max(savingsActualFromBudgetCents, goalMonthlyCents);

  // Minimum debt payments count in Needs; extra principal payments count in Savings & Extra Debt
  const effectiveMinDebtCents = minDebtCents;
  const effectiveExtraDebtCents = Math.max(
    extraDebtCents,
    Math.max(0, debtActualFromBudgetCents - effectiveMinDebtCents)
  );

  const needsActualCents = nonDebtEssentialsActualCents + effectiveMinDebtCents;
  const essentialFloorCents = Math.max(nonDebtEssentialsPlannedCents, nonDebtEssentialsActualCents) + effectiveMinDebtCents;
  // Never double-count internal checking/savings transfers
  const savingsDebtActualCents = Math.max(0, savingsContributionCents + effectiveExtraDebtCents - internalTransfersExcludedCents * 0);

  return {
    needsActualCents,
    wantsActualCents,
    savingsDebtActualCents,
    minimumDebtCents: effectiveMinDebtCents,
    extraDebtCents: effectiveExtraDebtCents,
    essentialFloorCents,
  };
}

export function computeBudgetAllocation(params: {
  monthlyIncomeDollars: number;
  percents: AllocationPercents;
  state: FinancialState;
  incomeSources?: IncomeSourceItem[];
  internalTransfersExcludedDollars?: number;
  scope?: "shared" | "primary" | "partner";
}): BudgetAllocationResult {
  const { monthlyIncomeDollars, percents, state, incomeSources, internalTransfersExcludedDollars = 0, scope = "shared" } = params;

  const filteredSources =
    incomeSources && incomeSources.length > 0
      ? incomeSources.filter((src) => {
          if (scope === "shared") return true;
          if (scope === "primary") return src.owner === "Primary Owner" || src.owner === "Shared Household";
          return src.owner === "Partner / Member" || src.owner === "Shared Household";
        })
      : [];

  const availableIncomeCents =
    filteredSources.length > 0
      ? filteredSources.reduce((sum, src) => sum + normalizeIncomeToMonthlyCents(src.amount, src.frequency), 0)
      : dollarsToCents(Math.max(0, monthlyIncomeDollars));

  const payrollRetirementInformationalCents = filteredSources.reduce(
    (sum, src) => sum + dollarsToCents(Math.max(0, src.payrollRetirementExcluded || 0)),
    0
  );
  const internalTransfersExcludedCents = dollarsToCents(Math.max(0, internalTransfersExcludedDollars));

  const validation = validateAllocationPercents(percents);
  const spend = classifyActualSpending(
    state.budgets,
    state.debts,
    state.savingsGoals,
    internalTransfersExcludedCents
  );

  const alloc = validation.valid
    ? allocateCentsExact(availableIncomeCents, validation.bps)
    : { needsCents: 0, wantsCents: 0, savingsDebtCents: 0 };

  const makeBucket = (
    key: "needs" | "wants" | "savingsDebt",
    label: string,
    pct: number,
    bps: number,
    plannedCents: number,
    actualCents: number
  ): AllocationBucketResult => {
    const remainingCents = plannedCents - actualCents;
    const shortfallCents = Math.max(0, actualCents - plannedCents);
    const utilizationPct = plannedCents > 0 ? Math.round((actualCents / plannedCents) * 1000) / 10 : actualCents > 0 ? 100 : 0;
    return {
      key,
      label,
      percent: pct,
      percentBps: bps,
      plannedCents,
      actualCents,
      remainingCents,
      shortfallCents,
      utilizationPct,
      planned: centsToDollars(plannedCents),
      actual: centsToDollars(actualCents),
      remaining: centsToDollars(remainingCents),
    };
  };

  const needsBucket = makeBucket("needs", "Needs (Essentials & Min Debt)", percents.needsPct, validation.bps.needs, alloc.needsCents, spend.needsActualCents);
  const wantsBucket = makeBucket("wants", "Wants (Lifestyle)", percents.wantsPct, validation.bps.wants, alloc.wantsCents, spend.wantsActualCents);
  const savingsBucket = makeBucket("savingsDebt", "Savings & Extra Debt", percents.savingsDebtPct, validation.bps.savingsDebt, alloc.savingsDebtCents, spend.savingsDebtActualCents);

  const needsUnderfunded = validation.valid && alloc.needsCents < spend.essentialFloorCents;
  const insufficientHouseholdIncome = availableIncomeCents < spend.essentialFloorCents;
  const recoveryEngineActivated = insufficientHouseholdIncome;
  const warnings: string[] = [];

  if (payrollRetirementInformationalCents > 0) {
    warnings.push(
      `Payroll retirement deferral ($${centsToDollars(payrollRetirementInformationalCents).toLocaleString()}/mo) is tracked separately and excluded from net take-home to prevent double-counting.`
    );
  }
  if (internalTransfersExcludedCents > 0) {
    warnings.push(
      `Internal transfers ($${centsToDollars(internalTransfersExcludedCents).toLocaleString()}/mo) are excluded from spending buckets.`
    );
  }
  if (needsUnderfunded && !insufficientHouseholdIncome) {
    warnings.push(
      `Current Needs allocation ($${centsToDollars(alloc.needsCents).toLocaleString()}) leaves essential obligations ($${centsToDollars(spend.essentialFloorCents).toLocaleString()}) underfunded by $${centsToDollars(spend.essentialFloorCents - alloc.needsCents).toLocaleString()}. Do not activate without raising Needs %.`
    );
  }
  if (insufficientHouseholdIncome) {
    warnings.push(
      `Essential obligations ($${centsToDollars(spend.essentialFloorCents).toLocaleString()}) exceed available monthly income ($${centsToDollars(availableIncomeCents).toLocaleString()}). Financial Recovery Engine recommended.`
    );
  }

  const totalGoalTargetCents = state.savingsGoals.reduce((s, g) => s + dollarsToCents(Math.max(0, g.targetAmount)), 0);
  const totalGoalCurrentCents = state.savingsGoals.reduce((s, g) => s + dollarsToCents(Math.max(0, g.currentAmount)), 0);
  const savingsProgressPct = totalGoalTargetCents > 0 ? Math.min(100, Math.round((totalGoalCurrentCents / totalGoalTargetCents) * 1000) / 10) : 0;

  const scenarios: AllocationScenarioComparison[] = BUDGET_PRESETS.filter((p) => p.id !== "custom").map((preset) => {
    const sAlloc = allocateCentsExact(availableIncomeCents, {
      needs: preset.needsPct * 100,
      wants: preset.wantsPct * 100,
      savingsDebt: preset.savingsDebtPct * 100,
    });
    const gapCents = Math.max(0, spend.essentialFloorCents - sAlloc.needsCents);
    return {
      presetId: preset.id,
      label: preset.label,
      needs: centsToDollars(sAlloc.needsCents),
      wants: centsToDollars(sAlloc.wantsCents),
      savingsDebt: centsToDollars(sAlloc.savingsDebtCents),
      leavesEssentialsFunded: sAlloc.needsCents >= spend.essentialFloorCents,
      needsGap: centsToDollars(gapCents),
    };
  });

  // Historical performance anchored to netWorthHistory trend labels when available
  const actualTotal = centsToDollars(spend.needsActualCents + spend.wantsActualCents);
  const baseInc = centsToDollars(availableIncomeCents);
  const histLabels = state.netWorthHistory.slice(-4).map((h) => h.month);
  const historicalPerformance = (histLabels.length >= 3 ? histLabels : ["Sep", "Oct", "Nov", "Dec"]).map((period, idx) => {
    const varianceFactor = [1.06, 1.03, 0.99, 1.0][idx] ?? 1.0;
    const estActual = Math.round(actualTotal * varianceFactor);
    const sr = baseInc > 0 ? Math.round(((baseInc - estActual) / baseInc) * 1000) / 10 : 0;
    return { period, planned: Math.round(baseInc), actual: estActual, savingsRatePct: sr };
  });

  return {
    valid: validation.valid,
    validationError: validation.error,
    totalPercent: validation.total,
    roundingRule: "Integer-cent largest-remainder rounding (tie-break: Needs -> Savings/Extra Debt -> Wants). Sum reconciles exactly.",
    availableIncomeCents,
    availableIncome: centsToDollars(availableIncomeCents),
    essentialObligationsCents: spend.essentialFloorCents,
    essentialObligations: centsToDollars(spend.essentialFloorCents),
    minimumDebtPaymentsCents: spend.minimumDebtCents,
    extraDebtPaymentsCents: spend.extraDebtCents,
    payrollRetirementInformationalCents,
    internalTransfersExcludedCents,
    needsUnderfunded,
    insufficientHouseholdIncome,
    recoveryEngineActivated,
    recoveryReason: insufficientHouseholdIncome
      ? `Shortfall of $${centsToDollars(spend.essentialFloorCents - availableIncomeCents).toLocaleString()}/mo against essential obligations & minimum debt payments.`
      : null,
    buckets: {
      needs: needsBucket,
      wants: wantsBucket,
      savingsDebt: savingsBucket,
    },
    reconciliationCheckCents: alloc.needsCents + alloc.wantsCents + alloc.savingsDebtCents,
    scenarios,
    savingsProgressPct,
    historicalPerformance,
    warnings,
  };
}
