import { useCallback, useEffect, useState, type ReactNode } from "react";
import {
  AlertTriangle,
  Brain,
  CalendarClock,
  ChevronDown,
  ChevronRight,
  FileBarChart2,
  GitBranch,
  KanbanSquare,
  Layers,
  Printer,
  ShieldCheck,
  Sparkles,
  Trash2,
  TrendingDown,
  Wrench,
} from "lucide-react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { useFinance } from "../context/FinanceContext";
import { useVoice } from "../context/VoiceContext";
import { formatCurrency, formatSignedCurrency } from "../utils/formatters";
import {
  computeLocalBudgetProposal,
  computeLocalDataIntegrity,
  computeLocalForecast,
  computeLocalGoalDependencies,
  computeLocalOptimization,
  computeLocalRecovery,
  computeLocalReportCard,
  computeLocalStressTest,
  computeLocalWorkspaces,
  intelligenceApi,
  type BudgetProposalRecord,
  type DataIntegrityReport,
  type FinancialMemoryItem,
  type ForecastCalendarResult,
  type GoalDependencyResult,
  type OptimizationResult,
  type RecoveryPlanResult,
  type ReportCardItem,
  type StressTestInput,
  type StressTestResult,
  type WorkspaceScope,
  type WorkspaceSeparationResult,
} from "../services/advancedIntelligenceClient";

function centsToDollars(cents: number): number {
  return cents / 100;
}

function CollapsiblePanel({
  title,
  subtitle,
  icon,
  badge,
  defaultOpen = false,
  children,
}: {
  title: string;
  subtitle: string;
  icon: ReactNode;
  badge?: ReactNode;
  defaultOpen?: boolean;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <section className="fortress-panel rounded-lg overflow-hidden border border-[#00D9FF]/25">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="w-full flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-left hover:bg-[#00D9FF]/5 transition-colors cursor-pointer"
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="text-[#00D9FF] shrink-0">{open ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}</span>
          <span className="shrink-0">{icon}</span>
          <div className="min-w-0">
            <h2 className="font-display text-xs font-bold tracking-[0.12em] uppercase text-[#EAF6FF] truncate">{title}</h2>
            <p className="text-[11px] text-[#8194AA] truncate">{subtitle}</p>
          </div>
        </div>
        {badge && <div className="shrink-0">{badge}</div>}
      </button>
      {open && <div className="border-t border-[#00D9FF]/15 p-4 space-y-3">{children}</div>}
    </section>
  );
}

