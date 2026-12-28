import { neutralizeCsvCell } from "./statementEngineLocal";
import type { DataTrustLabel, FinancialState } from "../types/finance";

export type CsvModuleId =
  | "transactions"
  | "accounts"
  | "budget"
  | "paycheck"
  | "bills"
  | "debt"
  | "savings-goals"
  | "credit"
  | "wealth-holdings"
  | "investment-transactions"
  | "retirement-accounts"
  | "retirement-projections"
  | "net-worth"
  | "digital-twin"
  | "cash-flow-forecast"
  | "reports";

export type CsvDateFormat = "YYYY-MM-DD" | "MM/DD/YYYY" | "DD/MM/YYYY" | "YYYY/MM/DD";
export type SupportedCurrency = "USD" | "EUR" | "GBP" | "CAD" | "AUD";
export type PortfolioDataMode = "demo" | "production";

export const MAX_CSV_FILE_BYTES = 10 * 1024 * 1024; // 10 MB
export const ALLOWED_CSV_EXTENSIONS = [".csv", ".tsv", ".txt"];

export interface CsvSchemaColumn {
  key: string;
  label: string;
  required?: boolean;
  numeric?: boolean;
  date?: boolean;
  aliases: string[];
  example: string;
}

export interface CsvModuleSchema {
  id: CsvModuleId;
  title: string;
  description: string;
  templateFilename: string;
  columns: CsvSchemaColumn[];
  sampleRows: Array<Record<string, string | number>>;
}

