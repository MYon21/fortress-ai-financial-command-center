import type { FinancialState } from "../types/finance";

export function formatCurrency(value: number, privacyMode = false, maximumFractionDigits = 0): string {
  if (privacyMode) return "$••••";
  const sign = value < 0 ? "-" : "";
  const abs = Math.abs(value);
  return `${sign}$${abs.toLocaleString("en-US", {
    minimumFractionDigits: maximumFractionDigits,
    maximumFractionDigits,
  })}`;
}

export function formatSignedCurrency(value: number, privacyMode = false): string {
  if (privacyMode) return "$••••";
  const prefix = value > 0 ? "+" : value < 0 ? "-" : "";
  return `${prefix}$${Math.abs(value).toLocaleString("en-US", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  })}`;
}

export function computeFinancialTotals(state: FinancialState) {
  const assets = state.accounts
    .filter((a) => a.balance > 0)
    .reduce((sum, a) => sum + a.balance, 0);
  const liabilities = state.accounts
    .filter((a) => a.balance < 0)
    .reduce((sum, a) => sum + Math.abs(a.balance), 0);
  const netWorth = assets - liabilities;
  const cashFlow = state.monthlyIncome - state.monthlyExpenses;
  const savingsRate = state.monthlyIncome > 0 ? Math.round((cashFlow / state.monthlyIncome) * 100) : 0;

  const liquidCash = state.accounts
    .filter((a) => a.type === "checking" || a.type === "savings")
    .reduce((sum, a) => sum + Math.max(0, a.balance), 0);
  const runwayMonths = state.monthlyExpenses > 0 ? Number((liquidCash / state.monthlyExpenses).toFixed(1)) : 0;

  // Transparent composite health score (0–100) grounded in fictional fixture math
  const savingsScore = Math.min(30, Math.max(0, savingsRate * 0.9));
  const runwayScore = Math.min(25, (runwayMonths / 6) * 25);
  const creditScoreComponent = Math.min(25, Math.max(0, ((state.creditScore - 500) / 350) * 25));
  const debtToAssetRatio = assets > 0 ? liabilities / assets : 1;
  const dtaScore = Math.max(0, Math.min(20, (1 - Math.min(debtToAssetRatio, 1)) * 20));
  const healthScore = Math.round(savingsScore + runwayScore + creditScoreComponent + dtaScore);

  return {
    assets,
    liabilities,
    netWorth,
    cashFlow,
    savingsRate,
    liquidCash,
    runwayMonths,
    healthScore,
  };
}

export function buildFinancialSnapshotText(state: FinancialState): string {
  const totals = computeFinancialTotals(state);
  const openAlerts = state.riskAlerts.filter((a) => !a.resolved).length;
  const pendingApprovals = state.approvals.filter((a) => a.status === "pending").length;
  const goalSummary = state.savingsGoals
    .map((g) => `${g.name}: $${g.currentAmount}/$${g.targetAmount}`)
    .join("; ");

  return [
    `Household: ${state.householdName}`,
    `Net Worth: $${totals.netWorth.toLocaleString()} (Assets $${totals.assets.toLocaleString()}, Liabilities $${totals.liabilities.toLocaleString()})`,
    `Monthly Income: $${state.monthlyIncome.toLocaleString()} | Expenses: $${state.monthlyExpenses.toLocaleString()} | Cash Flow: $${totals.cashFlow.toLocaleString()} (${totals.savingsRate}% savings rate)`,
    `Liquid Runway: ${totals.runwayMonths} months | Credit Score: ${state.creditScore} | Health Score: ${totals.healthScore}/100`,
    `Active Risk Alerts: ${openAlerts} | Pending Approvals: ${pendingApprovals}`,
    `Savings Goals: ${goalSummary}`,
  ].join("\n");
}

export function exportTransactionsCsv(state: FinancialState): string {
  const header = "Date,Merchant,Category,Account,Amount,Status,Notes";
  const rows = state.transactions.map((t) => {
    const acc = state.accounts.find((a) => a.id === t.accountId)?.name || t.accountId;
    const safe = (v: string) => `"${v.replace(/"/g, '""')}"`;
    return [t.date, safe(t.merchant), safe(t.category), safe(acc), t.amount.toFixed(2), t.status, safe(t.notes || "")].join(",");
  });
  return [header, ...rows].join("\n");
}
