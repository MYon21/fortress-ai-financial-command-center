import { useMemo, useRef, useState } from "react";
import {
  Calendar as CalendarIcon,
  CheckCircle2,
  Download,
  FileSearch,
  History,
  Plus,
  Search,
  Upload,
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
import { exportTransactionsCsv, formatCurrency, formatSignedCurrency } from "../utils/formatters";
import { BudgetBuilderPanel, ForecastCalendarPanel } from "../components/IntelligencePanels";
import { SmartBudgetAllocationPanel } from "../components/SmartBudgetAllocationPanel";
import {
  FinancialImportExportToolbar,
  type NormalizedImportPayload,
} from "../components/FinancialImportExportToolbar";
import {
  buildModuleExportCsv,
  buildSafeCsvContent,
  triggerCsvDownload,
} from "../services/universalCsvEngine";

export function TransactionsWorkspace() {
  const {
    state,
    dataMode,
    statementBatches,
    addTransaction,
    uploadStatements,
    setActiveWorkspace,
    showNotice,
  } = useFinance();
  const { settings } = useVoice();
  const privacy = settings.privacyMode;

  const [query, setQuery] = useState("");
  const [catFilter, setCatFilter] = useState("all");
  const [accountFilter, setAccountFilter] = useState("all");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [merchant, setMerchant] = useState("");
  const [category, setCategory] = useState("Groceries");
  const [amount, setAmount] = useState("");
  const [accountId, setAccountId] = useState(state.accounts[0]?.id || "acc-checking");
  const [txType, setTxType] = useState<"expense" | "income">("expense");
  const [importOpen, setImportOpen] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [uploading, setUploading] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const categories = useMemo(
    () => Array.from(new Set(state.transactions.map((t) => t.category))).sort(),
    [state.transactions]
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return state.transactions.filter((t) => {
      if (catFilter !== "all" && t.category !== catFilter) return false;
      if (accountFilter !== "all" && t.accountId !== accountFilter) return false;
      if (dateFrom && t.date < dateFrom) return false;
      if (dateTo && t.date > dateTo) return false;
      if (
        q &&
        !t.merchant.toLowerCase().includes(q) &&
        !t.category.toLowerCase().includes(q) &&
        !(t.rawDescription || "").toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [state.transactions, query, catFilter, accountFilter, dateFrom, dateTo]);

  const kpis = useMemo(() => {
    let deposits = 0;
    let withdrawals = 0;
    let verifiedIncome = 0;
    let actualExpenses = 0;
    let needsReview = 0;
    for (const t of filtered) {
      if (t.needsReview) needsReview += 1;
      if (t.amount > 0) {
        deposits += t.amount;
        if (!t.isTransfer && !t.isRefund) verifiedIncome += t.amount;
      } else {
        const abs = Math.abs(t.amount);
        withdrawals += abs;
        if (!t.isTransfer && !t.isCardPayment && !t.isRefund) actualExpenses += abs;
      }
    }
    return {
      deposits,
      withdrawals,
      verifiedIncome,
      actualExpenses,
      netOperating: verifiedIncome - actualExpenses,
      needsReview,
    };
  }, [filtered]);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    const numeric = Number(amount);
    if (!merchant.trim() || !Number.isFinite(numeric) || numeric <= 0) return;
    await addTransaction({
      date: new Date().toISOString().slice(0, 10),
      merchant: merchant.trim(),
      category,
      accountId,
      amount: txType === "expense" ? -numeric : numeric,
      status: "cleared",
    });
    setMerchant("");
    setAmount("");
  };

  const handleExport = () => {
    const csv = exportTransactionsCsv(state);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "fortress-transactions-ledger.csv";
    a.click();
    URL.revokeObjectURL(url);
  };

  const processFiles = async (fileList: FileList | File[]) => {
    const files = Array.from(fileList);
    if (files.length === 0) return;
    setUploading(true);
    try {
      const created = await uploadStatements(files, accountId);
      if (created.length > 0) {
        setImportOpen(false);
        setActiveWorkspace("statement-analysis");
      }
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="fortress-panel rounded-lg p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-lg font-bold tracking-[0.12em] uppercase text-[#EAF6FF]">
            Transactions Ledger
          </h1>
          <p className="text-xs text-[#8194AA] mt-0.5">
            {dataMode === "python-sqlite"
              ? "Live SQLite household ledger · statement intelligence active"
              : "Local Demo Fixture ledger · native CSV / OFX / QFX / QIF import ready"}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setImportOpen((v) => !v)}
            className="flex items-center gap-1.5 rounded-md bg-[#00D9FF] px-3 py-2 text-xs font-semibold text-[#050A12] hover:bg-[#3CE4FF] cursor-pointer"
          >
            <Upload className="h-3.5 w-3.5" />
            Import Statement
          </button>
          <button
            type="button"
            onClick={() => setActiveWorkspace("statement-analysis")}
            className="flex items-center gap-1.5 rounded-md border border-[#8B5CF6]/55 px-3 py-2 text-xs text-[#EAF6FF] hover:bg-[#8B5CF6]/15 cursor-pointer"
          >
            <FileSearch className="h-3.5 w-3.5 text-[#8B5CF6]" />
            Statement Analysis
          </button>
          <button
            type="button"
            onClick={() => setActiveWorkspace("import-history")}
            className="flex items-center gap-1.5 rounded-md border border-[#FFD166]/45 px-3 py-2 text-xs text-[#FFD166] hover:bg-[#FFD166]/10 cursor-pointer"
          >
            <History className="h-3.5 w-3.5" />
            Import History ({statementBatches.length})
          </button>
          <button
            type="button"
            onClick={handleExport}
            className="flex items-center gap-1.5 rounded-md border border-[#00D9FF]/50 px-3 py-2 text-xs text-[#00D9FF] hover:bg-[#00D9FF]/15 cursor-pointer"
          >
            <Download className="h-3.5 w-3.5" />
            Export CSV
          </button>
        </div>
      </div>

      {/* Centralized Universal CSV Schema Toolbar (Template, Safe Redacted Export, Mapped Import) */}
      <div className="fortress-panel rounded-lg px-3 py-2 flex flex-wrap items-center justify-between gap-2">
        <span className="text-[11px] text-[#8194AA]">
          Universal CSV Tools · template, column mapping &amp; redacted export
        </span>
        <FinancialImportExportToolbar
          moduleId="transactions"
          importLabel="MAP CSV"
          exportLabel="SAFE EXPORT"
          defaultAccountAlias={state.accounts.find((a) => a.id === accountId)?.name || "Primary Checking"}
          onImportApproved={async (payload: NormalizedImportPayload) => {
            let imported = 0;
            let duplicates = 0;
            const seen = new Set(
              state.transactions.map((t) => `${t.date}|${t.merchant.toLowerCase()}|${t.amount.toFixed(2)}`)
            );
            for (const row of payload.rows) {
              const date = String(row.date || "").trim();
              const merchant = String(row.merchant || "").trim();
              const amt = Number(row.amount);
              if (!date || !merchant || !Number.isFinite(amt) || amt === 0) continue;
              const sig = `${date}|${merchant.toLowerCase()}|${amt.toFixed(2)}`;
              if (seen.has(sig)) {
                duplicates += 1;
                continue;
              }
              seen.add(sig);
              await addTransaction({
                date,
                merchant,
                category: String(row.category || "Uncategorized"),
                accountId,
                amount: amt,
                status: String(row.status || "cleared") === "pending" ? "pending" : "cleared",
                notes: row.notes ? String(row.notes) : undefined,
              });
              imported += 1;
            }
            return {
              imported,
              duplicates,
              summary: `Imported ${imported} transaction(s); skipped ${duplicates} duplicate(s).`,
            };
          }}
          onBuildExport={(opts) => buildModuleExportCsv("transactions", state, { ...opts, category: catFilter })}
          onValidate={() => {
            const uncategorized = state.transactions.filter((t) => !t.category || t.category === "Uncategorized").length;
            const pendingReview = state.transactions.filter((t) => t.needsReview).length;
            showNotice(`Validated ${state.transactions.length} transactions · ${pendingReview} need review · ${uncategorized} uncategorized.`);
          }}
        />
      </div>

      {/* Expandable Multi-File Drag-and-Drop Statement Uploader */}
      {importOpen && (
        <section
          aria-label="Bank statement drag and drop upload"
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setIsDragging(false);
            void processFiles(e.dataTransfer.files);
          }}
          className={`fortress-panel-bright rounded-lg border-2 border-dashed p-6 text-center transition-colors ${
            isDragging ? "border-[#B6FF00] bg-[#B6FF00]/10" : "border-[#00D9FF]/50 bg-[#081525]/90"
          }`}
        >
          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept=".csv,.xlsx,.pdf,.ofx,.qfx,.qif,.png,.jpg,.jpeg"
            onChange={(e) => {
              if (e.target.files) void processFiles(e.target.files);
              e.target.value = "";
            }}
            className="sr-only"
            aria-label="Upload statement files"
          />
          <Upload className="h-7 w-7 text-[#00D9FF] mx-auto mb-2" />
          <h2 className="font-display text-sm font-bold uppercase tracking-[0.1em] text-[#EAF6FF]">
            {uploading ? "Analyzing Statements Locally…" : "Drop One or Multiple Bank Statements Here"}
          </h2>
          <p className="text-xs text-[#8194AA] mt-1 max-w-xl mx-auto">
            {dataMode === "python-sqlite"
              ? "Supports CSV, XLSX, text-based PDF, OFX, QFX, QIF, and scanned PDF/JPG/PNG OCR checks (max 10 MB each)."
              : "Browser Demo Mode natively parses CSV, OFX, QFX, and QIF. Connect the local Python SQLite backend in Settings for XLSX, PDF, and image checks."}
          </p>
          <div className="mt-3 flex flex-wrap items-center justify-center gap-3">
            <select
              value={accountId}
              onChange={(e) => setAccountId(e.target.value)}
              aria-label="Target account for import"
              className="rounded border border-[#00D9FF]/35 bg-[#050A12] px-2.5 py-2 text-xs text-[#EAF6FF]"
            >
              {state.accounts.map((a) => (
                <option key={a.id} value={a.id}>{a.name} ({a.type})</option>
              ))}
            </select>
            <button
              type="button"
              disabled={uploading}
              onClick={() => fileInputRef.current?.click()}
              className="rounded-md bg-[#00D9FF] px-4 py-2 text-xs font-semibold text-[#050A12] hover:bg-[#3CE4FF] disabled:opacity-50 cursor-pointer"
            >
              Select Statement Files
            </button>
          </div>
          <p className="text-[11px] text-[#FFD166]/90 mt-2">
            Preview-first workflow: nothing is written to your ledger until you explicitly review and approve.
          </p>
        </section>
      )}

      {/* Statement Metrics Summary Strip */}
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-2.5">
        {[
          { label: "Total Deposits", value: formatCurrency(kpis.deposits, privacy), color: "text-[#B6FF00]" },
          { label: "Total Withdrawals", value: formatCurrency(kpis.withdrawals, privacy), color: "text-[#EAF6FF]" },
          { label: "Verified Income", value: formatCurrency(kpis.verifiedIncome, privacy), color: "text-[#00D9FF]" },
          { label: "Actual Expenses", value: formatCurrency(kpis.actualExpenses, privacy), color: "text-[#FFD166]" },
          {
            label: "Net Cash Flow",
            value: formatSignedCurrency(kpis.netOperating, privacy),
            color: kpis.netOperating >= 0 ? "text-[#B6FF00]" : "text-[#FF355E]",
          },
          {
            label: "Needs Review",
            value: String(kpis.needsReview),
            color: kpis.needsReview > 0 ? "text-[#FFB020]" : "text-[#8194AA]",
          },
        ].map((item) => (
          <div key={item.label} className="fortress-panel rounded-lg px-3 py-2.5">
            <div className="text-[10px] uppercase tracking-wider text-[#8194AA]">{item.label}</div>
            <div className={`font-mono-num text-sm font-bold mt-0.5 ${item.color}`}>{item.value}</div>
          </div>
        ))}
      </div>

      {/* Filters Bar */}
      <div className="fortress-panel rounded-lg p-3 flex flex-wrap items-center gap-2.5">
        <div className="relative flex-1 min-w-[180px]">
          <Search className="h-3.5 w-3.5 text-[#8194AA] absolute left-2.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search merchant or description..."
            className="w-full rounded-md border border-[#00D9FF]/30 bg-[#050A12] pl-8 pr-3 py-2 text-xs text-[#EAF6FF]"
          />
        </div>
        <select
          value={catFilter}
          onChange={(e) => setCatFilter(e.target.value)}
          aria-label="Filter by category"
          className="rounded-md border border-[#00D9FF]/30 bg-[#050A12] px-2.5 py-2 text-xs text-[#EAF6FF]"
        >
          <option value="all">All Categories</option>
          {categories.map((c) => (
            <option key={c} value={c}>{c}</option>
          ))}
        </select>
        <select
          value={accountFilter}
          onChange={(e) => setAccountFilter(e.target.value)}
          aria-label="Filter by account"
          className="rounded-md border border-[#00D9FF]/30 bg-[#050A12] px-2.5 py-2 text-xs text-[#EAF6FF]"
        >
          <option value="all">All Accounts</option>
          {state.accounts.map((a) => (
            <option key={a.id} value={a.id}>{a.name}</option>
          ))}
        </select>
        <input
          type="date"
          value={dateFrom}
          onChange={(e) => setDateFrom(e.target.value)}
          aria-label="Filter start date"
          className="rounded-md border border-[#00D9FF]/30 bg-[#050A12] px-2.5 py-1.5 text-xs text-[#EAF6FF]"
        />
        <span className="text-[11px] text-[#8194AA]">to</span>
        <input
          type="date"
          value={dateTo}
          onChange={(e) => setDateTo(e.target.value)}
          aria-label="Filter end date"
          className="rounded-md border border-[#00D9FF]/30 bg-[#050A12] px-2.5 py-1.5 text-xs text-[#EAF6FF]"
        />
      </div>

      {/* Quick Entry Form */}
      <form onSubmit={handleAdd} className="fortress-panel rounded-lg p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5 items-end">
        <div>
          <label className="text-[11px] text-[#8194AA] block mb-1">Type</label>
          <select
            value={txType}
            onChange={(e) => setTxType(e.target.value as "expense" | "income")}
            className="w-full rounded border border-[#00D9FF]/30 bg-[#050A12] px-2.5 py-2 text-xs text-[#EAF6FF]"
          >
            <option value="expense">Expense</option>
            <option value="income">Income</option>
          </select>
        </div>
        <div className="lg:col-span-2">
          <label className="text-[11px] text-[#8194AA] block mb-1">Merchant / Description</label>
          <input
            type="text"
            required
            value={merchant}
            onChange={(e) => setMerchant(e.target.value)}
            placeholder="e.g., Harbor Market"
            className="w-full rounded border border-[#00D9FF]/30 bg-[#050A12] px-2.5 py-2 text-xs text-[#EAF6FF]"
          />
        </div>
        <div>
          <label className="text-[11px] text-[#8194AA] block mb-1">Category</label>
          <input
            type="text"
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            className="w-full rounded border border-[#00D9FF]/30 bg-[#050A12] px-2.5 py-2 text-xs text-[#EAF6FF]"
          />
        </div>
        <div>
          <label className="text-[11px] text-[#8194AA] block mb-1">Amount ($)</label>
          <input
            type="number"
            min="0.01"
            step="0.01"
            required
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            placeholder="120.00"
            className="w-full rounded border border-[#00D9FF]/30 bg-[#050A12] px-2.5 py-2 text-xs text-[#EAF6FF] font-mono-num"
          />
        </div>
        <button
          type="submit"
          className="flex items-center justify-center gap-1.5 rounded bg-[#00D9FF] px-3 py-2 text-xs font-semibold text-[#050A12] hover:bg-[#3CE4FF] cursor-pointer"
        >
          <Plus className="h-3.5 w-3.5" />
          Add Entry
        </button>
      </form>

      {/* Account Selector helper */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#8194AA]">
        <div className="flex items-center gap-2">
          <span>Posting to account:</span>
          <select
            value={accountId}
            onChange={(e) => setAccountId(e.target.value)}
            className="rounded border border-[#00D9FF]/25 bg-[#050A12] px-2 py-1 text-xs text-[#EAF6FF]"
          >
            {state.accounts.map((a) => (
              <option key={a.id} value={a.id}>{a.name}</option>
            ))}
          </select>
        </div>
        <span className="font-mono-num text-[11px] text-[#8194AA]">
          Showing {filtered.length} of {state.transactions.length} transactions
        </span>
      </div>

      {/* Table */}
      <div className="fortress-panel rounded-lg overflow-x-auto max-w-full min-w-0">
        <table className="w-full text-left text-xs min-w-[700px]">
          <thead className="border-b border-[#00D9FF]/25 text-[10px] font-display tracking-wider uppercase text-[#8194AA]">
            <tr>
              <th className="px-4 py-3">Date</th>
              <th className="px-4 py-3">Merchant</th>
              <th className="px-4 py-3">Category</th>
              <th className="px-4 py-3">Account</th>
              <th className="px-4 py-3">Flags / Status</th>
              <th className="px-4 py-3 text-right">Amount</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#00D9FF]/10">
            {filtered.map((t) => {
              const acc = state.accounts.find((a) => a.id === t.accountId)?.name || t.accountId;
              return (
                <tr key={t.id} className="hover:bg-[#00D9FF]/6">
                  <td className="px-4 py-2.5 font-mono-num text-[#8194AA] whitespace-nowrap">{t.date}</td>
                  <td className="px-4 py-2.5 text-[#EAF6FF] font-medium">{t.merchant}</td>
                  <td className="px-4 py-2.5 text-[#8194AA]">{t.category}</td>
                  <td className="px-4 py-2.5 text-[#8194AA]">{acc}</td>
                  <td className="px-4 py-2.5 font-mono-num text-[10px] uppercase space-x-1.5 whitespace-nowrap">
                    <span className="text-[#00D9FF]">{t.status}</span>
                    {t.isTransfer && <span className="text-[#8B5CF6]">· Transfer</span>}
                    {t.isCardPayment && <span className="text-[#8B5CF6]">· Card Pmt</span>}
                    {t.isRefund && <span className="text-[#B6FF00]">· Refund</span>}
                    {t.isSubscription && <span className="text-[#FFD166]">· Recurring</span>}
                    {t.needsReview && <span className="text-[#FFB020]">· Review</span>}
                  </td>
                  <td
                    className={`px-4 py-2.5 text-right font-mono-num font-semibold whitespace-nowrap ${
                      t.amount > 0 ? "text-[#B6FF00]" : "text-[#EAF6FF]"
                    }`}
                  >
                    {formatSignedCurrency(t.amount, privacy)}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function BudgetWorkspace() {
  const { state, updateBudgetLimit, showNotice } = useFinance();
  const { settings } = useVoice();
  const privacy = settings.privacyMode;

  const totalBudgeted = state.budgets.reduce((s, b) => s + b.budgeted, 0);
  const totalSpent = state.budgets.reduce((s, b) => s + b.spent, 0);

  return (
    <div className="space-y-4">
      <div className="fortress-panel rounded-lg p-4 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-lg font-bold tracking-[0.12em] uppercase text-[#EAF6FF]">
            Budget Management
          </h1>
          <p className="text-xs text-[#8194AA] mt-0.5">Adjust monthly category envelopes directly to model cash flow impact</p>
        </div>
        <div className="flex items-center gap-6 font-mono-num">
          <div>
            <div className="text-[10px] text-[#8194AA]">ALLOCATED</div>
            <div className="text-base font-bold text-[#00D9FF]">{formatCurrency(totalBudgeted, privacy)}</div>
          </div>
          <div>
            <div className="text-[10px] text-[#8194AA]">SPENT</div>
            <div className="text-base font-bold text-[#FFD166]">{formatCurrency(totalSpent, privacy)}</div>
          </div>
          <div>
            <div className="text-[10px] text-[#8194AA]">REMAINING</div>
            <div className={`text-base font-bold ${totalBudgeted - totalSpent >= 0 ? "text-[#B6FF00]" : "text-[#FF355E]"}`}>
              {formatSignedCurrency(totalBudgeted - totalSpent, privacy)}
            </div>
          </div>
        </div>
        <FinancialImportExportToolbar
          moduleId="budget"
          onImportApproved={async (payload: NormalizedImportPayload) => {
            let imported = 0;
            let duplicates = 0;
            for (const row of payload.rows) {
              const cat = String(row.category || "").trim().toLowerCase();
              const budgeted = Number(row.budgeted);
              if (!cat || !Number.isFinite(budgeted) || budgeted < 0) continue;
              const match = state.budgets.find((b) => b.name.toLowerCase() === cat);
              if (match) {
                updateBudgetLimit(match.id, budgeted);
                imported += 1;
              } else {
                duplicates += 1;
              }
            }
            return {
              imported,
              duplicates,
              summary: `Updated ${imported} matching budget envelope(s); ${duplicates} unrecognized category row(s) skipped.`,
            };
          }}
          onBuildExport={(opts) => buildModuleExportCsv("budget", state, opts)}
          onValidate={() => {
            const over = state.budgets.filter((b) => b.spent > b.budgeted).length;
            showNotice(`Validated ${state.budgets.length} envelopes · ${over} currently over limit.`);
          }}
        />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-7 space-y-2.5">
          {state.budgets.map((b) => {
            const pct = b.budgeted > 0 ? Math.min(130, Math.round((b.spent / b.budgeted) * 100)) : 0;
            const over = b.spent > b.budgeted;
            return (
              <div key={b.id} className="fortress-panel rounded-lg p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                  <div>
                    <div className="text-sm font-semibold text-[#EAF6FF]">{b.name}</div>
                    <div className="text-[11px] text-[#8194AA]">{b.group} · {pct}% utilized</div>
                  </div>
                  <div className="flex items-center gap-2 font-mono-num text-xs">
                    <span className={over ? "text-[#FF355E]" : "text-[#EAF6FF]"}>
                      {formatCurrency(b.spent, privacy)}
                    </span>
                    <span className="text-[#8194AA]">/</span>
                    <input
                      type="number"
                      aria-label={`Monthly limit for ${b.name}`}
                      value={b.budgeted}
                      onChange={(e) => updateBudgetLimit(b.id, Number(e.target.value) || 0)}
                      className="w-24 rounded border border-[#00D9FF]/35 bg-[#050A12] px-2 py-1 text-right text-xs text-[#00D9FF]"
                    />
                  </div>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-[#050A12]">
                  <div
                    className="h-full rounded-full transition-all"
                    style={{
                      width: `${Math.min(100, pct)}%`,
                      backgroundColor: over ? "#FF355E" : b.color,
                    }}
                  />
                </div>
              </div>
            );
          })}
        </div>

        <div className="lg:col-span-5 fortress-panel rounded-lg p-4 min-w-0">
          <h2 className="font-display text-xs font-bold tracking-[0.14em] uppercase text-[#EAF6FF] mb-3">
            Budget vs Actual
          </h2>
          <div className="h-[320px] sm:h-[380px] w-full min-w-0">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={state.budgets} layout="vertical" margin={{ left: 20, right: 16 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(0,217,255,0.12)" />
                <XAxis type="number" stroke="#8194AA" fontSize={10} />
                <YAxis type="category" dataKey="name" stroke="#8194AA" fontSize={10} width={105} />
                <Tooltip
                  contentStyle={{ backgroundColor: "#081525", border: "1px solid #00D9FF", fontSize: 12 }}
                />
                <Bar dataKey="budgeted" fill="#007BFF" radius={[0, 3, 3, 0]} name="Budgeted" />
                <Bar dataKey="spent" fill="#00D9FF" radius={[0, 3, 3, 0]} name="Spent" />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      <SmartBudgetAllocationPanel mode="budget" />

      <BudgetBuilderPanel />
    </div>
  );
}

export function BillsCalendarWorkspace() {
  const { state, toggleBillPaid, addBillEvent, showNotice } = useFinance();
  const { settings } = useVoice();
  const privacy = settings.privacyMode;

  const [title, setTitle] = useState("");
  const [amount, setAmount] = useState("");
  const [dueDate, setDueDate] = useState("2027-01-10");
  const [type, setType] = useState<"bill" | "income" | "review">("bill");

  const sorted = useMemo(
    () => [...state.calendarEvents].sort((a, b) => a.dueDate.localeCompare(b.dueDate)),
    [state.calendarEvents]
  );

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    await addBillEvent({
      title: title.trim(),
      amount: Number(amount) || 0,
      dueDate,
      category: type === "income" ? "Income" : type === "review" ? "Planning" : "Bills",
      autopay: false,
      paid: false,
      type,
    });
    setTitle("");
    setAmount("");
  };

  // Build December 2026 simple 31-day grid
  const days = Array.from({ length: 31 }, (_, i) => i + 1);

  return (
    <div className="space-y-4">
      <div className="fortress-panel rounded-lg p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-lg font-bold tracking-[0.12em] uppercase text-[#EAF6FF] flex items-center gap-2">
            <CalendarIcon className="h-5 w-5 text-[#00D9FF]" />
            Bills & Financial Calendar
          </h1>
          <p className="text-xs text-[#8194AA] mt-0.5">Track due dates, payroll deposits, and household review checkpoints</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <FinancialImportExportToolbar
            moduleId="bills"
            onImportApproved={async (payload: NormalizedImportPayload) => {
              let imported = 0;
              let duplicates = 0;
              const seen = new Set(
                state.calendarEvents.map((e) => `${e.dueDate}|${e.title.toLowerCase()}|${e.amount.toFixed(2)}`)
              );
              for (const row of payload.rows) {
                const billTitle = String(row.title || "").trim();
                const due = String(row.due_date || "").trim();
                const amt = Number(row.amount ?? 0);
                if (!billTitle || !due || !Number.isFinite(amt) || amt < 0) continue;
                const sig = `${due}|${billTitle.toLowerCase()}|${amt.toFixed(2)}`;
                if (seen.has(sig)) {
                  duplicates += 1;
                  continue;
                }
                seen.add(sig);
                const rawType = String(row.type || "bill").toLowerCase();
                const evType: "bill" | "income" | "review" =
                  rawType === "income" ? "income" : rawType === "review" ? "review" : "bill";
                await addBillEvent({
                  title: billTitle,
                  amount: amt,
                  dueDate: due,
                  category: String(row.category || "Bills"),
                  autopay: String(row.autopay || "").toLowerCase() === "true",
                  paid: String(row.paid || "").toLowerCase() === "true",
                  type: evType,
                });
                imported += 1;
              }
              return { imported, duplicates };
            }}
            onBuildExport={(opts) => buildModuleExportCsv("bills", state, opts)}
            onValidate={() => {
              const unpaid = state.calendarEvents.filter((e) => !e.paid && e.type === "bill").length;
              showNotice(`Validated ${state.calendarEvents.length} scheduled items · ${unpaid} unpaid bill(s).`);
            }}
          />
          <button
            type="button"
            onClick={() => {
              const exportSpec = buildModuleExportCsv("cash-flow-forecast", state, { redact: true });
              const csv = buildSafeCsvContent(exportSpec);
              triggerCsvDownload(exportSpec.filename, csv);
              showNotice("Exported redacted Cash Flow Forecast CSV.");
            }}
            className="flex items-center gap-1.5 rounded-md border border-[#00D9FF]/40 px-3 py-1.5 text-[11px] font-medium text-[#00D9FF] hover:bg-[#00D9FF]/12 cursor-pointer"
          >
            <Download className="h-3.5 w-3.5" />
            Export Forecast CSV
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-7 fortress-panel rounded-lg p-4">
          <div className="font-display text-xs tracking-wider uppercase text-[#00D9FF] mb-3">
            December 2026 Schedule
          </div>
          <div className="overflow-x-auto max-w-full min-w-0">
          <div className="min-w-[420px]">
          <div className="grid grid-cols-7 gap-1.5 text-center text-[10px] font-mono-num text-[#8194AA] mb-1.5">
            {["SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT"].map((d) => (
              <div key={d}>{d}</div>
            ))}
          </div>
          <div className="grid grid-cols-7 gap-1.5">
            <div />
            <div />
            {days.map((day) => {
              const iso = `2026-12-${String(day).padStart(2, "0")}`;
              const events = state.calendarEvents.filter((e) => e.dueDate === iso);
              return (
                <div
                  key={day}
                  className={`min-h-[64px] rounded border p-1.5 text-left ${
                    day === 25
                      ? "border-[#00D9FF] bg-[#00D9FF]/12"
                      : "border-[#00D9FF]/18 bg-[#050A12]/70"
                  }`}
                >
                  <div className="font-mono-num text-[10px] text-[#8194AA]">{day}</div>
                  {events.map((ev) => (
                    <div
                      key={ev.id}
                      className={`mt-1 truncate rounded px-1 py-0.5 text-[9px] ${
                        ev.paid
                          ? "bg-[#B6FF00]/15 text-[#B6FF00]"
                          : ev.type === "income"
                          ? "bg-[#00D9FF]/20 text-[#00D9FF]"
                          : "bg-[#FFB020]/20 text-[#FFD166]"
                      }`}
                    >
                      {ev.title}
                    </div>
                  ))}
                </div>
              );
            })}
          </div>
          </div>
          </div>
        </div>

        <div className="lg:col-span-5 flex flex-col gap-4">
          <section className="fortress-panel rounded-lg p-4 space-y-2.5 flex-1">
            <h2 className="font-display text-xs font-bold tracking-wider uppercase text-[#EAF6FF]">
              Upcoming Bills & Events
            </h2>
            {sorted.map((ev) => (
              <div
                key={ev.id}
                className="flex items-center justify-between gap-2 rounded border border-[#00D9FF]/18 bg-[#050A12]/70 p-2.5 text-xs"
              >
                <div className="min-w-0">
                  <div className={`font-medium truncate ${ev.paid ? "line-through text-[#8194AA]" : "text-[#EAF6FF]"}`}>
                    {ev.title}
                  </div>
                  <div className="font-mono-num text-[10px] text-[#8194AA]">
                    {ev.dueDate} · {ev.category} {ev.autopay ? "· Autopay" : ""}
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <span className={`font-mono-num font-semibold ${ev.type === "income" ? "text-[#B6FF00]" : "text-[#EAF6FF]"}`}>
                    {ev.amount > 0 ? formatCurrency(ev.amount, privacy) : "Review"}
                  </span>
                  <button
                    type="button"
                    onClick={() => toggleBillPaid(ev.id)}
                    className={`rounded border px-2 py-1 text-[10px] cursor-pointer ${
                      ev.paid
                        ? "border-[#B6FF00]/60 text-[#B6FF00]"
                        : "border-[#00D9FF]/45 text-[#00D9FF] hover:bg-[#00D9FF]/15"
                    }`}
                  >
                    {ev.paid ? <CheckCircle2 className="h-3.5 w-3.5" /> : "Mark Paid"}
                  </button>
                </div>
              </div>
            ))}
          </section>

          <form onSubmit={handleAdd} className="fortress-panel rounded-lg p-4 space-y-2.5">
            <h3 className="font-display text-xs font-bold tracking-wider uppercase text-[#EAF6FF]">
              Add Calendar Event
            </h3>
            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Event title"
              className="w-full rounded border border-[#00D9FF]/30 bg-[#050A12] px-2.5 py-2 text-xs text-[#EAF6FF]"
            />
            <div className="grid grid-cols-3 gap-2">
              <input
                type="date"
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
                className="rounded border border-[#00D9FF]/30 bg-[#050A12] px-2 py-2 text-xs text-[#EAF6FF]"
              />
              <input
                type="number"
                placeholder="Amount"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                className="rounded border border-[#00D9FF]/30 bg-[#050A12] px-2 py-2 text-xs text-[#EAF6FF] font-mono-num"
              />
              <select
                value={type}
                onChange={(e) => setType(e.target.value as "bill" | "income" | "review")}
                className="rounded border border-[#00D9FF]/30 bg-[#050A12] px-2 py-2 text-xs text-[#EAF6FF]"
              >
                <option value="bill">Bill</option>
                <option value="income">Income</option>
                <option value="review">Review</option>
              </select>
            </div>
            <button
              type="submit"
              className="w-full rounded bg-[#00D9FF] py-2 text-xs font-semibold text-[#050A12] cursor-pointer"
            >
              Add to Calendar
            </button>
          </form>
        </div>
      </div>

      <ForecastCalendarPanel />
    </div>
  );
}