export const CSV_MODULE_SCHEMAS: Record<CsvModuleId, CsvModuleSchema> = {
  transactions: {
    id: "transactions",
    title: "Transactions Ledger",
    description: "Checking, savings, and credit card transaction rows.",
    templateFilename: "fortress-transactions-template.csv",
    columns: [
      { key: "date", label: "Transaction Date", required: true, date: true, aliases: ["tx_date", "posting date", "transaction date"], example: "2026-12-01" },
      { key: "merchant", label: "Merchant / Description", required: true, aliases: ["description", "payee", "memo", "name"], example: "Whole Foods Market" },
      { key: "category", label: "Category", aliases: ["type", "group"], example: "Groceries" },
      { key: "amount", label: "Amount", required: true, numeric: true, aliases: ["debit/credit", "value", "total"], example: "-184.50" },
      { key: "account_alias", label: "Account Alias", aliases: ["account", "account name"], example: "Primary Checking" },
      { key: "status", label: "Status", aliases: ["state"], example: "cleared" },
      { key: "notes", label: "Notes", aliases: ["comment"], example: "Weekly groceries" },
    ],
    sampleRows: [
      { date: "2026-12-01", merchant: "Sample Employer Payroll", category: "Income", amount: 2800.0, account_alias: "Primary Checking", status: "cleared", notes: "Biweekly deposit" },
      { date: "2026-12-03", merchant: "Fresh Market Groceries", category: "Groceries", amount: -162.45, account_alias: "Primary Checking", status: "cleared", notes: "Pantry restock" },
    ],
  },
  accounts: {
    id: "accounts",
    title: "Financial Accounts",
    description: "Account balance snapshots across banking, brokerage, retirement, and credit.",
    templateFilename: "fortress-accounts-template.csv",
    columns: [
      { key: "account_alias", label: "Account Alias", required: true, aliases: ["account", "name", "account name"], example: "Emergency HYSA" },
      { key: "institution", label: "Institution", aliases: ["bank", "custodian"], example: "Ally Bank" },
      { key: "account_type", label: "Account Type", required: true, aliases: ["type"], example: "savings" },
      { key: "balance", label: "Balance", required: true, numeric: true, aliases: ["current balance", "market value", "amount"], example: "18500.00" },
      { key: "currency", label: "Currency", aliases: ["ccy"], example: "USD" },
      { key: "valuation_date", label: "Valuation Date", date: true, aliases: ["as of", "statement date", "date"], example: "2026-12-15" },
      { key: "apr", label: "APR %", numeric: true, aliases: ["interest rate"], example: "4.1" },
    ],
    sampleRows: [
      { account_alias: "Household Checking", institution: "First National", account_type: "checking", balance: 8250.0, currency: "USD", valuation_date: "2026-12-15", apr: 0.1 },
      { account_alias: "Emergency Savings", institution: "High Yield Bank", account_type: "savings", balance: 22400.0, currency: "USD", valuation_date: "2026-12-15", apr: 4.2 },
    ],
  },
  budget: {
    id: "budget",
    title: "Budget Management",
    description: "Monthly category limits and spending actuals.",
    templateFilename: "fortress-budget-template.csv",
    columns: [
      { key: "category", label: "Category", required: true, aliases: ["name", "envelope"], example: "Groceries" },
      { key: "group", label: "Group", aliases: ["bucket", "type"], example: "Essentials" },
      { key: "budgeted", label: "Budgeted Amount", required: true, numeric: true, aliases: ["limit", "planned", "target"], example: "850.00" },
      { key: "spent", label: "Actual Spent", numeric: true, aliases: ["actual"], example: "712.40" },
      { key: "currency", label: "Currency", aliases: ["ccy"], example: "USD" },
    ],
    sampleRows: [
      { category: "Housing", group: "Essentials", budgeted: 2200, spent: 2200, currency: "USD" },
      { category: "Groceries", group: "Essentials", budgeted: 850, spent: 690.5, currency: "USD" },
    ],
  },
  paycheck: {
    id: "paycheck",
    title: "Paycheck Allocation",
    description: "Payroll deposits, deductions, and split percentages.",
    templateFilename: "fortress-paycheck-template.csv",
    columns: [
      { key: "label", label: "Split Label", required: true, aliases: ["name", "bucket", "category"], example: "Essentials & Bills" },
      { key: "percent", label: "Allocation %", required: true, numeric: true, aliases: ["percentage", "share"], example: "50" },
      { key: "amount", label: "Amount", numeric: true, aliases: ["net amount", "value"], example: "2400.00" },
      { key: "account_hint", label: "Destination Account", aliases: ["account", "account_alias"], example: "Primary Checking" },
      { key: "pay_date", label: "Pay Date", date: true, aliases: ["date"], example: "2026-12-15" },
    ],
    sampleRows: [
      { label: "Needs & Essentials", percent: 50, amount: 2500, account_hint: "Primary Checking", pay_date: "2026-12-15" },
      { label: "Savings & Extra Debt", percent: 20, amount: 1000, account_hint: "HYSA Reserve", pay_date: "2026-12-15" },
    ],
  },
  bills: {
    id: "bills",
    title: "Bills & Subscriptions",
    description: "Recurring bills, utilities, subscriptions, and due dates.",
    templateFilename: "fortress-bills-template.csv",
    columns: [
      { key: "title", label: "Bill Name", required: true, aliases: ["name", "merchant", "description"], example: "Electric Utility" },
      { key: "amount", label: "Amount", required: true, numeric: true, aliases: ["value", "payment"], example: "148.00" },
      { key: "due_date", label: "Due Date", required: true, date: true, aliases: ["date"], example: "2026-12-28" },
      { key: "category", label: "Category", aliases: ["group"], example: "Utilities" },
      { key: "autopay", label: "Autopay", aliases: ["auto"], example: "true" },
      { key: "paid", label: "Paid", aliases: ["status"], example: "false" },
    ],
    sampleRows: [
      { title: "Electric Utility", amount: 148.0, due_date: "2026-12-28", category: "Utilities", autopay: "true", paid: "false" },
      { title: "Fiber Internet", amount: 79.99, due_date: "2026-12-20", category: "Utilities", autopay: "true", paid: "true" },
    ],
  },
  debt: {
    id: "debt",
    title: "Debt Management",
    description: "Credit cards, personal loans, auto loans, and mortgages.",
    templateFilename: "fortress-debts-template.csv",
    columns: [
      { key: "name", label: "Debt Name", required: true, aliases: ["account", "lender", "account_alias"], example: "Auto Loan" },
      { key: "type", label: "Debt Type", aliases: ["account_type"], example: "auto" },
      { key: "balance", label: "Balance", required: true, numeric: true, aliases: ["principal", "amount"], example: "14250.00" },
      { key: "apr", label: "APR %", required: true, numeric: true, aliases: ["rate", "interest rate"], example: "5.9" },
      { key: "min_payment", label: "Minimum Payment", required: true, numeric: true, aliases: ["minimum", "monthly payment"], example: "320.00" },
      { key: "target_payment", label: "Target Payment", numeric: true, aliases: ["planned payment"], example: "450.00" },
    ],
    sampleRows: [
      { name: "Sample Auto Loan", type: "auto", balance: 14250, apr: 5.9, min_payment: 320, target_payment: 450 },
      { name: "Sample Credit Card", type: "credit-card", balance: 2800, apr: 21.99, min_payment: 85, target_payment: 300 },
    ],
  },
  "savings-goals": {
    id: "savings-goals",
    title: "Savings Goals",
    description: "Emergency funds, sinking funds, and long-term target milestones.",
    templateFilename: "fortress-savings-goals-template.csv",
    columns: [
      { key: "name", label: "Goal Name", required: true, aliases: ["goal", "title"], example: "6-Month Emergency Fund" },
      { key: "target_amount", label: "Target Amount", required: true, numeric: true, aliases: ["target", "goal amount"], example: "25000.00" },
      { key: "current_amount", label: "Current Amount", numeric: true, aliases: ["balance", "saved"], example: "14200.00" },
      { key: "monthly_contribution", label: "Monthly Contribution", numeric: true, aliases: ["monthly"], example: "600.00" },
      { key: "target_date", label: "Target Date", date: true, aliases: ["date", "deadline"], example: "2028-06-01" },
      { key: "priority", label: "Priority", aliases: ["tier"], example: "high" },
    ],
    sampleRows: [
      { name: "Emergency Reserve", target_amount: 25000, current_amount: 14200, monthly_contribution: 600, target_date: "2028-06-01", priority: "high" },
    ],
  },
  credit: {
    id: "credit",
    title: "Credit Intelligence",
    description: "Structured credit report tradeline findings for audit review.",
    templateFilename: "fortress-credit-tradelines-template.csv",
    columns: [
      { key: "bureau", label: "Bureau", required: true, aliases: ["cra"], example: "Experian" },
      { key: "creditor", label: "Creditor", required: true, aliases: ["furnisher", "account"], example: "Sample Bank Card" },
      { key: "account_status", label: "Account Status", aliases: ["status"], example: "Open" },
      { key: "balance", label: "Reported Balance", required: true, numeric: true, aliases: ["amount"], example: "1450.00" },
      { key: "credit_limit", label: "Credit Limit", numeric: true, aliases: ["limit", "high credit"], example: "8000.00" },
      { key: "statement_date", label: "Statement Date", date: true, aliases: ["date", "reported date"], example: "2026-12-01" },
    ],
    sampleRows: [
      { bureau: "Experian", creditor: "Sample Card", account_status: "Open", balance: 1450, credit_limit: 8000, statement_date: "2026-12-01" },
    ],
  },
  "wealth-holdings": {
    id: "wealth-holdings",
    title: "Wealth Builder — Portfolio Holdings",
    description: "Brokerage positions, fractional shares, cost basis, cash reserves, dividends, and fees.",
    templateFilename: "fortress-wealth-holdings-template.csv",
    columns: [
      { key: "account_alias", label: "Account Alias", aliases: ["account", "account name"], example: "Taxable Brokerage" },
      { key: "account_type", label: "Account Type", aliases: ["type"], example: "brokerage" },
      { key: "ticker", label: "Ticker", required: true, aliases: ["symbol", "security"], example: "VTI" },
      { key: "security_name", label: "Security Name", aliases: ["name", "description"], example: "Vanguard Total Stock Market ETF" },
      { key: "asset_class", label: "Asset Class", aliases: ["class", "category"], example: "US Equity" },
      { key: "quantity", label: "Quantity (Shares)", required: true, numeric: true, aliases: ["shares", "qty", "units"], example: "125.5" },
      { key: "cost_basis", label: "Cost Basis", numeric: true, aliases: ["total cost basis", "book value", "basis"], example: "28500.00" },
      { key: "market_price", label: "Market Price", numeric: true, aliases: ["price", "unit price", "nav"], example: "275.00" },
      { key: "market_value", label: "Market Value", required: true, numeric: true, aliases: ["value", "total value", "current value"], example: "34512.50" },
      { key: "allocation_target", label: "Target Allocation %", numeric: true, aliases: ["target %", "target"], example: "55" },
      { key: "dividend_income", label: "Actual Dividend Income", numeric: true, aliases: ["dividends", "dividend"], example: "480.25" },
      { key: "interest_income", label: "Interest Income", numeric: true, aliases: ["interest"], example: "0" },
      { key: "contributions", label: "Contributions", numeric: true, aliases: ["contribution", "deposits"], example: "6000.00" },
      { key: "withdrawals", label: "Withdrawals", numeric: true, aliases: ["withdrawal"], example: "0" },
      { key: "realized_gain", label: "Realized Gain/Loss", numeric: true, aliases: ["realized", "realized gains"], example: "0" },
      { key: "fees", label: "Investment Fees", numeric: true, aliases: ["fee", "expense"], example: "12.40" },
      { key: "annual_yield", label: "Est. Annual Yield %", numeric: true, aliases: ["yield"], example: "1.4" },
      { key: "currency", label: "Currency", aliases: ["ccy"], example: "USD" },
      { key: "valuation_date", label: "Valuation Date", date: true, aliases: ["as of", "statement date", "date"], example: "2026-12-20" },
    ],
    sampleRows: [
      {
        account_alias: "Joint Brokerage",
        account_type: "brokerage",
        ticker: "VTI",
        security_name: "Vanguard Total Stock Market ETF",
        asset_class: "US Equity",
        quantity: 682,
        cost_basis: 152000,
        market_price: 275,
        market_value: 187550,
        allocation_target: 55,
        dividend_income: 2625,
        interest_income: 0,
        contributions: 14000,
        withdrawals: 0,
        realized_gain: 0,
        fees: 56,
        annual_yield: 1.4,
        currency: "USD",
        valuation_date: "2026-12-20",
      },
      {
        account_alias: "Joint Brokerage",
        account_type: "brokerage",
        ticker: "VXUS",
        security_name: "Vanguard Total International ETF",
        asset_class: "Intl Equity",
        quantity: 1120.25,
        cost_basis: 59000,
        market_price: 61,
        market_value: 68335.25,
        allocation_target: 20,
        dividend_income: 1980,
        interest_income: 0,
        contributions: 4500,
        withdrawals: 0,
        realized_gain: 420,
        fees: 48,
        annual_yield: 2.9,
        currency: "USD",
        valuation_date: "2026-12-20",
      },
      {
        account_alias: "Joint Brokerage",
        account_type: "brokerage",
        ticker: "BND",
        security_name: "Vanguard Total Bond Market ETF",
        asset_class: "Bonds",
        quantity: 678,
        cost_basis: 51500,
        market_price: 73,
        market_value: 49494,
        allocation_target: 15,
        dividend_income: 1730,
        interest_income: 0,
        contributions: 2500,
        withdrawals: 0,
        realized_gain: -150,
        fees: 15,
        annual_yield: 3.5,
        currency: "USD",
        valuation_date: "2026-12-20",
      },
      {
        account_alias: "Joint Brokerage",
        account_type: "brokerage",
        ticker: "CASH",
        security_name: "Brokerage Settlement Cash",
        asset_class: "Cash Reserve",
        quantity: 35580,
        cost_basis: 35580,
        market_price: 1,
        market_value: 35580,
        allocation_target: 10,
        dividend_income: 0,
        interest_income: 1420,
        contributions: 0,
        withdrawals: 0,
        realized_gain: 0,
        fees: 0,
        annual_yield: 4.0,
        currency: "USD",
        valuation_date: "2026-12-20",
      },
    ],
  },
  "investment-transactions": {
    id: "investment-transactions",
    title: "Investment Transactions",
    description: "Buys, sells, dividends, interest, contributions, withdrawals, and fees.",
    templateFilename: "fortress-investment-transactions-template.csv",
    columns: [
      { key: "transaction_date", label: "Transaction Date", required: true, date: true, aliases: ["date"], example: "2026-12-10" },
      { key: "account_alias", label: "Account Alias", aliases: ["account"], example: "Joint Brokerage" },
      { key: "transaction_type", label: "Transaction Type", required: true, aliases: ["type", "action"], example: "BUY" },
      { key: "ticker", label: "Ticker", aliases: ["symbol"], example: "VTI" },
      { key: "quantity", label: "Quantity", numeric: true, aliases: ["shares"], example: "4.5" },
      { key: "market_price", label: "Unit Price", numeric: true, aliases: ["price"], example: "275.00" },
      { key: "market_value", label: "Total Amount", required: true, numeric: true, aliases: ["amount", "value"], example: "1237.50" },
      { key: "fees", label: "Fees", numeric: true, aliases: ["commission", "fee"], example: "0.00" },
      { key: "currency", label: "Currency", aliases: ["ccy"], example: "USD" },
    ],
    sampleRows: [
      { transaction_date: "2026-12-10", account_alias: "Joint Brokerage", transaction_type: "CONTRIBUTION", ticker: "CASH", quantity: 1000, market_price: 1, market_value: 1000, fees: 0, currency: "USD" },
      { transaction_date: "2026-12-12", account_alias: "Joint Brokerage", transaction_type: "DIVIDEND", ticker: "VTI", quantity: 0, market_price: 0, market_value: 185.4, fees: 0, currency: "USD" },
    ],
  },
  "retirement-accounts": {
    id: "retirement-accounts",
    title: "Retirement Planning — Accounts",
    description: "401(k), Roth IRA, Traditional IRA, 403(b), 457, SEP, SIMPLE, and Pension statements.",
    templateFilename: "fortress-retirement-accounts-template.csv",
    columns: [
      { key: "account_alias", label: "Account Name", required: true, aliases: ["account", "name", "label"], example: "Employer 401(k)" },
      { key: "account_type", label: "Account Type", required: true, aliases: ["type", "plan type"], example: "401(k)" },
      { key: "institution", label: "Custodian / Institution", aliases: ["provider", "custodian", "bank"], example: "Fidelity" },
      { key: "balance", label: "Balance", required: true, numeric: true, aliases: ["market value", "current balance", "value"], example: "125000.00" },
      { key: "vested_balance", label: "Vested Balance", numeric: true, aliases: ["vested"], example: "118500.00" },
      { key: "employee_contribution", label: "Employee Contribution (YTD/Annual)", numeric: true, aliases: ["employee_contributions", "contributions"], example: "18000.00" },
      { key: "employer_contribution", label: "Employer Contribution", numeric: true, aliases: ["employer_contributions", "employer_match", "match"], example: "4500.00" },
      { key: "fees", label: "Fees", numeric: true, aliases: ["fee", "admin fees"], example: "145.00" },
      { key: "withdrawals", label: "Withdrawals", numeric: true, aliases: ["distributions"], example: "0" },
      { key: "currency", label: "Currency", aliases: ["ccy"], example: "USD" },
      { key: "statement_date", label: "Statement Date", date: true, aliases: ["valuation_date", "as of", "date"], example: "2026-12-20" },
    ],
    sampleRows: [
      { account_alias: "Employer 401(k)", account_type: "401(k)", institution: "Fidelity", balance: 125000, vested_balance: 125000, employee_contribution: 16200, employer_contribution: 4800, fees: 120, withdrawals: 0, currency: "USD", statement_date: "2026-12-20" },
      { account_alias: "Personal Roth IRA", account_type: "Roth IRA", institution: "Vanguard", balance: 42000, vested_balance: 42000, employee_contribution: 5400, employer_contribution: 0, fees: 24, withdrawals: 0, currency: "USD", statement_date: "2026-12-20" },
      { account_alias: "Rollover Traditional IRA", account_type: "Traditional IRA", institution: "Charles Schwab", balance: 28000, vested_balance: 28000, employee_contribution: 0, employer_contribution: 0, fees: 18, withdrawals: 0, currency: "USD", statement_date: "2026-12-20" },
    ],
  },
  "retirement-projections": {
    id: "retirement-projections",
    title: "Retirement Projections",
    description: "Hypothetical multi-scenario compounding projections (non-actual planning data).",
    templateFilename: "fortress-retirement-projections-template.csv",
    columns: [
      { key: "age", label: "Age", required: true, numeric: true, aliases: ["year"], example: "40" },
      { key: "conservative", label: "Conservative ($)", numeric: true, aliases: ["low"], example: "260000" },
      { key: "baseline", label: "Baseline ($)", required: true, numeric: true, aliases: ["expected"], example: "295000" },
      { key: "optimistic", label: "Optimistic ($)", numeric: true, aliases: ["high"], example: "334000" },
      { key: "real_baseline", label: "Inflation-Adjusted Baseline ($)", numeric: true, aliases: ["real"], example: "273000" },
    ],
    sampleRows: [
      { age: 40, conservative: 260000, baseline: 295000, optimistic: 334000, real_baseline: 273000 },
    ],
  },
  "net-worth": {
    id: "net-worth",
    title: "Net Worth History",
    description: "Historical consolidated assets, liabilities, and net worth snapshots.",
    templateFilename: "fortress-net-worth-template.csv",
    columns: [
      { key: "month", label: "Period / Month", required: true, aliases: ["date", "period"], example: "2026-12" },
      { key: "assets", label: "Total Assets", required: true, numeric: true, aliases: ["total_assets"], example: "410000" },
      { key: "liabilities", label: "Total Liabilities", required: true, numeric: true, aliases: ["total_liabilities", "debt"], example: "112000" },
      { key: "net_worth", label: "Net Worth", numeric: true, aliases: ["networth"], example: "298000" },
    ],
    sampleRows: [
      { month: "2026-12", assets: 410000, liabilities: 112000, net_worth: 298000 },
    ],
  },
  "digital-twin": {
    id: "digital-twin",
    title: "Financial Digital Twin",
    description: "10-year real-return simulation points (hypothetical planning data).",
    templateFilename: "fortress-digital-twin-template.csv",
    columns: [
      { key: "year", label: "Year", required: true, aliases: ["period"], example: "Y1" },
      { key: "baseline", label: "Baseline ($)", required: true, numeric: true, aliases: ["base"], example: "312000" },
      { key: "accelerated", label: "Optimized Plan ($)", numeric: true, aliases: ["optimized"], example: "338000" },
    ],
    sampleRows: [{ year: "Y1", baseline: 312000, accelerated: 338000 }],
  },
  "cash-flow-forecast": {
    id: "cash-flow-forecast",
    title: "Cash Flow Forecast",
    description: "Projected daily or monthly inflows, bills, and ending cash balance.",
    templateFilename: "fortress-cash-flow-forecast-template.csv",
    columns: [
      { key: "date", label: "Date", required: true, date: true, aliases: ["period"], example: "2026-12-30" },
      { key: "label", label: "Event", required: true, aliases: ["description", "title"], example: "Biweekly Paycheck" },
      { key: "amount", label: "Cash Flow", required: true, numeric: true, aliases: ["net"], example: "2500.00" },
      { key: "type", label: "Type", aliases: ["kind"], example: "income" },
    ],
    sampleRows: [{ date: "2026-12-30", label: "Biweekly Paycheck", amount: 2500, type: "income" }],
  },
  reports: {
    id: "reports",
    title: "Financial Reports",
    description: "Exportable consolidated financial summary snapshot.",
    templateFilename: "fortress-financial-report-template.csv",
    columns: [
      { key: "metric", label: "Metric", required: true, aliases: ["label", "name"], example: "Net Worth" },
      { key: "value", label: "Value", required: true, numeric: true, aliases: ["amount"], example: "298000.00" },
      { key: "status", label: "Data Status", aliases: ["verification"], example: "verified" },
      { key: "reporting_period", label: "Reporting Period", aliases: ["period", "date"], example: "2026-12" },
    ],
    sampleRows: [{ metric: "Net Worth", value: 298000, status: "verified", reporting_period: "2026-12" }],
  },
};

