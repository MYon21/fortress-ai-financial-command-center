export type WorkspaceId =
  | "command-center"
  | "transactions"
  | "statement-analysis"
  | "import-history"
  | "budget"
  | "bills-calendar"
  | "debt"
  | "savings-goals"
  | "credit"
  | "paycheck"
  | "early-warning"
  | "digital-twin"
  | "purchase-advisor"
  | "kanban"
  | "mentor"
  | "academy"
  | "wealth-builder"
  | "retirement"
  | "net-worth"
  | "hermes-ops"
  | "approvals"
  | "settings";

export type KanbanColumnId =
  | "backlog"
  | "todo"
  | "in-progress"
  | "awaiting-approval"
  | "blocked"
  | "verification"
  | "completed";

export type PriorityLevel = "critical" | "high" | "medium" | "low";

export type AccountType = "checking" | "savings" | "investment" | "retirement" | "credit" | "loan";

export interface FinancialAccount {
  id: string;
  name: string;
  institution: string;
  type: AccountType;
  balance: number;
  status: "fixture-ready" | "attention" | "sync-pending";
  lastUpdated: string;
  apr?: number;
  creditLimit?: number;
}

export type DataTrustLabel = "verified" | "provisional" | "estimated" | "stale" | "unavailable";

export interface Transaction {
  id: string;
  date: string;
  postingDate?: string;
  merchant: string;
  rawDescription?: string;
  txReference?: string;
  category: string;
  accountId: string;
  amount: number; // positive = income/credit, negative = expense/debit
  direction?: "credit" | "debit";
  status: "cleared" | "pending" | "scheduled";
  notes?: string;
  confidenceBps?: number;
  needsReview?: boolean;
  isTransfer?: boolean;
  isRefund?: boolean;
  isSubscription?: boolean;
  isCardPayment?: boolean;
  isCashWithdrawal?: boolean;
  isDuplicateCandidate?: boolean;
  importBatchId?: string;
  dataStatus?: DataTrustLabel;
}

export interface StatementPreviewRow {
  row_number: number;
  tx_date: string;
  posting_date?: string | null;
  merchant: string;
  raw_description: string;
  tx_reference?: string | null;
  amount_cents: number;
  amount: number;
  direction: "credit" | "debit";
  status: string;
  category: string;
  confidence_bps: number;
  needs_review: boolean;
  classification_source: string;
  is_duplicate: boolean;
  is_possible_duplicate: boolean;
  duplicate_kind?: string | null;
  duplicate_reason?: string | null;
  duplicate_resolution?: "pending" | "keep" | "skip" | string;
  is_transfer: boolean;
  is_card_payment: boolean;
  is_refund: boolean;
  is_subscription: boolean;
  is_cash_withdrawal: boolean;
  skip_commit: boolean;
  save_rule?: boolean;
  notes?: string;
  data_status?: DataTrustLabel;
}

export interface DuplicateCandidateItem {
  id: string;
  row_number: number;
  candidate_kind: "exact" | "possible" | string;
  existing_tx_id?: string | null;
  reason: string;
  similarity_bps: number;
  resolution: "pending" | "keep" | "skip" | string;
}

export interface TransferMatchItem {
  id: string;
  source_tx_ref: string;
  counterparty_tx_id?: string | null;
  counterparty_account_id?: string | null;
  match_kind: "internal_transfer" | "credit_card_payment" | string;
  amount_cents: number;
  confidence_bps: number;
  notes: string;
}

