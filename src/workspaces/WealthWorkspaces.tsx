import { useEffect, useMemo, useState } from "react";
import { Pencil, Trash2, X } from "lucide-react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  FinancialImportExportToolbar,
  type NormalizedImportPayload,
} from "../components/FinancialImportExportToolbar";
import { StressTestingPanel } from "../components/IntelligencePanels";
import { useFinance } from "../context/FinanceContext";
import { useVoice } from "../context/VoiceContext";
import {
  buildModuleExportCsv,
  computePortfolioMetrics,
  computeRetirementProjections,
  formatShares,
  getVisibleHoldings,
  getVisibleRetirementAccounts,
  isDuplicateHolding,
  isDuplicateRetirementAccount,
  isStaleDate,
  loadUniversalCsvStore,
  roundCents,
  roundShares,
  saveUniversalCsvStore,
  type MappingProfile,
  type PortfolioDataMode,
  type RetirementAccountRecord,
  type RetirementAccountType,
  type RetirementAssumptions,
  type SupportedCurrency,
  type UniversalCsvImportBatch,
  type UniversalCsvStore,
  type WealthHoldingRecord,
} from "../services/universalCsvEngine";
import { formatCurrency } from "../utils/formatters";

const HOLDING_COLORS = ["#00D9FF", "#8B5CF6", "#FFD166", "#B6FF00", "#007BFF", "#FF355E"];

const ASSET_CLASSES: WealthHoldingRecord["assetClass"][] = [
  "US Equity",
  "Intl Equity",
  "Bonds",
  "Real Estate",
  "Cash Reserve",
  "Other",
];

const RETIREMENT_TYPES: RetirementAccountType[] = [
  "401(k)",
  "Traditional IRA",
  "Roth IRA",
  "403(b)",
  "457",
  "SEP IRA",
  "SIMPLE IRA",
  "Pension",
  "Other",
];

function StatusBadge({ status }: { status: string }) {
  const styles: Record<string, string> = {
    verified: "border-[#B6FF00]/55 bg-[#B6FF00]/12 text-[#B6FF00]",
    provisional: "border-[#00D9FF]/55 bg-[#00D9FF]/12 text-[#00D9FF]",
    stale: "border-[#FFB020]/60 bg-[#FFB020]/12 text-[#FFB020]",
    estimated: "border-[#8B5CF6]/55 bg-[#8B5CF6]/12 text-[#C4B5FD]",
    unavailable: "border-[#FF355E]/55 bg-[#FF355E]/12 text-[#FF355E]",
    demo: "border-[#FFD166]/55 bg-[#FFD166]/12 text-[#FFD166]",
  };
  return (
    <span
      className={`inline-block rounded border px-1.5 py-0.5 font-mono-num text-[9px] font-semibold uppercase tracking-wider ${
        styles[status] || styles.provisional
      }`}
    >
      {status}
    </span>
  );
}

function useUniversalStore() {
  const [store, setStore] = useState<UniversalCsvStore>(() => loadUniversalCsvStore());
  useEffect(() => {
    saveUniversalCsvStore(store);
  }, [store]);

  const setDataMode = (mode: PortfolioDataMode) => {
    setStore((prev) => ({
      ...prev,
      dataMode: mode,
      auditLog: [
        {
          id: `aud-${Date.now()}`,
          timestamp: new Date().toISOString(),
          moduleId: "wealth-holdings",
          action: "mode_switch",
          detail: `Switched workspace data mode to ${mode}.`,
        },
        ...prev.auditLog.slice(0, 99),
      ],
    }));
  };

  const saveMappingProfile = (profile: Omit<MappingProfile, "id" | "updatedAt">) => {
    const newProfile: MappingProfile = {
      ...profile,
      id: `map-${Date.now()}`,
      updatedAt: new Date().toISOString(),
    };
    setStore((prev) => ({
      ...prev,
      mappingProfiles: [newProfile, ...prev.mappingProfiles.filter((p) => !(p.name === profile.name && p.moduleId === profile.moduleId))],
    }));
  };

  const rollbackBatch = (batchId: string, reason: string) => {
    setStore((prev) => {
      const target = prev.importBatches.find((b) => b.id === batchId);
      if (!target || target.rolledBack) return prev;
      const removeSet = new Set(target.addedRecordIds);
      return {
        ...prev,
        holdings: prev.holdings.filter((h) => !removeSet.has(h.id)),
        retirementAccounts: prev.retirementAccounts.filter((r) => !removeSet.has(r.id)),
        importBatches: prev.importBatches.map((b) =>
          b.id === batchId ? { ...b, rolledBack: true, rollbackReason: reason } : b
        ),
        auditLog: [
          {
            id: `aud-${Date.now()}`,
            timestamp: new Date().toISOString(),
            moduleId: target.moduleId,
            action: "rollback",
            detail: `Rolled back ${target.filename} (${target.importedCount} records removed).`,
          },
          ...prev.auditLog.slice(0, 99),
        ],
      };
    });
  };

  return { store, setStore, setDataMode, saveMappingProfile, rollbackBatch };
}