// ---------------- Normalized Wealth & Retirement Records ---------------- //

export interface WealthHoldingRecord {
  id: string;
  accountAlias: string;
  accountType: string;
  ticker: string;
  securityName: string;
  assetClass: "US Equity" | "Intl Equity" | "Bonds" | "Real Estate" | "Cash Reserve" | "Other";
  isCashPosition: boolean;
  quantity: number; // fractional share precision (up to 6 decimals)
  costBasis: number | null; // null = missing/unavailable (never fabricated!)
  marketPrice: number | null;
  marketValue: number;
  allocationTarget: number;
  dividendIncome: number; // actual distributions from statements
  interestIncome: number;
  contributions: number;
  withdrawals: number;
  realizedGain: number;
  fees: number;
  annualYield: number; // estimated forward yield % (distinguished from actual dividends)
  currency: SupportedCurrency;
  valuationDate: string; // YYYY-MM-DD
  dataSource: string;
  dataStatus: DataTrustLabel | "demo";
  importBatchId?: string;
}

export type RetirementAccountType =
  | "401(k)"
  | "Traditional IRA"
  | "Roth IRA"
  | "403(b)"
  | "457"
  | "SEP IRA"
  | "SIMPLE IRA"
  | "Pension"
  | "Other";

export interface RetirementAccountRecord {
  id: string;
  accountAlias: string;
  accountType: RetirementAccountType;
  institution: string;
  balance: number;
  vestedBalance: number | null;
  employeeContribution: number | null; // null = unknown (never inferred!)
  employerContribution: number | null;
  fees: number;
  withdrawals: number;
  currency: SupportedCurrency;
  statementDate: string;
  dataSource: string;
  dataStatus: DataTrustLabel | "demo";
  importBatchId?: string;
}

