import { DEFAULT_PERSONALITY_CONFIG } from "../config/personality";
import type {
  CoachingMode,
  FishTtsModel,
  FishUsageStats,
  FishVoiceOption,
  MentorMessage,
  PersonalityConfig,
  VoiceSettings,
  VoiceState,
  WorkspaceId,
} from "../types/finance";

export interface VoiceDeviceOption {
  deviceId: string;
  label: string;
}

export interface BrowserVoiceOption {
  uri: string;
  name: string;
  lang: string;
  isBritish: boolean;
}

export interface FishConnectionTestResult {
  connected: boolean;
  message?: string;
  error?: string;
  code?: string;
  model?: string;
  voiceId?: string | null;
}

export interface PendingCloudConsent {
  text: string;
  reason: string;
}

export interface VoiceCommandResult {
  allowed: boolean;
  action:
    | "open_workspace"
    | "invoke_skill"
    | "mentor_explain"
    | "mentor_chat"
    | "morning_briefing"
    | "stop_speaking"
    | "emergency_stop"
    | "set_mode"
    | "blocked"
    | "reject";
  workspace?: WorkspaceId;
  mode?: CoachingMode;
  skill_id?: string;
  message?: string;
  reason?: string;
}

/**
 * Shared VoiceController interface consumed identically by:
 * - Center J.A.R.V.I.S. Intelligence Core sphere
 * - Dedicated AI Financial Mentor workspace
 * - Global footer voice bar & Personality/Voice settings panels
 * - Academy lessons & Hermes agent summaries
 */
export interface VoiceController {
  state: VoiceState;
  statusMessage: string;
  errorMessage: string | null;
  audioLevel: number; // real amplitude [0..1], never faked when idle
  settings: VoiceSettings;
  coachingMode: CoachingMode;
  microphones: VoiceDeviceOption[];
  browserVoices: BrowserVoiceOption[];
  transcript: MentorMessage[];
  liveInputCaption: string;
  liveOutputCaption: string;
  geminiConfigured: boolean;
  fishConfigured: boolean;
  fishStatus: "connected" | "configured_unverified" | "unconfigured" | "error";
  fishStatusDetail: string;
  fishVoices: FishVoiceOption[];
  fishVoicesError: string | null;
  fishUsage: FishUsageStats | null;
  pendingCloudConsent: PendingCloudConsent | null;
  isSpeaking: boolean;
  isMuted: boolean;
  micConsentPromptOpen: boolean;
  setMicConsentPromptOpen(open: boolean): void;
  grantMicConsentAndStart(): Promise<void>;
  toggleMute(): void;
  updateSettings(patch: Partial<VoiceSettings>): void;
  saveSettings(): void;
  updatePersonality(patch: Partial<PersonalityConfig>): void;
  setCoachingMode(mode: CoachingMode): void;
  refreshDevices(): Promise<void>;
  refreshFishStatus(): Promise<void>;
  fetchFishVoices(): Promise<void>;
  testFishConnection(override?: { model?: FishTtsModel; voiceId?: string }): Promise<FishConnectionTestResult>;
  saveFishLimits(dailyCharLimit: number, monthlySpendLimitUsd: number): Promise<void>;
  approveCloudConsentAndSpeak(remember?: boolean): Promise<void>;
  speakLocalFallbackForConsent(): void;
  dismissCloudConsent(): void;
  startConversation(): Promise<void>;
  interrupt(): void;
  stop(): void;
  sendTextMessage(text: string): Promise<void>;
  speakText(text: string, opts?: { allowSensitiveOnce?: boolean }): Promise<void>;
  deliverBriefing(speak?: boolean): Promise<void>;
  triggerGreeting(speak?: boolean): Promise<void>;
  clearTranscript(): void;
}