export function DigitalTwinWorkspace() {
  const { state, totals, showNotice } = useFinance();
  const { settings } = useVoice();
  const privacy = settings.privacyMode;

  const [monthlySave, setMonthlySave] = useState(Math.max(500, totals.cashFlow));
  const [returnRate, setReturnRate] = useState(7.0);
  const [inflation, setInflation] = useState(2.5);
  const [incomeGrowth, setIncomeGrowth] = useState(3.0);

  const series = useMemo(() => {
    let baseline = Math.max(0, totals.netWorth);
    let accelerated = Math.max(0, totals.netWorth);
    const data: Array<{ year: string; baseline: number; accelerated: number }> = [];

    for (let y = 0; y <= 10; y++) {
      data.push({
        year: `Y${y}`,
        baseline: Math.round(baseline),
        accelerated: Math.round(accelerated),
      });
      const realRate = (returnRate - inflation) / 100;
      baseline = baseline * (1 + Math.max(0.01, realRate - 0.015)) + monthlySave * 10;
      const grownSave = monthlySave * 12 * Math.pow(1 + incomeGrowth / 100, y);
      accelerated = accelerated * (1 + realRate) + grownSave;
    }
    return data;
  }, [totals.netWorth, monthlySave, returnRate, inflation, incomeGrowth]);

  const finalPoint = series[series.length - 1];

  return (
    <div className="space-y-4">
      <div className="fortress-panel rounded-lg p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h1 className="font-display text-lg font-bold tracking-[0.12em] uppercase text-[#EAF6FF]">
              Financial Digital Twin
            </h1>
            <p className="text-xs text-[#8194AA] mt-0.5">
              10-year real-return net worth simulation comparing baseline vs optimized saving
            </p>
          </div>
          <FinancialImportExportToolbar
            moduleId="digital-twin"
            exportLabel="EXPORT CSV"
            onBuildExport={({ redact }) => ({
              filename: `fortress-digital-twin-${new Date().toISOString().slice(0, 10)}.csv`,
              headers: ["year", "baseline", "accelerated"],
              rows: series.map((p) => [p.year, p.baseline, p.accelerated]),
              metadataLines: [
                "Type: Hypothetical Projection (Non-Actual)",
                `Redacted: ${redact ? "YES" : "NO"}`,
                `Household: ${redact ? "[REDACTED]" : state.householdName}`,
              ],
            })}
            onRecalculate={() => showNotice("Digital Twin 10-year simulation recalculated.")}
          />
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-4 fortress-panel rounded-lg p-4 space-y-4">
          <h2 className="font-display text-xs font-bold tracking-wider uppercase text-[#EAF6FF]">
            Simulation Assumptions
          </h2>
          <div>
            <label className="flex justify-between text-xs text-[#8194AA] mb-1">
              <span>Monthly Contribution</span>
              <span className="font-mono-num text-[#00D9FF]">{formatCurrency(monthlySave, privacy)}</span>
            </label>
            <input type="range" min={500} max={8000} step={100} value={monthlySave} onChange={(e) => setMonthlySave(Number(e.target.value))} className="w-full accent-[#00D9FF]" />
          </div>
          <div>
            <label className="flex justify-between text-xs text-[#8194AA] mb-1">
              <span>Annual Nominal Return</span>
              <span className="font-mono-num text-[#B6FF00]">{returnRate.toFixed(1)}%</span>
            </label>
            <input type="range" min={3} max={11} step={0.5} value={returnRate} onChange={(e) => setReturnRate(Number(e.target.value))} className="w-full accent-[#B6FF00]" />
          </div>
          <div>
            <label className="flex justify-between text-xs text-[#8194AA] mb-1">
              <span>Inflation Assumption</span>
              <span className="font-mono-num text-[#FFB020]">{inflation.toFixed(1)}%</span>
            </label>
            <input type="range" min={1} max={6} step={0.2} value={inflation} onChange={(e) => setInflation(Number(e.target.value))} className="w-full accent-[#FFB020]" />
          </div>
          <div>
            <label className="flex justify-between text-xs text-[#8194AA] mb-1">
              <span>Annual Income Growth</span>
              <span className="font-mono-num text-[#FFD166]">{incomeGrowth.toFixed(1)}%</span>
            </label>
            <input type="range" min={0} max={8} step={0.5} value={incomeGrowth} onChange={(e) => setIncomeGrowth(Number(e.target.value))} className="w-full accent-[#FFD166]" />
          </div>
          <div className="border-t border-[#00D9FF]/20 pt-3">
            <div className="text-[11px] text-[#8194AA]">Projected Year 10 Net Worth (Real)</div>
            <div className="font-mono-num text-2xl font-bold text-[#FFD166] mt-1">
              {formatCurrency(finalPoint?.accelerated || 0, privacy)}
            </div>
          </div>
        </div>

        <div className="lg:col-span-8 fortress-panel rounded-lg p-4 min-w-0">
          <h2 className="font-display text-xs font-bold tracking-wider uppercase text-[#EAF6FF] mb-3">
            Baseline vs Digital Twin Trajectory
          </h2>
          <div className="h-[280px] sm:h-[340px] w-full min-w-0">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={series}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(0,217,255,0.12)" />
                <XAxis dataKey="year" stroke="#8194AA" fontSize={11} />
                <YAxis stroke="#8194AA" fontSize={11} />
                <Tooltip contentStyle={{ backgroundColor: "#081525", border: "1px solid #00D9FF", fontSize: 12 }} />
                <Line type="monotone" dataKey="baseline" stroke="#8194AA" strokeWidth={2} name="Baseline" />
                <Line type="monotone" dataKey="accelerated" stroke="#00D9FF" strokeWidth={3} name="Optimized Plan" />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      <StressTestingPanel />
    </div>
  );
}

export function PurchaseAdvisorWorkspace() {
  const { state, totals } = useFinance();
  const { settings } = useVoice();
  const privacy = settings.privacyMode;

  const [itemName, setItemName] = useState("Heat Pump / HVAC Replacement");
  const [price, setPrice] = useState(8500);
  const [downPayment, setDownPayment] = useState(4000);
  const [termMonths, setTermMonths] = useState(24);
  const [apr, setApr] = useState(6.5);

  const financed = Math.max(0, price - downPayment);
  const monthlyRate = apr / 100 / 12;
  const monthlyPayment =
    financed <= 0
      ? 0
      : monthlyRate === 0
      ? financed / termMonths
      : (financed * monthlyRate) / (1 - Math.pow(1 + monthlyRate, -termMonths));

  const postCashFlow = totals.cashFlow - monthlyPayment;
  const postLiquidCash = Math.max(0, totals.liquidCash - downPayment);
  const postRunway = state.monthlyExpenses > 0 ? postLiquidCash / state.monthlyExpenses : 0;

  const verdict =
    postRunway >= 4 && postCashFlow >= 1000
      ? { label: "Strong Fit", color: "#B6FF00", note: "Cash flow and emergency runway remain well within safe limits." }
      : postRunway >= 2.5 && postCashFlow >= 250
      ? { label: "Manageable with Tradeoffs", color: "#FFD166", note: "Feasible, though emergency reserve rebuild should be prioritized." }
      : { label: "High Cash-Flow Strain", color: "#FF355E", note: "Consider delaying, increasing down payment, or trimming price." };

  return (
    <div className="space-y-4">
      <div className="fortress-panel rounded-lg p-4">
        <h1 className="font-display text-lg font-bold tracking-[0.12em] uppercase text-[#EAF6FF]">
          Smart Purchase Advisor
        </h1>
        <p className="text-xs text-[#8194AA] mt-0.5">Stress-test major purchases against household runway and monthly cash flow</p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-6 fortress-panel rounded-lg p-4 space-y-3">
          <div>
            <label className="text-xs text-[#8194AA] block mb-1">Purchase Description</label>
            <input
              type="text"
              value={itemName}
              onChange={(e) => setItemName(e.target.value)}
              className="w-full rounded border border-[#00D9FF]/35 bg-[#050A12] px-3 py-2 text-sm text-[#EAF6FF]"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-xs text-[#8194AA] block mb-1">Total Price ($)</label>
              <input type="number" value={price} onChange={(e) => setPrice(Number(e.target.value) || 0)} className="w-full rounded border border-[#00D9FF]/35 bg-[#050A12] px-3 py-2 font-mono-num text-sm text-[#00D9FF]" />
            </div>
            <div>
              <label className="text-xs text-[#8194AA] block mb-1">Cash Down ($)</label>
              <input type="number" value={downPayment} onChange={(e) => setDownPayment(Number(e.target.value) || 0)} className="w-full rounded border border-[#00D9FF]/35 bg-[#050A12] px-3 py-2 font-mono-num text-sm text-[#EAF6FF]" />
            </div>
            <div>
              <label className="text-xs text-[#8194AA] block mb-1">Term (months)</label>
              <input type="number" min={1} value={termMonths} onChange={(e) => setTermMonths(Math.max(1, Number(e.target.value) || 1))} className="w-full rounded border border-[#00D9FF]/35 bg-[#050A12] px-3 py-2 font-mono-num text-sm text-[#EAF6FF]" />
            </div>
            <div>
              <label className="text-xs text-[#8194AA] block mb-1">Financing APR (%)</label>
              <input type="number" step="0.1" value={apr} onChange={(e) => setApr(Math.max(0, Number(e.target.value) || 0))} className="w-full rounded border border-[#00D9FF]/35 bg-[#050A12] px-3 py-2 font-mono-num text-sm text-[#EAF6FF]" />
            </div>
          </div>
        </div>

        <div className="lg:col-span-6 fortress-panel-bright corner-bracket rounded-lg p-5 space-y-4">
          <div className="flex items-center justify-between border-b border-[#00D9FF]/20 pb-3">
            <div>
              <div className="text-[11px] text-[#8194AA]">Affordability Assessment</div>
              <div className="font-display text-lg font-bold mt-0.5" style={{ color: verdict.color }}>
                {verdict.label}
              </div>
            </div>
            <div className="text-right font-mono-num">
              <div className="text-[10px] text-[#8194AA]">EST. MONTHLY</div>
              <div className="text-2xl font-bold text-[#EAF6FF]">{formatCurrency(monthlyPayment, privacy)}</div>
            </div>
          </div>
          <p className="text-xs text-[#EAF6FF]/90">{verdict.note}</p>
          <div className="grid grid-cols-2 gap-3 text-xs font-mono-num">
            <div className="rounded border border-[#00D9FF]/20 bg-[#050A12]/70 p-3">
              <div className="text-[#8194AA]">Post-Purchase Cash Flow</div>
              <div className="text-lg font-bold text-[#00D9FF] mt-1">{formatCurrency(postCashFlow, privacy)}/mo</div>
            </div>
            <div className="rounded border border-[#00D9FF]/20 bg-[#050A12]/70 p-3">
              <div className="text-[#8194AA]">Post-Purchase Runway</div>
              <div className="text-lg font-bold text-[#FFD166] mt-1">{postRunway.toFixed(1)} months</div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

// ==================== WEALTH BUILDER UPGRADE ==================== //

const EMPTY_HOLDING_FORM = {
  accountAlias: "Taxable Brokerage",
  accountType: "brokerage",
  ticker: "",
  securityName: "",
  assetClass: "US Equity" as WealthHoldingRecord["assetClass"],
  isCashPosition: false,
  quantity: "1",
  costBasis: "",
  marketPrice: "",
  marketValue: "",
  allocationTarget: "10",
  dividendIncome: "0",
  interestIncome: "0",
  contributions: "0",
  withdrawals: "0",
  realizedGain: "0",
  fees: "0",
  annualYield: "0",
  currency: "USD" as SupportedCurrency,
  valuationDate: new Date().toISOString().slice(0, 10),
};

export function WealthBuilderWorkspace() {
  const { showNotice } = useFinance();
  const { settings } = useVoice();
  const privacy = settings.privacyMode;
  const { store, setStore, setDataMode, saveMappingProfile, rollbackBatch } = useUniversalStore();

  const [accountFilter, setAccountFilter] = useState("all");
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState(EMPTY_HOLDING_FORM);

  const visibleAll = useMemo(() => getVisibleHoldings(store), [store]);
  const accountOptions = useMemo(
    () => Array.from(new Set(visibleAll.map((h) => h.accountAlias))),
    [visibleAll]
  );
  const filteredHoldings = useMemo(
    () => (accountFilter === "all" ? visibleAll : visibleAll.filter((h) => h.accountAlias === accountFilter)),
    [accountFilter, visibleAll]
  );
  const metrics = useMemo(() => computePortfolioMetrics(filteredHoldings), [filteredHoldings]);

  const handleOpenAdd = () => {
    setEditingId(null);
    setForm(EMPTY_HOLDING_FORM);
    setModalOpen(true);
  };

  const handleOpenEdit = (h: WealthHoldingRecord) => {
    setEditingId(h.id);
    setForm({
      accountAlias: h.accountAlias,
      accountType: h.accountType,
      ticker: h.ticker,
      securityName: h.securityName,
      assetClass: h.assetClass,
      isCashPosition: h.isCashPosition,
      quantity: String(h.quantity),
      costBasis: h.costBasis === null ? "" : String(h.costBasis),
      marketPrice: h.marketPrice === null ? "" : String(h.marketPrice),
      marketValue: String(h.marketValue),
      allocationTarget: String(h.allocationTarget),
      dividendIncome: String(h.dividendIncome),
      interestIncome: String(h.interestIncome),
      contributions: String(h.contributions),
      withdrawals: String(h.withdrawals),
      realizedGain: String(h.realizedGain),
      fees: String(h.fees),
      annualYield: String(h.annualYield),
      currency: h.currency,
      valuationDate: h.valuationDate,
    });
    setModalOpen(true);
  };

  const handleSaveHolding = (e: React.FormEvent) => {
    e.preventDefault();
    const ticker = form.ticker.trim().toUpperCase();
    const qty = roundShares(Number(form.quantity) || 0);
    const price = form.marketPrice.trim() ? Number(form.marketPrice) : null;
    const rawVal = form.marketValue.trim() ? Number(form.marketValue) : price !== null ? qty * price : 0;
    const val = roundCents(Math.max(0, rawVal));
    if (!ticker || val <= 0) {
      showNotice("Ticker and positive market value (or quantity × price) are required.");
      return;
    }
    const costBasis = form.costBasis.trim() ? roundCents(Math.max(0, Number(form.costBasis))) : null;
    const rec: WealthHoldingRecord = {
      id: editingId || `h-${Date.now()}`,
      accountAlias: form.accountAlias.trim() || "Taxable Brokerage",
      accountType: form.accountType || "brokerage",
      ticker,
      securityName: form.securityName.trim() || ticker,
      assetClass: form.isCashPosition ? "Cash Reserve" : form.assetClass,
      isCashPosition: form.isCashPosition || form.assetClass === "Cash Reserve",
      quantity: qty,
      costBasis,
      marketPrice: price !== null && Number.isFinite(price) ? roundCents(price) : qty > 0 ? roundCents(val / qty) : null,
      marketValue: val,
      allocationTarget: roundCents(Math.max(0, Number(form.allocationTarget) || 0)),
      dividendIncome: roundCents(Math.max(0, Number(form.dividendIncome) || 0)),
      interestIncome: roundCents(Math.max(0, Number(form.interestIncome) || 0)),
      contributions: roundCents(Math.max(0, Number(form.contributions) || 0)),
      withdrawals: roundCents(Math.max(0, Number(form.withdrawals) || 0)),
      realizedGain: roundCents(Number(form.realizedGain) || 0),
      fees: roundCents(Math.max(0, Number(form.fees) || 0)),
      annualYield: roundCents(Math.max(0, Number(form.annualYield) || 0)),
      currency: form.currency,
      valuationDate: form.valuationDate || new Date().toISOString().slice(0, 10),
      dataSource: "Manual Entry",
      dataStatus: "provisional",
    };

    setStore((prev) => ({
      ...prev,
      dataMode: prev.dataMode === "demo" && !editingId ? "demo" : prev.dataMode,
      holdings: editingId
        ? prev.holdings.map((x) => (x.id === editingId ? rec : x))
        : [...prev.holdings, rec],
    }));
    setModalOpen(false);
    showNotice(editingId ? `Updated holding ${ticker}.` : `Added holding ${ticker}.`);
  };

  const handleImportHoldings = async (payload: NormalizedImportPayload) => {
    const batchId = `imp-w-${Date.now()}`;
    const newRecords: WealthHoldingRecord[] = [];
    let duplicates = 0;

    for (const r of payload.rows) {
      const ticker = String(r.ticker || "").trim().toUpperCase();
      if (!ticker) continue;
      const qty = roundShares(Number(r.quantity ?? 0));
      const price = typeof r.market_price === "number" ? roundCents(r.market_price) : null;
      const marketValue =
        typeof r.market_value === "number"
          ? roundCents(r.market_value)
          : price !== null
          ? roundCents(qty * price)
          : 0;
      const valuationDate = String(r.valuation_date || payload.statementDate || new Date().toISOString().slice(0, 10));
      const accountAlias = String(r.account_alias || payload.accountAlias || "Brokerage");

      if (isDuplicateHolding([...store.holdings, ...newRecords], { accountAlias, ticker, valuationDate, quantity: qty, marketValue })) {
        duplicates++;
        continue;
      }

      const rawClass = String(r.asset_class || "").trim();
      const matchedClass = ASSET_CLASSES.find((c) => c.toLowerCase() === rawClass.toLowerCase()) || (ticker === "CASH" ? "Cash Reserve" : "US Equity");
      const costBasis = typeof r.cost_basis === "number" ? roundCents(r.cost_basis) : null;

      newRecords.push({
        id: `${batchId}-${newRecords.length}`,
        accountAlias,
        accountType: String(r.account_type || "brokerage"),
        ticker,
        securityName: String(r.security_name || ticker),
        assetClass: matchedClass,
        isCashPosition: matchedClass === "Cash Reserve" || ticker === "CASH",
        quantity: qty,
        costBasis,
        marketPrice: price ?? (qty > 0 ? roundCents(marketValue / qty) : null),
        marketValue,
        allocationTarget: typeof r.allocation_target === "number" ? roundCents(r.allocation_target) : 0,
        dividendIncome: typeof r.dividend_income === "number" ? roundCents(r.dividend_income) : 0,
        interestIncome: typeof r.interest_income === "number" ? roundCents(r.interest_income) : 0,
        contributions: typeof r.contributions === "number" ? roundCents(r.contributions) : 0,
        withdrawals: typeof r.withdrawals === "number" ? roundCents(r.withdrawals) : 0,
        realizedGain: typeof r.realized_gain === "number" ? roundCents(r.realized_gain) : 0,
        fees: typeof r.fees === "number" ? roundCents(r.fees) : 0,
        annualYield: typeof r.annual_yield === "number" ? roundCents(r.annual_yield) : 0,
        currency: (String(r.currency || payload.currency).toUpperCase() as SupportedCurrency) || "USD",
        valuationDate,
        dataSource: `Approved CSV (${payload.filename})`,
        dataStatus: isStaleDate(valuationDate) ? "stale" : costBasis === null ? "provisional" : "verified",
        importBatchId: batchId,
      });
    }

    const batch: UniversalCsvImportBatch = {
      id: batchId,
      moduleId: "wealth-holdings",
      filename: payload.filename,
      fileSha256: payload.fileSha256,
      rowCount: payload.rows.length,
      importedCount: newRecords.length,
      duplicateCount: duplicates,
      statementDate: payload.statementDate,
      importedAt: new Date().toISOString(),
      currency: payload.currency,
      dataStatus: "verified",
      accountAlias: payload.accountAlias,
      rolledBack: false,
      addedRecordIds: newRecords.map((n) => n.id),
    };

    setStore((prev) => ({
      ...prev,
      dataMode: "production",
      holdings: [...prev.holdings, ...newRecords],
      importBatches: [batch, ...prev.importBatches],
      auditLog: [
        {
          id: `aud-${Date.now()}`,
          timestamp: new Date().toISOString(),
          moduleId: "wealth-holdings",
          action: "import",
          detail: `Imported ${newRecords.length} holdings (${duplicates} duplicates skipped) from ${payload.filename}.`,
        },
        ...prev.auditLog.slice(0, 99),
      ],
    }));

    showNotice(`Imported ${newRecords.length} holding(s) into Production Mode (${duplicates} duplicates skipped).`);
    return { imported: newRecords.length, duplicates };
  };

  return (
    <div className="space-y-4">
      {/* Header matching FORTRESS FINANCIAL | WEALTH BUILDER wireframe */}
      <div className="fortress-panel-bright corner-bracket rounded-lg p-4 sm:p-5 space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#00D9FF]/25 pb-3">
          <div>
            <div className="font-mono-num text-[10px] uppercase tracking-[0.16em] text-[#00D9FF]">
              FORTRESS FINANCIAL | WEALTH BUILDER
            </div>
            <h1 className="font-display text-lg font-bold tracking-[0.1em] uppercase text-[#EAF6FF] mt-0.5">
              Portfolio Intelligence &amp; Holdings
            </h1>
            <p className="text-[11px] text-[#8194AA] mt-0.5">
              Data Source: {filteredHoldings[0]?.dataSource || "No approved statement imported"} · Valuation Date:{" "}
              <span className="font-mono-num text-[#EAF6FF]">{metrics.latestValuationDate || "Unavailable"}</span>
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge status={metrics.dataStatus} />
            <select
              aria-label="Portfolio data mode"
              value={store.dataMode}
              onChange={(e) => setDataMode(e.target.value as PortfolioDataMode)}
              className="rounded border border-[#00D9FF]/35 bg-[#050A12] px-2.5 py-1 text-[11px] font-mono-num text-[#EAF6FF]"
            >
              <option value="demo">Demo Mode (Fixtures)</option>
              <option value="production">Production Mode (Real Only)</option>
            </select>
            <select
              aria-label="Filter brokerage account"
              value={accountFilter}
              onChange={(e) => setAccountFilter(e.target.value)}
              className="rounded border border-[#00D9FF]/35 bg-[#050A12] px-2.5 py-1 text-[11px] text-[#00D9FF]"
            >
              <option value="all">All Accounts ({accountOptions.length})</option>
              {accountOptions.map((acc) => (
                <option key={acc} value={acc}>{acc}</option>
              ))}
            </select>
          </div>
        </div>

        <FinancialImportExportToolbar
          moduleId="wealth-holdings"
          importLabel="IMPORT CSV"
          exportLabel="EXPORT CSV"
          addLabel="ADD HOLDING"
          defaultAccountAlias="Taxable Brokerage"
          onImportApproved={handleImportHoldings}
          onAddRecord={handleOpenAdd}
          importHistory={store.importBatches}
          onRollbackBatch={rollbackBatch}
          mappingProfiles={store.mappingProfiles}
          onSaveMappingProfile={saveMappingProfile}
          existingFileHashes={store.importBatches.filter((b) => !b.rolledBack).map((b) => b.fileSha256)}
          onBuildExport={({ redact, verifiedOnly }) => {
            const rows = filteredHoldings
              .filter((h) => !verifiedOnly || h.dataStatus === "verified")
              .map((h) => [
                redact ? "[REDACTED]" : h.accountAlias,
                h.accountType,
                h.ticker,
                h.securityName,
                h.assetClass,
                h.quantity,
                h.costBasis ?? "",
                h.marketPrice ?? "",
                h.marketValue,
                h.allocationTarget,
                h.dividendIncome,
                h.interestIncome,
                h.contributions,
                h.withdrawals,
                h.realizedGain,
                h.fees,
                h.annualYield,
                h.currency,
                h.valuationDate,
              ]);
            return {
              filename: `fortress-wealth-holdings-${new Date().toISOString().slice(0, 10)}.csv`,
              headers: [
                "account_alias", "account_type", "ticker", "security_name", "asset_class",
                "quantity", "cost_basis", "market_price", "market_value", "allocation_target",
                "dividend_income", "interest_income", "contributions", "withdrawals",
                "realized_gain", "fees", "annual_yield", "currency", "valuation_date",
              ],
              rows,
              metadataLines: [
                `Data Mode: ${store.dataMode.toUpperCase()}`,
                `Valuation Date: ${metrics.latestValuationDate || "Unavailable"}`,
                "Statement prices are NOT live market quotes.",
              ],
            };
          }}
          onValidate={() =>
            showNotice(
              `Validation complete: ${filteredHoldings.length} holdings · ${metrics.holdingsMissingCostBasis} missing cost basis · ${metrics.holdingsStaleCount} stale (>30d).`
            )
          }
          onRecalculate={() => showNotice("Deterministic portfolio metrics recalculated.")}
        />
      </div>

      {/* Primary KPI Trio matching wireframe */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
        <div className="fortress-panel rounded-lg p-4">
          <div className="font-mono-num text-[10px] uppercase tracking-wider text-[#8194AA]">Portfolio Value</div>
          <div className="font-mono-num text-2xl font-bold text-[#00D9FF] mt-1">
            {formatCurrency(metrics.totalValue, privacy)}
          </div>
          <div className="text-[10px] text-[#8194AA] mt-0.5">
            Securities: {formatCurrency(metrics.securitiesValue, privacy)} · Cash: {formatCurrency(metrics.cashValue, privacy)}
          </div>
        </div>

        <div className="fortress-panel rounded-lg p-4">
          <div className="font-mono-num text-[10px] uppercase tracking-wider text-[#8194AA]">Total Cost Basis</div>
          <div className="font-mono-num text-2xl font-bold text-[#EAF6FF] mt-1">
            {metrics.totalCostBasis === null ? "Unavailable" : formatCurrency(metrics.totalCostBasis, privacy)}
          </div>
          <div className="text-[10px] text-[#8194AA] mt-0.5">
            {metrics.holdingsMissingCostBasis > 0
              ? `${metrics.holdingsMissingCostBasis} holding(s) missing cost basis (not invented)`
              : "Reported from approved statements"}
          </div>
        </div>

        <div className="fortress-panel rounded-lg p-4">
          <div className="font-mono-num text-[10px] uppercase tracking-wider text-[#8194AA]">Unrealized Gain</div>
          <div
            className={`font-mono-num text-2xl font-bold mt-1 ${
              metrics.unrealizedGain === null
                ? "text-[#8194AA]"
                : metrics.unrealizedGain >= 0
                ? "text-[#B6FF00]"
                : "text-[#FF355E]"
            }`}
          >
            {metrics.unrealizedGain === null
              ? "Unavailable"
              : `${metrics.unrealizedGain >= 0 ? "+" : ""}${formatCurrency(metrics.unrealizedGain, privacy)}`}
          </div>
          <div className="text-[10px] text-[#8194AA] mt-0.5">
            {metrics.unrealizedGainPct !== null ? `${metrics.unrealizedGainPct}% vs matched basis` : "Requires cost basis"}
          </div>
        </div>
      </div>

      {/* Empty State for Production Mode */}
      {filteredHoldings.length === 0 ? (
        <div className="fortress-panel rounded-lg p-8 text-center space-y-2">
          <div className="font-display text-sm font-bold uppercase tracking-wider text-[#FFD166]">
            No {store.dataMode === "production" ? "Approved Production" : ""} Holdings Loaded
          </div>
          <p className="text-xs text-[#8194AA] max-w-md mx-auto">
            Upload a brokerage CSV statement using <strong>IMPORT CSV</strong> or add a position manually with <strong>ADD HOLDING</strong>. Production mode never substitutes fictional demo data.
          </p>
        </div>
      ) : (
        <>
          {/* Allocation Chart + Holdings Table */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            <div className="lg:col-span-5 fortress-panel rounded-lg p-4 min-w-0">
              <div className="flex items-center justify-between mb-2">
                <h2 className="font-display text-xs font-bold tracking-wider uppercase text-[#EAF6FF]">
                  Asset Allocation
                </h2>
                <span className="font-mono-num text-[10px] text-[#8194AA]">Not live quotes</span>
              </div>
              <div className="h-[240px] sm:h-[270px] w-full min-w-0">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie data={metrics.allocationByClass} dataKey="value" nameKey="assetClass" innerRadius={60} outerRadius={96}>
                      {metrics.allocationByClass.map((entry, i) => (
                        <Cell key={entry.assetClass} fill={HOLDING_COLORS[i % HOLDING_COLORS.length]} />
                      ))}
                    </Pie>
                    <Tooltip contentStyle={{ backgroundColor: "#081525", border: "1px solid #00D9FF", fontSize: 12 }} />
                  </PieChart>
                </ResponsiveContainer>
              </div>
              <div className="grid grid-cols-2 gap-1.5 text-[11px] font-mono-num mt-2">
                {metrics.allocationByClass.map((c, i) => (
                  <div key={c.assetClass} className="flex items-center justify-between rounded bg-[#050A12]/60 px-2 py-1">
                    <span className="flex items-center gap-1.5 truncate">
                      <span className="h-2 w-2 rounded-full shrink-0" style={{ backgroundColor: HOLDING_COLORS[i % HOLDING_COLORS.length] }} />
                      <span className="truncate text-[#EAF6FF]">{c.assetClass}</span>
                    </span>
                    <span className="text-[#00D9FF] ml-1">{c.actualPct}%</span>
                  </div>
                ))}
              </div>
            </div>

            <div className="lg:col-span-7 fortress-panel rounded-lg overflow-x-auto max-w-full min-w-0">
              <div className="px-4 py-3 border-b border-[#00D9FF]/20 flex items-center justify-between">
                <h2 className="font-display text-xs font-bold tracking-wider uppercase text-[#EAF6FF]">
                  Portfolio Holdings
                </h2>
                <span className="font-mono-num text-[10px] text-[#8194AA]">{filteredHoldings.length} positions</span>
              </div>
              <table className="w-full text-left text-xs min-w-[600px]">
                <thead className="border-b border-[#00D9FF]/20 text-[10px] font-display uppercase text-[#8194AA]">
                  <tr>
                    <th className="px-3.5 py-2.5">Ticker</th>
                    <th className="px-3 py-2.5 text-right">Shares</th>
                    <th className="px-3 py-2.5 text-right">Basis</th>
                    <th className="px-3 py-2.5 text-right">Actual / Target</th>
                    <th className="px-3 py-2.5 text-right">Value</th>
                    <th className="px-3 py-2.5 text-center">Status</th>
                    <th className="px-3 py-2.5 text-right" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#00D9FF]/12">
                  {filteredHoldings.map((h) => {
                    const actualPct = metrics.totalValue > 0 ? ((h.marketValue / metrics.totalValue) * 100).toFixed(1) : "0.0";
                    return (
                      <tr key={h.id} className="hover:bg-[#00D9FF]/6">
                        <td className="px-3.5 py-2.5">
                          <div className="font-mono-num font-bold text-[#00D9FF]">{h.ticker}</div>
                          <div className="text-[10px] text-[#8194AA] truncate max-w-[160px]">{h.securityName}</div>
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono-num text-[#8194AA]">{formatShares(h.quantity)}</td>
                        <td className="px-3 py-2.5 text-right font-mono-num text-[#8194AA]">
                          {h.costBasis === null ? "—" : formatCurrency(h.costBasis, privacy)}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono-num text-[#EAF6FF]">
                          {actualPct}% <span className="text-[#FFD166]">/ {h.allocationTarget}%</span>
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono-num font-semibold text-[#B6FF00]">
                          {formatCurrency(h.marketValue, privacy)}
                        </td>
                        <td className="px-3 py-2.5 text-center">
                          <StatusBadge status={isStaleDate(h.valuationDate) && h.dataStatus !== "demo" ? "stale" : h.dataStatus} />
                        </td>
                        <td className="px-3 py-2.5 text-right whitespace-nowrap">
                          <button
                            type="button"
                            aria-label={`Edit ${h.ticker}`}
                            onClick={() => handleOpenEdit(h)}
                            className="p-1 text-[#8194AA] hover:text-[#00D9FF] cursor-pointer"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            aria-label={`Delete ${h.ticker}`}
                            onClick={() =>
                              setStore((prev) => ({ ...prev, holdings: prev.holdings.filter((x) => x.id !== h.id) }))
                            }
                            className="p-1 text-[#8194AA] hover:text-[#FF355E] cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* 6 Secondary Metrics matching wireframe */}
          <div className="grid grid-cols-2 lg:grid-cols-6 gap-3 text-xs font-mono-num">
            <div className="fortress-panel rounded-lg p-3">
              <div className="text-[10px] text-[#8194AA] uppercase">Contributions</div>
              <div className="text-base font-bold text-[#00D9FF] mt-1">{formatCurrency(metrics.contributions, privacy)}</div>
              <div className="text-[9px] text-[#8194AA]">Withdrawals: {formatCurrency(metrics.withdrawals, privacy)}</div>
            </div>
            <div className="fortress-panel rounded-lg p-3">
              <div className="text-[10px] text-[#8194AA] uppercase">Dividend Income</div>
              <div className="text-base font-bold text-[#B6FF00] mt-1">{formatCurrency(metrics.actualDividendIncome + metrics.actualInterestIncome, privacy)}</div>
              <div className="text-[9px] text-[#8194AA]">Est. forward: {formatCurrency(metrics.estimatedAnnualYieldIncome, privacy)}/yr</div>
            </div>
            <div className="fortress-panel rounded-lg p-3">
              <div className="text-[10px] text-[#8194AA] uppercase">Realized Gains</div>
              <div className={`text-base font-bold mt-1 ${metrics.realizedGains >= 0 ? "text-[#B6FF00]" : "text-[#FF355E]"}`}>
                {formatCurrency(metrics.realizedGains, privacy)}
              </div>
              <div className="text-[9px] text-[#8194AA]">From closed lots</div>
            </div>
            <div className="fortress-panel rounded-lg p-3">
              <div className="text-[10px] text-[#8194AA] uppercase">Investment Fees</div>
              <div className="text-base font-bold text-[#FFB020] mt-1">{formatCurrency(metrics.fees, privacy)}</div>
              <div className="text-[9px] text-[#8194AA]">Statement reported</div>
            </div>
            <div className="fortress-panel rounded-lg p-3">
              <div className="text-[10px] text-[#8194AA] uppercase">Allocation Drift</div>
              <div className="text-base font-bold text-[#FFD166] mt-1">
                {Math.max(...metrics.rebalancingHints.map((r) => Math.abs(r.driftPct)), 0).toFixed(1)}%
              </div>
              <div className="text-[9px] text-[#8194AA]">Max single-position drift</div>
            </div>
            <div className="fortress-panel rounded-lg p-3">
              <div className="text-[10px] text-[#8194AA] uppercase">Perf. History</div>
              <div className="text-base font-bold text-[#8194AA] mt-1">
                {metrics.unrealizedGainPct !== null ? `${metrics.unrealizedGainPct}%` : "N/A"}
              </div>
              <div className="text-[9px] text-[#8194AA]">Time-weighted requires history</div>
            </div>
          </div>

          {/* Educational Rebalancing Scenario */}
          <div className="fortress-panel rounded-lg p-4 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-display text-xs font-bold tracking-wider uppercase text-[#FFD166]">
                Educational Rebalancing Scenario (Read-Only · Never Executes Trades)
              </h2>
              <span className="text-[10px] text-[#8194AA]">Target weights preserved from holdings</span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2 text-xs font-mono-num">
              {metrics.rebalancingHints.map((hint) => (
                <div key={hint.ticker} className="rounded border border-[#00D9FF]/20 bg-[#050A12]/70 px-3 py-2 flex items-center justify-between gap-2">
                  <div>
                    <div className="font-bold text-[#EAF6FF]">{hint.ticker}</div>
                    <div className="text-[10px] text-[#8194AA]">
                      {hint.action} ({hint.driftPct >= 0 ? "+" : ""}{hint.driftPct}%)
                    </div>
                  </div>
                  <div className={hint.dollarDelta >= 0 ? "text-[#B6FF00]" : "text-[#FFB020]"}>
                    {hint.dollarDelta >= 0 ? "+" : ""}{formatCurrency(hint.dollarDelta, privacy)}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </>
      )}

      {/* Add / Edit Holding Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-3 backdrop-blur-sm" role="dialog" aria-modal="true" aria-label={editingId ? "Edit Holding" : "Add Holding"}>
          <form onSubmit={handleSaveHolding} className="fortress-panel-bright corner-bracket w-full max-w-lg max-h-[90dvh] overflow-y-auto rounded-lg p-5 space-y-3 text-xs">
            <div className="flex items-center justify-between border-b border-[#00D9FF]/20 pb-2">
              <h3 className="font-display text-sm font-bold uppercase tracking-wider text-[#EAF6FF]">
                {editingId ? "Edit Holding" : "Add Portfolio Holding"}
              </h3>
              <button type="button" onClick={() => setModalOpen(false)} className="text-[#8194AA] hover:text-[#EAF6FF] cursor-pointer"><X className="h-4 w-4" /></button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <label className="space-y-1"><span className="text-[#8194AA]">Account Alias</span><input required value={form.accountAlias} onChange={(e) => setForm({ ...form, accountAlias: e.target.value })} className="w-full rounded border border-[#00D9FF]/30 bg-[#050A12] px-2.5 py-1.5 text-[#EAF6FF]" /></label>
              <label className="space-y-1"><span className="text-[#8194AA]">Ticker</span><input required value={form.ticker} onChange={(e) => setForm({ ...form, ticker: e.target.value })} placeholder="VTI" className="w-full rounded border border-[#00D9FF]/30 bg-[#050A12] px-2.5 py-1.5 font-mono-num uppercase text-[#EAF6FF]" /></label>
              <label className="space-y-1 sm:col-span-2"><span className="text-[#8194AA]">Security Name</span><input value={form.securityName} onChange={(e) => setForm({ ...form, securityName: e.target.value })} className="w-full rounded border border-[#00D9FF]/30 bg-[#050A12] px-2.5 py-1.5 text-[#EAF6FF]" /></label>
              <label className="space-y-1"><span className="text-[#8194AA]">Asset Class</span><select value={form.assetClass} onChange={(e) => setForm({ ...form, assetClass: e.target.value as WealthHoldingRecord["assetClass"] })} className="w-full rounded border border-[#00D9FF]/30 bg-[#050A12] px-2.5 py-1.5 text-[#EAF6FF]">{ASSET_CLASSES.map((c) => <option key={c} value={c}>{c}</option>)}</select></label>
              <label className="space-y-1"><span className="text-[#8194AA]">Quantity (fractional ok)</span><input type="number" step="0.000001" value={form.quantity} onChange={(e) => setForm({ ...form, quantity: e.target.value })} className="w-full rounded border border-[#00D9FF]/30 bg-[#050A12] px-2.5 py-1.5 font-mono-num text-[#EAF6FF]" /></label>
              <label className="space-y-1"><span className="text-[#8194AA]">Market Value ($)</span><input required type="number" step="0.01" value={form.marketValue} onChange={(e) => setForm({ ...form, marketValue: e.target.value })} className="w-full rounded border border-[#00D9FF]/30 bg-[#050A12] px-2.5 py-1.5 font-mono-num text-[#EAF6FF]" /></label>
              <label className="space-y-1"><span className="text-[#8194AA]">Cost Basis (optional)</span><input type="number" step="0.01" value={form.costBasis} onChange={(e) => setForm({ ...form, costBasis: e.target.value })} placeholder="Leave blank if unknown" className="w-full rounded border border-[#00D9FF]/30 bg-[#050A12] px-2.5 py-1.5 font-mono-num text-[#EAF6FF]" /></label>
              <label className="space-y-1"><span className="text-[#8194AA]">Target Allocation %</span><input type="number" step="0.5" value={form.allocationTarget} onChange={(e) => setForm({ ...form, allocationTarget: e.target.value })} className="w-full rounded border border-[#00D9FF]/30 bg-[#050A12] px-2.5 py-1.5 font-mono-num text-[#EAF6FF]" /></label>
              <label className="space-y-1"><span className="text-[#8194AA]">Valuation Date</span><input type="date" value={form.valuationDate} onChange={(e) => setForm({ ...form, valuationDate: e.target.value })} className="w-full rounded border border-[#00D9FF]/30 bg-[#050A12] px-2.5 py-1.5 text-[#EAF6FF]" /></label>
              <label className="space-y-1"><span className="text-[#8194AA]">Actual Dividends ($)</span><input type="number" step="0.01" value={form.dividendIncome} onChange={(e) => setForm({ ...form, dividendIncome: e.target.value })} className="w-full rounded border border-[#00D9FF]/30 bg-[#050A12] px-2.5 py-1.5 font-mono-num text-[#EAF6FF]" /></label>
              <label className="space-y-1"><span className="text-[#8194AA]">Fees ($)</span><input type="number" step="0.01" value={form.fees} onChange={(e) => setForm({ ...form, fees: e.target.value })} className="w-full rounded border border-[#00D9FF]/30 bg-[#050A12] px-2.5 py-1.5 font-mono-num text-[#EAF6FF]" /></label>
            </div>
            <label className="flex items-center gap-2 text-[#EAF6FF]">
              <input type="checkbox" checked={form.isCashPosition} onChange={(e) => setForm({ ...form, isCashPosition: e.target.checked })} className="accent-[#00D9FF]" />
              Cash / Settlement Position (distinguished from securities)
            </label>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setModalOpen(false)} className="rounded border border-[#00D9FF]/35 px-3 py-1.5 text-[#8194AA] cursor-pointer">Cancel</button>
              <button type="submit" className="rounded bg-[#B6FF00] px-4 py-1.5 font-bold text-[#050A12] cursor-pointer">Save Holding</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

// ==================== RETIREMENT PLANNING UPGRADE ==================== //

const EMPTY_RET_FORM = {
  accountAlias: "",
  accountType: "401(k)" as RetirementAccountType,
  institution: "",
  balance: "",
  vestedBalance: "",
  employeeContribution: "",
  employerContribution: "",
  fees: "0",
  withdrawals: "0",
  currency: "USD" as SupportedCurrency,
  statementDate: new Date().toISOString().slice(0, 10),
};

export function RetirementWorkspace() {
  const { showNotice } = useFinance();
  const { settings } = useVoice();
  const privacy = settings.privacyMode;
  const { store, setStore, setDataMode, saveMappingProfile, rollbackBatch } = useUniversalStore();

  const accounts = useMemo(() => getVisibleRetirementAccounts(store), [store]);
  const totalRetirementBalance = useMemo(
    () => roundCents(accounts.reduce((s, a) => s + a.balance, 0)),
    [accounts]
  );

  const [showCompare, setShowCompare] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState(EMPTY_RET_FORM);

  const [assumptions, setAssumptions] = useState<RetirementAssumptions>({
    currentAge: 37,
    targetRetirementAge: 62,
    startingPortfolio: totalRetirementBalance,
    monthlyContribution: 1800,
    employerMatchMonthly: 400,
    annualContributionGrowthPct: 2.0,
    annualReturnPct: 7.0,
    inflationPct: 2.5,
    annualInvestmentFeesPct: 0.5,
    withdrawalRatePct: 4.0,
    desiredRetirementIncomeAnnual: 84000,
    retirementDurationYears: 30,
    otherExpectedIncomeAnnual: 24000,
  });

  // Sync starting portfolio whenever approved account balances change
  useEffect(() => {
    setAssumptions((prev) => ({ ...prev, startingPortfolio: totalRetirementBalance }));
  }, [totalRetirementBalance]);

  const projection = useMemo(() => computeRetirementProjections(assumptions), [assumptions]);

  const handleOpenAdd = () => {
    setEditingId(null);
    setForm(EMPTY_RET_FORM);
    setModalOpen(true);
  };

  const handleOpenEdit = (a: RetirementAccountRecord) => {
    setEditingId(a.id);
    setForm({
      accountAlias: a.accountAlias,
      accountType: a.accountType,
      institution: a.institution,
      balance: String(a.balance),
      vestedBalance: a.vestedBalance === null ? "" : String(a.vestedBalance),
      employeeContribution: a.employeeContribution === null ? "" : String(a.employeeContribution),
      employerContribution: a.employerContribution === null ? "" : String(a.employerContribution),
      fees: String(a.fees),
      withdrawals: String(a.withdrawals),
      currency: a.currency,
      statementDate: a.statementDate,
    });
    setModalOpen(true);
  };

  const handleSaveAccount = (e: React.FormEvent) => {
    e.preventDefault();
    const bal = roundCents(Math.max(0, Number(form.balance) || 0));
    if (!form.accountAlias.trim() || bal < 0) return;
    const rec: RetirementAccountRecord = {
      id: editingId || `ret-${Date.now()}`,
      accountAlias: form.accountAlias.trim(),
      accountType: form.accountType,
      institution: form.institution.trim() || "Custodian",
      balance: bal,
      vestedBalance: form.vestedBalance.trim() ? roundCents(Math.max(0, Number(form.vestedBalance))) : null,
      employeeContribution: form.employeeContribution.trim() ? roundCents(Math.max(0, Number(form.employeeContribution))) : null,
      employerContribution: form.employerContribution.trim() ? roundCents(Math.max(0, Number(form.employerContribution))) : null,
      fees: roundCents(Math.max(0, Number(form.fees) || 0)),
      withdrawals: roundCents(Math.max(0, Number(form.withdrawals) || 0)),
      currency: form.currency,
      statementDate: form.statementDate || new Date().toISOString().slice(0, 10),
      dataSource: "Manual Entry",
      dataStatus: "provisional",
    };
    setStore((prev) => ({
      ...prev,
      retirementAccounts: editingId
        ? prev.retirementAccounts.map((x) => (x.id === editingId ? rec : x))
        : [...prev.retirementAccounts, rec],
    }));
    setModalOpen(false);
    showNotice(editingId ? `Updated ${rec.accountAlias}.` : `Added ${rec.accountAlias}.`);
  };

  const handleImportRetirement = async (payload: NormalizedImportPayload) => {
    const batchId = `imp-r-${Date.now()}`;
    const newRecords: RetirementAccountRecord[] = [];
    let duplicates = 0;

    for (const r of payload.rows) {
      const alias = String(r.account_alias || payload.accountAlias || "Retirement Account").trim();
      const rawType = String(r.account_type || "401(k)").trim();
      const matchedType = RETIREMENT_TYPES.find((t) => t.toLowerCase() === rawType.toLowerCase()) || "Other";
      const balance = typeof r.balance === "number" ? roundCents(r.balance) : 0;
      const statementDate = String(r.statement_date || payload.statementDate || new Date().toISOString().slice(0, 10));

      if (isDuplicateRetirementAccount([...store.retirementAccounts, ...newRecords], { accountAlias: alias, accountType: matchedType, statementDate, balance })) {
        duplicates++;
        continue;
      }

      newRecords.push({
        id: `${batchId}-${newRecords.length}`,
        accountAlias: alias,
        accountType: matchedType,
        institution: String(r.institution || "Custodian"),
        balance,
        vestedBalance: typeof r.vested_balance === "number" ? roundCents(r.vested_balance) : null,
        employeeContribution: typeof r.employee_contribution === "number" ? roundCents(r.employee_contribution) : null,
        employerContribution: typeof r.employer_contribution === "number" ? roundCents(r.employer_contribution) : null,
        fees: typeof r.fees === "number" ? roundCents(r.fees) : 0,
        withdrawals: typeof r.withdrawals === "number" ? roundCents(r.withdrawals) : 0,
        currency: (String(r.currency || payload.currency).toUpperCase() as SupportedCurrency) || "USD",
        statementDate,
        dataSource: `Approved CSV (${payload.filename})`,
        dataStatus: isStaleDate(statementDate) ? "stale" : "verified",
        importBatchId: batchId,
      });
    }

    const batch: UniversalCsvImportBatch = {
      id: batchId,
      moduleId: "retirement-accounts",
      filename: payload.filename,
      fileSha256: payload.fileSha256,
      rowCount: payload.rows.length,
      importedCount: newRecords.length,
      duplicateCount: duplicates,
      statementDate: payload.statementDate,
      importedAt: new Date().toISOString(),
      currency: payload.currency,
      dataStatus: "verified",
      accountAlias: payload.accountAlias,
      rolledBack: false,
      addedRecordIds: newRecords.map((n) => n.id),
    };

    setStore((prev) => ({
      ...prev,
      dataMode: "production",
      retirementAccounts: [...prev.retirementAccounts, ...newRecords],
      importBatches: [batch, ...prev.importBatches],
    }));

    showNotice(`Imported ${newRecords.length} retirement account(s) into Production Mode (${duplicates} duplicates skipped).`);
    return { imported: newRecords.length, duplicates };
  };

  return (
    <div className="space-y-4">
      {/* Header matching FORTRESS FINANCIAL | RETIREMENT PLANNING wireframe */}
      <div className="fortress-panel-bright corner-bracket rounded-lg p-4 sm:p-5 space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#00D9FF]/25 pb-3">
          <div>
            <div className="font-mono-num text-[10px] uppercase tracking-[0.16em] text-[#00D9FF]">
              FORTRESS FINANCIAL | RETIREMENT PLANNING
            </div>
            <h1 className="font-display text-lg font-bold tracking-[0.1em] uppercase text-[#EAF6FF] mt-0.5">
              Retirement Accounts &amp; Multi-Scenario Projections
            </h1>
            <p className="text-[11px] text-[#8194AA] mt-0.5">
              401(k), Roth IRA, Traditional IRA, 403(b), 457, SEP, SIMPLE &amp; Pension · Net-of-fees compounding
            </p>
          </div>
          <select
            aria-label="Retirement data mode"
            value={store.dataMode}
            onChange={(e) => setDataMode(e.target.value as PortfolioDataMode)}
            className="rounded border border-[#00D9FF]/35 bg-[#050A12] px-2.5 py-1 text-[11px] font-mono-num text-[#EAF6FF]"
          >
            <option value="demo">Demo Mode (Fixtures)</option>
            <option value="production">Production Mode (Real Only)</option>
          </select>
        </div>

        <FinancialImportExportToolbar
          moduleId="retirement-accounts"
          importLabel="IMPORT STATEMENT"
          exportLabel="EXPORT CSV"
          addLabel="ADD ACCOUNT"
          defaultAccountAlias="Employer 401(k)"
          onImportApproved={handleImportRetirement}
          onAddRecord={handleOpenAdd}
          importHistory={store.importBatches}
          onRollbackBatch={rollbackBatch}
          mappingProfiles={store.mappingProfiles}
          onSaveMappingProfile={saveMappingProfile}
          existingFileHashes={store.importBatches.filter((b) => !b.rolledBack).map((b) => b.fileSha256)}
          onBuildExport={({ redact }) => ({
            filename: `fortress-retirement-${new Date().toISOString().slice(0, 10)}.csv`,
            headers: [
              "account_alias", "account_type", "institution", "balance", "vested_balance",
              "employee_contribution", "employer_contribution", "fees", "withdrawals", "currency", "statement_date",
            ],
            rows: accounts.map((a) => [
              redact ? "[REDACTED]" : a.accountAlias,
              a.accountType,
              redact ? "[REDACTED]" : a.institution,
              a.balance,
              a.vestedBalance ?? "",
              a.employeeContribution ?? "",
              a.employerContribution ?? "",
              a.fees,
              a.withdrawals,
              a.currency,
              a.statementDate,
            ]),
            metadataLines: [
              `Data Mode: ${store.dataMode.toUpperCase()}`,
              "Total Balance Verified From Listed Accounts Only.",
            ],
          })}
          onRecalculate={() => showNotice("Retirement scenarios recalculated.")}
        />
      </div>

      {/* CURRENT RETIREMENT ACCOUNTS matching wireframe */}
      <div className="fortress-panel rounded-lg p-4 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-display text-xs font-bold tracking-wider uppercase text-[#EAF6FF]">
            Current Retirement Accounts
          </h2>
          <span className="font-mono-num text-[10px] text-[#8194AA]">
            {accounts.length} account(s) · Zero duplicate aggregation
          </span>
        </div>

        {accounts.length === 0 ? (
          <div className="rounded border border-[#00D9FF]/15 bg-[#050A12]/60 p-6 text-center text-xs text-[#8194AA]">
            No {store.dataMode === "production" ? "approved production" : ""} retirement accounts loaded. Click <strong>IMPORT STATEMENT</strong> or <strong>ADD ACCOUNT</strong>.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs min-w-[540px] font-mono-num">
              <tbody className="divide-y divide-[#00D9FF]/12">
                {accounts.map((a) => (
                  <tr key={a.id} className="hover:bg-[#00D9FF]/6">
                    <td className="py-2 pr-3 font-sans">
                      <div className="font-semibold text-[#EAF6FF]">{a.accountType} — {a.accountAlias}</div>
                      <div className="text-[10px] text-[#8194AA]">{a.institution} · Statement {a.statementDate}</div>
                    </td>
                    <td className="py-2 px-2 text-right text-[10px] text-[#8194AA]">
                      {a.employeeContribution !== null ? `Emp ${formatCurrency(a.employeeContribution, privacy)}` : "Emp —"}
                      {" · "}
                      {a.employerContribution !== null ? `Match ${formatCurrency(a.employerContribution, privacy)}` : "Match —"}
                    </td>
                    <td className="py-2 px-2 text-center"><StatusBadge status={isStaleDate(a.statementDate) && a.dataStatus !== "demo" ? "stale" : a.dataStatus} /></td>
                    <td className="py-2 px-2 text-right font-bold text-[#00D9FF]">{formatCurrency(a.balance, privacy)}</td>
                    <td className="py-2 pl-2 text-right whitespace-nowrap">
                      <button type="button" onClick={() => handleOpenEdit(a)} className="p-1 text-[#8194AA] hover:text-[#00D9FF] cursor-pointer" aria-label={`Edit ${a.accountAlias}`}><Pencil className="h-3.5 w-3.5" /></button>
                      <button type="button" onClick={() => setStore((prev) => ({ ...prev, retirementAccounts: prev.retirementAccounts.filter((x) => x.id !== a.id) }))} className="p-1 text-[#8194AA] hover:text-[#FF355E] cursor-pointer" aria-label={`Delete ${a.accountAlias}`}><Trash2 className="h-3.5 w-3.5" /></button>
                    </td>
                  </tr>
                ))}
                <tr className="border-t-2 border-[#00D9FF]/35">
                  <td className="py-2.5 font-display font-bold tracking-wider uppercase text-[#EAF6FF]">Total</td>
                  <td colSpan={2} />
                  <td className="py-2.5 text-right text-base font-bold text-[#B6FF00]">{formatCurrency(totalRetirementBalance, privacy)}</td>
                  <td />
                </tr>
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Assumptions + Results Split */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-5 fortress-panel rounded-lg p-4 space-y-3 text-xs">
          <h2 className="font-display text-xs font-bold tracking-wider uppercase text-[#EAF6FF]">
            Retirement Assumptions
          </h2>
          <div className="grid grid-cols-2 gap-2.5">
            <label className="space-y-1"><span className="text-[#8194AA]">Current Age</span><input type="number" min={18} max={80} value={assumptions.currentAge} onChange={(e) => setAssumptions((p) => ({ ...p, currentAge: Number(e.target.value) || 37 }))} className="w-full rounded border border-[#00D9FF]/30 bg-[#050A12] px-2.5 py-1.5 font-mono-num text-[#EAF6FF]" /></label>
            <label className="space-y-1"><span className="text-[#8194AA]">Target Ret. Age</span><input type="number" min={assumptions.currentAge + 1} max={85} value={assumptions.targetRetirementAge} onChange={(e) => setAssumptions((p) => ({ ...p, targetRetirementAge: Number(e.target.value) || 62 }))} className="w-full rounded border border-[#00D9FF]/30 bg-[#050A12] px-2.5 py-1.5 font-mono-num text-[#EAF6FF]" /></label>
            <label className="space-y-1"><span className="text-[#8194AA]">Starting Portfolio ($)</span><input type="number" min={0} step={1000} value={assumptions.startingPortfolio} onChange={(e) => setAssumptions((p) => ({ ...p, startingPortfolio: Math.max(0, Number(e.target.value) || 0) }))} className="w-full rounded border border-[#00D9FF]/30 bg-[#050A12] px-2.5 py-1.5 font-mono-num text-[#00D9FF]" /></label>
            <label className="space-y-1"><span className="text-[#8194AA]">Monthly Contrib ($)</span><input type="number" min={0} step={50} value={assumptions.monthlyContribution} onChange={(e) => setAssumptions((p) => ({ ...p, monthlyContribution: Math.max(0, Number(e.target.value) || 0) }))} className="w-full rounded border border-[#00D9FF]/30 bg-[#050A12] px-2.5 py-1.5 font-mono-num text-[#B6FF00]" /></label>
            <label className="space-y-1"><span className="text-[#8194AA]">Employer Match ($/mo)</span><input type="number" min={0} step={25} value={assumptions.employerMatchMonthly} onChange={(e) => setAssumptions((p) => ({ ...p, employerMatchMonthly: Math.max(0, Number(e.target.value) || 0) }))} className="w-full rounded border border-[#00D9FF]/30 bg-[#050A12] px-2.5 py-1.5 font-mono-num text-[#EAF6FF]" /></label>
            <label className="space-y-1"><span className="text-[#8194AA]">Contrib Growth %/yr</span><input type="number" min={0} max={15} step={0.5} value={assumptions.annualContributionGrowthPct} onChange={(e) => setAssumptions((p) => ({ ...p, annualContributionGrowthPct: Math.max(0, Number(e.target.value) || 0) }))} className="w-full rounded border border-[#00D9FF]/30 bg-[#050A12] px-2.5 py-1.5 font-mono-num text-[#EAF6FF]" /></label>
            <label className="space-y-1"><span className="text-[#8194AA]">Annual Return %</span><input type="number" min={1} max={14} step={0.5} value={assumptions.annualReturnPct} onChange={(e) => setAssumptions((p) => ({ ...p, annualReturnPct: Number(e.target.value) || 7 }))} className="w-full rounded border border-[#00D9FF]/30 bg-[#050A12] px-2.5 py-1.5 font-mono-num text-[#FFD166]" /></label>
            <label className="space-y-1"><span className="text-[#8194AA]">Inflation %</span><input type="number" min={0} max={10} step={0.1} value={assumptions.inflationPct} onChange={(e) => setAssumptions((p) => ({ ...p, inflationPct: Math.max(0, Number(e.target.value) || 0) }))} className="w-full rounded border border-[#00D9FF]/30 bg-[#050A12] px-2.5 py-1.5 font-mono-num text-[#FFB020]" /></label>
            <label className="space-y-1"><span className="text-[#8194AA]">Investment Fees %</span><input type="number" min={0} max={5} step={0.05} value={assumptions.annualInvestmentFeesPct} onChange={(e) => setAssumptions((p) => ({ ...p, annualInvestmentFeesPct: Math.max(0, Number(e.target.value) || 0) }))} className="w-full rounded border border-[#00D9FF]/30 bg-[#050A12] px-2.5 py-1.5 font-mono-num text-[#EAF6FF]" /></label>
            <label className="space-y-1"><span className="text-[#8194AA]">Withdrawal Rate %</span><input type="number" min={1} max={10} step={0.1} value={assumptions.withdrawalRatePct} onChange={(e) => setAssumptions((p) => ({ ...p, withdrawalRatePct: Math.max(0, Number(e.target.value) || 4) }))} className="w-full rounded border border-[#00D9FF]/30 bg-[#050A12] px-2.5 py-1.5 font-mono-num text-[#EAF6FF]" /></label>
            <label className="space-y-1"><span className="text-[#8194AA]">Desired Income ($/yr)</span><input type="number" min={0} step={1000} value={assumptions.desiredRetirementIncomeAnnual} onChange={(e) => setAssumptions((p) => ({ ...p, desiredRetirementIncomeAnnual: Math.max(0, Number(e.target.value) || 0) }))} className="w-full rounded border border-[#00D9FF]/30 bg-[#050A12] px-2.5 py-1.5 font-mono-num text-[#EAF6FF]" /></label>
            <label className="space-y-1"><span className="text-[#8194AA]">Other Income ($/yr)</span><input type="number" min={0} step={1000} value={assumptions.otherExpectedIncomeAnnual} onChange={(e) => setAssumptions((p) => ({ ...p, otherExpectedIncomeAnnual: Math.max(0, Number(e.target.value) || 0) }))} className="w-full rounded border border-[#00D9FF]/30 bg-[#050A12] px-2.5 py-1.5 font-mono-num text-[#EAF6FF]" /></label>
          </div>
          <div className="flex flex-wrap gap-2 pt-2">
            <button type="button" onClick={() => showNotice(`Projection updated (${projection.yearsToRetirement} yrs, net return ${projection.effectiveNetReturnPct}%).`)} className="fortress-chamfer flex-1 rounded-sm border border-[#00D9FF]/75 bg-[#00D9FF]/15 px-3 py-2 font-display text-[10px] font-bold tracking-wider uppercase text-[#EAF6FF] cursor-pointer">
              RUN PROJECTION
            </button>
            <button type="button" onClick={() => setShowCompare((v) => !v)} className="fortress-chamfer flex-1 rounded-sm border border-[#FFD166]/65 bg-[#FFD166]/12 px-3 py-2 font-display text-[10px] font-bold tracking-wider uppercase text-[#FFD166] cursor-pointer">
              {showCompare ? "HIDE SCENARIOS" : "COMPARE SCENARIOS"}
            </button>
          </div>
        </div>

        <div className="lg:col-span-7 space-y-4 min-w-0">
          {/* PROJECTION RESULTS matching wireframe */}
          <div className="fortress-panel-bright rounded-lg p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-xs font-bold tracking-wider uppercase text-[#EAF6FF]">
                Projection Results (Age {assumptions.targetRetirementAge})
              </h2>
              <StatusBadge status="estimated" />
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 text-xs font-mono-num">
              <div className="rounded border border-[#8194AA]/30 bg-[#050A12]/70 p-2.5">
                <div className="text-[10px] text-[#8194AA]">Conservative ({Math.max(0, assumptions.annualReturnPct - 2)}%)</div>
                <div className="text-base font-bold text-[#EAF6FF] mt-0.5">{formatCurrency(projection.conservativeFinal, privacy)}</div>
              </div>
              <div className="rounded border border-[#00D9FF]/50 bg-[#00D9FF]/10 p-2.5">
                <div className="text-[10px] text-[#00D9FF]">Baseline ({assumptions.annualReturnPct}%)</div>
                <div className="text-base font-bold text-[#FFD166] mt-0.5">{formatCurrency(projection.baselineFinal, privacy)}</div>
              </div>
              <div className="rounded border border-[#B6FF00]/40 bg-[#B6FF00]/10 p-2.5">
                <div className="text-[10px] text-[#B6FF00]">Optimistic ({assumptions.annualReturnPct + 2}%)</div>
                <div className="text-base font-bold text-[#B6FF00] mt-0.5">{formatCurrency(projection.optimisticFinal, privacy)}</div>
              </div>
              <div className="rounded border border-[#00D9FF]/20 bg-[#050A12]/70 p-2.5">
                <div className="text-[10px] text-[#8194AA]">Inflation-Adjusted</div>
                <div className="text-base font-bold text-[#00D9FF] mt-0.5">{formatCurrency(projection.inflationAdjustedFinal, privacy)}</div>
              </div>
              <div className="rounded border border-[#00D9FF]/20 bg-[#050A12]/70 p-2.5">
                <div className="text-[10px] text-[#8194AA]">Est. Annual Income</div>
                <div className="text-base font-bold text-[#B6FF00] mt-0.5">{formatCurrency(projection.estimatedTotalAnnualIncomeWithOther, privacy)}/yr</div>
              </div>
              <div className="rounded border border-[#00D9FF]/20 bg-[#050A12]/70 p-2.5">
                <div className="text-[10px] text-[#8194AA]">Funding Gap</div>
                <div className={`text-base font-bold mt-0.5 ${projection.retirementFundingGapAnnual > 0 ? "text-[#FF355E]" : "text-[#B6FF00]"}`}>
                  {projection.retirementFundingGapAnnual > 0
                    ? `-${formatCurrency(projection.retirementFundingGapAnnual, privacy)}/yr`
                    : `+${formatCurrency(Math.abs(projection.retirementFundingGapAnnual), privacy)}/yr`}
                </div>
              </div>
            </div>
            <div className="flex flex-wrap justify-between gap-2 text-[10px] font-mono-num text-[#8194AA] border-t border-[#00D9FF]/15 pt-2">
              <span>Future Contributions: {formatCurrency(projection.totalFutureContributions, privacy)}</span>
              <span>Est. Investment Growth: {formatCurrency(projection.estimatedInvestmentGrowth, privacy)}</span>
              <span>Net Return (after {assumptions.annualInvestmentFeesPct}% fee): {projection.effectiveNetReturnPct}%</span>
            </div>
            <p className="text-[10px] text-[#8194AA] leading-relaxed">{projection.disclosure}</p>
          </div>

          <div className="fortress-panel rounded-lg p-4 min-w-0">
            <h2 className="font-display text-xs font-bold tracking-wider uppercase text-[#EAF6FF] mb-2">
              {showCompare ? "Scenario Comparison Curve" : "Baseline Compounding Curve"}
            </h2>
            <div className="h-[250px] sm:h-[290px] w-full min-w-0">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={projection.points}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(0,217,255,0.12)" />
                  <XAxis dataKey="age" stroke="#8194AA" fontSize={10} />
                  <YAxis stroke="#8194AA" fontSize={10} />
                  <Tooltip contentStyle={{ backgroundColor: "#081525", border: "1px solid #00D9FF", fontSize: 12 }} />
                  {showCompare && <Area type="monotone" dataKey="optimistic" stroke="#B6FF00" fill="rgba(182,255,0,0.08)" name="Optimistic" />}
                  <Area type="monotone" dataKey="baseline" stroke="#FFD166" fill="rgba(255,209,102,0.16)" name="Baseline" />
                  {showCompare && <Area type="monotone" dataKey="conservative" stroke="#8194AA" fill="rgba(129,148,170,0.08)" name="Conservative" />}
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>
      </div>

      {/* Add / Edit Retirement Account Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-3 backdrop-blur-sm" role="dialog" aria-modal="true" aria-label={editingId ? "Edit Retirement Account" : "Add Retirement Account"}>
          <form onSubmit={handleSaveAccount} className="fortress-panel-bright corner-bracket w-full max-w-lg max-h-[90dvh] overflow-y-auto rounded-lg p-5 space-y-3 text-xs">
            <div className="flex items-center justify-between border-b border-[#00D9FF]/20 pb-2">
              <h3 className="font-display text-sm font-bold uppercase tracking-wider text-[#EAF6FF]">
                {editingId ? "Edit Retirement Account" : "Add Retirement Account"}
              </h3>
              <button type="button" onClick={() => setModalOpen(false)} className="text-[#8194AA] hover:text-[#EAF6FF] cursor-pointer"><X className="h-4 w-4" /></button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <label className="space-y-1"><span className="text-[#8194AA]">Account Name</span><input required value={form.accountAlias} onChange={(e) => setForm({ ...form, accountAlias: e.target.value })} placeholder="Employer 401(k)" className="w-full rounded border border-[#00D9FF]/30 bg-[#050A12] px-2.5 py-1.5 text-[#EAF6FF]" /></label>
              <label className="space-y-1"><span className="text-[#8194AA]">Account Type</span><select value={form.accountType} onChange={(e) => setForm({ ...form, accountType: e.target.value as RetirementAccountType })} className="w-full rounded border border-[#00D9FF]/30 bg-[#050A12] px-2.5 py-1.5 text-[#EAF6FF]">{RETIREMENT_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}</select></label>
              <label className="space-y-1"><span className="text-[#8194AA]">Institution</span><input value={form.institution} onChange={(e) => setForm({ ...form, institution: e.target.value })} placeholder="Fidelity" className="w-full rounded border border-[#00D9FF]/30 bg-[#050A12] px-2.5 py-1.5 text-[#EAF6FF]" /></label>
              <label className="space-y-1"><span className="text-[#8194AA]">Balance ($)</span><input required type="number" step="0.01" value={form.balance} onChange={(e) => setForm({ ...form, balance: e.target.value })} className="w-full rounded border border-[#00D9FF]/30 bg-[#050A12] px-2.5 py-1.5 font-mono-num text-[#EAF6FF]" /></label>
              <label className="space-y-1"><span className="text-[#8194AA]">Vested Balance (optional)</span><input type="number" step="0.01" value={form.vestedBalance} onChange={(e) => setForm({ ...form, vestedBalance: e.target.value })} className="w-full rounded border border-[#00D9FF]/30 bg-[#050A12] px-2.5 py-1.5 font-mono-num text-[#EAF6FF]" /></label>
              <label className="space-y-1"><span className="text-[#8194AA]">Employee Contrib (optional)</span><input type="number" step="0.01" value={form.employeeContribution} onChange={(e) => setForm({ ...form, employeeContribution: e.target.value })} className="w-full rounded border border-[#00D9FF]/30 bg-[#050A12] px-2.5 py-1.5 font-mono-num text-[#EAF6FF]" /></label>
              <label className="space-y-1"><span className="text-[#8194AA]">Employer Match (optional)</span><input type="number" step="0.01" value={form.employerContribution} onChange={(e) => setForm({ ...form, employerContribution: e.target.value })} className="w-full rounded border border-[#00D9FF]/30 bg-[#050A12] px-2.5 py-1.5 font-mono-num text-[#EAF6FF]" /></label>
              <label className="space-y-1"><span className="text-[#8194AA]">Statement Date</span><input type="date" value={form.statementDate} onChange={(e) => setForm({ ...form, statementDate: e.target.value })} className="w-full rounded border border-[#00D9FF]/30 bg-[#050A12] px-2.5 py-1.5 text-[#EAF6FF]" /></label>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setModalOpen(false)} className="rounded border border-[#00D9FF]/35 px-3 py-1.5 text-[#8194AA] cursor-pointer">Cancel</button>
              <button type="submit" className="rounded bg-[#B6FF00] px-4 py-1.5 font-bold text-[#050A12] cursor-pointer">Save Account</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

export function NetWorthWorkspace() {
  const { state, totals, showNotice } = useFinance();
  const { settings } = useVoice();
  const privacy = settings.privacyMode;

  return (
    <div className="space-y-4">
      <div className="fortress-panel rounded-lg p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-lg font-bold tracking-[0.12em] uppercase text-[#EAF6FF]">
            Net Worth &amp; Financial Accounts
          </h1>
          <p className="text-xs text-[#8194AA] mt-0.5">
            Single-account deduplicated consolidation across banking, investment, retirement, and debt records
          </p>
        </div>
        <FinancialImportExportToolbar
          moduleId="net-worth"
          exportLabel="EXPORT CSV"
          onBuildExport={({ redact }) => buildModuleExportCsv("net-worth", state, { redact })}
          onRecalculate={() => showNotice("Net worth totals reconciled.")}
        />
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
        <div className="fortress-panel rounded-lg p-4">
          <div className="text-[11px] text-[#8194AA]">Total Assets</div>
          <div className="font-mono-num text-2xl font-bold text-[#B6FF00] mt-1">{formatCurrency(totals.assets, privacy)}</div>
        </div>
        <div className="fortress-panel rounded-lg p-4">
          <div className="text-[11px] text-[#8194AA]">Total Liabilities</div>
          <div className="font-mono-num text-2xl font-bold text-[#FF355E] mt-1">{formatCurrency(totals.liabilities, privacy)}</div>
        </div>
        <div className="fortress-panel-bright rounded-lg p-4">
          <div className="text-[11px] text-[#00D9FF]">Household Net Worth</div>
          <div className="font-mono-num text-2xl font-bold text-[#FFD166] mt-1">{formatCurrency(totals.netWorth, privacy)}</div>
        </div>
      </div>

      <div className="fortress-panel rounded-lg p-4 min-w-0">
        <h2 className="font-display text-xs font-bold tracking-wider uppercase text-[#EAF6FF] mb-3">
          6-Month Net Worth History
        </h2>
        <div className="h-[260px] sm:h-[300px] w-full min-w-0">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={state.netWorthHistory}>
              <CartesianGrid strokeDasharray="3 3" stroke="rgba(0,217,255,0.12)" />
              <XAxis dataKey="month" stroke="#8194AA" fontSize={11} />
              <YAxis stroke="#8194AA" fontSize={11} />
              <Tooltip contentStyle={{ backgroundColor: "#081525", border: "1px solid #00D9FF", fontSize: 12 }} />
              <Bar dataKey="assets" fill="#007BFF" name="Assets" />
              <Bar dataKey="liabilities" fill="#FF355E" name="Liabilities" />
              <Bar dataKey="netWorth" fill="#FFD166" name="Net Worth" />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      <div className="fortress-panel rounded-lg p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-display text-xs font-bold tracking-wider uppercase text-[#EAF6FF]">
            Account Balance Breakdown
          </h2>
          <FinancialImportExportToolbar
            moduleId="accounts"
            exportLabel="EXPORT ACCOUNTS CSV"
            onBuildExport={({ redact }) => buildModuleExportCsv("accounts", state, { redact })}
          />
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {state.accounts.map((acc) => (
            <div key={acc.id} className="rounded border border-[#00D9FF]/20 bg-[#050A12]/70 p-3">
              <div className="text-xs font-semibold text-[#EAF6FF]">{acc.name}</div>
              <div className="text-[10px] text-[#8194AA]">{acc.institution} · {acc.type}</div>
              <div className={`font-mono-num text-lg font-bold mt-2 ${acc.balance < 0 ? "text-[#FF355E]" : "text-[#00D9FF]"}`}>
                {formatCurrency(acc.balance, privacy)}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