export interface UniversalCsvImportBatch {
  id: string;
  moduleId: CsvModuleId;
  filename: string;
  fileSha256: string;
  rowCount: number;
  importedCount: number;
  duplicateCount: number;
  statementDate: string;
  importedAt: string;
  currency: SupportedCurrency;
  dataStatus: DataTrustLabel;
  accountAlias: string;
  rolledBack: boolean;
  rollbackReason?: string;
  addedRecordIds: string[];
  notes?: string;
}

export interface MappingProfile {
  id: string;
  name: string;
  moduleId: CsvModuleId;
  columnMap: Record<string, string>; // target schema key -> csv header
  dateFormat: CsvDateFormat;
  currency: SupportedCurrency;
  updatedAt: string;
}

export interface UniversalCsvStore {
  dataMode: PortfolioDataMode;
  holdings: WealthHoldingRecord[];
  retirementAccounts: RetirementAccountRecord[];
  importBatches: UniversalCsvImportBatch[];
  mappingProfiles: MappingProfile[];
  auditLog: Array<{ id: string; timestamp: string; moduleId: CsvModuleId; action: string; detail: string }>;
}

const UNIVERSAL_CSV_STORAGE_KEY = "fortress_financial_universal_csv_state_v1";

// Fixed-precision monetary & share helpers (avoid IEEE 754 drift)
export function roundCents(value: number): number {
  return Math.round((Number.isFinite(value) ? value : 0) * 100) / 100;
}

export function roundShares(value: number): number {
  return Math.round((Number.isFinite(value) ? value : 0) * 1_000_000) / 1_000_000;
}

export function formatShares(shares: number): string {
  const clean = roundShares(shares);
  if (Math.abs(clean - Math.round(clean)) < 1e-6) {
    return Math.round(clean).toLocaleString("en-US");
  }
  return clean.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 6 });
}

export function isStaleDate(isoDate: string, thresholdDays = 30, todayIso = new Date().toISOString().slice(0, 10)): boolean {
  if (!isoDate || !/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return true;
  const dt = new Date(`${isoDate}T00:00:00Z`).getTime();
  const now = new Date(`${todayIso}T00:00:00Z`).getTime();
  if (Number.isNaN(dt) || Number.isNaN(now)) return true;
  return (now - dt) / 86_400_000 > thresholdDays;
}

// ---------------- Encoding, Delimiter, Formula & CSV Parser ---------------- //

export function detectEncoding(bytes: Uint8Array): { text: string; encoding: string } {
  if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    return { text: new TextDecoder("utf-8").decode(bytes.subarray(3)), encoding: "UTF-8 (BOM)" };
  }
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
    return { text: new TextDecoder("utf-16le").decode(bytes.subarray(2)), encoding: "UTF-16LE" };
  }
  try {
    return { text: new TextDecoder("utf-8", { fatal: true }).decode(bytes), encoding: "UTF-8" };
  } catch {
    return { text: new TextDecoder("windows-1252").decode(bytes), encoding: "Windows-1252 / Latin-1" };
  }
}

export function detectDelimiter(sampleText: string): "," | ";" | "\t" | "|" {
  const firstLines = sampleText.split(/\r?\n/).filter((l) => l.trim().length > 0).slice(0, 5);
  if (firstLines.length === 0) return ",";
  const candidates: Array<"," | ";" | "\t" | "|"> = [",", ";", "\t", "|"];
  let best: "," | ";" | "\t" | "|" = ",";
  let bestScore = -1;
  for (const delim of candidates) {
    const counts = firstLines.map((line) => {
      let inQuotes = false;
      let count = 0;
      for (let i = 0; i < line.length; i++) {
        if (line[i] === '"') inQuotes = !inQuotes;
        else if (!inQuotes && line[i] === delim) count++;
      }
      return count;
    });
    const avg = counts.reduce((a, b) => a + b, 0) / counts.length;
    const consistent = counts.every((c) => c === counts[0]);
    const score = avg * (consistent ? 2 : 1);
    if (avg > 0 && score > bestScore) {
      bestScore = score;
      best = delim;
    }
  }
  return best;
}

export function containsFormulaHazard(val: string): boolean {
  const s = val.trim();
  if (!s) return false;
  if (s[0] === "=" || s[0] === "@" || s[0] === "\t" || s[0] === "\r") return true;
  if ((s[0] === "+" || s[0] === "-") && s.length > 1) {
    const rest = s.slice(1).replace(/[$,%\s()]/g, "");
    if (!/^\d+(\.\d+)?$/.test(rest)) return true;
  }
  return false;
}

export function parseCsvMatrix(text: string, delimiter: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(cell.trim());
      cell = "";
    } else if (ch === "\n") {
      row.push(cell.trim());
      if (row.some((c) => c.length > 0)) rows.push(row);
      row = [];
      cell = "";
    } else if (ch === "\r") {
      // handled with \n
    } else {
      cell += ch;
    }
  }
  row.push(cell.trim());
  if (row.some((c) => c.length > 0)) rows.push(row);
  return rows;
}

export function normalizeDate(raw: string, format: CsvDateFormat): string | null {
  const s = raw.trim();
  if (!s) return null;
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  const parts = s.split(/[/-]/).map((p) => p.trim());
  if (parts.length !== 3) return null;
  let y = "", m = "", d = "";
  if (format === "MM/DD/YYYY") [m, d, y] = parts;
  else if (format === "DD/MM/YYYY") [d, m, y] = parts;
  else if (format === "YYYY/MM/DD") [y, m, d] = parts;
  else [y, m, d] = parts;
  if (y.length === 2) y = `20${y}`;
  const yy = Number(y), mm = Number(m), dd = Number(d);
  if (!yy || mm < 1 || mm > 12 || dd < 1 || dd > 31) return null;
  return `${String(yy).padStart(4, "0")}-${String(mm).padStart(2, "0")}-${String(dd).padStart(2, "0")}`;
}

