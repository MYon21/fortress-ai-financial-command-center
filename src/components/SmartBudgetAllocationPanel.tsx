import { useMemo, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Plus,
  ShieldCheck,
  Sliders,
  Sparkles,
  Trash2,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { useFinance } from "../context/FinanceContext";
import { useVoice } from "../context/VoiceContext";
import {
  BUDGET_PRESETS,
  computeBudgetAllocation,
  normalizeIncomeToMonthlyCents,
  centsToDollars,
  type AllocationPercents,
  type BudgetAllocationProposal,
  type BudgetPresetId,
  type IncomeSourceItem,
  type PayFrequency,
} from "../services/budgetAllocationEngine";
import { formatCurrency } from "../utils/formatters";

const ACTIVE_ALLOC_KEY = "fortress_financial_active_budget_allocation_v1";

function loadActiveAllocation(): BudgetAllocationProposal | null {
  try {
    const raw = localStorage.getItem(ACTIVE_ALLOC_KEY);
    return raw ? (JSON.parse(raw) as BudgetAllocationProposal) : null;
  } catch {
    return null;
  }
}

export function SmartBudgetAllocationPanel({ mode = "budget" }: { mode?: "budget" | "paycheck" }) {
  const { state, showNotice, addKanbanTask, setActiveWorkspace } = useFinance();
  const voice = useVoice();
  const privacy = voice.settings.privacyMode;

  const [activeApproved, setActiveApproved] = useState<BudgetAllocationProposal | null>(() => loadActiveAllocation());
  const [presetId, setPresetId] = useState<BudgetPresetId>(activeApproved?.presetId || "standard-50-30-20");
  const [percents, setPercents] = useState<AllocationPercents>(
    activeApproved?.percents || { needsPct: 50, wantsPct: 30, savingsDebtPct: 20 }
  );
  const [monthlyIncome, setMonthlyIncome] = useState<number>(
    activeApproved?.monthlyIncome || state.monthlyIncome || 5000
  );
  const [scope, setScope] = useState<"shared" | "primary" | "partner">("shared");
  const [internalTransfersExcluded, setInternalTransfersExcluded] = useState<number>(0);
  const [showSimulate, setShowSimulate] = useState(false);
  const [showSources, setShowSources] = useState(mode === "paycheck");
  const [showCustomize, setShowCustomize] = useState(true);
  const [pendingApprovalModal, setPendingApprovalModal] = useState(false);

  const [incomeSources, setIncomeSources] = useState<IncomeSourceItem[]>([]);
  const [newSrcLabel, setNewSrcLabel] = useState("");
  const [newSrcAmount, setNewSrcAmount] = useState("");
  const [newSrcFreq, setNewSrcFreq] = useState<PayFrequency>("biweekly");
  const [newSrcOwner, setNewSrcOwner] = useState<IncomeSourceItem["owner"]>("Shared Household");
  const [newSrcType, setNewSrcType] = useState<IncomeSourceItem["sourceType"]>("paycheck");
  const [newSrc401k, setNewSrc401k] = useState("");

  const result = useMemo(
    () =>
      computeBudgetAllocation({
        monthlyIncomeDollars: monthlyIncome,
        percents,
        state,
        incomeSources,
        internalTransfersExcludedDollars: internalTransfersExcluded,
        scope,
      }),
    [incomeSources, internalTransfersExcluded, monthlyIncome, percents, scope, state]
  );

  const handleSelectPreset = (id: BudgetPresetId) => {
    setPresetId(id);
    const preset = BUDGET_PRESETS.find((p) => p.id === id);
    if (preset && id !== "custom") {
      setPercents({
        needsPct: preset.needsPct,
        wantsPct: preset.wantsPct,
        savingsDebtPct: preset.savingsDebtPct,
      });
    }
  };

  const handlePctChange = (key: keyof AllocationPercents, value: number) => {
    const clean = Number.isFinite(value) ? Math.max(0, Math.min(100, value)) : 0;
    setPresetId("custom");
    setPercents((prev) => ({ ...prev, [key]: clean }));
  };

  const handleAddSource = (e: React.FormEvent) => {
    e.preventDefault();
    const amt = Number(newSrcAmount);
    if (!newSrcLabel.trim() || !Number.isFinite(amt) || amt <= 0) return;
    setIncomeSources((prev) => [
      ...prev,
      {
        id: `inc-${Date.now()}`,
        label: newSrcLabel.trim(),
        amount: amt,
        frequency: newSrcFreq,
        owner: newSrcOwner,
        sourceType: newSrcType,
        payrollRetirementExcluded: Math.max(0, Number(newSrc401k) || 0),
      },
    ]);
    setNewSrcLabel("");
    setNewSrcAmount("");
    setNewSrc401k("");
  };

  const handleApproveBudget = async () => {
    if (!result.valid) {
      showNotice(result.validationError || "Allocation must total exactly 100%.");
      return;
    }
    const proposal: BudgetAllocationProposal = {
      id: `alloc-${Date.now()}`,
      createdAt: new Date().toISOString(),
      presetId,
      percents: { ...percents },
      monthlyIncome: result.availableIncome,
      status: "approved",
      note: result.recoveryEngineActivated
        ? "Approved with Financial Recovery warning — essential obligations exceed income."
        : "Approved by household owner.",
    };
    try {
      localStorage.setItem(ACTIVE_ALLOC_KEY, JSON.stringify(proposal));
    } catch {
      // ignore storage issues
    }
    setActiveApproved(proposal);
    setPendingApprovalModal(false);
    showNotice(`Budget allocation approved (${percents.needsPct}/${percents.wantsPct}/${percents.savingsDebtPct}).`);

    if (result.needsUnderfunded || result.recoveryEngineActivated) {
      const title = `Review budget allocation shortfall (${percents.needsPct}/${percents.wantsPct}/${percents.savingsDebtPct})`;
      const exists = state.kanbanTasks.some((t) => t.title.toLowerCase() === title.toLowerCase());
      if (!exists) {
        await addKanbanTask({
          title,
          description: result.warnings.join(" ") || "Essential obligations exceed planned Needs bucket.",
          column: "todo",
          priority: result.recoveryEngineActivated ? "critical" : "high",
          assignee: "Budget Manager",
          dueDate: new Date(Date.now() + 7 * 86_400_000).toISOString().slice(0, 10),
          progress: 0,
          category: "Budget Allocation",
        });
      }
    }
  };

  const handleDiscussWithJarvis = async () => {
    const safeSummary = privacy
      ? `In Private Mode, your allocation split is ${percents.needsPct}% Needs, ${percents.wantsPct}% Wants, and ${percents.savingsDebtPct}% Savings and Extra Debt. ${result.needsUnderfunded ? "Note that Needs appears underfunded relative to obligations." : "Essential obligations are currently covered by this split."}`
      : `Your smart budget allocation targets ${percents.needsPct}% Needs (${formatCurrency(result.buckets.needs.planned)}), ${percents.wantsPct}% Wants (${formatCurrency(result.buckets.wants.planned)}), and ${percents.savingsDebtPct}% Savings and Extra Debt (${formatCurrency(result.buckets.savingsDebt.planned)}) on ${formatCurrency(result.availableIncome)} monthly take-home. ${result.recoveryEngineActivated ? "Essential obligations exceed income, so I recommend reviewing the Financial Recovery Engine." : "Exact cent reconciliation verified."}`;
    setActiveWorkspace("mentor");
    await voice.speakText(safeSummary);
  };

  const isDirty =
    !activeApproved ||
    activeApproved.percents.needsPct !== percents.needsPct ||
    activeApproved.percents.wantsPct !== percents.wantsPct ||
    activeApproved.percents.savingsDebtPct !== percents.savingsDebtPct ||
    Math.abs(activeApproved.monthlyIncome - result.availableIncome) >= 0.01;

  return (
    <section className="fortress-panel-bright corner-bracket rounded-lg p-5 space-y-5">
      {/* Header matching wireframe */}
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#00D9FF]/25 pb-3">
        <div>
          <div className="font-mono-num text-[10px] uppercase tracking-[0.16em] text-[#00D9FF]">
            FORTRESS FINANCIAL | SMART BUDGET ALLOCATION
          </div>
          <h2 className="font-display text-base font-bold tracking-[0.08em] uppercase text-[#EAF6FF] mt-0.5">
            Customizable 50/30/20 Allocation Engine
          </h2>
          <p className="text-[11px] text-[#8194AA] mt-0.5">
            Fixed-precision cent arithmetic · Minimum debt payments in Needs · Extra debt principal in Savings/Goals · Approval required before activating changes
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Household allocation scope"
            value={scope}
            onChange={(e) => setScope(e.target.value as "shared" | "primary" | "partner")}
            className="rounded border border-[#00D9FF]/35 bg-[#050A12] px-2.5 py-1.5 text-xs text-[#EAF6FF]"
          >
            <option value="shared">Shared Household</option>
            <option value="primary">Primary Owner</option>
            <option value="partner">Partner / Member</option>
          </select>

          <select
            aria-label="Budget allocation strategy preset"
            value={presetId}
            onChange={(e) => handleSelectPreset(e.target.value as BudgetPresetId)}
            className="rounded border border-[#00D9FF]/45 bg-[#050A12] px-2.5 py-1.5 text-xs text-[#00D9FF] font-medium"
          >
            {BUDGET_PRESETS.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Income Row */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3 items-end">
        <div className="rounded-md border border-[#00D9FF]/25 bg-[#050A12]/70 p-3">
          <label className="block font-mono-num text-[10px] uppercase tracking-wider text-[#8194AA] mb-1">
            Monthly Take-Home Income {incomeSources.length > 0 ? "(from sources below)" : ""}
          </label>
          {incomeSources.length > 0 ? (
            <div className="font-mono-num text-2xl font-bold text-[#B6FF00]">
              {formatCurrency(result.availableIncome, privacy, 2)}
            </div>
          ) : (
            <input
              type="number"
              min={0}
              step={50}
              aria-label="Monthly take-home income"
              value={monthlyIncome}
              onChange={(e) => setMonthlyIncome(Math.max(0, Number(e.target.value) || 0))}
              className="w-full rounded border border-[#00D9FF]/40 bg-[#081525] px-3 py-1.5 font-mono-num text-lg font-bold text-[#B6FF00]"
            />
          )}
        </div>

        <div className="rounded-md border border-[#00D9FF]/20 bg-[#050A12]/70 p-3">
          <label className="block font-mono-num text-[10px] uppercase tracking-wider text-[#8194AA] mb-1">
            Excluded Internal Transfers ($/mo)
          </label>
          <input
            type="number"
            min={0}
            step={25}
            aria-label="Excluded internal savings transfers"
            value={internalTransfersExcluded}
            onChange={(e) => setInternalTransfersExcluded(Math.max(0, Number(e.target.value) || 0))}
            className="w-full rounded border border-[#00D9FF]/30 bg-[#081525] px-3 py-1.5 font-mono-num text-sm text-[#EAF6FF]"
          />
          <p className="text-[10px] text-[#8194AA] mt-1">Prevents double-counting transfers between accounts.</p>
        </div>

        <div className="rounded-md border border-[#00D9FF]/20 bg-[#050A12]/70 p-3 flex flex-col justify-between">
          <div className="font-mono-num text-[10px] uppercase tracking-wider text-[#8194AA]">
            Active Approved Template
          </div>
          <div className="font-mono-num text-sm font-bold text-[#EAF6FF] mt-1">
            {activeApproved
              ? `${activeApproved.percents.needsPct}/${activeApproved.percents.wantsPct}/${activeApproved.percents.savingsDebtPct}`
              : "None yet (drafting)"}
          </div>
          <button
            type="button"
            onClick={() => setShowSources((v) => !v)}
            className="text-left text-[11px] text-[#00D9FF] hover:underline mt-1 cursor-pointer"
          >
            {showSources ? "Hide" : "Manage"} multiple income sources ({incomeSources.length})
          </button>
        </div>
      </div>

      {/* Multi-Source Income Normalizer */}
      {showSources && (
        <div className="rounded-md border border-[#00D9FF]/25 bg-[#050A12]/80 p-3.5 space-y-3">
          <div className="text-xs font-semibold text-[#EAF6FF]">
            Multi-Source Paycheck &amp; Irregular Income Normalizer
          </div>
          {incomeSources.length > 0 && (
            <div className="space-y-1.5">
              {incomeSources.map((src) => {
                const monthlyNorm = centsToDollars(normalizeIncomeToMonthlyCents(src.amount, src.frequency));
                return (
                  <div
                    key={src.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded border border-[#00D9FF]/20 bg-[#081525]/80 px-3 py-2 text-xs"
                  >
                    <div>
                      <span className="font-semibold text-[#EAF6FF]">{src.label}</span>
                      <span className="ml-2 text-[#8194AA]">
                        {src.frequency} · {src.owner} · {src.sourceType.replace("_", " ")}
                      </span>
                      {src.payrollRetirementExcluded > 0 && (
                        <span className="ml-2 text-[#FFD166]">
                          (401k {formatCurrency(src.payrollRetirementExcluded, privacy)}/mo excluded from spending)
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-3 font-mono-num">
                      <span className="text-[#B6FF00]">{formatCurrency(monthlyNorm, privacy, 2)}/mo</span>
                      <button
                        type="button"
                        onClick={() => setIncomeSources((prev) => prev.filter((x) => x.id !== src.id))}
                        className="text-[#FF355E] hover:opacity-80 cursor-pointer"
                        aria-label={`Remove ${src.label}`}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          <form onSubmit={handleAddSource} className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-6 gap-2 items-end">
            <input
              type="text"
              placeholder="Income label (e.g. Primary Job)"
              value={newSrcLabel}
              onChange={(e) => setNewSrcLabel(e.target.value)}
              className="sm:col-span-2 md:col-span-1 rounded border border-[#00D9FF]/30 bg-[#081525] px-2.5 py-1.5 text-xs text-[#EAF6FF]"
            />
            <input
              type="number"
              min={0}
              step={10}
              placeholder="Net $ per check"
              value={newSrcAmount}
              onChange={(e) => setNewSrcAmount(e.target.value)}
              className="rounded border border-[#00D9FF]/30 bg-[#081525] px-2.5 py-1.5 text-xs font-mono-num text-[#EAF6FF]"
            />
            <select
              value={newSrcFreq}
              onChange={(e) => setNewSrcFreq(e.target.value as PayFrequency)}
              className="rounded border border-[#00D9FF]/30 bg-[#081525] px-2 py-1.5 text-xs text-[#EAF6FF]"
            >
              <option value="weekly">Weekly (×52÷12)</option>
              <option value="biweekly">Biweekly (×26÷12)</option>
              <option value="semimonthly">Semimonthly (×2)</option>
              <option value="monthly">Monthly</option>
              <option value="irregular">Irregular (Monthly Avg)</option>
            </select>
            <select
              value={newSrcOwner}
              onChange={(e) => setNewSrcOwner(e.target.value as IncomeSourceItem["owner"])}
              className="rounded border border-[#00D9FF]/30 bg-[#081525] px-2 py-1.5 text-xs text-[#EAF6FF]"
            >
              <option value="Shared Household">Shared Household</option>
              <option value="Primary Owner">Primary Owner</option>
              <option value="Partner / Member">Partner / Member</option>
            </select>
            <select
              value={newSrcType}
              onChange={(e) => setNewSrcType(e.target.value as IncomeSourceItem["sourceType"])}
              className="rounded border border-[#00D9FF]/30 bg-[#081525] px-2 py-1.5 text-xs text-[#EAF6FF]"
            >
              <option value="paycheck">Paycheck</option>
              <option value="bank_statement">Imported Statement</option>
              <option value="side_income">Side Income</option>
              <option value="irregular">Irregular</option>
            </select>
            <div className="flex gap-1.5">
              <input
                type="number"
                min={0}
                placeholder="401k $"
                title="Payroll retirement deferral excluded to avoid double counting"
                value={newSrc401k}
                onChange={(e) => setNewSrc401k(e.target.value)}
                className="w-20 rounded border border-[#00D9FF]/30 bg-[#081525] px-2 py-1.5 text-xs font-mono-num text-[#FFD166]"
              />
              <button
                type="submit"
                className="flex items-center gap-1 rounded bg-[#00D9FF] px-3 py-1.5 text-xs font-semibold text-[#050A12] cursor-pointer shrink-0"
              >
                <Plus className="h-3.5 w-3.5" />
                Add
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Warnings / Financial Recovery Activation */}
      {(result.recoveryEngineActivated || result.warnings.length > 0 || !result.valid) && (
        <div
          className={`rounded-md border p-3 text-xs space-y-1 ${
            result.recoveryEngineActivated || !result.valid
              ? "border-[#FF355E]/60 bg-[#FF355E]/10 text-[#FFD6DF]"
              : "border-[#FFD166]/45 bg-[#FFD166]/10 text-[#FFE8B0]"
          }`}
        >
          {!result.valid && <div className="font-semibold flex items-center gap-1.5"><AlertTriangle className="h-4 w-4" />{result.validationError}</div>}
          {result.recoveryEngineActivated && (
            <div className="font-semibold flex flex-wrap items-center justify-between gap-2">
              <span className="flex items-center gap-1.5">
                <AlertTriangle className="h-4 w-4 text-[#FF355E]" />
                Financial Recovery Engine Activated — {result.recoveryReason}
              </span>
              <button
                type="button"
                onClick={() => setActiveWorkspace("early-warning")}
                className="rounded border border-[#FF355E]/70 px-2.5 py-1 text-[11px] hover:bg-[#FF355E]/20 cursor-pointer"
              >
                Open Recovery Plan
              </button>
            </div>
          )}
          {result.warnings.map((w) => (
            <div key={w}>• {w}</div>
          ))}
        </div>
      )}

      {/* Sliders & Numeric Inputs */}
      {showCustomize && (
        <div className="space-y-3">
          {([
            { key: "needsPct" as const, bucket: result.buckets.needs, title: "NEEDS (Essentials & Minimum Debt)", color: "#00D9FF" },
            { key: "wantsPct" as const, bucket: result.buckets.wants, title: "WANTS (Lifestyle)", color: "#8B5CF6" },
            { key: "savingsDebtPct" as const, bucket: result.buckets.savingsDebt, title: "SAVINGS / EXTRA DEBT REPAYMENT", color: "#B6FF00" },
          ]).map((row) => (
            <div key={row.key} className="rounded-md border border-[#00D9FF]/20 bg-[#050A12]/65 p-3.5 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-display text-xs font-bold tracking-wider uppercase text-[#EAF6FF]">
                  {row.title}
                </span>
                <div className="flex items-center gap-3 font-mono-num">
                  <div className="flex items-center gap-1">
                    <input
                      type="number"
                      min={0}
                      max={100}
                      step={0.5}
                      aria-label={`${row.title} percentage`}
                      value={percents[row.key]}
                      onChange={(e) => handlePctChange(row.key, Number(e.target.value))}
                      className="w-16 rounded border border-[#00D9FF]/40 bg-[#081525] px-2 py-1 text-right text-xs text-[#EAF6FF]"
                    />
                    <span className="text-xs text-[#8194AA]">%</span>
                  </div>
                  <span className="text-sm font-bold min-w-[96px] text-right" style={{ color: row.color }}>
                    {formatCurrency(row.bucket.planned, privacy, 2)}
                  </span>
                </div>
              </div>
              <input
                type="range"
                min={0}
                max={100}
                step={0.5}
                value={percents[row.key]}
                onChange={(e) => handlePctChange(row.key, Number(e.target.value))}
                className="w-full accent-[#00D9FF] cursor-pointer"
                aria-label={`${row.title} slider`}
              />
            </div>
          ))}

          <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono-num px-1">
            <span className={result.valid ? "text-[#B6FF00]" : "text-[#FF355E]"}>
              TOTAL ALLOCATION: {result.totalPercent}%{" "}
              {result.valid
                ? `— Exact reconciliation verified (${formatCurrency(centsToDollars(result.reconciliationCheckCents), privacy, 2)})`
                : "— Must equal exactly 100%"}
            </span>
            <span className="text-[10px] text-[#8194AA]">{result.roundingRule}</span>
          </div>
        </div>
      )}

      {/* Planned vs Actual Table + Historical Performance */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-7 overflow-x-auto rounded-md border border-[#00D9FF]/20 bg-[#050A12]/65 p-3">
          <div className="font-display text-xs uppercase tracking-wider text-[#00D9FF] mb-2">
            Planned vs Actual Spending
          </div>
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-[#00D9FF]/20 text-[10px] font-mono-num uppercase text-[#8194AA]">
                <th className="py-2 text-left">Category</th>
                <th className="py-2 text-right">Planned</th>
                <th className="py-2 text-right">Actual</th>
                <th className="py-2 text-right">Remaining</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#00D9FF]/10 font-mono-num">
              {[result.buckets.needs, result.buckets.wants, result.buckets.savingsDebt].map((b) => (
                <tr key={b.key}>
                  <td className="py-2 font-sans text-[#EAF6FF]">{b.label}</td>
                  <td className="py-2 text-right text-[#00D9FF]">{formatCurrency(b.planned, privacy, 2)}</td>
                  <td className="py-2 text-right text-[#FFD166]">{formatCurrency(b.actual, privacy, 2)}</td>
                  <td className={`py-2 text-right font-semibold ${b.remaining >= 0 ? "text-[#B6FF00]" : "text-[#FF355E]"}`}>
                    {formatCurrency(b.remaining, privacy, 2)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>

          <div className="mt-3 pt-3 border-t border-[#00D9FF]/15 space-y-1">
            <div className="flex justify-between text-[11px] font-mono-num">
              <span className="text-[#8194AA]">Savings Goals Progress</span>
              <span className="text-[#B6FF00]">{result.savingsProgressPct}%</span>
            </div>
            <div className="h-1.5 w-full rounded-full bg-[#081525] overflow-hidden">
              <div className="h-full bg-[#B6FF00]" style={{ width: `${result.savingsProgressPct}%` }} />
            </div>
            <p className="text-[10px] text-[#8194AA] pt-1">
              Minimum debt payments ({formatCurrency(centsToDollars(result.minimumDebtPaymentsCents), privacy)}) are classified inside Needs; extra principal ({formatCurrency(centsToDollars(result.extraDebtPaymentsCents), privacy)}) counts in Savings &amp; Extra Debt.
            </p>
          </div>
        </div>

        <div className="lg:col-span-5 rounded-md border border-[#00D9FF]/20 bg-[#050A12]/65 p-3 min-w-0">
          <div className="font-display text-xs uppercase tracking-wider text-[#00D9FF] mb-2">
            Historical Performance
          </div>
          <div className="h-[190px] w-full min-w-0">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={result.historicalPerformance}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(0,217,255,0.12)" />
                <XAxis dataKey="period" stroke="#8194AA" fontSize={10} />
                <YAxis stroke="#8194AA" fontSize={10} />
                <Tooltip contentStyle={{ backgroundColor: "#081525", border: "1px solid #00D9FF", fontSize: 11 }} />
                <Bar dataKey="planned" name="Income" fill="#007BFF" radius={[3, 3, 0, 0]} />
                <Bar dataKey="actual" name="Actual Outflow" fill="#00D9FF" radius={[3, 3, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Alternative Scenarios */}
      {showSimulate && (
        <div className="rounded-md border border-[#FFD166]/35 bg-[#050A12]/75 p-3 space-y-2 overflow-x-auto">
          <div className="font-display text-xs uppercase tracking-wider text-[#FFD166]">
            Alternative Allocation Scenarios (Exact Cent Comparison)
          </div>
          <table className="w-full text-xs font-mono-num">
            <thead>
              <tr className="border-b border-[#FFD166]/20 text-[10px] text-[#8194AA] uppercase">
                <th className="py-1.5 text-left font-sans">Template</th>
                <th className="py-1.5 text-right">Needs</th>
                <th className="py-1.5 text-right">Wants</th>
                <th className="py-1.5 text-right">Savings/Debt</th>
                <th className="py-1.5 text-right">Essentials Check</th>
                <th className="py-1.5 text-right" />
              </tr>
            </thead>
            <tbody className="divide-y divide-[#00D9FF]/10">
              {result.scenarios.map((s) => (
                <tr key={s.presetId}>
                  <td className="py-1.5 font-sans text-[#EAF6FF]">{s.label}</td>
                  <td className="py-1.5 text-right text-[#00D9FF]">{formatCurrency(s.needs, privacy, 2)}</td>
                  <td className="py-1.5 text-right text-[#8B5CF6]">{formatCurrency(s.wants, privacy, 2)}</td>
                  <td className="py-1.5 text-right text-[#B6FF00]">{formatCurrency(s.savingsDebt, privacy, 2)}</td>
                  <td className={`py-1.5 text-right ${s.leavesEssentialsFunded ? "text-[#B6FF00]" : "text-[#FF355E]"}`}>
                    {s.leavesEssentialsFunded ? "Covered" : `Short ${formatCurrency(s.needsGap, privacy)}`}
                  </td>
                  <td className="py-1.5 text-right">
                    <button
                      type="button"
                      onClick={() => handleSelectPreset(s.presetId)}
                      className="rounded border border-[#00D9FF]/45 px-2 py-0.5 text-[10px] text-[#00D9FF] hover:bg-[#00D9FF]/15 cursor-pointer"
                    >
                      Apply
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Action Buttons matching wireframe */}
      <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#00D9FF]/20">
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setShowCustomize((v) => !v)}
            className="flex items-center gap-1.5 rounded border border-[#00D9FF]/50 px-3.5 py-2 text-xs font-semibold text-[#00D9FF] hover:bg-[#00D9FF]/15 cursor-pointer"
          >
            <Sliders className="h-3.5 w-3.5" />
            CUSTOMIZE
          </button>
          <button
            type="button"
            onClick={() => setShowSimulate((v) => !v)}
            className="flex items-center gap-1.5 rounded border border-[#FFD166]/55 px-3.5 py-2 text-xs font-semibold text-[#FFD166] hover:bg-[#FFD166]/10 cursor-pointer"
          >
            SIMULATE
          </button>
          <button
            type="button"
            onClick={() => void handleDiscussWithJarvis()}
            className="flex items-center gap-1.5 rounded border border-[#8B5CF6]/60 px-3.5 py-2 text-xs font-semibold text-[#C4B5FD] hover:bg-[#8B5CF6]/15 cursor-pointer"
          >
            <Sparkles className="h-3.5 w-3.5" />
            DISCUSS WITH J.A.R.V.I.S.
          </button>
        </div>

        <button
          type="button"
          disabled={!result.valid || !isDirty}
          onClick={() => setPendingApprovalModal(true)}
          className="flex items-center gap-1.5 rounded bg-[#B6FF00] px-4 py-2 text-xs font-bold text-[#050A12] disabled:opacity-45 cursor-pointer"
        >
          <CheckCircle2 className="h-3.5 w-3.5" />
          {isDirty ? "APPROVE BUDGET" : "BUDGET APPROVED"}
        </button>
      </div>

      {/* Explicit Approval Modal */}
      {pendingApprovalModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4" role="dialog" aria-modal="true" aria-label="Approve Budget Allocation">
          <div className="w-full max-w-md max-h-[90dvh] overflow-y-auto rounded-lg border border-[#00D9FF]/60 bg-[#081525] p-5 space-y-3 shadow-2xl">
            <div className="flex items-center gap-2 text-[#00D9FF]">
              <ShieldCheck className="h-5 w-5" />
              <h3 className="font-display text-sm font-bold uppercase tracking-wider">Confirm Active Budget Change</h3>
            </div>
            <p className="text-xs text-[#EAF6FF]/90">
              Activate <strong>{percents.needsPct}% Needs / {percents.wantsPct}% Wants / {percents.savingsDebtPct}% Savings &amp; Extra Debt</strong> on{" "}
              <span className="font-mono-num text-[#B6FF00]">{formatCurrency(result.availableIncome, privacy, 2)}</span> monthly take-home?
            </p>
            {result.needsUnderfunded && (
              <div className="rounded border border-[#FF355E]/55 bg-[#FF355E]/10 p-2.5 text-[11px] text-[#FFD6DF]">
                Warning: Essential obligations exceed the proposed Needs bucket. Consider selecting High Cost of Living (70/10/20) or Financial Recovery (80/5/15).
              </div>
            )}
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setPendingApprovalModal(false)}
                className="rounded border border-[#00D9FF]/35 px-3 py-1.5 text-xs text-[#8194AA] hover:text-[#EAF6FF] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void handleApproveBudget()}
                className="rounded bg-[#B6FF00] px-4 py-1.5 text-xs font-bold text-[#050A12] cursor-pointer"
              >
                Confirm &amp; Activate
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