// ---------------- 1. Automatic Budget Builder ---------------- //
export function BudgetBuilderPanel() {
  const { state, dataMode, authMember, refreshFromBackend, updateBudgetLimit, showNotice } = useFinance();
  const { settings } = useVoice();
  const privacy = settings.privacyMode;
  const isAdmin = dataMode === "mock-local" || authMember?.role === "admin";

  const [proposals, setProposals] = useState<BudgetProposalRecord[]>([]);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (dataMode === "python-sqlite") {
      try {
        setProposals(await intelligenceApi.listBudgetProposals());
      } catch (err) {
        showNotice(err instanceof Error ? err.message : "Could not load budget proposals.");
      }
    }
  }, [dataMode, showNotice]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleGenerate = async () => {
    setBusy(true);
    try {
      if (dataMode === "python-sqlite") {
        const created = await intelligenceApi.createBudgetProposal(90);
        setProposals((prev) => [created, ...prev]);
        showNotice("Budget proposal created — awaiting admin approval.");
      } else {
        const local = computeLocalBudgetProposal(state);
        setProposals((prev) => [local, ...prev]);
        showNotice("Demo budget proposal drafted. Live budgets are unchanged until approved.");
      }
    } catch (err) {
      showNotice(err instanceof Error ? err.message : "Budget proposal failed.");
    } finally {
      setBusy(false);
    }
  };

  const handleDecide = async (proposal: BudgetProposalRecord, decision: "approved" | "declined") => {
    if (!isAdmin) {
      showNotice("Administrator approval is required to modify active budgets.");
      return;
    }
    setBusy(true);
    try {
      if (dataMode === "python-sqlite") {
        const updated = await intelligenceApi.decideBudgetProposal(proposal.id, decision);
        setProposals((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
        if (decision === "approved") await refreshFromBackend();
      } else {
        setProposals((prev) => prev.map((p) => (p.id === proposal.id ? { ...p, status: decision } : p)));
        if (decision === "approved") {
          for (const item of proposal.items) {
            const match = state.budgets.find((b) => b.name === item.category);
            if (match) await updateBudgetLimit(match.id, Math.round(item.proposed_limit_cents / 100));
          }
        }
      }
      showNotice(decision === "approved" ? "Budget proposal approved and applied." : "Budget proposal declined.");
    } catch (err) {
      showNotice(err instanceof Error ? err.message : "Decision failed.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <CollapsiblePanel
      title="Automatic Budget Builder"
      subtitle="Generates historical spending proposals — active budgets never change without explicit approval"
      icon={<Sparkles className="h-4 w-4 text-[#FFD166]" />}
      badge={
        <span className="font-mono-num text-[10px] text-[#FFD166]">
          {proposals.filter((p) => p.status === "pending").length} Pending
        </span>
      }
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-[#8194AA]">
          Analyzes historical transactions, recurring obligations, and essential floors to draft balanced category envelopes.
        </p>
        <button
          type="button"
          disabled={busy}
          onClick={() => void handleGenerate()}
          className="rounded bg-[#00D9FF] px-3 py-1.5 text-xs font-semibold text-[#050A12] hover:bg-[#3CE4FF] disabled:opacity-50 cursor-pointer"
        >
          {busy ? "Generating..." : "Generate Budget Proposal"}
        </button>
      </div>

      {proposals.length === 0 ? (
        <div className="rounded border border-[#00D9FF]/15 bg-[#050A12]/60 p-3 text-xs text-[#8194AA]">
          No budget proposals drafted yet. Click Generate Budget Proposal to review recommendations safely.
        </div>
      ) : (
        <div className="space-y-3">
          {proposals.slice(0, 3).map((p) => (
            <div key={p.id} className="rounded border border-[#00D9FF]/20 bg-[#050A12]/70 p-3 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="text-xs font-semibold text-[#EAF6FF]">{p.rationale}</div>
                  <div className="font-mono-num text-[10px] text-[#8194AA] mt-0.5">
                    Lookback {p.lookback_days}d · Proposed {formatCurrency(centsToDollars(p.total_proposed_cents), privacy)} vs Current{" "}
                    {formatCurrency(centsToDollars(p.total_current_cents), privacy)}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <span
                    className={`font-mono-num text-[10px] uppercase ${
                      p.status === "approved" ? "text-[#B6FF00]" : p.status === "declined" ? "text-[#FF355E]" : "text-[#FFD166]"
                    }`}
                  >
                    {p.status}
                  </span>
                  {p.status === "pending" && (
                    <>
                      <button
                        type="button"
                        disabled={busy || !isAdmin}
                        onClick={() => void handleDecide(p, "approved")}
                        title={!isAdmin ? "Admin approval required" : "Approve and apply to active budgets"}
                        className="rounded border border-[#B6FF00]/60 px-2.5 py-1 text-[11px] text-[#B6FF00] hover:bg-[#B6FF00]/15 disabled:opacity-40 cursor-pointer"
                      >
                        Approve &amp; Apply
                      </button>
                      <button
                        type="button"
                        disabled={busy || !isAdmin}
                        onClick={() => void handleDecide(p, "declined")}
                        className="rounded border border-[#FF355E]/60 px-2.5 py-1 text-[11px] text-[#FF355E] hover:bg-[#FF355E]/15 disabled:opacity-40 cursor-pointer"
                      >
                        Decline
                      </button>
                    </>
                  )}
                </div>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-[11px] min-w-[540px]">
                  <thead className="text-[10px] uppercase text-[#8194AA] border-b border-[#00D9FF]/15">
                    <tr>
                      <th className="py-1 pr-2">Category</th>
                      <th className="py-1 pr-2 text-right">Current</th>
                      <th className="py-1 pr-2 text-right">Hist Avg</th>
                      <th className="py-1 pr-2 text-right">Proposed</th>
                      <th className="py-1 pr-2 text-right">Delta</th>
                      <th className="py-1">Rationale</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#00D9FF]/10">
                    {p.items.slice(0, 8).map((item) => (
                      <tr key={item.category}>
                        <td className="py-1.5 pr-2 text-[#EAF6FF]">{item.category}</td>
                        <td className="py-1.5 pr-2 text-right font-mono-num text-[#8194AA]">
                          {formatCurrency(centsToDollars(item.current_limit_cents), privacy)}
                        </td>
                        <td className="py-1.5 pr-2 text-right font-mono-num text-[#8194AA]">
                          {formatCurrency(centsToDollars(item.historical_avg_cents), privacy)}
                        </td>
                        <td className="py-1.5 pr-2 text-right font-mono-num text-[#00D9FF]">
                          {formatCurrency(centsToDollars(item.proposed_limit_cents), privacy)}
                        </td>
                        <td className={`py-1.5 pr-2 text-right font-mono-num ${item.delta_cents > 0 ? "text-[#FFB020]" : "text-[#B6FF00]"}`}>
                          {formatSignedCurrency(centsToDollars(item.delta_cents), privacy)}
                        </td>
                        <td className="py-1.5 text-[#8194AA]">{item.note}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ))}
        </div>
      )}
    </CollapsiblePanel>
  );
}

// ---------------- 2. Financial Forecast Calendar ---------------- //
export function ForecastCalendarPanel() {
  const { state, dataMode, showNotice } = useFinance();
  const { settings } = useVoice();
  const privacy = settings.privacyMode;

  const [horizon, setHorizon] = useState<30 | 60 | 90 | 365>(30);
  const [forecast, setForecast] = useState<ForecastCalendarResult | null>(null);

  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        const res =
          dataMode === "python-sqlite"
            ? await intelligenceApi.getForecast(horizon)
            : computeLocalForecast(state, horizon);
        if (active) setForecast(res);
      } catch (err) {
        if (active) showNotice(err instanceof Error ? err.message : "Forecast unavailable.");
      }
    };
    void load();
    return () => {
      active = false;
    };
  }, [dataMode, horizon, state, showNotice]);

  return (
    <CollapsiblePanel
      title="Financial Forecast Calendar"
      subtitle="Projected daily checking + savings balances, upcoming bills, income, and shortage alerts"
      icon={<CalendarClock className="h-4 w-4 text-[#00D9FF]" />}
      defaultOpen
      badge={
        forecast ? (
          <span className={`font-mono-num text-[10px] ${forecast.shortage_count > 0 ? "text-[#FF355E]" : "text-[#B6FF00]"}`}>
            {forecast.shortage_count > 0 ? `${forecast.shortage_count} Shortage Days` : "No Shortages"}
          </span>
        ) : undefined
      }
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-1.5">
          {([30, 60, 90, 365] as const).map((days) => (
            <button
              key={days}
              type="button"
              onClick={() => setHorizon(days)}
              className={`rounded border px-3 py-1 text-xs font-mono-num cursor-pointer ${
                horizon === days
                  ? "border-[#00D9FF] bg-[#00D9FF]/20 text-[#EAF6FF]"
                  : "border-[#00D9FF]/25 text-[#8194AA] hover:text-[#EAF6FF]"
              }`}
            >
              {days === 365 ? "Annual (365d)" : `${days} Days`}
            </button>
          ))}
        </div>
        {forecast && (
          <div className="flex flex-wrap gap-4 font-mono-num text-xs">
            <span>
              <span className="text-[#8194AA]">Low: </span>
              <span className={forecast.lowest_projected_balance_cents < 0 ? "text-[#FF355E] font-bold" : "text-[#FFD166]"}>
                {formatCurrency(centsToDollars(forecast.lowest_projected_balance_cents), privacy)} ({forecast.lowest_balance_date})
              </span>
            </span>
            <span>
              <span className="text-[#8194AA]">End: </span>
              <span className="text-[#00D9FF] font-bold">
                {formatCurrency(centsToDollars(forecast.ending_projected_cash_cents), privacy)}
              </span>
            </span>
          </div>
        )}
      </div>

      {forecast && (
        <>
          <div className="h-[220px] w-full min-w-0">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={forecast.points} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(0,217,255,0.12)" />
                <XAxis dataKey="date" stroke="#8194AA" fontSize={10} tickFormatter={(v) => String(v).slice(5)} />
                <YAxis stroke="#8194AA" fontSize={10} />
                <Tooltip
                  contentStyle={{ backgroundColor: "#081525", border: "1px solid #00D9FF", fontSize: 12 }}
                  formatter={(val) => formatCurrency(Number(val ?? 0), privacy)}
                />
                <ReferenceLine y={0} stroke="#FF355E" strokeDasharray="4 4" />
                <Area type="monotone" dataKey="projected_balance" stroke="#00D9FF" fill="#00D9FF" fillOpacity={0.14} name="Projected Cash" />
              </AreaChart>
            </ResponsiveContainer>
          </div>

          {forecast.shortage_count > 0 && (
            <div className="rounded border border-[#FF355E]/45 bg-[#FF355E]/10 p-2.5 text-xs text-[#EAF6FF] flex items-start gap-2">
              <AlertTriangle className="h-4 w-4 text-[#FF355E] shrink-0 mt-0.5" />
              <div>
                <div className="font-semibold text-[#FF355E]">Projected Cash Shortage Alert</div>
                <div className="text-[#8194AA]">
                  First dip below zero occurs on {forecast.shortage_days[0]?.date} (
                  {formatCurrency(centsToDollars(forecast.shortage_days[0]?.projected_balance_cents || 0), privacy)}).
                </div>
              </div>
            </div>
          )}

          <div className="text-[11px] text-[#8194AA] space-y-0.5 border-t border-[#00D9FF]/15 pt-2">
            {forecast.assumptions.map((a) => (
              <div key={a}>• {a}</div>
            ))}
          </div>
        </>
      )}
    </CollapsiblePanel>
  );
}

// ---------------- 3. Financial Recovery Engine ---------------- //
export function RecoveryEnginePanel() {
  const { state, dataMode, showNotice } = useFinance();
  const { settings } = useVoice();
  const privacy = settings.privacyMode;
  const [plan, setPlan] = useState<RecoveryPlanResult | null>(null);

  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        const res = dataMode === "python-sqlite" ? await intelligenceApi.getRecovery() : computeLocalRecovery(state);
        if (active) setPlan(res);
      } catch (err) {
        if (active) showNotice(err instanceof Error ? err.message : "Recovery analysis unavailable.");
      }
    };
    void load();
    return () => {
      active = false;
    };
  }, [dataMode, state, showNotice]);

  return (
    <CollapsiblePanel
      title="Financial Recovery Engine"
      subtitle="Detects negative cash flow or low runway and builds an essential-first stabilization budget"
      icon={<ShieldCheck className="h-4 w-4 text-[#FFB020]" />}
      badge={
        plan ? (
          <span
            className={`font-mono-num text-[10px] uppercase ${
              plan.status === "hardship" ? "text-[#FF355E]" : plan.status === "watch" ? "text-[#FFB020]" : "text-[#B6FF00]"
            }`}
          >
            {plan.status}
          </span>
        ) : undefined
      }
    >
      {plan && (
        <div className="space-y-3 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 font-mono-num">
            <div className="rounded border border-[#00D9FF]/20 bg-[#050A12] p-2.5">
              <div className="text-[10px] text-[#8194AA] uppercase">Cash Flow</div>
              <div className={plan.monthly_cash_flow_cents < 0 ? "text-[#FF355E] font-bold" : "text-[#B6FF00] font-bold"}>
                {formatSignedCurrency(centsToDollars(plan.monthly_cash_flow_cents), privacy)}/mo
              </div>
            </div>
            <div className="rounded border border-[#00D9FF]/20 bg-[#050A12] p-2.5">
              <div className="text-[10px] text-[#8194AA] uppercase">Runway</div>
              <div className="text-[#00D9FF] font-bold">{plan.runway_months} months</div>
            </div>
            <div className="rounded border border-[#00D9FF]/20 bg-[#050A12] p-2.5">
              <div className="text-[10px] text-[#8194AA] uppercase">Stabilization Relief</div>
              <div className="text-[#FFD166] font-bold">
                {formatCurrency(centsToDollars(plan.potential_monthly_freed_cents), privacy)}/mo
              </div>
            </div>
          </div>

          {plan.hardship_signals.length > 0 && (
            <div className="rounded border border-[#FFB020]/40 bg-[#FFB020]/10 p-2.5 space-y-1">
              {plan.hardship_signals.map((sig) => (
                <div key={sig} className="text-[#FFD166]">• {sig}</div>
              ))}
            </div>
          )}

          <div className="space-y-1.5">
            {plan.prioritized_actions.map((act) => (
              <div key={act.title} className="rounded border border-[#00D9FF]/15 bg-[#050A12]/70 p-2.5">
                <div className="font-semibold text-[#EAF6FF]">
                  <span className="font-mono-num text-[10px] uppercase text-[#00D9FF] mr-2">[{act.priority}]</span>
                  {act.title}
                </div>
                <div className="text-[#8194AA] text-[11px] mt-0.5">{act.detail}</div>
              </div>
            ))}
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-[11px] min-w-[460px]">
              <thead className="text-[10px] uppercase text-[#8194AA] border-b border-[#00D9FF]/15">
                <tr>
                  <th className="py-1 pr-2">Category</th>
                  <th className="py-1 pr-2">Action</th>
                  <th className="py-1 pr-2 text-right">Current</th>
                  <th className="py-1 pr-2 text-right">Stabilized</th>
                  <th className="py-1 text-right">Freed</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#00D9FF]/10">
                {plan.stabilization_budget.map((row) => (
                  <tr key={row.category}>
                    <td className="py-1.5 pr-2 text-[#EAF6FF]">{row.category}</td>
                    <td className={`py-1.5 pr-2 font-mono-num text-[10px] ${row.action === "PROTECT" ? "text-[#B6FF00]" : "text-[#FFB020]"}`}>
                      {row.action}
                    </td>
                    <td className="py-1.5 pr-2 text-right font-mono-num text-[#8194AA]">
                      {formatCurrency(centsToDollars(row.current_limit_cents), privacy)}
                    </td>
                    <td className="py-1.5 pr-2 text-right font-mono-num text-[#00D9FF]">
                      {formatCurrency(centsToDollars(row.stabilization_limit_cents), privacy)}
                    </td>
                    <td className="py-1.5 text-right font-mono-num text-[#FFD166]">
                      {formatCurrency(centsToDollars(row.freed_cents), privacy)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="text-[10px] text-[#8194AA]">{plan.notice}</div>
        </div>
      )}
    </CollapsiblePanel>
  );
}

// ---------------- 4. Financial Optimization Engine ---------------- //
export function OptimizationEnginePanel() {
  const { state, dataMode, showNotice } = useFinance();
  const { settings } = useVoice();
  const privacy = settings.privacyMode;
  const [opt, setOpt] = useState<OptimizationResult | null>(null);

  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        const res = dataMode === "python-sqlite" ? await intelligenceApi.getOptimization() : computeLocalOptimization(state);
        if (active) setOpt(res);
      } catch (err) {
        if (active) showNotice(err instanceof Error ? err.message : "Optimization scan unavailable.");
      }
    };
    void load();
    return () => {
      active = false;
    };
  }, [dataMode, state, showNotice]);

  return (
    <CollapsiblePanel
      title="Financial Optimization Engine"
      subtitle="Identifies avoidable fees, subscriptions, high-APR interest drag, and discretionary savings"
      icon={<Wrench className="h-4 w-4 text-[#B6FF00]" />}
      badge={
        opt ? (
          <span className="font-mono-num text-[10px] text-[#B6FF00]">
            +{formatCurrency(centsToDollars(opt.total_annual_impact_cents), privacy)}/yr
          </span>
        ) : undefined
      }
    >
      {opt && (
        <div className="space-y-2.5 text-xs">
          <div className="flex flex-wrap gap-4 font-mono-num rounded border border-[#B6FF00]/25 bg-[#050A12] p-2.5">
            <span>
              Monthly Potential:{" "}
              <span className="text-[#B6FF00] font-bold">{formatCurrency(centsToDollars(opt.total_monthly_impact_cents), privacy)}</span>
            </span>
            <span>
              Annual Potential:{" "}
              <span className="text-[#FFD166] font-bold">{formatCurrency(centsToDollars(opt.total_annual_impact_cents), privacy)}</span>
            </span>
          </div>
          {opt.opportunities.map((o) => (
            <div key={o.title} className="rounded border border-[#00D9FF]/20 bg-[#050A12]/70 p-2.5 flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0 flex-1">
                <div className="font-semibold text-[#EAF6FF]">{o.title}</div>
                <div className="text-[11px] text-[#8194AA]">{o.detail} · Confidence: {o.confidence}</div>
              </div>
              <div className="font-mono-num text-right shrink-0">
                <div className="text-[#B6FF00] font-bold">{formatCurrency(centsToDollars(o.monthly_impact_cents), privacy)}/mo</div>
                <div className="text-[10px] text-[#FFD166]">{formatCurrency(centsToDollars(o.annual_impact_cents), privacy)}/yr</div>
              </div>
            </div>
          ))}
        </div>
      )}
    </CollapsiblePanel>
  );
}