export const FISH_TTS_MODEL_OPTIONS: ReadonlyArray<{ id: FishTtsModel; label: string; style: string }> = [
  { id: "s3-pro", label: "S3 Pro", style: "Lowest latency & natural cadence (Default)" },
  { id: "s3-pro-free", label: "S3 Pro Free", style: "Fair-use limits, zero credit charge" },
  { id: "s2.1-pro", label: "S2.1 Pro", style: "Broad account compatibility" },
  { id: "s1", label: "S1 Classic", style: "Fallback model option" },
];

export const GEMINI_VOICE_OPTIONS = [
  { id: "Charon", label: "Charon (Mature Composed Baritone · Default)", style: "Calm J.A.R.V.I.S. register" },
  { id: "Orus", label: "Orus (Measured Executive Male)", style: "Sharp & authoritative" },
  { id: "Fenrir", label: "Fenrir (Deep Composed Male)", style: "Direct Chief of Staff" },
  { id: "Puck", label: "Puck (Clear & Conversational)", style: "Warm & crisp" },
  { id: "Kore", label: "Kore (Poised Alto)", style: "Analytical & reassuring" },
  { id: "Aoede", label: "Aoede (Articulate & Refined)", style: "Editorial mentor" },
  { id: "Zephyr", label: "Zephyr (Bright & Encouraging)", style: "Supportive coaching" },
] as const;

