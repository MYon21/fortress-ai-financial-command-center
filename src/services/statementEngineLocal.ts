import type {
  DuplicateCandidateItem,
  FinancialState,
  MerchantRuleItem,
  StatementAnalysisSummary,
  StatementBatchDetail,
  StatementPreviewRow,
  StatementReconciliation,
  TransferMatchItem,
} from "../types/finance";

export const SUPPORTED_STATEMENT_CATEGORIES = [
  "Income",
  "Housing",
  "Utilities",
  "Groceries",
  "Dining",
  "Transportation",
  "Fuel",
  "Healthcare",
  "Insurance",
  "Subscriptions",
  "Entertainment",
  "Shopping",
  "Debt Payments",
  "Credit Card Payments",
  "Savings Transfers",
  "Investments",
  "Cash Withdrawals",
  "Bank Fees",
  "Refunds",
  "Taxes",
  "Uncategorized",
] as const;

const ESSENTIAL_CATEGORIES = new Set([
  "Housing",
  "Utilities",
  "Groceries",
  "Transportation",
  "Fuel",
  "Healthcare",
  "Insurance",
  "Debt Payments",
  "Taxes",
]);

const FIXED_CATEGORIES = new Set(["Housing", "Utilities", "Insurance", "Subscriptions", "Debt Payments"]);

const CATEGORY_RULES: Array<[RegExp, string, boolean]> = [
  [/payroll|direct\s*deposit|salary|wage|adp|gusto|paycheck/i, "Income", false],
  [/rent|mortgage|property\s*mgmt|hoa|apartment|lease/i, "Housing", false],
  [/electric|water\s*util|power\s*co|gas\s*co|internet|comcast|verizon|at&t|t-mobile|utility/i, "Utilities", true],
  [/whole\s*foods|trader\s*joe|kroger|safeway|publix|aldi|costco|market|grocery|harbor\s*market/i, "Groceries", false],
  [/starbucks|chipotle|restaurant|cafe|coffee|bistro|pizza|burger|doordash|ubereats|dining/i, "Dining", false],
  [/uber|lyft|transit|metro|subway|parking|toll|airline|delta|united|amtrak/i, "Transportation", false],
  [/shell|chevron|exxon|bp\s|mobil|sunoco|gas\s*station|fuel/i, "Fuel", false],
  [/pharmacy|cvs|walgreens|hospital|clinic|dental|vision|medical|doctor/i, "Healthcare", false],
  [/insurance|geico|state\s*farm|allstate|progressive|liberty\s*mutual/i, "Insurance", true],
  [/netflix|spotify|hulu|disney|icloud|apple\.com\/bill|youtube\s*prem|dropbox|notion|adobe|subscription|gym|planet\s*fitness/i, "Subscriptions", true],
  [/cinema|movie|theater|concert|ticketmaster|steam|playstation|xbox|nintendo|amc/i, "Entertainment", false],
  [/amazon|target|walmart|best\s*buy|apple\s*store|ikea|home\s*depot|lowes|shop/i, "Shopping", false],
  [/credit\s*card\s*pmt|card\s*payment|autopay\s*card|chase\s*card\s*svc|citi\s*card\s*online|amex\s*epayment|thank\s*you\s*-\s*payment/i, "Credit Card Payments", false],
  [/student\s*loan|auto\s*loan|sofi\s*loan|navient|sallie\s*mae|loan\s*payment/i, "Debt Payments", false],
  [/transfer\s+to\s+sav|online\s+transfer|internal\s+transfer|high\s*yield\s*sav|xfer\s+to/i, "Savings Transfers", false],
  [/vanguard|fidelity|schwab|robinhood|brokerage|401k|ira\s*contrib|wealthfront/i, "Investments", false],
  [/atm\s*withdraw|cash\s*withdraw|branch\s*withdraw/i, "Cash Withdrawals", false],
  [/overdraft|maintenance\s*fee|monthly\s*fee|wire\s*fee|atm\s*fee|late\s*fee|bank\s*fee|foreign\s*tx\s*fee/i, "Bank Fees", false],
  [/refund|reversal|chargeback|return\s*credit|merchant\s*credit/i, "Refunds", false],
  [/irs|internal\s*revenue|tax\s*payment|state\s*tax|turbotax|franchise\s*tax/i, "Taxes", false],
];

const LOCAL_ONLY_EXTS = new Set([".csv", ".ofx", ".qfx", ".qif"]);
const BACKEND_REQUIRED_EXTS = new Set([".xlsx", ".pdf", ".png", ".jpg", ".jpeg"]);