// ---------------- 5. Financial Data Integrity Center ---------------- //
export function DataIntegrityPanel() {
  const { state, dataMode, showNotice } = useFinance();
  const [report, setReport] = useState<DataIntegrityReport | null>(null);

  const load = useCallback(async () => {
    try {
      const res = dataMode === "python-sqlite" ? await intelligenceApi.getDataIntegrity() : computeLocalDataIntegrity(state);
      setReport(res);
    } catch (err) {
      showNotice(err instanceof Error ? err.message : "Data integrity check failed.");
    }
  }, [dataMode, state, showNotice]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <CollapsiblePanel
      title="Financial Data Integrity Center"
      subtitle="Validation, reconciliation freshness, duplicate detection, transfers, missing info, and lineage"
      icon={<ShieldCheck className="h-4 w-4 text-[#00D9FF]" />}
      badge={
        report ? (
          <span
            className={`font-mono-num text-[10px] uppercase ${
              report.integrity_score >= 90 ? "text-[#B6FF00]" : report.integrity_score >= 65 ? "text-[#FFB020]" : "text-[#FF355E]"
            }`}
          >
            Score {report.integrity_score}/100
          </span>
        ) : undefined
      }
    >
      {report && (
        <div className="space-y-3 text-xs">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 font-mono-num">
            {[
              { label: "Ledger Dup Groups", val: report.summary.ledger_duplicate_groups, bad: report.summary.ledger_duplicate_groups > 0 },
              { label: "Pending Dup Review", val: report.summary.pending_duplicate_candidates, bad: report.summary.pending_duplicate_candidates > 0 },
              { label: "Stale Accounts", val: report.summary.stale_accounts, bad: report.summary.stale_accounts > 0 },
              { label: "Verified Transfers", val: report.summary.verified_transfers, bad: false },
            ].map((k) => (
              <div key={k.label} className="rounded border border-[#00D9FF]/20 bg-[#050A12] p-2">
                <div className="text-[10px] text-[#8194AA] uppercase">{k.label}</div>
                <div className={`text-sm font-bold ${k.bad ? "text-[#FFB020]" : "text-[#B6FF00]"}`}>{k.val}</div>
              </div>
            ))}
          </div>

          {report.missing_information.length > 0 && (
            <div className="rounded border border-[#FFB020]/35 bg-[#FFB020]/8 p-2.5 space-y-1 text-[11px] text-[#FFD166]">
              {report.missing_information.map((m) => (
                <div key={m}>• {m}</div>
              ))}
            </div>
          )}

          {report.lineage.length > 0 && (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-[11px] min-w-[560px]">
                <thead className="text-[10px] uppercase text-[#8194AA] border-b border-[#00D9FF]/15">
                  <tr>
                    <th className="py-1 pr-2">Statement</th>
                    <th className="py-1 pr-2">SHA-256</th>
                    <th className="py-1 pr-2">Status</th>
                    <th className="py-1 pr-2">Reconciliation</th>
                    <th className="py-1 text-right">Linked Rows</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#00D9FF]/10">
                  {report.lineage.map((l) => (
                    <tr key={l.batch_id}>
                      <td className="py-1.5 pr-2 text-[#EAF6FF]">{l.filename}</td>
                      <td className="py-1.5 pr-2 font-mono-num text-[#8194AA]">{l.file_sha256_prefix}</td>
                      <td className="py-1.5 pr-2 font-mono-num text-[#00D9FF]">{l.import_status}</td>
                      <td className="py-1.5 pr-2 font-mono-num text-[#FFD166]">{l.reconciliation_status}</td>
                      <td className="py-1.5 text-right font-mono-num text-[#B6FF00]">{l.linked_transactions}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </CollapsiblePanel>
  );
}

// ---------------- 6. Financial Goal Dependency Engine ---------------- //
export function GoalDependencyPanel() {
  const { state, dataMode, showNotice } = useFinance();
  const { settings } = useVoice();
  const privacy = settings.privacyMode;
  const [data, setData] = useState<GoalDependencyResult | null>(null);

  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        const res = dataMode === "python-sqlite" ? await intelligenceApi.getGoalDependencies() : computeLocalGoalDependencies(state);
        if (active) setData(res);
      } catch (err) {
        if (active) showNotice(err instanceof Error ? err.message : "Goal dependency check failed.");
      }
    };
    void load();
    return () => {
      active = false;
    };
  }, [dataMode, state, showNotice]);

  return (
    <CollapsiblePanel
      title="Goal Dependency &amp; Allocation Engine"
      subtitle="Detects competing commitments and guarantees funds are never double-allocated"
      icon={<GitBranch className="h-4 w-4 text-[#8B5CF6]" />}
      badge={
        data ? (
          <span className={`font-mono-num text-[10px] ${data.over_allocated ? "text-[#FFB020]" : "text-[#B6FF00]"}`}>
            {data.over_allocated ? "Conflict Detected" : "Zero Double-Allocation"}
          </span>
        ) : undefined
      }
    >
      {data && (
        <div className="space-y-3 text-xs">
          <div className="flex flex-wrap gap-4 font-mono-num rounded border border-[#00D9FF]/20 bg-[#050A12] p-2.5">
            <span>
              Available Pool:{" "}
              <span className="text-[#00D9FF] font-bold">{formatCurrency(centsToDollars(data.available_monthly_pool_cents), privacy)}/mo</span>
            </span>
            <span>
              Requested:{" "}
              <span className={data.over_allocated ? "text-[#FFB020] font-bold" : "text-[#EAF6FF]"}>
                {formatCurrency(centsToDollars(data.requested_monthly_total_cents), privacy)}/mo
              </span>
            </span>
            {data.shortfall_cents > 0 && (
              <span className="text-[#FF355E]">
                Shortfall: {formatCurrency(centsToDollars(data.shortfall_cents), privacy)}/mo
              </span>
            )}
          </div>
          <p className="text-[#8194AA]">{data.conflict_summary}</p>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {data.plans.map((p) => (
              <div key={p.name} className="rounded border border-[#00D9FF]/20 bg-[#050A12]/70 p-3 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-[#EAF6FF]">{p.name}</span>
                  <span className="font-mono-num text-[10px] text-[#B6FF00]">
                    {formatCurrency(centsToDollars(p.total_allocated_cents), privacy)} allocated
                  </span>
                </div>
                <div className="space-y-1">
                  {p.allocations.map((a) => (
                    <div key={`${p.name}-${a.goal_id}`} className="flex items-center justify-between text-[11px]">
                      <span className="text-[#8194AA] truncate pr-2">{a.name}</span>
                      <span className="font-mono-num text-[#EAF6FF] shrink-0">
                        {formatCurrency(centsToDollars(a.allocated_cents), privacy)}/mo
                        {a.eta_months !== null ? ` · ~${a.eta_months}m` : ""}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </CollapsiblePanel>
  );
}

// ---------------- 7. Financial Stress Testing ---------------- //
const STRESS_PRESETS: Array<{ label: string; input: StressTestInput }> = [
  { label: "Job Loss (50%, 6m)", input: { label: "Job Loss (50%)", income_loss_pct: 50, emergency_expense_cents: 0, inflation_pct: 0, debt_apr_increase_bps: 0, market_drawdown_pct: 0, duration_months: 6 } },
  { label: "$5k Emergency", input: { label: "$5k Medical/Repair Shock", income_loss_pct: 0, emergency_expense_cents: 500000, inflation_pct: 0, debt_apr_increase_bps: 0, market_drawdown_pct: 0, duration_months: 3 } },
  { label: "Inflation +6%", input: { label: "High Inflation (+6%)", income_loss_pct: 0, emergency_expense_cents: 0, inflation_pct: 6, debt_apr_increase_bps: 150, market_drawdown_pct: 0, duration_months: 6 } },
  { label: "APR +4% Shock", input: { label: "Debt APR +400 bps", income_loss_pct: 0, emergency_expense_cents: 0, inflation_pct: 0, debt_apr_increase_bps: 400, market_drawdown_pct: 0, duration_months: 12 } },
  { label: "Market -25%", input: { label: "Equity Drawdown (-25%)", income_loss_pct: 0, emergency_expense_cents: 0, inflation_pct: 0, debt_apr_increase_bps: 0, market_drawdown_pct: 25, duration_months: 6 } },
];

export function StressTestingPanel() {
  const { state, dataMode, showNotice } = useFinance();
  const { settings } = useVoice();
  const privacy = settings.privacyMode;

  const [input, setInput] = useState<StressTestInput>(STRESS_PRESETS[0].input);
  const [result, setResult] = useState<StressTestResult | null>(null);

  const run = useCallback(
    async (scenario: StressTestInput) => {
      try {
        const res =
          dataMode === "python-sqlite"
            ? await intelligenceApi.runStressTest(scenario)
            : computeLocalStressTest(state, scenario);
        setResult(res);
      } catch (err) {
        showNotice(err instanceof Error ? err.message : "Stress test failed.");
      }
    },
    [dataMode, state, showNotice]
  );

  useEffect(() => {
    void run(input);
  }, [run, input]);

  return (
    <CollapsiblePanel
      title="Financial Stress Testing"
      subtitle="Strictly isolated read-only simulations — never alters live balances, budgets, or debts"
      icon={<TrendingDown className="h-4 w-4 text-[#FF355E]" />}
      badge={<span className="font-mono-num text-[10px] text-[#B6FF00]">ISOLATED · READ-ONLY</span>}
    >
      <div className="flex flex-wrap gap-1.5">
        {STRESS_PRESETS.map((preset) => (
          <button
            key={preset.label}
            type="button"
            onClick={() => setInput(preset.input)}
            className={`rounded border px-2.5 py-1 text-[11px] cursor-pointer ${
              input.label === preset.input.label
                ? "border-[#FF355E] bg-[#FF355E]/15 text-[#EAF6FF]"
                : "border-[#00D9FF]/25 text-[#8194AA] hover:text-[#EAF6FF]"
            }`}
          >
            {preset.label}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
        <label className="space-y-1">
          <div className="flex justify-between text-[#8194AA]">
            <span>Income Loss</span>
            <span className="font-mono-num text-[#EAF6FF]">{input.income_loss_pct}%</span>
          </div>
          <input type="range" min={0} max={100} step={5} value={input.income_loss_pct} onChange={(e) => setInput((p) => ({ ...p, label: "Custom Stress Scenario", income_loss_pct: Number(e.target.value) }))} className="w-full accent-[#FF355E]" />
        </label>
        <label className="space-y-1">
          <div className="flex justify-between text-[#8194AA]">
            <span>Emergency Shock</span>
            <span className="font-mono-num text-[#EAF6FF]">{formatCurrency(centsToDollars(input.emergency_expense_cents), privacy)}</span>
          </div>
          <input type="range" min={0} max={2500000} step={50000} value={input.emergency_expense_cents} onChange={(e) => setInput((p) => ({ ...p, label: "Custom Stress Scenario", emergency_expense_cents: Number(e.target.value) }))} className="w-full accent-[#FFB020]" />
        </label>
        <label className="space-y-1">
          <div className="flex justify-between text-[#8194AA]">
            <span>Inflation Spike</span>
            <span className="font-mono-num text-[#EAF6FF]">+{input.inflation_pct}%</span>
          </div>
          <input type="range" min={0} max={15} step={1} value={input.inflation_pct} onChange={(e) => setInput((p) => ({ ...p, label: "Custom Stress Scenario", inflation_pct: Number(e.target.value) }))} className="w-full accent-[#FFD166]" />
        </label>
        <label className="space-y-1">
          <div className="flex justify-between text-[#8194AA]">
            <span>Market Drawdown</span>
            <span className="font-mono-num text-[#EAF6FF]">-{input.market_drawdown_pct}%</span>
          </div>
          <input type="range" min={0} max={60} step={5} value={input.market_drawdown_pct} onChange={(e) => setInput((p) => ({ ...p, label: "Custom Stress Scenario", market_drawdown_pct: Number(e.target.value) }))} className="w-full accent-[#8B5CF6]" />
        </label>
      </div>

      {result && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 font-mono-num text-xs">
          <div className="rounded border border-[#00D9FF]/20 bg-[#050A12] p-2.5">
            <div className="text-[10px] text-[#8194AA] uppercase">Stressed Monthly Flow</div>
            <div className={result.stressed.monthly_cash_flow_cents < 0 ? "text-[#FF355E] font-bold" : "text-[#B6FF00] font-bold"}>
              {formatSignedCurrency(centsToDollars(result.stressed.monthly_cash_flow_cents), privacy)}/mo
            </div>
          </div>
          <div className="rounded border border-[#00D9FF]/20 bg-[#050A12] p-2.5">
            <div className="text-[10px] text-[#8194AA] uppercase">Ending Liquid ({input.duration_months}m)</div>
            <div className={result.stressed.ending_liquid_cents < 0 ? "text-[#FF355E] font-bold" : "text-[#00D9FF] font-bold"}>
              {formatCurrency(centsToDollars(result.stressed.ending_liquid_cents), privacy)}
            </div>
          </div>
          <div className="rounded border border-[#00D9FF]/20 bg-[#050A12] p-2.5">
            <div className="text-[10px] text-[#8194AA] uppercase">Post-Shock Runway · Risk</div>
            <div className="text-[#FFD166] font-bold uppercase">
              {result.stressed.post_shock_runway_months}m · {result.risk_level}
            </div>
          </div>
        </div>
      )}
    </CollapsiblePanel>
  );
}

// ---------------- 8. Financial Memory ---------------- //
export function FinancialMemoryPanel() {
  const { dataMode, authMember, showNotice } = useFinance();
  const isAdmin = dataMode === "mock-local" || authMember?.role === "admin";
  const [items, setItems] = useState<FinancialMemoryItem[]>([]);
  const [kind, setKind] = useState("preference");
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");

  useEffect(() => {
    if (dataMode === "python-sqlite") {
      intelligenceApi.listMemory().then(setItems).catch(() => {});
    }
  }, [dataMode]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !content.trim()) return;
    try {
      if (dataMode === "python-sqlite") {
        const created = await intelligenceApi.saveMemory({ memory_kind: kind, title: title.trim(), content: content.trim() });
        setItems((prev) => [created, ...prev]);
      } else {
        setItems((prev) => [
          {
            id: `local-mem-${Date.now()}`,
            memory_kind: kind,
            title: title.trim(),
            content: content.trim(),
            tags: [],
            is_authoritative_balance: false,
            created_at: new Date().toISOString(),
          },
          ...prev,
        ]);
      }
      setTitle("");
      setContent("");
      showNotice("Financial memory note saved (non-authoritative for account balances).");
    } catch (err) {
      showNotice(err instanceof Error ? err.message : "Could not save memory entry.");
    }
  };

  const handleDelete = async (id: string) => {
    if (!isAdmin) return;
    try {
      if (dataMode === "python-sqlite") await intelligenceApi.deleteMemory(id);
      setItems((prev) => prev.filter((i) => i.id !== id));
    } catch (err) {
      showNotice(err instanceof Error ? err.message : "Delete failed.");
    }
  };

  return (
    <CollapsiblePanel
      title="Financial Memory"
      subtitle="Remembers preferences, merchant rules, commitments, and decisions — never authoritative for balances"
      icon={<Brain className="h-4 w-4 text-[#8B5CF6]" />}
      badge={<span className="font-mono-num text-[10px] text-[#8B5CF6]">NON-AUTHORITATIVE</span>}
    >
      <form onSubmit={(e) => void handleSave(e)} className="grid grid-cols-1 sm:grid-cols-12 gap-2">
        <select
          value={kind}
          onChange={(e) => setKind(e.target.value)}
          className="sm:col-span-3 rounded border border-[#00D9FF]/30 bg-[#050A12] px-2.5 py-2 text-xs text-[#EAF6FF]"
        >
          <option value="preference">Preference</option>
          <option value="merchant_rule">Merchant Rule</option>
          <option value="commitment">Commitment</option>
          <option value="learning">Learning Progress</option>
          <option value="decision">Authorized Decision</option>
        </select>
        <input
          type="text"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="Title (e.g., Prefer avalanche payoff)"
          className="sm:col-span-4 rounded border border-[#00D9FF]/30 bg-[#050A12] px-2.5 py-2 text-xs text-[#EAF6FF]"
        />
        <input
          type="text"
          value={content}
          onChange={(e) => setContent(e.target.value)}
          placeholder="Context note (never balance truth)"
          className="sm:col-span-3 rounded border border-[#00D9FF]/30 bg-[#050A12] px-2.5 py-2 text-xs text-[#EAF6FF]"
        />
        <button type="submit" className="sm:col-span-2 rounded bg-[#8B5CF6] px-3 py-2 text-xs font-semibold text-white cursor-pointer">
          Save
        </button>
      </form>
      <div className="space-y-1.5">
        {items.length === 0 ? (
          <div className="text-xs text-[#8194AA]">No memory notes stored yet.</div>
        ) : (
          items.map((item) => (
            <div key={item.id} className="flex items-start justify-between gap-2 rounded border border-[#00D9FF]/15 bg-[#050A12]/70 p-2.5 text-xs">
              <div>
                <div className="font-semibold text-[#EAF6FF]">
                  <span className="font-mono-num text-[10px] uppercase text-[#8B5CF6] mr-2">[{item.memory_kind}]</span>
                  {item.title}
                </div>
                <div className="text-[#8194AA] text-[11px]">{item.content}</div>
              </div>
              {isAdmin && (
                <button type="button" onClick={() => void handleDelete(item.id)} className="text-[#8194AA] hover:text-[#FF355E] cursor-pointer" aria-label="Delete memory entry">
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          ))
        )}
      </div>
    </CollapsiblePanel>
  );
}

// ---------------- 9. Monthly Financial Report Card ---------------- //
export function ReportCardPanel() {
  const { state, dataMode, showNotice } = useFinance();
  const { settings } = useVoice();
  const privacy = settings.privacyMode;
  const [period, setPeriod] = useState<"monthly" | "quarterly" | "annual">("monthly");
  const [report, setReport] = useState<ReportCardItem | null>(null);

  const handleGenerate = async () => {
    try {
      const res =
        dataMode === "python-sqlite"
          ? await intelligenceApi.generateReport(period)
          : computeLocalReportCard(state, period);
      setReport(res);
      showNotice(`${period.toUpperCase()} Financial Report Card generated.`);
    } catch (err) {
      showNotice(err instanceof Error ? err.message : "Report generation failed.");
    }
  };

  return (
    <CollapsiblePanel
      title="Financial Report Card"
      subtitle="Monthly, quarterly, and annual scorecards with printable PDF export"
      icon={<FileBarChart2 className="h-4 w-4 text-[#FFD166]" />}
      badge={report ? <span className="font-mono-num text-xs font-bold text-[#B6FF00]">Grade {report.letter_grade}</span> : undefined}
    >
      <div className="flex flex-wrap items-center justify-between gap-2 print:hidden">
        <div className="flex gap-1.5">
          {(["monthly", "quarterly", "annual"] as const).map((p) => (
            <button
              key={p}
              type="button"
              onClick={() => setPeriod(p)}
              className={`rounded border px-2.5 py-1 text-xs capitalize cursor-pointer ${
                period === p ? "border-[#FFD166] bg-[#FFD166]/15 text-[#FFD166]" : "border-[#00D9FF]/25 text-[#8194AA]"
              }`}
            >
              {p}
            </button>
          ))}
        </div>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => void handleGenerate()}
            className="rounded bg-[#00D9FF] px-3 py-1.5 text-xs font-semibold text-[#050A12] cursor-pointer"
          >
            Generate Report
          </button>
          {report && (
            <button
              type="button"
              onClick={() => window.print()}
              className="flex items-center gap-1 rounded border border-[#FFD166]/60 px-3 py-1.5 text-xs text-[#FFD166] hover:bg-[#FFD166]/15 cursor-pointer"
            >
              <Printer className="h-3.5 w-3.5" />
              Print / PDF
            </button>
          )}
        </div>
      </div>

      {report && (
        <div className="rounded border border-[#00D9FF]/25 bg-[#050A12]/80 p-4 space-y-3 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#00D9FF]/15 pb-2">
            <div>
              <div className="font-display text-sm font-bold uppercase text-[#EAF6FF]">{report.period_label}</div>
              <div className="text-[11px] text-[#8194AA]">Health Score: {report.health_score}/100 · Data Integrity: {report.data_integrity_score}/100</div>
            </div>
            <div className="font-mono-num text-3xl font-bold text-[#B6FF00]">{report.letter_grade}</div>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 font-mono-num">
            <div><span className="text-[#8194AA] block text-[10px]">Net Worth</span>{formatCurrency(centsToDollars(report.net_worth.net_worth_cents), privacy)}</div>
            <div><span className="text-[#8194AA] block text-[10px]">Savings Rate</span>{report.cash_flow.savings_rate_pct}%</div>
            <div><span className="text-[#8194AA] block text-[10px]">Runway</span>{report.runway_months}m</div>
            <div><span className="text-[#8194AA] block text-[10px]">DTI</span>{report.dti_pct}%</div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
            <div>
              <div className="font-semibold text-[#EAF6FF] mb-1">Active Risks ({report.active_risks.length})</div>
              {report.active_risks.length === 0 ? (
                <div className="text-[#B6FF00]">No active risks flagged.</div>
              ) : (
                report.active_risks.map((r) => (
                  <div key={r.title} className="text-[#FFD166]">• [{r.severity.toUpperCase()}] {r.title}</div>
                ))
              )}
            </div>
            <div>
              <div className="font-semibold text-[#EAF6FF] mb-1">Top Spending</div>
              {report.top_spending.slice(0, 4).map((s) => (
                <div key={s.category} className="flex justify-between text-[#8194AA]">
                  <span>{s.category}</span>
                  <span className="font-mono-num text-[#EAF6FF]">{formatCurrency(centsToDollars(s.monthly_cents), privacy)}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </CollapsiblePanel>
  );
}

// ---------------- 10. Financial Workspace Separation + Kanban Dispatch ---------------- //
const ALL_SCOPES: WorkspaceScope[] = ["household", "business", "investment", "retirement"];

export function WorkspaceSeparationPanel() {
  const { state, dataMode, authMember, showNotice, autoGenerateKanbanTasks } = useFinance();
  const { settings } = useVoice();
  const privacy = settings.privacyMode;
  const isAdmin = dataMode === "mock-local" || authMember?.role === "admin";

  const [selectedScopes, setSelectedScopes] = useState<WorkspaceScope[]>([...ALL_SCOPES]);
  const [data, setData] = useState<WorkspaceSeparationResult | null>(null);
  const [dispatching, setDispatching] = useState(false);

  const load = useCallback(async () => {
    try {
      const res =
        dataMode === "python-sqlite"
          ? await intelligenceApi.getWorkspaces(selectedScopes)
          : computeLocalWorkspaces(state);
      setData(res);
    } catch (err) {
      showNotice(err instanceof Error ? err.message : "Workspace roll-up failed.");
    }
  }, [dataMode, selectedScopes, state, showNotice]);

  useEffect(() => {
    void load();
  }, [load]);

  const toggleScope = (scope: WorkspaceScope) => {
    setSelectedScopes((prev) =>
      prev.includes(scope) ? (prev.length > 1 ? prev.filter((s) => s !== scope) : prev) : [...prev, scope]
    );
  };

  const handleScopeChange = async (accountId: string, scope: WorkspaceScope) => {
    if (!isAdmin) return;
    try {
      if (dataMode === "python-sqlite") {
        await intelligenceApi.updateAccountScope(accountId, scope);
        await load();
        showNotice(`Account reassigned to ${scope} workspace.`);
      } else {
        showNotice("Connect to Live SQLite backend to persist account workspace scopes.");
      }
    } catch (err) {
      showNotice(err instanceof Error ? err.message : "Could not update workspace scope.");
    }
  };

  const handleDispatch = async () => {
    setDispatching(true);
    try {
      if (dataMode === "python-sqlite") {
        const res = await intelligenceApi.dispatchKanban();
        showNotice(
          res.created_count > 0
            ? `Dispatched ${res.created_count} deduplicated intelligence task(s) to Kanban.`
            : "All intelligence findings are already tracked on Kanban."
        );
      } else {
        await autoGenerateKanbanTasks();
      }
    } catch (err) {
      showNotice(err instanceof Error ? err.message : "Kanban dispatch failed.");
    } finally {
      setDispatching(false);
    }
  };

  return (
    <CollapsiblePanel
      title="Financial Workspace Separation"
      subtitle="Separate household, business, investment, and retirement ledgers with controlled consolidated roll-up"
      icon={<Layers className="h-4 w-4 text-[#00D9FF]" />}
      badge={
        data ? (
          <span className="font-mono-num text-[10px] text-[#00D9FF]">
            {formatCurrency(centsToDollars(data.consolidated.net_worth_cents), privacy)} Consolidated
          </span>
        ) : undefined
      }
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-1.5">
          {ALL_SCOPES.map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => toggleScope(s)}
              className={`rounded border px-2.5 py-1 text-[11px] uppercase font-mono-num cursor-pointer ${
                selectedScopes.includes(s)
                  ? "border-[#00D9FF] bg-[#00D9FF]/20 text-[#EAF6FF]"
                  : "border-[#00D9FF]/20 text-[#8194AA]"
              }`}
            >
              {s}
            </button>
          ))}
        </div>
        <button
          type="button"
          disabled={dispatching}
          onClick={() => void handleDispatch()}
          className="flex items-center gap-1.5 rounded border border-[#B6FF00]/60 px-3 py-1.5 text-xs text-[#B6FF00] hover:bg-[#B6FF00]/15 disabled:opacity-50 cursor-pointer"
        >
          <KanbanSquare className="h-3.5 w-3.5" />
          Dispatch Findings to Kanban
        </button>
      </div>

      {data && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
          {ALL_SCOPES.filter((s) => selectedScopes.includes(s)).map((scope) => {
            const ws = data.workspaces[scope];
            if (!ws) return null;
            return (
              <div key={scope} className="rounded border border-[#00D9FF]/20 bg-[#050A12]/70 p-3 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-display text-xs uppercase text-[#00D9FF]">{scope}</span>
                  <span className="font-mono-num font-bold text-[#EAF6FF]">
                    {formatCurrency(centsToDollars(ws.net_worth_cents), privacy)}
                  </span>
                </div>
                {ws.accounts.length === 0 ? (
                  <div className="text-[11px] text-[#8194AA]">No accounts assigned to this scope.</div>
                ) : (
                  ws.accounts.map((acc) => (
                    <div key={acc.id} className="flex items-center justify-between gap-2 text-[11px]">
                      <span className="text-[#EAF6FF] truncate">{acc.name}</span>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="font-mono-num text-[#8194AA]">{formatCurrency(centsToDollars(acc.balance_cents), privacy)}</span>
                        {isAdmin && dataMode === "python-sqlite" && (
                          <select
                            value={acc.workspace_scope}
                            aria-label={`Workspace scope for ${acc.name}`}
                            onChange={(e) => void handleScopeChange(acc.id, e.target.value as WorkspaceScope)}
                            className="rounded border border-[#00D9FF]/25 bg-[#081525] px-1.5 py-0.5 text-[10px] text-[#EAF6FF]"
                          >
                            {ALL_SCOPES.map((opt) => (
                              <option key={opt} value={opt}>{opt}</option>
                            ))}
                          </select>
                        )}
                      </div>
                    </div>
                  ))
                )}
              </div>
            );
          })}
        </div>
      )}
    </CollapsiblePanel>
  );
}