export function parseNumericValue(raw: string): number | null {
  const s = raw.trim();
  if (!s) return null;
  const negParen = s.startsWith("(") && s.endsWith(")");
  const cleaned = s.replace(/[$,€£\s%()]/g, "");
  if (!cleaned || !/^[+-]?\d+(\.\d+)?$/.test(cleaned)) return null;
  const n = Number(cleaned);
  if (!Number.isFinite(n)) return null;
  return negParen ? -Math.abs(n) : n;
}

export async function sha256Text(content: string): Promise<string> {
  if (typeof crypto !== "undefined" && crypto.subtle) {
    const data = new TextEncoder().encode(content);
    const hash = await crypto.subtle.digest("SHA-256", data);
    return Array.from(new Uint8Array(hash))
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
  }
  let h = 2166136261;
  for (let i = 0; i < content.length; i++) {
    h ^= content.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return `fnv32-${(h >>> 0).toString(16).padStart(8, "0")}`;
}

export interface ParsedCsvPreview {
  filename: string;
  fileSha256: string;
  encoding: string;
  delimiter: "," | ";" | "\t" | "|";
  headers: string[];
  rawRows: Array<Record<string, string>>;
  suggestedMapping: Record<string, string>; // schema key -> csv header
  errors: string[];
  warnings: string[];
  formulaBlockedCount: number;
}

export function autoMapHeaders(moduleId: CsvModuleId, headers: string[]): Record<string, string> {
  const schema = CSV_MODULE_SCHEMAS[moduleId];
  const lowerHeaders = headers.map((h) => ({ raw: h, norm: h.trim().toLowerCase().replace(/[^a-z0-9]+/g, " ") }));
  const map: Record<string, string> = {};
  for (const col of schema.columns) {
    const candidates = [col.key, col.label, ...col.aliases].map((a) => a.toLowerCase().replace(/[^a-z0-9]+/g, " "));
    const match =
      lowerHeaders.find((h) => candidates.includes(h.norm)) ||
      lowerHeaders.find((h) => candidates.some((c) => h.norm.includes(c) || c.includes(h.norm)));
    if (match) map[col.key] = match.raw;
  }
  return map;
}

export async function parseCsvFileForPreview(
  fileBytes: Uint8Array,
  filename: string,
  moduleId: CsvModuleId
): Promise<ParsedCsvPreview> {
  const lowerName = filename.toLowerCase();
  const ext = lowerName.includes(".") ? lowerName.slice(lowerName.lastIndexOf(".")) : "";
  if ([".xlsm", ".xlsb", ".xltm", ".exe", ".js", ".sh"].includes(ext)) {
    throw new Error(`Blocked file type (${ext}). Macro-enabled workbooks and scripts are prohibited.`);
  }
  if (!ALLOWED_CSV_EXTENSIONS.includes(ext)) {
    throw new Error(`Unsupported file extension (${ext || "none"}). Upload a .csv or .tsv file.`);
  }
  if (fileBytes.byteLength === 0) throw new Error("Uploaded CSV file is empty.");
  if (fileBytes.byteLength > MAX_CSV_FILE_BYTES) {
    throw new Error(`File exceeds maximum size of ${MAX_CSV_FILE_BYTES / (1024 * 1024)} MB.`);
  }
  // Block binary null-byte masquerading
  const sampleLen = Math.min(2048, fileBytes.length);
  let nullCount = 0;
  for (let i = 0; i < sampleLen; i++) {
    if (fileBytes[i] === 0) nullCount++;
  }
  if (nullCount > sampleLen * 0.1) {
    throw new Error("File appears to be binary rather than text CSV.");
  }

  const { text, encoding } = detectEncoding(fileBytes);
  const fileSha256 = await sha256Text(text);
  const delimiter = detectDelimiter(text);
  const matrix = parseCsvMatrix(text, delimiter);
  if (matrix.length < 2) {
    throw new Error("CSV must include a header row and at least one data row.");
  }

  const headers = matrix[0].map((h, i) => h || `Column_${i + 1}`);
  const errors: string[] = [];
  const warnings: string[] = [];
  let formulaBlockedCount = 0;
  const rawRows: Array<Record<string, string>> = [];

  for (let r = 1; r < matrix.length; r++) {
    const rec: Record<string, string> = {};
    for (let c = 0; c < headers.length; c++) {
      const val = matrix[r][c] ?? "";
      if (containsFormulaHazard(val)) {
        formulaBlockedCount++;
        rec[headers[c]] = "";
        warnings.push(`Row ${r}, column "${headers[c]}" contained a blocked formula prefix and was cleared.`);
      } else {
        rec[headers[c]] = val;
      }
    }
    rawRows.push(rec);
  }

  const suggestedMapping = autoMapHeaders(moduleId, headers);
  const schema = CSV_MODULE_SCHEMAS[moduleId];
  for (const col of schema.columns) {
    if (col.required && !suggestedMapping[col.key]) {
      warnings.push(`Required column "${col.label}" was not auto-matched — select it in Column Mapping.`);
    }
  }
  if (formulaBlockedCount > 0) {
    warnings.unshift(`Security: neutralized ${formulaBlockedCount} spreadsheet formula hazard(s) on import.`);
  }

  return {
    filename,
    fileSha256,
    encoding,
    delimiter,
    headers,
    rawRows,
    suggestedMapping,
    errors,
    warnings,
    formulaBlockedCount,
  };
}

// ---------------- Safe CSV Export Engine (Formula-Injection Hardened) ---------------- //

export interface CsvExportOptions {
  filename: string;
  headers: string[];
  rows: Array<Array<string | number | boolean | null | undefined>>;
  metadataLines?: string[];
}

export function buildSafeCsvContent(opts: CsvExportOptions): string {
  const lines: string[] = [];
  if (opts.metadataLines && opts.metadataLines.length > 0) {
    for (const meta of opts.metadataLines) {
      lines.push(neutralizeCsvCell(`# ${meta}`));
    }
  }
  lines.push(opts.headers.map((h) => neutralizeCsvCell(h)).join(","));
  for (const row of opts.rows) {
    lines.push(
      row
        .map((cell) => {
          if (typeof cell === "number" && Number.isFinite(cell)) {
            return String(cell);
          }
          if (cell === null || cell === undefined) return "";
          return neutralizeCsvCell(String(cell));
        })
        .join(",")
    );
  }
  return lines.join("\r\n");
}

export function triggerCsvDownload(filename: string, csvContent: string): void {
  const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename.endsWith(".csv") ? filename : `${filename}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function generateModuleTemplateCsv(moduleId: CsvModuleId): string {
  const schema = CSV_MODULE_SCHEMAS[moduleId];
  const headers = schema.columns.map((c) => c.key);
  const rows = schema.sampleRows.map((rec) => headers.map((h) => rec[h] ?? ""));
  return buildSafeCsvContent({
    filename: schema.templateFilename,
    headers,
    rows,
  });
}

// ---------------- Wealth Builder Deterministic Engine ---------------- //

export interface PortfolioMetricsSummary {
  totalValue: number;
  cashValue: number;
  securitiesValue: number;
  totalCostBasis: number | null; // null if ALL holdings missing cost basis
  holdingsMissingCostBasis: number;
  holdingsStaleCount: number;
  unrealizedGain: number | null;
  unrealizedGainPct: number | null;
  realizedGains: number;
  actualDividendIncome: number;
  actualInterestIncome: number;
  estimatedAnnualYieldIncome: number;
  contributions: number;
  withdrawals: number;
  fees: number;
  latestValuationDate: string | null;
  dataStatus: DataTrustLabel | "demo";
  allocationByClass: Array<{ assetClass: string; value: number; actualPct: number; targetPct: number; driftPct: number }>;
  rebalancingHints: Array<{ ticker: string; action: "Overweight" | "Underweight" | "On Target"; driftPct: number; dollarDelta: number }>;
}

export function computePortfolioMetrics(holdings: WealthHoldingRecord[]): PortfolioMetricsSummary {
  if (holdings.length === 0) {
    return {
      totalValue: 0,
      cashValue: 0,
      securitiesValue: 0,
      totalCostBasis: null,
      holdingsMissingCostBasis: 0,
      holdingsStaleCount: 0,
      unrealizedGain: null,
      unrealizedGainPct: null,
      realizedGains: 0,
      actualDividendIncome: 0,
      actualInterestIncome: 0,
      estimatedAnnualYieldIncome: 0,
      contributions: 0,
      withdrawals: 0,
      fees: 0,
      latestValuationDate: null,
      dataStatus: "unavailable",
      allocationByClass: [],
      rebalancingHints: [],
    };
  }

  let totalValue = 0;
  let cashValue = 0;
  let securitiesValue = 0;
  let basisSum = 0;
  let matchedBasisMarketValue = 0;
  let missingCostBasis = 0;
  let staleCount = 0;
  let realizedGains = 0;
  let actualDividendIncome = 0;
  let actualInterestIncome = 0;
  let estimatedAnnualYieldIncome = 0;
  let contributions = 0;
  let withdrawals = 0;
  let fees = 0;
  let latestDate = "";

  const classMap = new Map<string, { value: number; targetPct: number }>();

  for (const h of holdings) {
    const val = roundCents(h.marketValue);
    totalValue += val;
    if (h.isCashPosition || h.assetClass === "Cash Reserve") cashValue += val;
    else securitiesValue += val;

    if (h.costBasis !== null && Number.isFinite(h.costBasis)) {
      basisSum += roundCents(h.costBasis);
      matchedBasisMarketValue += val;
    } else {
      missingCostBasis++;
    }

    if (isStaleDate(h.valuationDate)) staleCount++;
    if (h.valuationDate && h.valuationDate > latestDate) latestDate = h.valuationDate;

    realizedGains += roundCents(h.realizedGain);
    actualDividendIncome += roundCents(h.dividendIncome);
    actualInterestIncome += roundCents(h.interestIncome);
    estimatedAnnualYieldIncome += roundCents((val * (h.annualYield || 0)) / 100);
    contributions += roundCents(h.contributions);
    withdrawals += roundCents(h.withdrawals);
    fees += roundCents(h.fees);

    const existing = classMap.get(h.assetClass) || { value: 0, targetPct: 0 };
    existing.value = roundCents(existing.value + val);
    existing.targetPct = roundCents(existing.targetPct + (h.allocationTarget || 0));
    classMap.set(h.assetClass, existing);
  }

  totalValue = roundCents(totalValue);
  cashValue = roundCents(cashValue);
  securitiesValue = roundCents(securitiesValue);

  const hasCostBasis = missingCostBasis < holdings.length;
  const totalCostBasis = hasCostBasis ? roundCents(basisSum) : null;
  const unrealizedGain = hasCostBasis ? roundCents(matchedBasisMarketValue - basisSum) : null;
  const unrealizedGainPct =
    hasCostBasis && basisSum > 0 ? roundCents(((matchedBasisMarketValue - basisSum) / basisSum) * 100) : null;

  const allocationByClass = Array.from(classMap.entries()).map(([assetClass, v]) => {
    const actualPct = totalValue > 0 ? roundCents((v.value / totalValue) * 100) : 0;
    return {
      assetClass,
      value: v.value,
      actualPct,
      targetPct: v.targetPct,
      driftPct: roundCents(actualPct - v.targetPct),
    };
  });

  const rebalancingHints = holdings.map((h) => {
    const actualPct = totalValue > 0 ? (h.marketValue / totalValue) * 100 : 0;
    const driftPct = roundCents(actualPct - (h.allocationTarget || 0));
    const dollarDelta = roundCents(((h.allocationTarget || 0) - actualPct) * totalValue / 100);
    const action: "Overweight" | "Underweight" | "On Target" =
      driftPct > 2 ? "Overweight" : driftPct < -2 ? "Underweight" : "On Target";
    return { ticker: h.ticker, action, driftPct, dollarDelta };
  });

  const anyDemo = holdings.some((h) => h.dataStatus === "demo");
  const dataStatus: DataTrustLabel | "demo" = anyDemo
    ? "demo"
    : staleCount > 0
    ? "stale"
    : missingCostBasis > 0
    ? "provisional"
    : "verified";

  return {
    totalValue,
    cashValue,
    securitiesValue,
    totalCostBasis,
    holdingsMissingCostBasis: missingCostBasis,
    holdingsStaleCount: staleCount,
    unrealizedGain,
    unrealizedGainPct,
    realizedGains: roundCents(realizedGains),
    actualDividendIncome: roundCents(actualDividendIncome),
    actualInterestIncome: roundCents(actualInterestIncome),
    estimatedAnnualYieldIncome: roundCents(estimatedAnnualYieldIncome),
    contributions: roundCents(contributions),
    withdrawals: roundCents(withdrawals),
    fees: roundCents(fees),
    latestValuationDate: latestDate || null,
    dataStatus,
    allocationByClass,
    rebalancingHints,
  };
}

// ---------------- Retirement Planning Deterministic Projection Engine ---------------- //

export interface RetirementAssumptions {
  currentAge: number;
  targetRetirementAge: number;
  startingPortfolio: number;
  monthlyContribution: number;
  employerMatchMonthly: number;
  annualContributionGrowthPct: number;
  annualReturnPct: number;
  inflationPct: number;
  annualInvestmentFeesPct: number;
  withdrawalRatePct: number;
  desiredRetirementIncomeAnnual: number;
  retirementDurationYears: number;
  otherExpectedIncomeAnnual: number;
}

export interface RetirementScenarioPoint {
  age: number;
  conservative: number;
  baseline: number;
  optimistic: number;
  realBaseline: number;
  cumulativeContributions: number;
}

export interface RetirementProjectionResult {
  yearsToRetirement: number;
  conservativeFinal: number;
  baselineFinal: number;
  optimisticFinal: number;
  inflationAdjustedFinal: number;
  totalFutureContributions: number;
  estimatedInvestmentGrowth: number;
  estimatedAnnualRetirementIncome: number;
  estimatedTotalAnnualIncomeWithOther: number;
  retirementFundingGapAnnual: number;
  fundingStatus: "surplus" | "shortfall" | "on-track";
  effectiveNetReturnPct: number;
  points: RetirementScenarioPoint[];
  disclosure: string;
}

function projectEndBalance(
  start: number,
  monthlyEmployee: number,
  monthlyEmployer: number,
  annualContribGrowthPct: number,
  nominalAnnualReturnPct: number,
  annualFeePct: number,
  years: number
): { balance: number; totalContrib: number } {
  let bal = Math.max(0, start);
  let totalContrib = 0;
  const netAnnualRate = Math.max(-0.5, (nominalAnnualReturnPct - annualFeePct) / 100);
  const monthlyRate = netAnnualRate / 12;
  for (let y = 0; y < years; y++) {
    const growthFactor = Math.pow(1 + annualContribGrowthPct / 100, y);
    const annualPmt = (Math.max(0, monthlyEmployee) + Math.max(0, monthlyEmployer)) * growthFactor;
    for (let m = 0; m < 12; m++) {
      // End-of-month contribution compounding
      bal = bal * (1 + monthlyRate) + annualPmt;
      totalContrib += annualPmt;
    }
  }
  return { balance: roundCents(bal), totalContrib: roundCents(totalContrib) };
}

export function computeRetirementProjections(a: RetirementAssumptions): RetirementProjectionResult {
  const years = Math.max(1, Math.min(60, Math.round(a.targetRetirementAge - a.currentAge)));
  const netReturn = roundCents(a.annualReturnPct - a.annualInvestmentFeesPct);
  const consRate = Math.max(0, a.annualReturnPct - 2);
  const optRate = a.annualReturnPct + 2;

  const points: RetirementScenarioPoint[] = [];
  let consBal = Math.max(0, a.startingPortfolio);
  let baseBal = Math.max(0, a.startingPortfolio);
  let optBal = Math.max(0, a.startingPortfolio);
  let cumContrib = 0;

  for (let y = 0; y <= years; y++) {
    const infFactor = Math.pow(1 + Math.max(0, a.inflationPct) / 100, y);
    points.push({
      age: Math.round(a.currentAge) + y,
      conservative: Math.round(consBal),
      baseline: Math.round(baseBal),
      optimistic: Math.round(optBal),
      realBaseline: Math.round(baseBal / infFactor),
      cumulativeContributions: Math.round(cumContrib),
    });
    if (y === years) break;
    const growthFactor = Math.pow(1 + Math.max(0, a.annualContributionGrowthPct) / 100, y);
    const monthlyTotal = (Math.max(0, a.monthlyContribution) + Math.max(0, a.employerMatchMonthly)) * growthFactor;
    const consM = Math.max(-0.5, (consRate - a.annualInvestmentFeesPct) / 100) / 12;
    const baseM = Math.max(-0.5, (a.annualReturnPct - a.annualInvestmentFeesPct) / 100) / 12;
    const optM = Math.max(-0.5, (optRate - a.annualInvestmentFeesPct) / 100) / 12;
    for (let m = 0; m < 12; m++) {
      consBal = consBal * (1 + consM) + monthlyTotal;
      baseBal = baseBal * (1 + baseM) + monthlyTotal;
      optBal = optBal * (1 + optM) + monthlyTotal;
      cumContrib += monthlyTotal;
    }
  }

  const finalCheck = projectEndBalance(
    a.startingPortfolio,
    a.monthlyContribution,
    a.employerMatchMonthly,
    a.annualContributionGrowthPct,
    a.annualReturnPct,
    a.annualInvestmentFeesPct,
    years
  );
  const infEnd = Math.pow(1 + Math.max(0, a.inflationPct) / 100, years);
  const inflationAdjustedFinal = roundCents(finalCheck.balance / infEnd);
  const estimatedInvestmentGrowth = roundCents(finalCheck.balance - Math.max(0, a.startingPortfolio) - finalCheck.totalContrib);
  const estimatedAnnualRetirementIncome = roundCents((inflationAdjustedFinal * Math.max(0, a.withdrawalRatePct)) / 100);
  const estimatedTotalAnnualIncomeWithOther = roundCents(estimatedAnnualRetirementIncome + Math.max(0, a.otherExpectedIncomeAnnual));
  const retirementFundingGapAnnual = roundCents(Math.max(0, a.desiredRetirementIncomeAnnual) - estimatedTotalAnnualIncomeWithOther);

  const fundingStatus: "surplus" | "shortfall" | "on-track" =
    retirementFundingGapAnnual > 1000 ? "shortfall" : retirementFundingGapAnnual < -1000 ? "surplus" : "on-track";

  return {
    yearsToRetirement: years,
    conservativeFinal: roundCents(consBal),
    baselineFinal: finalCheck.balance,
    optimisticFinal: roundCents(optBal),
    inflationAdjustedFinal,
    totalFutureContributions: finalCheck.totalContrib,
    estimatedInvestmentGrowth,
    estimatedAnnualRetirementIncome,
    estimatedTotalAnnualIncomeWithOther,
    retirementFundingGapAnnual,
    fundingStatus,
    effectiveNetReturnPct: netReturn,
    points,
    disclosure:
      "Hypothetical projection assuming monthly end-of-period contributions, constant annual return net of fees, and illustrative inflation adjustment. Not guaranteed future performance or licensed financial advice.",
  };
}

// ---------------- Demo Fixtures & Storage Helpers ---------------- //

export function createDemoUniversalStore(): UniversalCsvStore {
  return {
    dataMode: "demo",
    holdings: [
      {
        id: "demo-h-vti",
        accountAlias: "Joint Brokerage (Demo)",
        accountType: "brokerage",
        ticker: "VTI",
        securityName: "Vanguard Total Stock Market ETF",
        assetClass: "US Equity",
        isCashPosition: false,
        quantity: 682,
        costBasis: 152000,
        marketPrice: 275,
        marketValue: 187550,
        allocationTarget: 55,
        dividendIncome: 2625,
        interestIncome: 0,
        contributions: 14000,
        withdrawals: 0,
        realizedGain: 0,
        fees: 56,
        annualYield: 1.4,
        currency: "USD",
        valuationDate: "2026-12-20",
        dataSource: "Demo Fixture",
        dataStatus: "demo",
      },
      {
        id: "demo-h-vxus",
        accountAlias: "Joint Brokerage (Demo)",
        accountType: "brokerage",
        ticker: "VXUS",
        securityName: "Vanguard Total International ETF",
        assetClass: "Intl Equity",
        isCashPosition: false,
        quantity: 1120,
        costBasis: 59000,
        marketPrice: 61,
        marketValue: 68320,
        allocationTarget: 20,
        dividendIncome: 1980,
        interestIncome: 0,
        contributions: 4500,
        withdrawals: 0,
        realizedGain: 420,
        fees: 48,
        annualYield: 2.9,
        currency: "USD",
        valuationDate: "2026-12-20",
        dataSource: "Demo Fixture",
        dataStatus: "demo",
      },
      {
        id: "demo-h-bnd",
        accountAlias: "Joint Brokerage (Demo)",
        accountType: "brokerage",
        ticker: "BND",
        securityName: "Vanguard Total Bond Market ETF",
        assetClass: "Bonds",
        isCashPosition: false,
        quantity: 678,
        costBasis: 48500,
        marketPrice: 73,
        marketValue: 49490,
        allocationTarget: 15,
        dividendIncome: 1730,
        interestIncome: 0,
        contributions: 2500,
        withdrawals: 0,
        realizedGain: -120,
        fees: 15,
        annualYield: 3.5,
        currency: "USD",
        valuationDate: "2026-12-20",
        dataSource: "Demo Fixture",
        dataStatus: "demo",
      },
      {
        id: "demo-h-cash",
        accountAlias: "Joint Brokerage (Demo)",
        accountType: "brokerage",
        ticker: "CASH",
        securityName: "Settlement Cash Reserve",
        assetClass: "Cash Reserve",
        isCashPosition: true,
        quantity: 35580,
        costBasis: 35580,
        marketPrice: 1,
        marketValue: 35580,
        allocationTarget: 10,
        dividendIncome: 0,
        interestIncome: 1420,
        contributions: 0,
        withdrawals: 0,
        realizedGain: 0,
        fees: 0,
        annualYield: 4.0,
        currency: "USD",
        valuationDate: "2026-12-20",
        dataSource: "Demo Fixture",
        dataStatus: "demo",
      },
    ],
    retirementAccounts: [
      {
        id: "demo-r-401k",
        accountAlias: "Employer 401(k) (Demo)",
        accountType: "401(k)",
        institution: "Fidelity",
        balance: 125000,
        vestedBalance: 125000,
        employeeContribution: 16200,
        employerContribution: 4800,
        fees: 120,
        withdrawals: 0,
        currency: "USD",
        statementDate: "2026-12-20",
        dataSource: "Demo Fixture",
        dataStatus: "demo",
      },
      {
        id: "demo-r-roth",
        accountAlias: "Roth IRA (Demo)",
        accountType: "Roth IRA",
        institution: "Vanguard",
        balance: 42000,
        vestedBalance: 42000,
        employeeContribution: 5400,
        employerContribution: 0,
        fees: 24,
        withdrawals: 0,
        currency: "USD",
        statementDate: "2026-12-20",
        dataSource: "Demo Fixture",
        dataStatus: "demo",
      },
      {
        id: "demo-r-trad",
        accountAlias: "Traditional IRA (Demo)",
        accountType: "Traditional IRA",
        institution: "Charles Schwab",
        balance: 28000,
        vestedBalance: 28000,
        employeeContribution: 0,
        employerContribution: 0,
        fees: 18,
        withdrawals: 0,
        currency: "USD",
        statementDate: "2026-12-20",
        dataSource: "Demo Fixture",
        dataStatus: "demo",
      },
    ],
    importBatches: [],
    mappingProfiles: [],
    auditLog: [],
  };
}

export function loadUniversalCsvStore(): UniversalCsvStore {
  try {
    const raw = localStorage.getItem(UNIVERSAL_CSV_STORAGE_KEY);
    if (!raw) return createDemoUniversalStore();
    const parsed = JSON.parse(raw) as Partial<UniversalCsvStore>;
    return {
      dataMode: parsed.dataMode === "production" ? "production" : "demo",
      holdings: Array.isArray(parsed.holdings) ? parsed.holdings : [],
      retirementAccounts: Array.isArray(parsed.retirementAccounts) ? parsed.retirementAccounts : [],
      importBatches: Array.isArray(parsed.importBatches) ? parsed.importBatches : [],
      mappingProfiles: Array.isArray(parsed.mappingProfiles) ? parsed.mappingProfiles : [],
      auditLog: Array.isArray(parsed.auditLog) ? parsed.auditLog : [],
    };
  } catch {
    return createDemoUniversalStore();
  }
}

export function saveUniversalCsvStore(store: UniversalCsvStore): void {
  try {
    localStorage.setItem(UNIVERSAL_CSV_STORAGE_KEY, JSON.stringify(store));
  } catch {
    // Ignore storage quota errors
  }
}

export function getVisibleHoldings(store: UniversalCsvStore): WealthHoldingRecord[] {
  return store.dataMode === "production"
    ? store.holdings.filter((h) => h.dataStatus !== "demo")
    : store.holdings;
}

export function getVisibleRetirementAccounts(store: UniversalCsvStore): RetirementAccountRecord[] {
  return store.dataMode === "production"
    ? store.retirementAccounts.filter((r) => r.dataStatus !== "demo")
    : store.retirementAccounts;
}

/** Consolidated export helper for any module directly from FinancialState or UniversalCsvStore */
export function buildModuleExportCsv(
  moduleId: CsvModuleId,
  state: FinancialState,
  opts?: { redact?: boolean; verifiedOnly?: boolean; dateFrom?: string; dateTo?: string; category?: string }
): CsvExportOptions {
  const today = new Date().toISOString().slice(0, 10);
  const meta = [
    `Module: ${CSV_MODULE_SCHEMAS[moduleId].title}`,
    `Generated: ${today}`,
    `Redacted: ${opts?.redact ? "YES" : "NO"}`,
  ];
  const mask = (s: string) => (opts?.redact ? "[REDACTED]" : s);

  switch (moduleId) {
    case "transactions": {
      const txs = state.transactions.filter((t) => {
        if (opts?.verifiedOnly && t.dataStatus && t.dataStatus !== "verified") return false;
        if (opts?.dateFrom && t.date < opts.dateFrom) return false;
        if (opts?.dateTo && t.date > opts.dateTo) return false;
        if (opts?.category && opts.category !== "all" && t.category !== opts.category) return false;
        return true;
      });
      return {
        filename: `fortress-transactions-${today}.csv`,
        headers: ["date", "merchant", "category", "account_id", "amount", "status", "data_status", "notes"],
        rows: txs.map((t) => [t.date, mask(t.merchant), t.category, mask(t.accountId), t.amount, t.status, t.dataStatus || "provisional", mask(t.notes || "")]),
        metadataLines: meta,
      };
    }
    case "accounts":
      return {
        filename: `fortress-accounts-${today}.csv`,
        headers: ["account_alias", "institution", "account_type", "balance", "currency", "valuation_date", "apr"],
        rows: state.accounts.map((a) => [mask(a.name), mask(a.institution), a.type, a.balance, "USD", a.lastUpdated, a.apr ?? ""]),
        metadataLines: meta,
      };
    case "budget":
      return {
        filename: `fortress-budget-${today}.csv`,
        headers: ["category", "group", "budgeted", "spent", "remaining", "currency"],
        rows: state.budgets.map((b) => [b.name, b.group, b.budgeted, b.spent, roundCents(b.budgeted - b.spent), "USD"]),
        metadataLines: meta,
      };
    case "paycheck":
      return {
        filename: `fortress-paycheck-${today}.csv`,
        headers: ["label", "percent", "amount", "account_hint"],
        rows: state.paycheckSplits.map((p) => [p.label, p.percent, roundCents((state.paycheckAmount * p.percent) / 100), mask(p.accountHint)]),
        metadataLines: meta,
      };
    case "bills":
      return {
        filename: `fortress-bills-${today}.csv`,
        headers: ["title", "amount", "due_date", "category", "autopay", "paid", "type"],
        rows: state.calendarEvents.map((e) => [mask(e.title), e.amount, e.dueDate, e.category, e.autopay, e.paid, e.type]),
        metadataLines: meta,
      };
    case "debt":
      return {
        filename: `fortress-debts-${today}.csv`,
        headers: ["name", "type", "balance", "apr", "min_payment", "target_payment"],
        rows: state.debts.map((d) => [mask(d.name), d.type, d.balance, d.apr, d.minPayment, d.targetPayment]),
        metadataLines: meta,
      };
    case "savings-goals":
      return {
        filename: `fortress-savings-goals-${today}.csv`,
        headers: ["name", "target_amount", "current_amount", "monthly_contribution", "target_date", "priority"],
        rows: state.savingsGoals.map((g) => [g.name, g.targetAmount, g.currentAmount, g.monthlyContribution, g.targetDate, g.priority]),
        metadataLines: meta,
      };
    case "net-worth":
      return {
        filename: `fortress-net-worth-${today}.csv`,
        headers: ["month", "assets", "liabilities", "net_worth"],
        rows: state.netWorthHistory.map((n) => [n.month, n.assets, n.liabilities, n.netWorth]),
        metadataLines: meta,
      };
    case "cash-flow-forecast":
      return {
        filename: `fortress-cash-flow-forecast-${today}.csv`,
        headers: ["date", "label", "amount", "type"],
        rows: state.calendarEvents.map((e) => [e.dueDate, mask(e.title), e.type === "income" ? e.amount : -e.amount, e.type]),
        metadataLines: [...meta, "Type: Projection / Scheduled Items"],
      };
    default:
      return {
        filename: `fortress-${moduleId}-${today}.csv`,
        headers: ["metric", "value", "status", "reporting_period"],
        rows: [
          ["Monthly Income", state.monthlyIncome, "provisional", today.slice(0, 7)],
          ["Monthly Expenses", state.monthlyExpenses, "provisional", today.slice(0, 7)],
        ],
        metadataLines: meta,
      };
  }
}

export function isDuplicateHolding(existing: WealthHoldingRecord[], candidate: Pick<WealthHoldingRecord, "accountAlias" | "ticker" | "valuationDate" | "quantity" | "marketValue">): boolean {
  return existing.some(
    (h) =>
      h.accountAlias.trim().toLowerCase() === candidate.accountAlias.trim().toLowerCase() &&
      h.ticker.trim().toUpperCase() === candidate.ticker.trim().toUpperCase() &&
      h.valuationDate === candidate.valuationDate &&
      Math.abs(h.quantity - candidate.quantity) < 1e-6 &&
      Math.abs(h.marketValue - candidate.marketValue) < 0.01
  );
}

export function isDuplicateRetirementAccount(existing: RetirementAccountRecord[], candidate: Pick<RetirementAccountRecord, "accountAlias" | "accountType" | "statementDate" | "balance">): boolean {
  return existing.some(
    (r) =>
      r.accountAlias.trim().toLowerCase() === candidate.accountAlias.trim().toLowerCase() &&
      r.accountType === candidate.accountType &&
      r.statementDate === candidate.statementDate &&
      Math.abs(r.balance - candidate.balance) < 0.01
  );
}