function maskSensitive(text: string): string {
  return text
    .replace(/\b\d{4}[-\s]?\d{4}[-\s]?\d{4}[-\s]?(\d{4})\b/g, "•••• $1")
    .replace(/\b(acct|account|routing|ssn)[:#\s-]*\d{5,}\b/gi, "$1 [MASKED]")
    .slice(0, 220);
}

function maskAcctAlias(raw: string): string {
  const digits = raw.replace(/\D/g, "");
  if (digits.length >= 4) return `••••${digits.slice(-4)}`;
  return "Account";
}

function looksLikeFormula(value: string): boolean {
  const s = value.trimStart();
  if (!s) return false;
  return s[0] === "=" || s[0] === "+" || s[0] === "@" || s[0] === "\t" || s[0] === "\r" || (s[0] === "-" && s.length > 1 && /[a-zA-Z(]/.test(s[1]));
}

export function neutralizeCsvCell(value: string | number | boolean | null | undefined): string {
  let str = value === null || value === undefined ? "" : String(value);
  if (/^[=+\-@\t\r]/.test(str)) {
    str = "'" + str;
  }
  const escaped = str.replace(/"/g, '""');
  return `"${escaped}"`;
}

function normalizeMerchant(desc: string): string {
  const cleaned = maskSensitive(desc)
    .replace(/\b(POS|ACH|DEBIT|CREDIT|CARD|PURCHASE|CHECKCARD|SQ\s*\*|TST\*)\b/gi, " ")
    .replace(/\b\d{2}\/\d{2}\b/g, " ")
    .replace(/#\d+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return cleaned.slice(0, 80) || "Unknown Merchant";
}

function parseFlexibleDate(raw: string): string | null {
  const s = raw.trim();
  if (!s) return null;
  // OFX YYYYMMDD...
  const ofx = /^(\d{4})(\d{2})(\d{2})/.exec(s);
  if (ofx) {
    return `${ofx[1]}-${ofx[2]}-${ofx[3]}`;
  }
  const iso = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/.exec(s);
  if (iso) {
    return `${iso[1]}-${iso[2].padStart(2, "0")}-${iso[3].padStart(2, "0")}`;
  }
  const us = /^(\d{1,2})[-/](\d{1,2})[-/](\d{2,4})$/.exec(s);
  if (us) {
    const year = us[3].length === 2 ? `20${us[3]}` : us[3];
    const m = Number(us[1]);
    const d = Number(us[2]);
    if (m >= 1 && m <= 12 && d >= 1 && d <= 31) {
      return `${year}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
    }
  }
  return null;
}

function parseCurrencyCents(raw: string): number | null {
  let s = raw.trim();
  if (!s) return null;
  let negative = false;
  if (s.startsWith("(") && s.endsWith(")")) {
    negative = true;
    s = s.slice(1, -1).trim();
  }
  s = s.replace(/[$,\s]/g, "");
  if (s.startsWith("-")) {
    negative = true;
    s = s.slice(1);
  } else if (s.startsWith("+")) {
    s = s.slice(1);
  }
  if (!/^\d+(\.\d{1,4})?$/.test(s)) return null;
  const [intPart, fracPart = ""] = s.split(".");
  const padded = (fracPart + "00").slice(0, 2);
  const thirdDigit = fracPart.length > 2 ? Number(fracPart[2]) : 0;
  let cents = Number(intPart) * 100 + Number(padded);
  if (thirdDigit >= 5) cents += 1;
  if (!Number.isSafeInteger(cents)) return null;
  return negative ? -cents : cents;
}

function splitCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === "," && !inQuotes) {
      out.push(cur);
      cur = "";
    } else {
      cur += ch;
    }
  }
  out.push(cur);
  return out;
}

interface ParsedRow {
  tx_date: string;
  posting_date?: string | null;
  raw_description: string;
  tx_reference?: string | null;
  amount_cents: number;
  status: string;
  category_hint?: string | null;
}

interface ParsedStatement {
  format: string;
  institution: string;
  account_alias_masked: string;
  opening_balance_cents: number | null;
  closing_balance_cents: number | null;
  rows: ParsedRow[];
  skipped_rows: Array<{ row_number: number; reason: string }>;
  warnings: string[];
  errors: string[];
}

function parseCsvLocal(text: string): ParsedStatement {
  const lines = text.replace(/\r\n/g, "\n").replace(/\r/g, "\n").split("\n").filter((l) => l.trim().length > 0);
  const out: ParsedStatement = {
    format: "csv",
    institution: "CSV Import",
    account_alias_masked: "Account",
    opening_balance_cents: null,
    closing_balance_cents: null,
    rows: [],
    skipped_rows: [],
    warnings: [],
    errors: [],
  };
  if (lines.length < 2) {
    out.errors.push("CSV file must contain a header row and at least one transaction row.");
    return out;
  }
  const headers = splitCsvLine(lines[0]).map((h) => h.trim().toLowerCase());
  const findCol = (patterns: string[]) => headers.findIndex((h) => patterns.some((p) => h === p || h.includes(p)));

  const dateIdx = findCol(["transaction date", "trans date", "tx_date", "date"]);
  const postIdx = findCol(["posting date", "post date", "posted"]);
  const descIdx = findCol(["description", "merchant", "payee", "memo", "name"]);
  const amtIdx = findCol(["amount", "amt"]);
  const debitIdx = findCol(["debit", "withdrawal", "outflow"]);
  const creditIdx = findCol(["credit", "deposit", "inflow"]);
  const catIdx = findCol(["category", "type"]);
  const refIdx = findCol(["reference", "check", "id", "fitid"]);
  const statusIdx = findCol(["status"]);

  if (dateIdx < 0 || descIdx < 0 || (amtIdx < 0 && debitIdx < 0 && creditIdx < 0)) {
    out.errors.push("Could not map required CSV columns (Date, Description/Merchant, Amount or Debit/Credit).");
    return out;
  }

  for (let i = 1; i < lines.length; i++) {
    const cols = splitCsvLine(lines[i]);
    const rawDate = cols[dateIdx] || "";
    const rawDesc = cols[descIdx] || "";
    if (looksLikeFormula(rawDesc) || (amtIdx >= 0 && looksLikeFormula(cols[amtIdx] || ""))) {
      out.skipped_rows.push({ row_number: i, reason: "Blocked spreadsheet formula injection payload." });
      continue;
    }
    const txDate = parseFlexibleDate(rawDate);
    if (!txDate) {
      out.skipped_rows.push({ row_number: i, reason: `Invalid date "${rawDate.slice(0, 20)}".` });
      continue;
    }
    let cents: number | null = null;
    if (amtIdx >= 0 && (cols[amtIdx] || "").trim() !== "") {
      cents = parseCurrencyCents(cols[amtIdx] || "");
    } else {
      const dCents = debitIdx >= 0 ? parseCurrencyCents(cols[debitIdx] || "") : null;
      const cCents = creditIdx >= 0 ? parseCurrencyCents(cols[creditIdx] || "") : null;
      if (dCents !== null && dCents !== 0) cents = -Math.abs(dCents);
      else if (cCents !== null && cCents !== 0) cents = Math.abs(cCents);
    }
    if (cents === null || cents === 0) {
      out.skipped_rows.push({ row_number: i, reason: "Missing or invalid transaction amount." });
      continue;
    }
    const statusRaw = (statusIdx >= 0 ? cols[statusIdx] : "") || "cleared";
    const status = /pending/i.test(statusRaw) ? "pending" : "cleared";
    out.rows.push({
      tx_date: txDate,
      posting_date: postIdx >= 0 ? parseFlexibleDate(cols[postIdx] || "") : null,
      raw_description: rawDesc.trim() || "Unknown",
      tx_reference: refIdx >= 0 ? (cols[refIdx] || "").trim() || null : null,
      amount_cents: cents,
      status,
      category_hint: catIdx >= 0 ? (cols[catIdx] || "").trim() || null : null,
    });
  }
  return out;
}

function parseOfxLocal(text: string, format: "ofx" | "qfx"): ParsedStatement {
  const out: ParsedStatement = {
    format,
    institution: format.toUpperCase() + " Institution",
    account_alias_masked: "Account",
    opening_balance_cents: null,
    closing_balance_cents: null,
    rows: [],
    skipped_rows: [],
    warnings: [],
    errors: [],
  };
  if (/<!DOCTYPE|<!ENTITY/i.test(text)) {
    out.errors.push("Rejected OFX/QFX containing unsafe DTD or ENTITY declaration.");
    return out;
  }
  const orgMatch = /<ORG>([^<\r\n]+)/i.exec(text);
  if (orgMatch) out.institution = maskSensitive(orgMatch[1].trim());
  const acctMatch = /<ACCTID>([^<\r\n]+)/i.exec(text);
  if (acctMatch) out.account_alias_masked = maskAcctAlias(acctMatch[1].trim());
  const balMatch = /<LEDGERBAL>[\s\S]*?<BALAMT>([^<\r\n]+)/i.exec(text);
  if (balMatch) out.closing_balance_cents = parseCurrencyCents(balMatch[1]);

  const blocks = text.split(/<STMTTRN>/i).slice(1);
  if (!blocks.length) {
    out.errors.push("No <STMTTRN> transaction blocks found in OFX/QFX file.");
    return out;
  }
  blocks.forEach((blk, idx) => {
    const pick = (tag: string) => {
      const m = new RegExp(`<${tag}>([^<\\r\\n]+)`, "i").exec(blk);
      return m ? m[1].trim() : "";
    };
    const dt = parseFlexibleDate(pick("DTPOSTED"));
    const amt = parseCurrencyCents(pick("TRNAMT"));
    const name = pick("NAME") || pick("MEMO") || "OFX Transaction";
    const memo = pick("MEMO");
    const fitid = pick("FITID") || null;
    if (!dt || amt === null) {
      out.skipped_rows.push({ row_number: idx + 1, reason: "Invalid OFX transaction date or amount." });
      return;
    }
    const rawDesc = memo && !name.includes(memo) ? `${name} ${memo}` : name;
    if (looksLikeFormula(rawDesc)) {
      out.skipped_rows.push({ row_number: idx + 1, reason: "Blocked unsafe formula-like description." });
      return;
    }
    out.rows.push({
      tx_date: dt,
      raw_description: rawDesc,
      tx_reference: fitid,
      amount_cents: amt,
      status: "cleared",
    });
  });
  return out;
}

function parseQifLocal(text: string): ParsedStatement {
  const out: ParsedStatement = {
    format: "qif",
    institution: "QIF Import",
    account_alias_masked: "Account",
    opening_balance_cents: null,
    closing_balance_cents: null,
    rows: [],
    skipped_rows: [],
    warnings: [],
    errors: [],
  };
  const blocks = text.split(/\^/);
  blocks.forEach((blk, idx) => {
    const lines = blk.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    if (!lines.length) return;
    let rawDate = "";
    let rawAmt = "";
    let payee = "";
    let memo = "";
    let cat = "";
    let ref = "";
    for (const line of lines) {
      if (line.startsWith("!")) continue;
      const code = line[0];
      const val = line.slice(1).trim();
      if (code === "D") rawDate = val;
      else if (code === "T") rawAmt = val;
      else if (code === "P") payee = val;
      else if (code === "M") memo = val;
      else if (code === "L") cat = val;
      else if (code === "N") ref = val;
    }
    if (!rawDate && !rawAmt) return;
    const dt = parseFlexibleDate(rawDate.replace(/'/g, "/"));
    const amt = parseCurrencyCents(rawAmt);
    const desc = payee || memo || "QIF Entry";
    if (!dt || amt === null) {
      out.skipped_rows.push({ row_number: idx + 1, reason: "Invalid QIF date or amount." });
      return;
    }
    if (looksLikeFormula(desc)) {
      out.skipped_rows.push({ row_number: idx + 1, reason: "Blocked unsafe formula-like description." });
      return;
    }
    out.rows.push({
      tx_date: dt,
      raw_description: desc,
      tx_reference: ref || null,
      amount_cents: amt,
      status: "cleared",
      category_hint: cat || null,
    });
  });
  if (!out.rows.length && !out.errors.length) {
    out.errors.push("No valid transactions found in QIF file.");
  }
  return out;
}

export function classifyLocal(
  desc: string,
  amountCents: number,
  categoryHint: string | null | undefined,
  merchantRules: MerchantRuleItem[]
): { category: string; confidence_bps: number; needs_review: boolean; source: string; is_subscription: boolean } {
  const lower = desc.toLowerCase();
  for (const r of merchantRules) {
    if (r.merchant_pattern && lower.includes(r.merchant_pattern.toLowerCase())) {
      return {
        category: r.category,
        confidence_bps: 9800,
        needs_review: false,
        source: "merchant_rule",
        is_subscription: Boolean(r.is_subscription),
      };
    }
  }
  if (categoryHint) {
    const matched = SUPPORTED_STATEMENT_CATEGORIES.find((c) => c.toLowerCase() === categoryHint.toLowerCase());
    if (matched) {
      return {
        category: matched,
        confidence_bps: 8600,
        needs_review: matched === "Uncategorized",
        source: "statement_hint",
        is_subscription: matched === "Subscriptions",
      };
    }
  }
  for (const [re, cat, isSub] of CATEGORY_RULES) {
    if (re.test(desc)) {
      return { category: cat, confidence_bps: 8900, needs_review: false, source: "rule", is_subscription: isSub };
    }
  }
  if (amountCents > 0 && /deposit|credit/i.test(desc)) {
    return { category: "Income", confidence_bps: 7200, needs_review: true, source: "heuristic", is_subscription: false };
  }
  return { category: "Uncategorized", confidence_bps: 3500, needs_review: true, source: "fallback", is_subscription: false };
}

export function recomputeLocalBatch(
  batch: StatementBatchDetail,
  state: FinancialState,
  openingBalanceOverrideCents?: number | null,
  closingBalanceOverrideCents?: number | null
): StatementBatchDetail {
  const acc = state.accounts.find((a) => a.id === batch.account_id);
  const accType = acc?.type || batch.account_type || "checking";
  const isLiability = accType === "credit" || accType === "loan";

  const activeRows = batch.preview_rows.filter((r) => !r.skip_commit);
  const creditsCents = activeRows.filter((r) => r.amount_cents > 0).reduce((s, r) => s + r.amount_cents, 0);
  const debitsCents = activeRows.filter((r) => r.amount_cents < 0).reduce((s, r) => s + Math.abs(r.amount_cents), 0);
  const netCents = creditsCents - debitsCents;

  const opening =
    openingBalanceOverrideCents !== undefined
      ? openingBalanceOverrideCents
      : batch.reconciliation.opening_balance_cents ?? null;
  const reportedClosing =
    closingBalanceOverrideCents !== undefined
      ? closingBalanceOverrideCents
      : batch.reconciliation.reported_closing_balance_cents ?? null;

  let calculatedClosing: number | null = null;
  let diff: number | null = null;
  let reconStatus: "verified" | "discrepancy" | "unverified" = "unverified";
  let explanation = "Opening or reported closing balance not provided — reconciliation marked unverified (no fabricated balance).";

  if (opening !== null && reportedClosing !== null) {
    // Deposit: closing = opening + credits - debits
    // Liability (positive balance owed convention): closing = opening + debits - credits
    calculatedClosing = isLiability ? opening + debitsCents - creditsCents : opening + creditsCents - debitsCents;
    diff = calculatedClosing - reportedClosing;
    if (diff === 0) {
      reconStatus = "verified";
      explanation = `Exact reconciliation verified using ${isLiability ? "liability/credit" : "deposit"} balance convention.`;
    } else {
      reconStatus = "discrepancy";
      explanation = `Calculated closing balance differs from reported closing balance by $${(Math.abs(diff) / 100).toFixed(2)}. No forced adjustment applied.`;
    }
  }

  let verifiedIncome = 0;
  let actualExpenses = 0;
  let fixedExpenses = 0;
  let variableExpenses = 0;
  let essentialExpenses = 0;
  let discretionaryExpenses = 0;
  let debtPayments = 0;
  let refunds = 0;
  let transfersExcluded = 0;
  let cardPaymentsExcluded = 0;
  let recurringMonthly = 0;

  const catTotals = new Map<string, { amount_cents: number; count: number }>();
  const merchTotals = new Map<string, { amount_cents: number; count: number }>();
  const subscriptions: Array<{ merchant: string; category: string; amount_cents: number; tx_date: string }> = [];
  const anomalies: Array<{ severity: string; title: string; detail: string; row_number?: number; amount_cents?: number }> = [];

  for (const r of activeRows) {
    if (r.is_transfer || r.category === "Savings Transfers") {
      transfersExcluded += Math.abs(r.amount_cents);
      continue;
    }
    if (r.is_card_payment || r.category === "Credit Card Payments") {
      cardPaymentsExcluded += Math.abs(r.amount_cents);
      debtPayments += Math.abs(r.amount_cents);
      continue;
    }
    if (r.is_refund || r.category === "Refunds") {
      refunds += Math.abs(r.amount_cents);
      continue;
    }
    if (r.amount_cents > 0) {
      verifiedIncome += r.amount_cents;
      continue;
    }
    const spend = Math.abs(r.amount_cents);
    actualExpenses += spend;
    if (FIXED_CATEGORIES.has(r.category)) fixedExpenses += spend;
    else variableExpenses += spend;
    if (ESSENTIAL_CATEGORIES.has(r.category)) essentialExpenses += spend;
    else discretionaryExpenses += spend;
    if (r.category === "Debt Payments") debtPayments += spend;
    if (r.is_subscription || r.category === "Subscriptions") {
      recurringMonthly += spend;
      subscriptions.push({ merchant: r.merchant, category: r.category, amount_cents: spend, tx_date: r.tx_date });
    }
    const prevCat = catTotals.get(r.category) || { amount_cents: 0, count: 0 };
    catTotals.set(r.category, { amount_cents: prevCat.amount_cents + spend, count: prevCat.count + 1 });
    const prevM = merchTotals.get(r.merchant) || { amount_cents: 0, count: 0 };
    merchTotals.set(r.merchant, { amount_cents: prevM.amount_cents + spend, count: prevM.count + 1 });

    if (r.category === "Bank Fees") {
      anomalies.push({
        severity: "warning",
        title: `Bank Fee Detected: ${r.merchant}`,
        detail: `Fee of $${(spend / 100).toFixed(2)} on ${r.tx_date}.`,
        row_number: r.row_number,
        amount_cents: spend,
      });
    } else if (spend >= 75000 && !ESSENTIAL_CATEGORIES.has(r.category)) {
      anomalies.push({
        severity: "info",
        title: `Large Discretionary Spend: ${r.merchant}`,
        detail: `$${(spend / 100).toFixed(2)} in ${r.category} on ${r.tx_date}.`,
        row_number: r.row_number,
        amount_cents: spend,
      });
    }
  }

  const netOperating = verifiedIncome - actualExpenses + refunds;
  const savingsRatePct = verifiedIncome > 0 ? Math.round(((verifiedIncome - actualExpenses) / verifiedIncome) * 1000) / 10 : null;
  const categories = Array.from(catTotals.entries())
    .map(([category, v]) => ({
      category,
      amount_cents: v.amount_cents,
      count: v.count,
      share_pct: actualExpenses > 0 ? Math.round((v.amount_cents / actualExpenses) * 1000) / 10 : 0,
    }))
    .sort((a, b) => b.amount_cents - a.amount_cents);

  const topMerchants = Array.from(merchTotals.entries())
    .map(([merchant, v]) => ({ merchant, amount_cents: v.amount_cents, count: v.count }))
    .sort((a, b) => b.amount_cents - a.amount_cents)
    .slice(0, 6);

  const budgetVariance = state.budgets.map((b) => {
    const actual = catTotals.get(b.name)?.amount_cents || 0;
    const budgeted = Math.round(b.budgeted * 100);
    return {
      category: b.name,
      budgeted_cents: budgeted,
      actual_cents: actual,
      variance_cents: budgeted - actual,
      over_budget: actual > budgeted,
    };
  });

  const needsReviewCount = batch.preview_rows.filter((r) => r.needs_review && !r.skip_commit).length;
  const pendingCount = batch.preview_rows.filter((r) => r.status === "pending" && !r.skip_commit).length;

  const missingInfo: string[] = [];
  if (opening === null || reportedClosing === null) {
    missingInfo.push("Opening and/or closing statement balance missing — enter them in Account Mapping to verify reconciliation.");
  }
  if (batch.is_local_demo) {
    missingInfo.push("Running in local browser Demo Mode. Connect the local Python SQLite backend for persistent SQLite storage, Alembic history, and XLSX/PDF parsing.");
  }

  const kanbanProposals: Array<{ title: string; severity: string; assignee: string; reason: string }> = [];
  if (reconStatus === "discrepancy") {
    kanbanProposals.push({
      title: `Verify statement balance discrepancy (${batch.filename})`,
      severity: "critical",
      assignee: "Financial Auditor",
      reason: explanation,
    });
  }
  if (needsReviewCount > 0) {
    kanbanProposals.push({
      title: `Review ${needsReviewCount} uncategorized/low-confidence statement row(s)`,
      severity: "medium",
      assignee: "Budget Manager",
      reason: "Uncertain merchants flagged in Statement Analysis review queue.",
    });
  }
  if (subscriptions.length > 0) {
    kanbanProposals.push({
      title: `Audit ${subscriptions.length} recurring subscription(s)`,
      severity: "low",
      assignee: "Financial Auditor",
      reason: `Detected $${(recurringMonthly / 100).toFixed(2)} in recurring monthly charges.`,
    });
  }

  const dataStatus = reconStatus === "verified" && batch.status === "committed" ? "verified" : "provisional";

  const analysis: StatementAnalysisSummary = {
    data_status: dataStatus,
    metrics: {
      total_deposits_cents: creditsCents,
      total_withdrawals_cents: debitsCents,
      verified_income_cents: verifiedIncome,
      actual_expenses_cents: actualExpenses,
      net_operating_cash_flow_cents: netOperating,
      savings_rate_pct: savingsRatePct,
      fixed_expenses_cents: fixedExpenses,
      variable_expenses_cents: variableExpenses,
      essential_expenses_cents: essentialExpenses,
      discretionary_expenses_cents: discretionaryExpenses,
      recurring_monthly_total_cents: recurringMonthly,
      debt_payments_cents: debtPayments,
      refund_credits_cents: refunds,
      transfer_excluded_cents: transfersExcluded,
      card_payment_excluded_cents: cardPaymentsExcluded,
      pending_count: pendingCount,
      needs_review_count: needsReviewCount,
    },
    categories,
    top_merchants: topMerchants,
    subscriptions,
    anomalies,
    budget_variance: budgetVariance,
    missing_information: missingInfo,
    hermes_role_notes: [
      { role: "Chief of Staff", skill_id: "chief_of_staff", summary: `${activeRows.length} active row(s) staged; ${kanbanProposals.length} follow-up action(s) proposed.` },
      { role: "CFO", skill_id: "cfo", summary: `Net operating cash flow $${(netOperating / 100).toFixed(2)} (${savingsRatePct !== null ? `${savingsRatePct}% savings rate` : "income unavailable"}).` },
      { role: "Budget Manager", skill_id: "budget_manager", summary: `${budgetVariance.filter((b) => b.over_budget).length} budget envelope(s) over target in this statement slice.` },
      { role: "Financial Auditor", skill_id: "financial_auditor", summary: `Reconciliation status: ${reconStatus.toUpperCase()}. ${batch.duplicate_candidates.length} duplicate candidate(s) tracked.` },
      { role: "Risk Officer", skill_id: "risk_officer", summary: `${anomalies.length} anomaly flag(s); transfers ($${(transfersExcluded / 100).toFixed(2)}) excluded from expense totals.` },
      { role: "Debt Manager", skill_id: "debt_manager", summary: `Debt/card payments detected: $${(debtPayments / 100).toFixed(2)}.` },
      { role: "Savings Manager", skill_id: "savings_manager", summary: `Refund credits: $${(refunds / 100).toFixed(2)}; savings transfers excluded from spending.` },
      { role: "AI Financial Mentor", skill_id: "ai_financial_mentor", summary: "Ask J.A.R.V.I.S. to explain your cash flow, subscriptions, or unusual transactions." },
    ],
    kanban_proposals: kanbanProposals,
    monthly_comparison: {
      previous_expenses_cents: state.monthlyExpenses > 0 ? Math.round(state.monthlyExpenses * 100) : null,
      delta_cents: state.monthlyExpenses > 0 ? actualExpenses - Math.round(state.monthlyExpenses * 100) : null,
      note: "Compared against baseline household monthly expenses (budget targets untouched).",
    },
  };

  const recon: StatementReconciliation = {
    ...batch.reconciliation,
    row_count: batch.preview_rows.length,
    valid_count: activeRows.length,
    duplicate_count: batch.preview_rows.filter((r) => r.is_duplicate).length,
    possible_duplicate_count: batch.preview_rows.filter((r) => r.is_possible_duplicate).length,
    transfer_count: batch.preview_rows.filter((r) => r.is_transfer).length,
    card_payment_count: batch.preview_rows.filter((r) => r.is_card_payment).length,
    refund_count: batch.preview_rows.filter((r) => r.is_refund).length,
    subscription_count: subscriptions.length,
    needs_review_count: needsReviewCount,
    net_amount_cents: netCents,
    net_amount: netCents / 100,
    credits_cents: creditsCents,
    debits_cents: debitsCents,
    opening_balance_cents: opening,
    reported_closing_balance_cents: reportedClosing,
    calculated_closing_balance_cents: calculatedClosing,
    difference_cents: diff,
    reconciliation_status: reconStatus,
    explanation,
    account_type: accType,
    balance_convention: isLiability ? "liability (closing = opening + charges - payments)" : "deposit (closing = opening + credits - debits)",
  };

  return {
    ...batch,
    account_name: acc?.name || batch.account_name,
    account_type: accType,
    data_status: dataStatus,
    reconciliation_status: reconStatus,
    row_count: batch.preview_rows.length,
    duplicate_count: batch.duplicate_candidates.length,
    reconciliation: recon,
    analysis,
  };
}

export async function parseStatementFileLocal(
  file: File,
  accountId: string,
  state: FinancialState,
  merchantRules: MerchantRuleItem[],
  opts?: { openingBalanceCents?: number | null; closingBalanceCents?: number | null }
): Promise<StatementBatchDetail> {
  const lowerName = file.name.toLowerCase();
  const ext = lowerName.slice(lowerName.lastIndexOf("."));

  if (BACKEND_REQUIRED_EXTS.has(ext)) {
    throw new Error(
      `Local browser Demo Mode natively parses CSV, OFX, QFX, and QIF. For ${ext.toUpperCase()} parsing (and scanned PDF/image OCR checks), connect to the local Python SQLite backend in Settings.`
    );
  }
  if (!LOCAL_ONLY_EXTS.has(ext)) {
    throw new Error(`Unsupported file type "${ext || "unknown"}". Supported formats: CSV, XLSX, PDF, OFX, QFX, QIF, PNG, JPG.`);
  }
  if (file.size > 10 * 1024 * 1024) {
    throw new Error("Statement file exceeds the 10 MB safety limit.");
  }

  const text = await file.text();
  const parsed =
    ext === ".ofx" || ext === ".qfx"
      ? parseOfxLocal(text, ext === ".qfx" ? "qfx" : "ofx")
      : ext === ".qif"
        ? parseQifLocal(text)
        : parseCsvLocal(text);

  if (parsed.errors.length > 0 && parsed.rows.length === 0) {
    throw new Error(parsed.errors[0]);
  }

  const acc = state.accounts.find((a) => a.id === accountId) || state.accounts[0];
  const resolvedAccountId = acc?.id || accountId;
  const dupCandidates: DuplicateCandidateItem[] = [];
  const transferMatches: TransferMatchItem[] = [];
  const batchId = `local-stmt-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

  const previewRows: StatementPreviewRow[] = parsed.rows.map((r, i) => {
    const merchant = normalizeMerchant(r.raw_description);
    const cls = classifyLocal(r.raw_description, r.amount_cents, r.category_hint, merchantRules);
    const isCardPayment = cls.category === "Credit Card Payments";
    const isTransfer = cls.category === "Savings Transfers";
    const isRefund = cls.category === "Refunds";
    const isCashWithdrawal = cls.category === "Cash Withdrawals";

    let isDup = false;
    let isPossibleDup = false;
    let dupReason: string | null = null;

    // Exact or possible duplicate check against existing household ledger
    const exactMatch = state.transactions.find(
      (tx) =>
        tx.accountId === resolvedAccountId &&
        tx.date === r.tx_date &&
        Math.round(tx.amount * 100) === r.amount_cents &&
        tx.merchant.toLowerCase() === merchant.toLowerCase()
    );
    if (exactMatch) {
      isDup = true;
      dupReason = `Matches existing ledger transaction on ${exactMatch.date} (${exactMatch.merchant}).`;
      dupCandidates.push({
        id: `dup-${batchId}-${i + 1}`,
        row_number: i + 1,
        candidate_kind: "exact",
        existing_tx_id: exactMatch.id,
        reason: dupReason,
        similarity_bps: 10000,
        resolution: "skip",
      });
    } else {
      const possibleMatch = state.transactions.find((tx) => {
        const dayDiff = Math.abs(new Date(tx.date).getTime() - new Date(r.tx_date).getTime()) / 86400000;
        return Math.round(tx.amount * 100) === r.amount_cents && dayDiff <= 3;
      });
      if (possibleMatch) {
        isPossibleDup = true;
        dupReason = `Same amount as ${possibleMatch.merchant} on ${possibleMatch.date} — requires human confirmation (never auto-discarded).`;
        dupCandidates.push({
          id: `dup-${batchId}-${i + 1}`,
          row_number: i + 1,
          candidate_kind: "possible",
          existing_tx_id: possibleMatch.id,
          reason: dupReason,
          similarity_bps: 7800,
          resolution: "pending",
        });
      }
    }

    // Cross-account transfer / card payment match
    if (isTransfer || isCardPayment) {
      const opp = state.transactions.find((tx) => {
        const dayDiff = Math.abs(new Date(tx.date).getTime() - new Date(r.tx_date).getTime()) / 86400000;
        return tx.accountId !== resolvedAccountId && Math.round(tx.amount * 100) === -r.amount_cents && dayDiff <= 4;
      });
      transferMatches.push({
        id: `xfer-${batchId}-${i + 1}`,
        source_tx_ref: r.tx_reference || `row-${i + 1}`,
        counterparty_tx_id: opp?.id || null,
        counterparty_account_id: opp?.accountId || null,
        match_kind: isCardPayment ? "credit_card_payment" : "internal_transfer",
        amount_cents: Math.abs(r.amount_cents),
        confidence_bps: opp ? 9500 : 7500,
        notes: isCardPayment
          ? "Excluded from operating expenses to prevent double-counting underlying card purchases."
          : "Internal household transfer excluded from operating expenses.",
      });
    }

    return {
      row_number: i + 1,
      tx_date: r.tx_date,
      posting_date: r.posting_date || null,
      merchant,
      raw_description: maskSensitive(r.raw_description),
      tx_reference: r.tx_reference || null,
      amount_cents: r.amount_cents,
      amount: r.amount_cents / 100,
      direction: r.amount_cents >= 0 ? "credit" : "debit",
      status: r.status,
      category: cls.category,
      confidence_bps: cls.confidence_bps,
      needs_review: cls.needs_review || isPossibleDup,
      classification_source: cls.source,
      is_duplicate: isDup,
      is_possible_duplicate: isPossibleDup,
      duplicate_kind: isDup ? "exact" : isPossibleDup ? "possible" : null,
      duplicate_reason: dupReason,
      duplicate_resolution: isDup ? "skip" : "pending",
      is_transfer: isTransfer,
      is_card_payment: isCardPayment,
      is_refund: isRefund,
      is_subscription: cls.is_subscription,
      is_cash_withdrawal: isCashWithdrawal,
      skip_commit: isDup, // Exact dups default skip; possible dups stay queued for review
      data_status: "provisional",
    };
  });

  const dates = previewRows.map((r) => r.tx_date).sort();
  const baseBatch: StatementBatchDetail = {
    batch_id: batchId,
    id: batchId,
    filename: file.name,
    format: parsed.format,
    account_id: resolvedAccountId,
    account_name: acc?.name || resolvedAccountId,
    account_type: acc?.type || "checking",
    institution: parsed.institution,
    account_alias_masked: parsed.account_alias_masked,
    currency: "USD",
    statement_start_date: dates[0] || null,
    statement_end_date: dates[dates.length - 1] || null,
    status: "preview",
    data_status: "provisional",
    reconciliation_status: "unverified",
    row_count: previewRows.length,
    duplicate_count: dupCandidates.length,
    committed_count: 0,
    file_sha256: `local-${file.size}-${previewRows.length}`,
    uploaded_by: "Local User",
    approved_by: null,
    created_at: new Date().toISOString(),
    reconciliation: {
      opening_balance_cents: opts?.openingBalanceCents ?? parsed.opening_balance_cents,
      reported_closing_balance_cents: opts?.closingBalanceCents ?? parsed.closing_balance_cents,
      currency: "USD",
      warnings: parsed.warnings,
      errors: parsed.errors,
      skipped_rows: parsed.skipped_rows,
      institution: parsed.institution,
      account_alias_masked: parsed.account_alias_masked,
    },
    analysis: {},
    preview_rows: previewRows,
    duplicate_candidates: dupCandidates,
    transfer_matches: transferMatches,
    is_local_demo: true,
  };

  return recomputeLocalBatch(baseBatch, state);
}

export function exportStatementCsvLocal(batch: StatementBatchDetail): string {
  const header = [
    "Row",
    "Date",
    "Merchant",
    "Category",
    "Direction",
    "Amount",
    "Status",
    "Confidence%",
    "Transfer",
    "CardPayment",
    "Refund",
    "Subscription",
    "Duplicate",
    "Skipped",
  ];
  const lines = [header.map(neutralizeCsvCell).join(",")];
  for (const r of batch.preview_rows) {
    lines.push(
      [
        r.row_number,
        r.tx_date,
        r.merchant,
        r.category,
        r.direction,
        (r.amount_cents / 100).toFixed(2),
        r.status,
        Math.round(r.confidence_bps / 100),
        r.is_transfer ? "yes" : "no",
        r.is_card_payment ? "yes" : "no",
        r.is_refund ? "yes" : "no",
        r.is_subscription ? "yes" : "no",
        r.is_duplicate ? "exact" : r.is_possible_duplicate ? "possible" : "no",
        r.skip_commit ? "yes" : "no",
      ]
        .map(neutralizeCsvCell)
        .join(",")
    );
  }
  return lines.join("\n");
}