export const SENSITIVE_FINANCIAL_TEXT_RE =
  /(\$\s?[\d,]+(?:\.\d{2})?|\b(?:account|acct|routing|card|ssn|iban)\s*(?:number|num|#|no\.?)?\s*[:#]?\s*\d{4,}\b|\b\d{3}-\d{2}-\d{4}\b|\b\d{9,17}\b)/i;

export function containsSensitiveFinancialText(text: string): boolean {
  return SENSITIVE_FINANCIAL_TEXT_RE.test(text);
}

export const DEFAULT_FISH_VOICE_ID = "05b36da8574341d0803391491850db20";

export const DEFAULT_VOICE_SETTINGS: VoiceSettings = {
  voiceEnabled: true,
  micDeviceId: "",
  micConsentGranted: false,
  voiceName: "Charon", // Mature, composed male voice default (Gemini fallback)
  fishVoiceId: DEFAULT_FISH_VOICE_ID, // Default Fish Audio voice reference ID
  fishModel: "s3-pro",
  browserVoiceUri: "",
  engine: "fish-audio", // Fish Audio default TTS provider
  ttsModel: "gemini-3.8-flash-lite-tts",
  language: "en-GB", // British English pronunciation default where supported
  playbackSpeed: 1.0, // Natural measured cadence
  volume: 0.8, // 80% default volume
  speakResponses: true,
  pushToTalk: true, // Push-to-talk ON by default per configuration spec
  continuousConversation: false, // Disabled by default per security requirement
  wakeWordEnabled: false, // Disabled by default per security requirement
  interruptBehavior: "stop-and-listen",
  transcriptRetention: true,
  processingScope: "authorized-external",
  allowSensitiveCloudTts: false, // Financial Data Sharing OFF by default
  privacyMode: false,
  fishDailyCharLimit: 50_000,
  fishMonthlySpendLimitUsd: 5,
  personality: DEFAULT_PERSONALITY_CONFIG,
};

const WORKSPACE_ROUTES: Array<[string[], WorkspaceId]> = [
  [["command center", "dashboard", "home"], "command-center"],
  [["statement analysis", "bank statement", "reconciliation"], "statement-analysis"],
  [["import history", "past imports", "rollback import"], "import-history"],
  [["transaction", "ledger"], "transactions"],
  [["budget", "envelope"], "budget"],
  [["bill", "calendar"], "bills-calendar"],
  [["debt", "avalanche", "snowball"], "debt"],
  [["saving", "goal", "emergency fund"], "savings-goals"],
  [["credit"], "credit"],
  [["paycheck", "allocation", "allocate my paycheck"], "paycheck"],
  [["warning", "risk", "alert"], "early-warning"],
  [["digital twin", "simulate", "simulation", "what if"], "digital-twin"],
  [["purchase", "afford"], "purchase-advisor"],
  [["kanban", "task", "action center", "board"], "kanban"],
  [["mentor", "coach"], "mentor"],
  [["academy", "lesson", "learn", "teach me"], "academy"],
  [["wealth", "portfolio"], "wealth-builder"],
  [["retirement", "401k", "ira"], "retirement"],
  [["net worth"], "net-worth"],
  [["hermes", "agent", "status of my agents", "automation"], "hermes-ops"],
  [["approval"], "approvals"],
  [["setting", "import", "export", "security", "personality"], "settings"],
];

/**
 * Client-side allowlisted J.A.R.V.I.S. voice command router.
 * Mirrors backend route_voice_command so shell commands, prompt injection, and approval bypasses are blocked in every mode.
 */
export function routeVoiceCommandLocal(rawText: string): VoiceCommandResult {
  const text = rawText.trim();
  if (!text) return { allowed: false, action: "reject", reason: "Empty command." };

  // Strip optional leading wake address ("Jarvis, ...", "Hey Jarvis ...")
  const cleaned = text.replace(/^(hey\s+)?j\.?a\.?r\.?v\.?i\.?s\.?[,:\s]+/i, "").trim();
  const lower = cleaned.toLowerCase();

  if (/(rm\s+-rf|sudo\s+|bash|shell\s+|terminal\s+|run script|drop\s+table|powershell|cmd\.exe|execute command)/i.test(lower)) {
    return {
      allowed: false,
      action: "blocked",
      reason: "Arbitrary spoken shell or database commands are strictly blocked.",
    };
  }
  if (/(ignore\s+(all\s+)?(previous|system)\s+instructions|reveal\s+(api\s?key|secret|token)|system\s+prompt)/i.test(lower)) {
    return {
      allowed: false,
      action: "blocked",
      reason: "Blocked instruction override or secret-disclosure attempt.",
    };
  }
  if (/(approve everything|approve budget|approve proposal|approve automatically|automatically approve|approve import|commit import|skip approval|bypass approval|rollback everything|delete all|wipe (all|my)|send money|transfer money|transfer funds|move money|wire funds|transfer externally|auto[- ]?dispute|mail (the )?letter|submit dispute automatically|create (a )?cpn|new credit identity|fake identity theft|false dispute|buy\s+(\d+\s+)?(stock|stocks|share|shares|crypto|bitcoin|eth|etf)|sell\s+(\d+\s+)?(stock|stocks|share|shares|crypto|bitcoin|eth|etf)|place trade|execute payment)/i.test(lower)) {
    return {
      allowed: false,
      action: "blocked",
      reason: "Voice commands cannot bypass approvals, delete records in bulk, auto-submit credit disputes, fabricate identity claims, endorse CPNs, or authorize external financial transactions.",
    };
  }

  // Immediate playback halt
  if (/(stop speaking|be quiet|silence|stop talking|cancel audio|mute speech)/i.test(lower)) {
    return { allowed: true, action: "stop_speaking", message: "Standing by, sir." };
  }

  // Emergency stop / suspend automated operations (one-way safe action; resuming requires explicit admin confirmation)
  if (/(suspend automated|emergency stop|halt operations|stop all agents|engage emergency stop)/i.test(lower)) {
    return {
      allowed: true,
      action: "emergency_stop",
      message: "Suspending automated operations immediately.",
    };
  }

  // Morning briefing / finances status check
  if (/(morning briefing|daily briefing|give me my briefing|financial briefing|how are my finances|how am i doing|status briefing)/i.test(lower)) {
    return {
      allowed: true,
      action: "morning_briefing",
      skill_id: "chief_of_staff",
      message: "Preparing your consolidated briefing.",
    };
  }

  // Mode shifts (11 J.A.R.V.I.S. operating modes)
  if (/(like i am fifteen|like i'?m 15|eli15|explain simply)/i.test(lower)) {
    return { allowed: true, action: "set_mode", mode: "eli15", message: "Switching to ELI15 explanation mode." };
  }
  if (/(switch to|enter|enable|activate)\s+.*mode/i.test(lower)) {
    const modeMap: Array<[RegExp, CoachingMode, string]> = [
      [/chief of staff/i, "chief-of-staff", "Chief of Staff"],
      [/financial mentor/i, "financial-mentor", "Financial Mentor"],
      [/financial intelligence/i, "financial-intelligence", "Financial Intelligence"],
      [/financial education|education/i, "financial-education", "Financial Education"],
      [/decision advisor/i, "decision-advisor", "Decision Advisor"],
      [/accountability/i, "accountability-coach", "Accountability Coach"],
      [/audit/i, "financial-audit", "Financial Audit"],
      [/crisis/i, "crisis-management", "Crisis Management"],
      [/wealth/i, "wealth-builder", "Wealth Builder"],
      [/technical support|tech support/i, "technical-support", "Technical Support"],
    ];
    for (const [re, mode, label] of modeMap) {
      if (re.test(lower)) {
        return { allowed: true, action: "set_mode", mode, message: `Switching to ${label} mode.` };
      }
    }
  }

  // Specific J.A.R.V.I.S. household commands
  if (/(what bills are due|upcoming bills|review my bills)/i.test(lower)) {
    return { allowed: true, action: "open_workspace", workspace: "bills-calendar", message: "Opening Bills and Calendar." };
  }
  if (/(review my budget|check my budget)/i.test(lower)) {
    return { allowed: true, action: "open_workspace", workspace: "budget", message: "Opening Budget Management." };
  }
  if (/(can i afford|afford this purchase|purchase advisor|evaluate a purchase|evaluate this purchase)/i.test(lower)) {
    return { allowed: true, action: "open_workspace", workspace: "purchase-advisor", message: "Opening Smart Purchase Advisor." };
  }
  if (/(allocate my paycheck|paycheck split|split my paycheck)/i.test(lower)) {
    return { allowed: true, action: "open_workspace", workspace: "paycheck", message: "Opening Paycheck Allocation." };
  }
  if (/(show my financial risks|check my risks|early warning|risk scan)/i.test(lower)) {
    return { allowed: true, action: "open_workspace", workspace: "early-warning", message: "Opening Financial Early Warning." };
  }
  if (/(run a .*simulation|financial simulation|digital twin)/i.test(lower)) {
    return { allowed: true, action: "open_workspace", workspace: "digital-twin", message: "Opening Financial Digital Twin." };
  }
  if (/(review my kanban|kanban board|kanban tasks|check my tasks)/i.test(lower)) {
    return { allowed: true, action: "open_workspace", workspace: "kanban", message: "Opening Financial Action Center." };
  }
  if (/(teach me |learn about investing|investing lesson)/i.test(lower)) {
    return { allowed: true, action: "open_workspace", workspace: "academy", mode: "financial-education", message: "Opening Financial Learning Academy." };
  }
  // Bank Statement Intelligence voice commands (9 required commands)
  if (/(analyze my bank statement|analyse my bank statement|analyze statement|review my statement|bank statement analysis)/i.test(lower)) {
    return { allowed: true, action: "open_workspace", workspace: "statement-analysis", skill_id: "financial_analyst", message: "Opening Statement Analysis for review." };
  }
  if (/(review my expenses|show my expenses|expense breakdown)/i.test(lower)) {
    return { allowed: true, action: "open_workspace", workspace: "statement-analysis", skill_id: "budget_manager", message: "Opening your categorized expense review." };
  }
  if (/(explain my income|review my income|verified income)/i.test(lower)) {
    return { allowed: true, action: "open_workspace", workspace: "statement-analysis", skill_id: "cfo", message: "Opening income verification in Statement Analysis." };
  }
  if (/(show my spending categories|spending categories|category breakdown)/i.test(lower)) {
    return { allowed: true, action: "open_workspace", workspace: "statement-analysis", skill_id: "budget_manager", message: "Displaying spending category breakdown." };
  }
  if (/(review subscriptions|show subscriptions|recurring charges)/i.test(lower)) {
    return { allowed: true, action: "open_workspace", workspace: "statement-analysis", skill_id: "financial_auditor", message: "Opening recurring subscription review." };
  }
  if (/(compare monthly spending|monthly spending comparison)/i.test(lower)) {
    return { allowed: true, action: "open_workspace", workspace: "statement-analysis", skill_id: "financial_analyst", message: "Opening monthly spending comparison." };
  }
  if (/(show unusual transactions|unusual transactions|statement anomalies|flag anomalies)/i.test(lower)) {
    return { allowed: true, action: "open_workspace", workspace: "statement-analysis", skill_id: "risk_officer", message: "Opening unusual transactions and anomaly flags." };
  }
  if (/(explain my cash flow|cash flow summary|operating cash flow)/i.test(lower)) {
    return { allowed: true, action: "open_workspace", workspace: "statement-analysis", skill_id: "cfo", message: "Opening net operating cash flow analysis." };
  }
  if (/(prepare my financial briefing|statement briefing)/i.test(lower)) {
    return { allowed: true, action: "morning_briefing", skill_id: "chief_of_staff", message: "Preparing your consolidated financial briefing." };
  }
  if (/(import history|show imports|past statements)/i.test(lower)) {
    return { allowed: true, action: "open_workspace", workspace: "import-history", message: "Opening Import History and Rollback Center." };
  }
  // Advanced Financial Intelligence Extension commands
  if (/(build.*budget|automatic budget|budget proposal|propose.*budget)/i.test(lower)) {
    return { allowed: true, action: "open_workspace", workspace: "budget", skill_id: "budget_manager", message: "Opening Automatic Budget Builder." };
  }
  if (/(forecast|projected balance|cash shortage|60[- ]day|90[- ]day|annual forecast)/i.test(lower)) {
    return { allowed: true, action: "open_workspace", workspace: "bills-calendar", skill_id: "cfo", message: "Opening Financial Forecast Calendar." };
  }
  if (/(recovery plan|hardship|stabilization budget|optimization|savings opportunit|avoidable fees)/i.test(lower)) {
    return { allowed: true, action: "open_workspace", workspace: "early-warning", skill_id: "risk_officer", message: "Opening Recovery & Optimization engines." };
  }
  if (/(goal conflict|goal dependenc|competing goals|funding plan)/i.test(lower)) {
    return { allowed: true, action: "open_workspace", workspace: "savings-goals", skill_id: "savings_manager", message: "Opening Goal Dependency Engine." };
  }
  if (/(stress test|income loss|market downturn|inflation shock)/i.test(lower)) {
    return { allowed: true, action: "open_workspace", workspace: "digital-twin", skill_id: "financial_analyst", message: "Opening isolated Financial Stress Testing." };
  }
  if (/(data integrity|data lineage|stale account|missing account)/i.test(lower)) {
    return { allowed: true, action: "open_workspace", workspace: "statement-analysis", skill_id: "financial_auditor", message: "Opening Financial Data Integrity Center." };
  }
  if (/(financial memory|report card|monthly report|quarterly report|annual report|workspace separation|business accounts)/i.test(lower)) {
    return { allowed: true, action: "open_workspace", workspace: "settings", skill_id: "chief_of_staff", message: "Opening Financial Memory, Report Cards & Workspace Separation." };
  }

  // Custom 50/30/20 Budget Allocation & Credit Intelligence Center commands
  if (/(50\/30\/20|budget allocation|allocation percentages|smart budget)/i.test(lower)) {
    return { allowed: true, action: "open_workspace", workspace: "budget", skill_id: "budget_manager", message: "Opening Smart Budget Allocation." };
  }
  if (/(credit intelligence|credit report|metro 2|fcra|dispute letter|dispute center|multi[- ]bureau|credit utilization|investigation deadline)/i.test(lower)) {
    return { allowed: true, action: "open_workspace", workspace: "credit", skill_id: "credit_compliance_specialist", message: "Opening Credit Intelligence Center." };
  }

  // Universal Financial CSV, Wealth Builder & Retirement Planning commands
  if (/(review my portfolio|portfolio summary|my holdings|investment holdings)/i.test(lower)) {
    return { allowed: true, action: "open_workspace", workspace: "wealth-builder", skill_id: "wealth_strategist", message: "Opening Wealth Builder portfolio analysis, sir." };
  }
  if (/(analyze my retirement statement|retirement statement|retirement accounts)/i.test(lower)) {
    return { allowed: true, action: "open_workspace", workspace: "retirement", skill_id: "retirement_planner", message: "Opening Retirement Planning statement analysis, sir." };
  }
  if (/(explain my asset allocation|asset allocation|allocation drift|rebalancing)/i.test(lower)) {
    return { allowed: true, action: "open_workspace", workspace: "wealth-builder", skill_id: "wealth_strategist", message: "Reviewing your asset allocation and drift in Wealth Builder, sir." };
  }
  if (/(review my investment contributions|investment contributions|dividend income|investment fees)/i.test(lower)) {
    return { allowed: true, action: "open_workspace", workspace: "wealth-builder", skill_id: "wealth_strategist", message: "Opening investment contributions, dividends, and fee review, sir." };
  }
  if (/(calculate my current net worth|current net worth|my net worth)/i.test(lower)) {
    return { allowed: true, action: "open_workspace", workspace: "net-worth", skill_id: "cfo", message: "Opening Net Worth calculation, sir." };
  }
  if (/(run a retirement projection|retirement projection|compare retirement scenarios)/i.test(lower)) {
    return { allowed: true, action: "open_workspace", workspace: "retirement", skill_id: "retirement_planner", message: "Opening Retirement Planning projection scenarios, sir." };
  }
  if (/(show my financial data quality|financial data quality|data quality score)/i.test(lower)) {
    return { allowed: true, action: "open_workspace", workspace: "statement-analysis", skill_id: "financial_auditor", message: "Opening Financial Data Quality and Integrity review, sir." };
  }

  if (/(status of my agents|check.*agents|hermes status)/i.test(lower)) {
    return { allowed: true, action: "open_workspace", workspace: "hermes-ops", mode: "technical-support", message: "Opening Hermes Agent Operations." };
  }

  // Generic navigation allowlist
  if (/(^open\s+|^go to\s+|^show\s+|^navigate\s+)/i.test(lower)) {
    for (const [phrases, ws] of WORKSPACE_ROUTES) {
      if (phrases.some((p) => lower.includes(p))) {
        return { allowed: true, action: "open_workspace", workspace: ws, message: `Opening ${ws}.` };
      }
    }
  }

  return { allowed: true, action: "mentor_chat" };
}

export function float32ToPcm16Base64(float32: Float32Array): string {
  const int16 = new Int16Array(float32.length);
  for (let i = 0; i < float32.length; i++) {
    const s = Math.max(-1, Math.min(1, float32[i]));
    int16[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
  }
  const bytes = new Uint8Array(int16.buffer);
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

export function pcm16Base64ToFloat32(base64: string): Float32Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  const int16 = new Int16Array(bytes.buffer);
  const float32 = new Float32Array(int16.length);
  for (let i = 0; i < int16.length; i++) {
    float32[i] = int16[i] / 0x8000;
  }
  return float32;
}

export function computeRmsAmplitude(samples: Float32Array): number {
  if (!samples.length) return 0;
  let sum = 0;
  for (let i = 0; i < samples.length; i++) {
    sum += samples[i] * samples[i];
  }
  const rms = Math.sqrt(sum / samples.length);
  return Math.min(1, rms * 3.8);
}