export interface StatementReconciliation {
  row_count?: number;
  valid_count?: number;
  duplicate_count?: number;
  possible_duplicate_count?: number;
  transfer_count?: number;
  card_payment_count?: number;
  refund_count?: number;
  subscription_count?: number;
  needs_review_count?: number;
  net_amount_cents?: number;
  net_amount?: number;
  credits_cents?: number;
  debits_cents?: number;
  opening_balance_cents?: number | null;
  reported_closing_balance_cents?: number | null;
  calculated_closing_balance_cents?: number | null;
  difference_cents?: number | null;
  reconciliation_status?: "verified" | "discrepancy" | "unverified" | string;
  explanation?: string;
  currency?: string;
  date_format?: string;
  account_type?: string;
  balance_convention?: string;
  institution?: string;
  account_alias_masked?: string;
  ocr_status?: string;
  overlapping_batches?: string[];
  warnings?: string[];
  errors?: string[];
  skipped_rows?: Array<{ row_number: number; reason: string }>;
}

export interface StatementAnalysisSummary {
  data_status?: DataTrustLabel;
  metrics?: {
    total_deposits_cents: number;
    total_withdrawals_cents: number;
    verified_income_cents: number;
    actual_expenses_cents: number;
    net_operating_cash_flow_cents: number;
    savings_rate_pct?: number | null;
    fixed_expenses_cents: number;
    variable_expenses_cents: number;
    essential_expenses_cents: number;
    discretionary_expenses_cents: number;
    recurring_monthly_total_cents: number;
    debt_payments_cents: number;
    refund_credits_cents: number;
    transfer_excluded_cents: number;
    card_payment_excluded_cents: number;
    pending_count: number;
    needs_review_count: number;
  };
  categories?: Array<{ category: string; amount_cents: number; count: number; share_pct: number }>;
  top_merchants?: Array<{ merchant: string; amount_cents: number; count: number }>;
  subscriptions?: Array<{ merchant: string; category: string; amount_cents: number; tx_date: string }>;
  anomalies?: Array<{ severity: string; title: string; detail: string; row_number?: number; amount_cents?: number }>;
  budget_variance?: Array<{ category: string; budgeted_cents: number; actual_cents: number; variance_cents: number; over_budget: boolean }>;
  missing_information?: string[];
  hermes_role_notes?: Array<{ role: string; skill_id: string; summary: string }>;
  kanban_proposals?: Array<{ title: string; severity: string; assignee: string; reason: string }>;
  monthly_comparison?: { previous_expenses_cents?: number | null; delta_cents?: number | null; note?: string };
}

export interface StatementBatchDetail {
  batch_id: string;
  id: string;
  filename: string;
  format: string;
  account_id: string;
  account_name: string;
  account_type: string;
  institution: string;
  account_alias_masked: string;
  currency: string;
  statement_start_date?: string | null;
  statement_end_date?: string | null;
  status: "preview" | "committed" | "rolled_back" | "cancelled" | "needs_ocr" | string;
  data_status: DataTrustLabel;
  reconciliation_status: "verified" | "discrepancy" | "unverified" | string;
  row_count: number;
  duplicate_count: number;
  committed_count: number;
  file_sha256: string;
  uploaded_by: string;
  approved_by?: string | null;
  created_at: string;
  committed_at?: string | null;
  rollback_reason?: string | null;
  rolled_back_at?: string | null;
  reconciliation: StatementReconciliation;
  analysis: StatementAnalysisSummary;
  preview_rows: StatementPreviewRow[];
  duplicate_candidates: DuplicateCandidateItem[];
  transfer_matches: TransferMatchItem[];
  is_local_demo?: boolean;
}

export interface MerchantRuleItem {
  id: string;
  merchant_pattern: string;
  category: string;
  is_subscription?: boolean;
  priority?: number;
  created_at?: string;
}

export interface BudgetCategory {
  id: string;
  name: string;
  group: "Essentials" | "Lifestyle" | "Savings" | "Debt";
  budgeted: number;
  spent: number;
  color: string;
}

export interface BillCalendarEvent {
  id: string;
  title: string;
  amount: number;
  dueDate: string; // YYYY-MM-DD
  category: string;
  autopay: boolean;
  paid: boolean;
  type: "bill" | "income" | "review";
}

export interface DebtItem {
  id: string;
  name: string;
  balance: number;
  apr: number;
  minPayment: number;
  targetPayment: number;
  type: "credit-card" | "auto" | "student" | "mortgage";
}

