import type {
  CoachingMode,
  FinancialState,
  PersonalityConfig,
  PersonalityPreset,
  ServerStatus,
  VoiceState,
} from "../types/finance";
import { computeFinancialTotals, formatCurrency, formatSignedCurrency } from "../utils/formatters";

export const DEFAULT_PERSONALITY_CONFIG: PersonalityConfig = {
  assistantName: "J.A.R.V.I.S.",
  userAddress: "sir",
  preset: "jarvis",
  responseLength: "concise",
  humorLevel: "subtle",
  coachingIntensity: "balanced",
  proactiveBriefings: true,
  autoGreetingEnabled: false, // Optional automatic spoken greeting OFF by default
  briefingTopics: {
    bills: true,
    risks: true,
    budget: true,
    approvals: true,
    kanban: true,
    academy: true,
  },
};

export const PERSONALITY_PRESETS: Array<{
  id: PersonalityPreset;
  label: string;
  description: string;
}> = [
  { id: "jarvis", label: "J.A.R.V.I.S. (Default)", description: "Composed British AI butler, Chief of Staff, subtle dry wit" },
  { id: "executive", label: "Executive Chief", description: "Ultra-concise boardroom briefing style, minimal wit" },
  { id: "mentor", label: "Patient Mentor", description: "Structured step-by-step teaching with gentle pacing" },
  { id: "minimal", label: "Minimal Analyst", description: "Direct facts, risks, and actions without flourishes" },
];

export interface OperatingModeDefinition {
  id: CoachingMode;
  label: string;
  desc: string;
  group: "Core" | "Advisory" | "Operations";
}

export const JARVIS_OPERATING_MODES: OperatingModeDefinition[] = [
  { id: "chief-of-staff", label: "Chief of Staff", desc: "Consolidates Hermes team, tasks & approvals", group: "Core" },
  { id: "financial-mentor", label: "Financial Mentor", desc: "Calm household coaching & next steps", group: "Core" },
  { id: "financial-intelligence", label: "Financial Intelligence", desc: "Cash flow, anomalies & KPI briefings", group: "Core" },
  { id: "financial-education", label: "Financial Education", desc: "Progressive lessons & plain concepts", group: "Advisory" },
  { id: "eli15", label: "ELI15", desc: "Sharp analogies, zero unexplained jargon", group: "Advisory" },
  { id: "decision-advisor", label: "Decision Advisor", desc: "Purchases, what-ifs & true ownership cost", group: "Advisory" },
  { id: "accountability-coach", label: "Accountability Coach", desc: "Commitments, drift & weekly targets", group: "Advisory" },
  { id: "financial-audit", label: "Financial Audit", desc: "Leaks, stale data & reserve gaps", group: "Operations" },
  { id: "crisis-management", label: "Crisis Management", desc: "Calm 30-day stabilization triage", group: "Operations" },
  { id: "wealth-builder", label: "Wealth Builder", desc: "Allocation, compounding & risk discipline", group: "Advisory" },
  { id: "technical-support", label: "Technical Support", desc: "Providers, backend, voice & security status", group: "Operations" },
];

export function formatVoiceStateLabel(state: VoiceState): string {
  switch (state) {
    case "offline":
      return "OFFLINE";
    case "connecting":
      return "CONNECTING";
    case "ready":
      return "READY";
    case "listening":
      return "LISTENING";
    case "transcribing":
    case "thinking":
      return "PROCESSING";
    case "speaking":
      return "SPEAKING";
    case "interrupted":
      return "INTERRUPTED";
    case "muted":
      return "MUTED";
    case "error":
      return "ERROR";
    default:
      return "READY";
  }
}

export function getTimeOfDayGreeting(): "Good morning" | "Good afternoon" | "Good evening" {
  const hour = new Date().getHours();
  if (hour < 12) return "Good morning";
  if (hour < 18) return "Good afternoon";
  return "Good evening";
}

/**
 * Generates an honest, time-aware J.A.R.V.I.S. greeting.
 * Never claims an integration is connected without verified status.
 */
export function buildJarvisGreeting(
  personality: PersonalityConfig,
  serverStatus: ServerStatus | null,
  emergencyStopActive = false
): string {
  const salutation = getTimeOfDayGreeting();
  const address = personality.userAddress.trim() || "sir";
  const name = personality.assistantName.trim() || "J.A.R.V.I.S.";

  if (emergencyStopActive) {
    return `${salutation}, ${address}. ${name} is standing by. Please note Emergency Stop is currently engaged, so automated operations and live voice dispatch remain suspended until you confirm resumption.`;
  }

  const aiReady = Boolean(serverStatus?.geminiConfigured);
  const pyOnline = serverStatus?.backend.pythonApi === "connected";

  if (!aiReady && !pyOnline) {
    return `${salutation}, ${address}. ${name} is at your service in local demo fixture mode. How may I assist you?`;
  }
  if (aiReady && !pyOnline) {
    return `${salutation}, ${address}. ${name} is at your service. Live voice and mentor AI are configured; the local SQLite ledger is currently offline, so we are referencing demo fixtures.`;
  }
  return `${salutation}, ${address}. ${name} is at your service. How may I assist you?`;
}

/**
 * Strips markdown, emojis, URLs, table pipes, and verbose list markers for natural spoken delivery.
 */
