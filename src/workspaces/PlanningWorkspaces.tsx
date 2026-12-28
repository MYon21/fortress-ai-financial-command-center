import { useMemo, useState } from "react";
import { AlertTriangle, CheckCircle2, Plus } from "lucide-react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { useFinance } from "../context/FinanceContext";
import { useVoice } from "../context/VoiceContext";
import { formatCurrency } from "../utils/formatters";
import { GoalDependencyPanel, OptimizationEnginePanel, RecoveryEnginePanel } from "../components/IntelligencePanels";
import { SmartBudgetAllocationPanel } from "../components/SmartBudgetAllocationPanel";
import { CreditIntelligenceCenter } from "./CreditIntelligenceCenter";
import {
  FinancialImportExportToolbar,
  type NormalizedImportPayload,
} from "../components/FinancialImportExportToolbar";
import { buildModuleExportCsv } from "../services/universalCsvEngine";

export function DebtWorkspace() {
  const { state, showNotice } = useFinance();
  const { settings } = useVoice();
  const privacy = settings.privacyMode;

  const [strategy, setStrategy] = useState<"avalanche" | "snowball">("avalanche");
  const [extraMonthly, setExtraMonthly] = useState(400);

  const orderedDebts = useMemo(() => {
    const copy = [...state.debts];
    return strategy === "avalanche"
      ? copy.sort((a, b) => b.apr - a.apr)
      : copy.sort((a, b) => a.balance - b.balance);
  }, [state.debts, strategy]);

  const nonMortgage = state.debts.filter((d) => d.type !== "mortgage");
  const projection = useMemo(() => {
    let balances = nonMortgage.map((d) => ({ ...d }));
    const points: Array<{ month: string; balance: number }> = [];
    let totalInterest = 0;

    for (let m = 0; m <= 60; m++) {
      const sum = balances.reduce((s, d) => s + Math.max(0, d.balance), 0);
      if (m % 3 === 0) points.push({ month: `M${m}`, balance: Math.round(sum) });
      if (sum <= 0) break;

      let extra = extraMonthly;
      const sorted =
        strategy === "avalanche"
          ? [...balances].sort((a, b) => b.apr - a.apr)
          : [...balances].sort((a, b) => a.balance - b.balance);

      for (const d of sorted) {
        if (d.balance <= 0) continue;
        const interest = (d.balance * (d.apr / 100)) / 12;
        totalInterest += interest;
        d.balance += interest;
        const pay = Math.min(d.balance, d.minPayment + extra);
        d.balance -= pay;
        extra = Math.max(0, extra - (pay - d.minPayment));
      }
    }
    const payoffMonths = points.length > 0 ? (points.length - 1) * 3 : 0;
    return { points, totalInterest: Math.round(totalInterest), payoffMonths };
  }, [nonMortgage, strategy, extraMonthly]);

  const totalDebt = state.debts.reduce((s, d) => s + d.balance, 0);

  return (
    <div className="space-y-4">
      <div className="fortress-panel rounded-lg p-4 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-lg font-bold tracking-[0.12em] uppercase text-[#EAF6FF]">
            Debt Management
          </h1>
          <p className="text-xs text-[#8194AA] mt-0.5">Compare Avalanche vs Snowball payoff schedules for consumer debts</p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setStrategy("avalanche")}
            className={`rounded-md px-3.5 py-2 text-xs font-semibold cursor-pointer ${
              strategy === "avalanche" ? "bg-[#00D9FF] text-[#050A12]" : "border border-[#00D9FF]/35 text-[#8194AA]"
            }`}
          >
            Avalanche (Highest APR)
          </button>
          <button
            type="button"
            onClick={() => setStrategy("snowball")}
            className={`rounded-md px-3.5 py-2 text-xs font-semibold cursor-pointer ${
              strategy === "snowball" ? "bg-[#00D9FF] text-[#050A12]" : "border border-[#00D9FF]/35 text-[#8194AA]"
            }`}
          >
            Snowball (Lowest Balance)
          </button>
        </div>
        <FinancialImportExportToolbar
          moduleId="debt"
          onBuildExport={(opts) => buildModuleExportCsv("debt", state, opts)}
          onValidate={() => {
            const highApr = state.debts.filter((d) => d.apr >= 18).length;
            showNotice(`Validated ${state.debts.length} debt accounts · ${highApr} account(s) at 18%+ APR.`);
          }}
        />
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
        <div className="fortress-panel rounded-lg p-4">
          <div className="text-[11px] text-[#8194AA]">Total Household Debt (incl. mortgage)</div>
          <div className="font-mono-num text-2xl font-bold text-[#EAF6FF] mt-1">{formatCurrency(totalDebt, privacy)}</div>
        </div>
        <div className="fortress-panel rounded-lg p-4">
          <div className="text-[11px] text-[#8194AA]">Consumer Payoff Horizon</div>
          <div className="font-mono-num text-2xl font-bold text-[#00D9FF] mt-1">~{projection.payoffMonths} months</div>
        </div>
        <div className="fortress-panel rounded-lg p-4">
          <div className="text-[11px] text-[#8194AA]">Est. Consumer Interest Paid</div>
          <div className="font-mono-num text-2xl font-bold text-[#FFD166] mt-1">{formatCurrency(projection.totalInterest, privacy)}</div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-7 fortress-panel rounded-lg p-4">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <h2 className="font-display text-xs font-bold tracking-wider uppercase text-[#EAF6FF]">
              Consumer Debt Payoff Trajectory
            </h2>
            <label className="flex items-center gap-2 text-xs text-[#8194AA]">
              Extra/mo:
              <input
                type="range"
                min={0}
                max={1500}
                step={50}
                value={extraMonthly}
                onChange={(e) => setExtraMonthly(Number(e.target.value))}
                className="accent-[#00D9FF]"
              />
              <span className="font-mono-num text-[#B6FF00]">{formatCurrency(extraMonthly, privacy)}</span>
            </label>
          </div>
          <div className="h-[260px] sm:h-[290px] w-full min-w-0">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={projection.points}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(0,217,255,0.12)" />
                <XAxis dataKey="month" stroke="#8194AA" fontSize={10} />
                <YAxis stroke="#8194AA" fontSize={10} />
                <Tooltip contentStyle={{ backgroundColor: "#081525", border: "1px solid #00D9FF", fontSize: 12 }} />
                <Area type="monotone" dataKey="balance" stroke="#00D9FF" fill="rgba(0,217,255,0.18)" />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="lg:col-span-5 fortress-panel rounded-lg p-4 space-y-2.5">
          <h2 className="font-display text-xs font-bold tracking-wider uppercase text-[#EAF6FF]">
            Priority Order ({strategy})
          </h2>
          {orderedDebts.map((d, i) => (
            <div key={d.id} className="rounded border border-[#00D9FF]/20 bg-[#050A12]/70 p-3 flex items-center justify-between text-xs">
              <div>
                <div className="font-semibold text-[#EAF6FF]">
                  {i + 1}. {d.name}
                </div>
                <div className="font-mono-num text-[10px] text-[#8194AA]">
                  {d.apr}% APR · Min {formatCurrency(d.minPayment, privacy)}/mo
                </div>
              </div>
              <div className="font-mono-num font-bold text-[#FFD166]">{formatCurrency(d.balance, privacy)}</div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export function SavingsGoalsWorkspace() {
  const { state, contributeToGoal, addSavingsGoal, showNotice } = useFinance();
  const { settings } = useVoice();
  const privacy = settings.privacyMode;

  const [name, setName] = useState("");
  const [target, setTarget] = useState("");

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !Number(target)) return;
    await addSavingsGoal({
      name: name.trim(),
      targetAmount: Number(target),
      currentAmount: 0,
      monthlyContribution: 250,
      targetDate: "2028-01-01",
      priority: "medium",
      color: "#00D9FF",
    });
    setName("");
    setTarget("");
  };

  return (
    <div className="space-y-4">
      <div className="fortress-panel rounded-lg p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-lg font-bold tracking-[0.12em] uppercase text-[#EAF6FF]">
            Savings Goals
          </h1>
          <p className="text-xs text-[#8194AA] mt-0.5">Emergency reserves, sinking funds, and family milestones</p>
        </div>
        <FinancialImportExportToolbar
          moduleId="savings-goals"
          onImportApproved={async (payload: NormalizedImportPayload) => {
            let imported = 0;
            let duplicates = 0;
            const seen = new Set(state.savingsGoals.map((g) => g.name.trim().toLowerCase()));
            for (const row of payload.rows) {
              const goalName = String(row.name || "").trim();
              const targetAmt = Number(row.target_amount);
              if (!goalName || !Number.isFinite(targetAmt) || targetAmt <= 0) continue;
              if (seen.has(goalName.toLowerCase())) {
                duplicates += 1;
                continue;
              }
              seen.add(goalName.toLowerCase());
              const rawPriority = String(row.priority || "medium").toLowerCase();
              const priority: "high" | "medium" | "low" =
                rawPriority === "high" ? "high" : rawPriority === "low" ? "low" : "medium";
              await addSavingsGoal({
                name: goalName,
                targetAmount: targetAmt,
                currentAmount: Math.max(0, Number(row.current_amount ?? 0) || 0),
                monthlyContribution: Math.max(0, Number(row.monthly_contribution ?? 0) || 0),
                targetDate: String(row.target_date || "2028-01-01"),
                priority,
                color: "#00D9FF",
              });
              imported += 1;
            }
            return { imported, duplicates };
          }}
          onBuildExport={(opts) => buildModuleExportCsv("savings-goals", state, opts)}
          onValidate={() => {
            const unfunded = state.savingsGoals.filter((g) => g.currentAmount < g.targetAmount).length;
            showNotice(`Validated ${state.savingsGoals.length} savings goals · ${unfunded} still accumulating.`);
          }}
        />
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {state.savingsGoals.map((g) => {
          const pct = Math.min(100, Math.round((g.currentAmount / g.targetAmount) * 100));
          return (
            <div key={g.id} className="fortress-panel corner-bracket rounded-lg p-4 space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold text-[#EAF6FF]">{g.name}</h2>
                  <div className="font-mono-num text-[11px] text-[#8194AA]">
                    Target {g.targetDate} · +{formatCurrency(g.monthlyContribution, privacy)}/mo
                  </div>
                </div>
                <span className="font-mono-num text-sm font-bold" style={{ color: g.color }}>
                  {pct}%
                </span>
              </div>
              <div className="h-2.5 w-full overflow-hidden rounded-full bg-[#050A12]">
                <div className="h-full rounded-full" style={{ width: `${pct}%`, backgroundColor: g.color }} />
              </div>
              <div className="flex items-center justify-between text-xs font-mono-num">
                <span className="text-[#EAF6FF]">{formatCurrency(g.currentAmount, privacy)}</span>
                <span className="text-[#8194AA]">Goal {formatCurrency(g.targetAmount, privacy)}</span>
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => contributeToGoal(g.id, 250)}
                  className="flex-1 rounded border border-[#00D9FF]/50 py-1.5 text-xs text-[#00D9FF] hover:bg-[#00D9FF]/15 cursor-pointer"
                >
                  + Add $250
                </button>
                <button
                  type="button"
                  onClick={() => contributeToGoal(g.id, 1000)}
                  className="flex-1 rounded bg-[#00D9FF] py-1.5 text-xs font-semibold text-[#050A12] hover:bg-[#3CE4FF] cursor-pointer"
                >
                  + Add $1,000
                </button>
              </div>
            </div>
          );
        })}
      </div>

      <form onSubmit={handleAdd} className="fortress-panel rounded-lg p-4 flex flex-wrap gap-2.5 items-end">
        <div className="flex-1 min-w-0 sm:min-w-[200px]">
          <label className="text-[11px] text-[#8194AA] block mb-1">New Goal Name</label>
          <input
            type="text"
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g., Solar Roof Upgrade"
            className="w-full rounded border border-[#00D9FF]/30 bg-[#050A12] px-3 py-2 text-xs text-[#EAF6FF]"
          />
        </div>
        <div className="w-40">
          <label className="text-[11px] text-[#8194AA] block mb-1">Target ($)</label>
          <input
            type="number"
            required
            value={target}
            onChange={(e) => setTarget(e.target.value)}
            placeholder="12000"
            className="w-full rounded border border-[#00D9FF]/30 bg-[#050A12] px-3 py-2 text-xs text-[#EAF6FF] font-mono-num"
          />
        </div>
        <button
          type="submit"
          className="flex items-center gap-1.5 rounded bg-[#00D9FF] px-4 py-2 text-xs font-semibold text-[#050A12] cursor-pointer"
        >
          <Plus className="h-3.5 w-3.5" />
          Create Goal
        </button>
      </form>

      <GoalDependencyPanel />
    </div>
  );
}

export function CreditWorkspace() {
  const { state } = useFinance();
  const { settings } = useVoice();
  const privacy = settings.privacyMode;

  return (
    <div className="space-y-4">
      <div className="fortress-panel-bright corner-bracket rounded-lg p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-lg font-bold tracking-[0.12em] uppercase text-[#EAF6FF]">
            Credit Management
          </h1>
          <p className="text-xs text-[#8194AA] mt-0.5">Demo credit score profile · No live credit bureau connection</p>
        </div>
        <div className="text-right">
          <div className="font-mono-num text-4xl font-bold text-[#B6FF00]">
            {privacy ? "•••" : state.creditScore}
          </div>
          <div className="font-mono-num text-[11px] text-[#00D9FF]">Very Good (300–850 scale)</div>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
        {state.creditFactors.map((f) => (
          <div key={f.id} className="fortress-panel rounded-lg p-4 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-sm font-semibold text-[#EAF6FF]">{f.label}</span>
              <span className="font-mono-num text-xs text-[#00D9FF]">{f.impact} Impact</span>
            </div>
            <div className="font-mono-num text-2xl font-bold text-[#FFD166]">{f.scoreLabel}</div>
            <div className="text-[11px] text-[#8194AA]">
              Current: {f.currentValue} · Target: {f.targetValue}
            </div>
            <p className="text-xs text-[#EAF6FF]/85 border-t border-[#00D9FF]/15 pt-2">{f.tip}</p>
          </div>
        ))}
      </div>

      <CreditIntelligenceCenter />
    </div>
  );
}

export function PaycheckWorkspace() {
  const { state, showNotice } = useFinance();
  const { settings } = useVoice();
  const privacy = settings.privacyMode;

  const [paycheck, setPaycheck] = useState(state.paycheckAmount);
  const [splits, setSplits] = useState(state.paycheckSplits);
  const totalPct = splits.reduce((s, p) => s + p.percent, 0);

  const updatePct = (id: string, val: number) => {
    setSplits((prev) => prev.map((p) => (p.id === id ? { ...p, percent: val } : p)));
  };

  return (
    <div className="space-y-4">
      <div className="fortress-panel rounded-lg p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-lg font-bold tracking-[0.12em] uppercase text-[#EAF6FF]">
            Paycheck Allocation
          </h1>
          <p className="text-xs text-[#8194AA] mt-0.5">Interactive payday routing splitter</p>
        </div>
        <div className="flex items-center gap-2">
          <span className="text-xs text-[#8194AA]">Net Paycheck ($):</span>
          <input
            type="number"
            value={paycheck}
            onChange={(e) => setPaycheck(Number(e.target.value) || 0)}
            className="w-32 rounded border border-[#00D9FF]/45 bg-[#050A12] px-3 py-1.5 font-mono-num text-sm text-[#00D9FF]"
          />
        </div>
        <FinancialImportExportToolbar
          moduleId="paycheck"
          onImportApproved={async (payload: NormalizedImportPayload) => {
            const validRows = payload.rows
              .map((row, idx) => ({
                id: `csv-split-${Date.now()}-${idx}`,
                label: String(row.label || "").trim(),
                percent: Number(row.percent),
                accountHint: String(row.account_hint || "Primary Account"),
                color: ["#00D9FF", "#B6FF00", "#FFD166", "#8B5CF6", "#38BDF8"][idx % 5],
              }))
              .filter((r) => r.label && Number.isFinite(r.percent) && r.percent >= 0);
            const sum = validRows.reduce((s, r) => s + r.percent, 0);
            if (validRows.length === 0) {
              return { imported: 0, duplicates: 0, summary: "No valid paycheck split rows found." };
            }
            if (Math.abs(sum - 100) > 0.01) {
              showNotice(`Imported ${validRows.length} split(s) totaling ${sum.toFixed(1)}% — please rebalance to 100%.`);
            }
            setSplits(validRows);
            return {
              imported: validRows.length,
              duplicates: 0,
              summary: `Loaded ${validRows.length} paycheck split(s) totaling ${sum.toFixed(1)}%.`,
            };
          }}
          onBuildExport={(opts) => buildModuleExportCsv("paycheck", { ...state, paycheckAmount: paycheck, paycheckSplits: splits }, opts)}
          onValidate={() => {
            showNotice(totalPct === 100 ? "Paycheck allocation is balanced at 100%." : `Allocation totals ${totalPct}% — adjust by ${100 - totalPct}%.`);
          }}
        />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-7 space-y-3">
          {splits.map((s) => (
            <div key={s.id} className="fortress-panel rounded-lg p-4">
              <div className="flex items-center justify-between text-xs mb-2">
                <div>
                  <span className="font-semibold text-[#EAF6FF]">{s.label}</span>
                  <span className="ml-2 text-[#8194AA]">→ {s.accountHint}</span>
                </div>
                <span className="font-mono-num font-bold text-[#FFD166]">
                  {s.percent}% · {formatCurrency((paycheck * s.percent) / 100, privacy)}
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={80}
                value={s.percent}
                onChange={(e) => updatePct(s.id, Number(e.target.value))}
                className="w-full accent-[#00D9FF]"
              />
            </div>
          ))}
          <div className={`text-xs font-mono-num ${totalPct === 100 ? "text-[#B6FF00]" : "text-[#FF355E]"}`}>
            Allocation total: {totalPct}% {totalPct === 100 ? "— Balanced" : `— Adjust by ${100 - totalPct}%`}
          </div>
        </div>

        <div className="lg:col-span-5 fortress-panel rounded-lg p-4 flex flex-col items-center justify-center min-w-0">
          <div className="h-[260px] sm:h-[280px] w-full min-w-0">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie data={splits} dataKey="percent" nameKey="label" innerRadius={65} outerRadius={105} paddingAngle={2}>
                  {splits.map((s) => (
                    <Cell key={s.id} fill={s.color} />
                  ))}
                </Pie>
                <Tooltip contentStyle={{ backgroundColor: "#081525", border: "1px solid #00D9FF", fontSize: 12 }} />
              </PieChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      <SmartBudgetAllocationPanel mode="paycheck" />
    </div>
  );
}

export function EarlyWarningWorkspace() {
  const { state, totals, dataMode, resolveRiskAlert, runBackendRiskScan, setActiveWorkspace } = useFinance();
  const { settings } = useVoice();
  const privacy = settings.privacyMode;

  return (
    <div className="space-y-4">
      <div className="fortress-panel rounded-lg p-4 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-lg font-bold tracking-[0.12em] uppercase text-[#EAF6FF]">
            Financial Early Warning
          </h1>
          <p className="text-xs text-[#8194AA] mt-0.5">Proactive cash flow risk detection and runway thresholds</p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <div className="font-mono-num text-sm">
            Liquid Runway: <span className="text-[#00D9FF] font-bold">{totals.runwayMonths} months</span>
          </div>
          <button
            type="button"
            onClick={() => runBackendRiskScan()}
            className={`rounded-md border px-3 py-1.5 text-xs font-medium cursor-pointer ${
              dataMode === "python-sqlite"
                ? "border-[#00D9FF]/65 bg-[#00D9FF]/15 text-[#00D9FF] hover:bg-[#00D9FF]/25"
                : "border-[#00D9FF]/25 bg-[#050A12] text-[#8194AA] hover:text-[#EAF6FF]"
            }`}
          >
            Run Backend Risk Scan
          </button>
        </div>
      </div>

      <div className="space-y-3">
        {state.riskAlerts.map((alert) => (
          <div
            key={alert.id}
            className="fortress-panel rounded-lg p-4 flex flex-wrap items-center justify-between gap-4"
          >
            <div className="flex items-start gap-3 min-w-0 flex-1">
              {alert.resolved ? (
                <CheckCircle2 className="h-5 w-5 text-[#B6FF00] shrink-0 mt-0.5" />
              ) : (
                <AlertTriangle
                  className={`h-5 w-5 shrink-0 mt-0.5 ${
                    alert.severity === "critical"
                      ? "text-[#FF355E]"
                      : alert.severity === "warning"
                      ? "text-[#FFB020]"
                      : "text-[#00D9FF]"
                  }`}
                />
              )}
              <div>
                <div className={`text-sm font-semibold ${alert.resolved ? "text-[#8194AA] line-through" : "text-[#EAF6FF]"}`}>
                  {alert.title}
                </div>
                <p className="text-xs text-[#8194AA] mt-0.5">{alert.detail}</p>
                <div className="font-mono-num text-[10px] text-[#8194AA] mt-1">
                  {alert.date} · Severity: {alert.severity.toUpperCase()}
                  {alert.amount ? ` · Impact: ${formatCurrency(alert.amount, privacy)}` : ""}
                </div>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setActiveWorkspace(alert.recommendedWorkspace)}
                className="rounded border border-[#00D9FF]/50 px-3 py-1.5 text-xs text-[#00D9FF] hover:bg-[#00D9FF]/15 cursor-pointer"
              >
                Open Workspace
              </button>
              {!alert.resolved && (
                <button
                  type="button"
                  onClick={() => resolveRiskAlert(alert.id)}
                  className="rounded bg-[#00D9FF] px-3 py-1.5 text-xs font-semibold text-[#050A12] cursor-pointer"
                >
                  Acknowledge
                </button>
              )}
            </div>
          </div>
        ))}
      </div>

      <RecoveryEnginePanel />
      <OptimizationEnginePanel />
    </div>
  );
}