export interface SavingsGoal {
  id: string;
  name: string;
  targetAmount: number;
  currentAmount: number;
  monthlyContribution: number;
  targetDate: string;
  priority: PriorityLevel;
  color: string;
}

export interface CreditFactor {
  id: string;
  label: string;
  scoreLabel: string;
  impact: "High" | "Medium" | "Low";
  status: "excellent" | "good" | "watch";
  currentValue: string;
  targetValue: string;
  tip: string;
}

export interface PaycheckSplit {
  id: string;
  label: string;
  percent: number;
  color: string;
  accountHint: string;
}

export interface RiskAlert {
  id: string;
  title: string;
  detail: string;
  amount?: number;
  severity: "critical" | "warning" | "info";
  date: string;
  recommendedWorkspace: WorkspaceId;
  resolved: boolean;
}

export interface KanbanComment {
  id: string;
  author: string;
  text: string;
  timestamp: string;
}

export interface KanbanTask {
  id: string;
  title: string;
  description: string;
  column: KanbanColumnId;
  priority: PriorityLevel;
  assignee: string;
  dueDate: string;
  progress: number;
  category: string;
  comments: KanbanComment[];
}

export interface HermesOperation {
  id: string;
  name: string;
  detail: string;
  status: "queued" | "preview-paused" | "awaiting-backend" | "completed-fixture";
  progress: number;
  updatedAt: string;
}

export interface ApprovalItem {
  id: string;
  title: string;
  summary: string;
  proposedBy: string;
  estimatedImpact: number;
  status: "pending" | "approved" | "declined" | "info-requested";
  createdAt: string;
  category: string;
}

export interface AcademyLesson {
  id: string;
  title: string;
  duration: string;
  summary: string;
  completed: boolean;
  quizQuestion: string;
  quizOptions: string[];
  correctIndex: number;
}

export interface AcademyModule {
  id: string;
  title: string;
  description: string;
  level: "Foundation" | "Intermediate" | "Wealth";
  lessons: AcademyLesson[];
}

export interface InvestmentHolding {
  id: string;
  ticker: string;
  name: string;
  assetClass: "US Equity" | "Intl Equity" | "Bonds" | "Real Estate" | "Cash Reserve";
  shares: number;
  value: number;
  allocationTarget: number;
  annualYield: number;
}

export interface NetWorthPoint {
  month: string;
  assets: number;
  liabilities: number;
  netWorth: number;
}

export interface MentorCommitment {
  id: string;
  text: string;
  dueDate: string;
  done: boolean;
}

export interface MentorMessage {
  id: string;
  role: "user" | "assistant" | "system";
  content: string;
  timestamp: string;
  source?: "gemini-helium" | "gemini-4-live" | "local-notice";
}

export type CoachingMode =
  | "chief-of-staff"
  | "financial-mentor"
  | "financial-intelligence"
  | "financial-education"
  | "eli15"
  | "decision-advisor"
  | "accountability-coach"
  | "financial-audit"
  | "crisis-management"
  | "wealth-builder"
  | "technical-support"
  // Legacy mode aliases retained for backward compatibility
  | "coach"
  | "teach"
  | "challenge"
  | "correct"
  | "what-if"
  | "accountability"
  | "audit"
  | "purchase"
  | "paycheck"
  | "crisis"
  | "wealth"
  | "family";

export type PersonalityPreset = "jarvis" | "executive" | "mentor" | "minimal";

export interface PersonalityConfig {
  assistantName: string;
  userAddress: string;
  preset: PersonalityPreset;
  responseLength: "concise" | "balanced" | "detailed";
  humorLevel: "none" | "subtle" | "witty";
  coachingIntensity: "gentle" | "balanced" | "direct";
  proactiveBriefings: boolean;
  autoGreetingEnabled: boolean; // Optional spoken greeting OFF by default
  briefingTopics: {
    bills: boolean;
    risks: boolean;
    budget: boolean;
    approvals: boolean;
    kanban: boolean;
    academy: boolean;
  };
}