export function sanitizeForSpeech(raw: string): string {
  return raw
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, "$1")
    .replace(/https?:\/\/\S+/g, "")
    .replace(/^\s{0,3}#{1,6}\s+/gm, "")
    .replace(/^\s*\|?[-: ]+\|[-: |]*$/gm, "")
    .replace(/\|/g, ", ")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/\*([^*]+)\*/g, "$1")
    .replace(/^\s*[-*•]\s+/gm, "")
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, "")
    .replace(/\s{2,}/g, " ")
    .trim();
}

/**
 * Consolidates verified household data and real runtime status into one calm Chief of Staff briefing.
 * Respects Privacy Mode and never claims unverified live connections.
 */
export function buildJarvisBriefing(options: {
  state: FinancialState;
  serverStatus: ServerStatus | null;
  personality: PersonalityConfig;
  privacyMode: boolean;
  dataMode: "mock-local" | "python-sqlite";
}): string {
  const { state, serverStatus, personality, privacyMode, dataMode } = options;
  const totals = computeFinancialTotals(state);
  const address = personality.userAddress.trim() || "sir";
  const salutation = getTimeOfDayGreeting();
  const topics = personality.briefingTopics;

  const lines: string[] = [];
  const sourceLabel =
    dataMode === "python-sqlite"
      ? "verified local SQLite ledger"
      : "local demo fixtures (live SQLite backend offline)";

  lines.push(`${salutation}, ${address}. Here is your consolidated briefing from ${sourceLabel} as of ${state.lastUpdated || "this session"}.`);

  // Headline conclusion first
  if (privacyMode) {
    lines.push(
      `Privacy Mode is engaged, so specific balances are withheld. Your health score stands at ${totals.healthScore} out of 100 with ${totals.runwayMonths} months of emergency runway.`
    );
  } else {
    lines.push(
      `Net worth stands at ${formatCurrency(totals.netWorth, false)}, with monthly cash flow of ${formatSignedCurrency(totals.cashFlow, false)}, a ${totals.savingsRate}% savings rate, and ${totals.runwayMonths} months of emergency runway. Health score is ${totals.healthScore} out of 100.`
    );
  }

  if (topics.risks) {
    const openRisks = state.riskAlerts.filter((a) => !a.resolved);
    if (openRisks.length > 0) {
      const top = openRisks[0];
      lines.push(
        `Risk Officer flags ${openRisks.length} open alert${openRisks.length > 1 ? "s" : ""}. Priority item: ${top.title} (${top.severity}).`
      );
    } else {
      lines.push("Risk Officer reports no unresolved risk alerts at present.");
    }
  }

  if (topics.bills) {
    const unpaidBills = state.calendarEvents.filter((e) => !e.paid && e.type === "bill");
    if (unpaidBills.length > 0) {
      const nextBill = unpaidBills[0];
      lines.push(
        privacyMode
          ? `There are ${unpaidBills.length} upcoming unpaid bills; next due is ${nextBill.title} on ${nextBill.dueDate}.`
          : `There are ${unpaidBills.length} upcoming unpaid bills; next due is ${nextBill.title} (${formatCurrency(nextBill.amount, false)}) on ${nextBill.dueDate}.`
      );
    }
  }

  if (topics.budget) {
    const overBudget = state.budgets.filter((b) => b.spent > b.budgeted);
    if (overBudget.length > 0) {
      lines.push(
        `Budget Manager notes ${overBudget.length} categor${overBudget.length > 1 ? "ies" : "y"} over cap, led by ${overBudget[0].name}.`
      );
    } else {
      lines.push("Budget Manager confirms all spending categories remain within monthly caps.");
    }
  }

  if (topics.approvals) {
    const pending = state.approvals.filter((a) => a.status === "pending");
    if (pending.length > 0) {
      lines.push(
        `${pending.length} decision${pending.length > 1 ? "s await" : " awaits"} your explicit approval, starting with "${pending[0].title}". No automated changes have been executed.`
      );
    }
  }

  if (topics.kanban) {
    const activeTasks = state.kanbanTasks.filter((t) => t.column !== "completed");
    const critical = activeTasks.filter((t) => t.priority === "critical" || t.priority === "high").length;
    lines.push(
      `Your Financial Action Center lists ${activeTasks.length} active task${activeTasks.length !== 1 ? "s" : ""}, ${critical} high-priority.`
    );
  }

  if (topics.academy) {
    const totalLessons = state.academyModules.reduce((acc, m) => acc + m.lessons.length, 0);
    const doneLessons = state.academyModules.reduce((acc, m) => acc + m.lessons.filter((l) => l.completed).length, 0);
    if (totalLessons > 0) {
      lines.push(`Academy progress stands at ${doneLessons} of ${totalLessons} core lessons completed.`);
    }
  }

  // Honest provider/system check
  const aiStatus = serverStatus?.geminiConfigured ? "configured" : "unconfigured";
  const hermesStatus = dataMode === "python-sqlite" ? "10 deterministic skills ready" : "demo preview (CLI not installed)";
  lines.push(
    `Systems check: Gemini voice/chat ${aiStatus}; Hermes ${hermesStatus}; Ollama not installed. Continuous background monitoring is not active without scheduled services.`
  );

  lines.push(
    `Shall I open your Priority Approvals, review the budget variances, or run a simulation, ${address}?`
  );

  const raw = lines.join(" ");
  return privacyMode ? raw.replace(/\$[\d,]+(?:\.\d+)?/g, "[masked]") : raw;
}