export type VoiceEngine = "fish-audio" | "gemini-live" | "gemini-tts" | "browser-fallback";
export type FishTtsModel = "s3-pro" | "s3-pro-free" | "s2.1-pro" | "s1";

export interface FishUsageStats {
  requestsToday: number;
  charsToday: number;
  charsMonth: number;
  estimatedCostUsdMonth: number;
  dailyCharLimit: number;
  monthlySpendLimitUsd: number;
  lastError: string | null;
  verified: boolean;
  verifiedAt: string | null;
}

export interface FishVoiceOption {
  id: string;
  title: string;
  description?: string;
  language?: string;
  author?: string;
  isPublic?: boolean;
}

export interface VoiceSettings {
  voiceEnabled: boolean;
  micDeviceId: string;
  micConsentGranted: boolean;
  voiceName: string; // Gemini prebuilt voice name
  fishVoiceId: string; // Fish Audio reference_id
  fishModel: FishTtsModel;
  browserVoiceUri: string; // Browser fallback voice URI
  engine: VoiceEngine;
  ttsModel: "gemini-3.8-flash-lite-tts" | "gemini-3.8-flash-tts";
  language: "en-GB" | "en-US";
  playbackSpeed: number;
  volume: number;
  speakResponses: boolean;
  pushToTalk: boolean;
  continuousConversation: boolean; // OFF by default
  wakeWordEnabled: boolean; // OFF by default
  interruptBehavior: "stop-and-listen" | "stop-only";
  transcriptRetention: boolean;
  processingScope: "local-only" | "authorized-external";
  allowSensitiveCloudTts: boolean; // OFF by default — explicit consent for financial figures
  privacyMode: boolean;
  fishDailyCharLimit: number;
  fishMonthlySpendLimitUsd: number;
  personality: PersonalityConfig;
}

export type VoiceState =
  | "offline"
  | "connecting"
  | "ready"
  | "listening"
  | "transcribing"
  | "thinking"
  | "speaking"
  | "interrupted"
  | "muted"
  | "error";

export interface ServerStatus {
  geminiConfigured: boolean;
  fishConfigured?: boolean;
  providers: {
    fishAudio?: {
      name: string;
      status: "connected" | "configured_unverified" | "unconfigured" | "error";
      model: string;
      voiceConfigured: boolean;
      defaultVoiceId?: string;
      detail?: string;
      usage?: FishUsageStats;
    };
    geminiChat: { name: string; status: string; model?: string };
    geminiTts: { name: string; status: string; model?: string };
    geminiLive: { name: string; status: string; model?: string };
    ollama: { name: string; status: string; detail?: string };
    hermes: { name: string; status: string; detail?: string };
  };
  backend: {
    pythonApi: string;
    sqliteLedger: string;
    hermesOrchestrator: string;
    ollamaRuntime: string;
    mockFixtureMode: boolean;
  };
}

export interface FinancialState {
  householdName: string;
  monthlyIncome: number;
  monthlyExpenses: number;
  emergencyStopActive: boolean;
  manualControlActive: boolean;
  accounts: FinancialAccount[];
  transactions: Transaction[];
  budgets: BudgetCategory[];
  calendarEvents: BillCalendarEvent[];
  debts: DebtItem[];
  savingsGoals: SavingsGoal[];
  creditScore: number;
  creditFactors: CreditFactor[];
  paycheckAmount: number;
  paycheckSplits: PaycheckSplit[];
  riskAlerts: RiskAlert[];
  kanbanTasks: KanbanTask[];
  hermesOperations: HermesOperation[];
  approvals: ApprovalItem[];
  academyModules: AcademyModule[];
  holdings: InvestmentHolding[];
  netWorthHistory: NetWorthPoint[];
  commitments: MentorCommitment[];
  lastUpdated: string;
}
