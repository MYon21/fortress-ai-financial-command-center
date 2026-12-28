import { useCallback, useEffect, useState } from "react";
import {
  Activity,
  Bot,
  CheckCircle2,
  Circle,
  Clock,
  Cpu,
  Database,
  Download,
  FileSpreadsheet,
  KeyRound,
  LogOut,
  Play,
  Printer,
  RefreshCw,
  RotateCcw,
  Send,
  ShieldAlert,
  SlidersHorizontal,
  Sparkles,
  Upload,
  Volume2,
} from "lucide-react";
import { useFinance } from "../context/FinanceContext";
import { useVoice } from "../context/VoiceContext";
import { ACADEMY_16_MODULES, type AcademyModuleRich } from "../config/academyCurriculum";
import { FinancialMemoryPanel, ReportCardPanel, WorkspaceSeparationPanel } from "../components/IntelligencePanels";
import {
  backendApi,
  BackendApiError,
  type AuditLogEntry,
  type ImportBatchSummary,
  type ImportPreviewResult,
} from "../services/backendApiAdapter";
import {
  hermesClient,
  type AutomationWorkflowInfo,
  type CapabilitiesResponse,
  type HermesSkillInfo,
} from "../services/hermesClient";
import type { FinancialState } from "../types/finance";
import { formatCurrency } from "../utils/formatters";

const ACADEMY_MASTERY_KEY = "fortress_financial_academy_mastery_v1";

function loadAcademyMastery(): Record<string, boolean> {
  try {
    const raw = window.localStorage.getItem(ACADEMY_MASTERY_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed as Record<string, boolean>;
    }
  } catch {
    // Ignore storage read issues
  }
  return {};
}

function AcademyDiagram({ mod }: { mod: AcademyModuleRich }) {
  const [l1, l2, l3] = mod.diagramLabels;
  if (mod.diagramType === "flow") {
    return (
      <svg viewBox="0 0 360 76" className="w-full max-w-md h-[76px]" role="img" aria-label={`${mod.title} flow diagram`}>
        <rect x="6" y="18" width="94" height="40" rx="6" fill="#081525" stroke="#00D9FF" strokeOpacity="0.65" />
        <text x="53" y="42" textAnchor="middle" fill="#EAF6FF" fontSize="11" fontFamily="monospace">{l1}</text>
        <path d="M104 38 H128" stroke="#00D9FF" strokeWidth="2" />
        <polygon points="128,33 136,38 128,43" fill="#00D9FF" />
        <rect x="138" y="18" width="94" height="40" rx="6" fill="#081525" stroke="#8B5CF6" strokeOpacity="0.7" />
        <text x="185" y="42" textAnchor="middle" fill="#EAF6FF" fontSize="11" fontFamily="monospace">{l2}</text>
        <path d="M236 38 H260" stroke="#B6FF00" strokeWidth="2" />
        <polygon points="260,33 268,38 260,43" fill="#B6FF00" />
        <rect x="270" y="18" width="84" height="40" rx="6" fill="#081525" stroke="#B6FF00" strokeOpacity="0.75" />
        <text x="312" y="42" textAnchor="middle" fill="#B6FF00" fontSize="11" fontFamily="monospace">{l3}</text>
      </svg>
    );
  }
  if (mod.diagramType === "bars") {
    return (
      <svg viewBox="0 0 360 88" className="w-full max-w-md h-[88px]" role="img" aria-label={`${mod.title} bar comparison diagram`}>
        <rect x="24" y="16" width="84" height="46" rx="4" fill="#00D9FF" fillOpacity="0.28" stroke="#00D9FF" />
        <text x="66" y="76" textAnchor="middle" fill="#EAF6FF" fontSize="10" fontFamily="monospace">{l1}</text>
        <rect x="138" y="30" width="84" height="32" rx="4" fill="#8B5CF6" fillOpacity="0.32" stroke="#8B5CF6" />
        <text x="180" y="76" textAnchor="middle" fill="#EAF6FF" fontSize="10" fontFamily="monospace">{l2}</text>
        <rect x="252" y="40" width="84" height="22" rx="4" fill="#FFD166" fillOpacity="0.3" stroke="#FFD166" />
        <text x="294" y="76" textAnchor="middle" fill="#EAF6FF" fontSize="10" fontFamily="monospace">{l3}</text>
      </svg>
    );
  }
  if (mod.diagramType === "layers") {
    return (
      <svg viewBox="0 0 360 88" className="w-full max-w-md h-[88px]" role="img" aria-label={`${mod.title} layered architecture diagram`}>
        <rect x="44" y="8" width="272" height="22" rx="4" fill="#00D9FF" fillOpacity="0.2" stroke="#00D9FF" />
        <text x="180" y="23" textAnchor="middle" fill="#EAF6FF" fontSize="10.5" fontFamily="monospace">{l3}</text>
        <rect x="28" y="34" width="304" height="22" rx="4" fill="#8B5CF6" fillOpacity="0.2" stroke="#8B5CF6" />
        <text x="180" y="49" textAnchor="middle" fill="#EAF6FF" fontSize="10.5" fontFamily="monospace">{l2}</text>
        <rect x="12" y="60" width="336" height="22" rx="4" fill="#FFD166" fillOpacity="0.18" stroke="#FFD166" />
        <text x="180" y="75" textAnchor="middle" fill="#EAF6FF" fontSize="10.5" fontFamily="monospace">{l1}</text>
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 360 86" className="w-full max-w-md h-[86px]" role="img" aria-label={`${mod.title} growth curve diagram`}>
      <path d="M24 66 H336" stroke="#8194AA" strokeOpacity="0.4" />
      <path d="M28 62 Q150 58 210 38 T332 10" fill="none" stroke="#B6FF00" strokeWidth="2.5" />
      <circle cx="38" cy="61" r="4" fill="#00D9FF" />
      <circle cx="190" cy="44" r="4" fill="#FFD166" />
      <circle cx="328" cy="11" r="4" fill="#B6FF00" />
      <text x="48" y="79" textAnchor="middle" fill="#8194AA" fontSize="10" fontFamily="monospace">{l1}</text>
      <text x="190" y="79" textAnchor="middle" fill="#FFD166" fontSize="10" fontFamily="monospace">{l2}</text>
      <text x="312" y="79" textAnchor="middle" fill="#B6FF00" fontSize="10" fontFamily="monospace">{l3}</text>
    </svg>
  );
}

const OFFLINE_SKILLS_PREVIEW: HermesSkillInfo[] = [
  { id: "chief_of_staff", name: "Chief of Staff", role: "Coordinates tasks, priorities, approvals, and team activity", allowed_tools: ["get_dashboard_summary", "get_kanban_summary", "get_active_risks"], write_scope: "proposals-only" },
  { id: "cfo", name: "CFO", role: "Oversees cash flow, net worth, safe-to-spend, and liquidity", allowed_tools: ["get_dashboard_summary", "get_budget_variance", "get_reserve_status"], write_scope: "read-only" },
  { id: "budget_manager", name: "Budget Manager", role: "Monitors spending caps, variances, and category pressure", allowed_tools: ["get_budget_variance", "get_dashboard_summary"], write_scope: "read-only" },
  { id: "debt_manager", name: "Debt Manager", role: "Compares avalanche and snowball payoff scenarios", allowed_tools: ["compare_debt_strategies", "get_dashboard_summary"], write_scope: "read-only" },
  { id: "savings_manager", name: "Savings Manager", role: "Tracks emergency reserves and sinking fund targets", allowed_tools: ["get_reserve_status", "get_goals_summary"], write_scope: "read-only" },
  { id: "wealth_builder", name: "Wealth Builder", role: "Explains long-term compounding and inflation-adjusted growth", allowed_tools: ["get_goals_summary", "get_retirement_projection"], write_scope: "read-only" },
  { id: "financial_analyst", name: "Financial Analyst", role: "Synthesizes trends and compares baseline/stress snapshots", allowed_tools: ["get_dashboard_summary", "get_budget_variance"], write_scope: "read-only" },
  { id: "financial_auditor", name: "Financial Auditor", role: "Checks anomalies, duplicates, and stale records", allowed_tools: ["get_active_risks", "get_audit_summary"], write_scope: "read-only" },
  { id: "risk_officer", name: "Risk Officer", role: "Scores warnings, bill coverage, and DTI thresholds", allowed_tools: ["get_active_risks", "get_reserve_status"], write_scope: "read-only" },
  { id: "ai_financial_mentor", name: "AI Financial Mentor", role: "Coaches concepts across 13 modes with non-advisory disclaimers", allowed_tools: ["get_dashboard_summary"], write_scope: "read-only" },
  { id: "credit_compliance_specialist", name: "Credit Intelligence & Compliance Specialist", role: "Coordinates credit audits, Mode A/B Metro 2 checks, verified FCRA references, and dispute tracking (zero auto-submission)", allowed_tools: ["get_active_risks", "get_audit_summary"], write_scope: "proposals-only" },
];

export function AcademyWorkspace() {
  const voice = useVoice();
  const [activeId, setActiveId] = useState<string>(ACADEMY_16_MODULES[0].id);
  const [mastery, setMastery] = useState<Record<string, boolean>>(() => loadAcademyMastery());
  const [selectedAnswers, setSelectedAnswers] = useState<Record<string, number>>({});
  const [simValues, setSimValues] = useState<Record<string, number>>({});

  const activeMod = ACADEMY_16_MODULES.find((m) => m.id === activeId) ?? ACADEMY_16_MODULES[0];
  const masteredCount = ACADEMY_16_MODULES.filter((m) => mastery[m.id]).length;
  const pct = Math.round((masteredCount / ACADEMY_16_MODULES.length) * 100);
  const currentSimVal = simValues[activeMod.id] ?? activeMod.simulation.defaultValue;
  const chosenAnswer = selectedAnswers[activeMod.id];
  const isCorrect = chosenAnswer === activeMod.correctIndex;

  const toggleMastery = (id: string) => {
    setMastery((prev) => {
      const next = { ...prev, [id]: !prev[id] };
      try {
        window.localStorage.setItem(ACADEMY_MASTERY_KEY, JSON.stringify(next));
      } catch {
        // Ignore storage write failure
      }
      return next;
    });
  };

  return (
    <div className="space-y-4">
      <div className="fortress-panel rounded-lg p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-lg font-bold tracking-[0.12em] uppercase text-[#EAF6FF]">
            Financial Learning Academy — 16 Modules
          </h1>
          <p className="text-xs text-[#8194AA] mt-0.5">
            Progressive curriculum with ELI15 summaries, diagrams, simulations, cheat sheets, printable lessons, and quizzes
          </p>
        </div>
        <div className="w-full sm:w-auto sm:min-w-[190px] sm:text-right">
          <div className="font-mono-num text-xs text-[#B6FF00]">
            {masteredCount} / {ACADEMY_16_MODULES.length} Mastered ({pct}%)
          </div>
          <div className="h-1.5 w-full rounded bg-[#050A12] border border-[#00D9FF]/25 mt-1 overflow-hidden">
            <div className="h-full bg-[#B6FF00] transition-all" style={{ width: `${pct}%` }} />
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <aside className="lg:col-span-4 fortress-panel rounded-lg p-3 max-h-[680px] overflow-y-auto space-y-1.5 print:hidden">
          {ACADEMY_16_MODULES.map((mod) => {
            const active = mod.id === activeMod.id;
            const done = Boolean(mastery[mod.id]);
            return (
              <button
                key={mod.id}
                type="button"
                onClick={() => setActiveId(mod.id)}
                className={`w-full rounded-md border px-3 py-2 text-left transition-colors cursor-pointer flex items-center justify-between gap-2 ${
                  active
                    ? "border-[#00D9FF] bg-[#00D9FF]/15 text-[#EAF6FF]"
                    : "border-[#00D9FF]/15 bg-[#050A12]/60 text-[#8194AA] hover:text-[#EAF6FF] hover:border-[#00D9FF]/40"
                }`}
              >
                <div className="flex items-center gap-2 min-w-0">
                  {done ? (
                    <CheckCircle2 className="h-3.5 w-3.5 text-[#B6FF00] shrink-0" />
                  ) : (
                    <Circle className="h-3.5 w-3.5 text-[#8194AA]/70 shrink-0" />
                  )}
                  <span className="font-mono-num text-[10px] text-[#00D9FF] shrink-0">
                    {String(mod.number).padStart(2, "0")}
                  </span>
                  <span className="text-xs truncate">{mod.title}</span>
                </div>
                <span className="font-mono-num text-[9px] uppercase text-[#FFD166] shrink-0">{mod.level}</span>
              </button>
            );
          })}
        </aside>

        <article className="lg:col-span-8 fortress-panel-bright rounded-lg p-5 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#00D9FF]/20 pb-3">
            <div>
              <div className="font-mono-num text-[10px] uppercase tracking-wider text-[#00D9FF]">
                Module {String(activeMod.number).padStart(2, "0")} of 16 · {activeMod.level} · {activeMod.duration}
              </div>
              <h2 className="font-display text-lg font-bold text-[#EAF6FF] mt-0.5">{activeMod.title}</h2>
            </div>
            <div className="flex flex-wrap gap-2 print:hidden">
              <button
                type="button"
                onClick={() => window.print()}
                className="flex items-center gap-1.5 rounded border border-[#00D9FF]/45 px-2.5 py-1.5 text-xs text-[#00D9FF] hover:bg-[#00D9FF]/15 cursor-pointer"
              >
                <Printer className="h-3.5 w-3.5" />
                Print Lesson
              </button>
              <button
                type="button"
                onClick={() => toggleMastery(activeMod.id)}
                className={`flex items-center gap-1.5 rounded px-3 py-1.5 text-xs font-semibold cursor-pointer ${
                  mastery[activeMod.id]
                    ? "bg-[#B6FF00] text-[#050A12]"
                    : "border border-[#B6FF00]/60 text-[#B6FF00] hover:bg-[#B6FF00]/15"
                }`}
              >
                <CheckCircle2 className="h-3.5 w-3.5" />
                {mastery[activeMod.id] ? "Mastered" : "Mark Mastered"}
              </button>
              <button
                type="button"
                onClick={() =>
                  void voice.speakText(`${activeMod.title}. ${activeMod.explanation} In plain terms: ${activeMod.eli15}`)
                }
                className="flex items-center gap-1.5 rounded border border-[#00D9FF]/55 px-3 py-1.5 text-xs font-medium text-[#00D9FF] hover:bg-[#00D9FF]/15 cursor-pointer"
              >
                <Volume2 className="h-3.5 w-3.5" />
                Listen
              </button>
            </div>
          </div>

          <section className="space-y-1.5">
            <h3 className="text-[11px] font-display uppercase tracking-wider text-[#00D9FF]">Core Explanation</h3>
            <p className="text-xs leading-relaxed text-[#EAF6FF]">{activeMod.explanation}</p>
          </section>

          <section className="rounded-md border border-[#8B5CF6]/40 bg-[#8B5CF6]/10 p-3 space-y-1">
            <h3 className="text-[11px] font-display uppercase tracking-wider text-[#8B5CF6]">ELI15 Summary</h3>
            <p className="text-xs text-[#EAF6FF]">{activeMod.eli15}</p>
          </section>

          <section className="rounded-md border border-[#00D9FF]/20 bg-[#050A12]/70 p-3 space-y-2">
            <h3 className="text-[11px] font-display uppercase tracking-wider text-[#FFD166]">Visual Concept Diagram</h3>
            <div className="flex justify-center">
              <AcademyDiagram mod={activeMod} />
            </div>
          </section>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <section className="rounded-md border border-[#00D9FF]/20 bg-[#050A12]/70 p-3 space-y-1.5">
              <h3 className="text-[11px] font-display uppercase tracking-wider text-[#00D9FF]">Practical Exercise</h3>
              <p className="text-xs text-[#EAF6FF]">{activeMod.exercise}</p>
            </section>

            <section className="rounded-md border border-[#00D9FF]/20 bg-[#050A12]/70 p-3 space-y-1.5">
              <h3 className="text-[11px] font-display uppercase tracking-wider text-[#B6FF00]">Cheat Sheet</h3>
              <ul className="space-y-1 text-xs text-[#EAF6FF]">
                {activeMod.cheatSheet.map((tip) => (
                  <li key={tip}>• {tip}</li>
                ))}
              </ul>
            </section>
          </div>

          <section className="rounded-md border border-[#FFD166]/35 bg-[#050A12]/80 p-3.5 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-[11px] font-display uppercase tracking-wider text-[#FFD166]">
                Interactive Simulation — {activeMod.simulation.label}
              </h3>
              <span className="font-mono-num text-xs text-[#00D9FF]">
                {activeMod.simulation.inputLabel}: {currentSimVal.toLocaleString()}
              </span>
            </div>
            <input
              type="range"
              min={activeMod.simulation.min}
              max={activeMod.simulation.max}
              step={activeMod.simulation.step}
              value={currentSimVal}
              onChange={(e) => setSimValues((prev) => ({ ...prev, [activeMod.id]: Number(e.target.value) }))}
              className="w-full accent-[#00D9FF] cursor-pointer"
              aria-label={activeMod.simulation.inputLabel}
            />
            <div className="font-mono-num text-xs text-[#B6FF00]">{activeMod.simulation.compute(currentSimVal)}</div>
          </section>

          <section className="border-t border-[#00D9FF]/20 pt-3 space-y-2">
            <h3 className="text-xs font-semibold text-[#EAF6FF]">Knowledge Check: {activeMod.quizQuestion}</h3>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
              {activeMod.quizOptions.map((opt, idx) => (
                <button
                  key={opt}
                  type="button"
                  onClick={() => setSelectedAnswers((prev) => ({ ...prev, [activeMod.id]: idx }))}
                  className={`rounded border px-3 py-2 text-left text-xs transition-colors cursor-pointer ${
                    chosenAnswer === idx
                      ? idx === activeMod.correctIndex
                        ? "border-[#B6FF00] bg-[#B6FF00]/15 text-[#B6FF00]"
                        : "border-[#FF355E] bg-[#FF355E]/15 text-[#FF355E]"
                      : "border-[#00D9FF]/25 bg-[#050A12] text-[#8194AA] hover:text-[#EAF6FF]"
                  }`}
                >
                  {opt}
                </button>
              ))}
            </div>
            {chosenAnswer !== undefined && (
              <div className={`text-xs ${isCorrect ? "text-[#B6FF00]" : "text-[#FFB020]"}`}>
                {isCorrect ? "Correct answer — great grasp of this concept." : "Not quite — review the explanation and try again."}
              </div>
            )}
          </section>
        </article>
      </div>
    </div>
  );
}

export function HermesOpsWorkspace() {
  const { state, serverStatus, dataMode, setEmergencyStop, setManualControl, refreshServerStatus, showNotice } = useFinance();
  const voice = useVoice();
  const { settings } = voice;

  const [capabilities, setCapabilities] = useState<CapabilitiesResponse | null>(null);
  const [skills, setSkills] = useState<HermesSkillInfo[]>(OFFLINE_SKILLS_PREVIEW);
  const [workflows, setWorkflows] = useState<AutomationWorkflowInfo[]>([]);
  const [skillResult, setSkillResult] = useState<{ skill: string; summary: string; tools: string[]; mode: string } | null>(null);
  const [busySkill, setBusySkill] = useState<string | null>(null);
  const [confirmResumeOpen, setConfirmResumeOpen] = useState(false);

  // Telegram test form (minimal-disclosure by default)
  const [tgTitle, setTgTitle] = useState("FORTRESS Daily Check");
  const [tgBody, setTgBody] = useState("Review due bills in account 123456. Estimated payment $1,420.00.");
  const [tgIncludeAmounts, setTgIncludeAmounts] = useState(false);
  const [tgResult, setTgResult] = useState<{ status: string; sent: boolean; preview: string; detail?: string } | null>(null);

  const loadPhase3Live = useCallback(async () => {
    try {
      const [capRes, skillsRes] = await Promise.all([
        hermesClient.getCapabilities(),
        hermesClient.getSkills(),
      ]);
      setCapabilities(capRes);
      setSkills(skillsRes.skills);
    } catch {
      setCapabilities(null);
      setSkills(OFFLINE_SKILLS_PREVIEW);
    }
    if (dataMode === "python-sqlite") {
      try {
        const wf = await hermesClient.listWorkflows();
        setWorkflows(wf.workflows);
      } catch {
        setWorkflows([]);
      }
    } else {
      setWorkflows([]);
    }
  }, [dataMode]);

  useEffect(() => {
    loadPhase3Live();
  }, [loadPhase3Live]);

  const handleRunSkill = async (skill: HermesSkillInfo) => {
    if (dataMode !== "python-sqlite") {
      showNotice("Connect to the Live SQLite backend in Settings to run specialist skills against deterministic ledger math.");
      return;
    }
    setBusySkill(skill.id);
    try {
      const res = await hermesClient.invokeSkill(
        skill.id,
        `Provide a concise status review for ${skill.name}.`,
        settings.privacyMode
      );
      setSkillResult({
        skill: res.skill_name,
        summary: res.summary,
        tools: res.executed_tools,
        mode: res.runtime_mode,
      });
    } catch (err) {
      showNotice(err instanceof Error ? err.message : "Skill invocation failed.");
    } finally {
      setBusySkill(null);
    }
  };

  const handleToggleWorkflow = async (wf: AutomationWorkflowInfo) => {
    try {
      await hermesClient.toggleWorkflow(wf.id, !wf.enabled);
      await loadPhase3Live();
      showNotice(`Workflow "${wf.name}" ${!wf.enabled ? "enabled" : "disabled"}.`);
    } catch (err) {
      showNotice(err instanceof Error ? err.message : "Failed to toggle workflow.");
    }
  };

  const handleRunWorkflow = async (wf: AutomationWorkflowInfo) => {
    try {
      const key = `${wf.id}-${Date.now()}`;
      const res = await hermesClient.runWorkflow(wf.id, key);
      await loadPhase3Live();
      showNotice(`Workflow "${wf.name}" completed with status: ${res.status}.`);
    } catch (err) {
      showNotice(err instanceof Error ? err.message : "Workflow run blocked.");
    }
  };

  const handleTelegramTest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (dataMode !== "python-sqlite") {
      showNotice("Connect to the Live SQLite backend in Settings to preview/test Telegram redaction.");
      return;
    }
    try {
      const res = await hermesClient.sendTelegramTest(tgTitle, tgBody, tgIncludeAmounts);
      setTgResult({
        status: res.status,
        sent: res.sent,
        preview: res.redacted_preview,
        detail: res.detail,
      });
    } catch (err) {
      showNotice(err instanceof Error ? err.message : "Telegram test failed.");
    }
  };

  return (
    <div className="space-y-4">
      <div className="fortress-panel rounded-lg p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-lg font-bold tracking-[0.12em] uppercase text-[#EAF6FF] flex items-center gap-2">
            <Bot className="h-5 w-5 text-[#8B5CF6]" />
            Hermes Intelligence &amp; Operations
          </h1>
          <p className="text-xs text-[#8194AA] mt-0.5">
            Capability discovery matrix, 10-skill deterministic orchestrator team, optional automation workflows, and minimal-disclosure alerts
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            refreshServerStatus();
            loadPhase3Live();
          }}
          className="flex items-center gap-1.5 rounded border border-[#00D9FF]/50 px-3 py-2 text-xs text-[#00D9FF] hover:bg-[#00D9FF]/15 cursor-pointer"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          Probe Capabilities
        </button>
      </div>

      {/* Live Status Strip */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
        {[
          { label: "Python API", val: serverStatus?.backend.pythonApi || "offline" },
          { label: "SQLite Ledger", val: serverStatus?.backend.sqliteLedger || "offline" },
          { label: "Hermes Binary", val: capabilities?.binaries.hermes ? "installed" : "not installed" },
          { label: "Ollama Local LLM", val: capabilities?.binaries.ollama ? "installed" : "not installed" },
        ].map((item) => (
          <div key={item.label} className="fortress-panel rounded-lg p-3.5">
            <div className="text-[11px] text-[#8194AA]">{item.label}</div>
            <div
              className={`font-mono-num text-sm font-bold uppercase mt-1 ${
                item.val === "connected" || item.val === "installed" ? "text-[#B6FF00]" : "text-[#FFB020]"
              }`}
            >
              {item.val}
            </div>
          </div>
        ))}
      </div>

      {/* Honest Capability Matrix */}
      <section className="fortress-panel rounded-lg p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#00D9FF]/20 pb-2">
          <h2 className="font-display text-xs font-bold tracking-wider uppercase text-[#EAF6FF] flex items-center gap-2">
            <Cpu className="h-4 w-4 text-[#00D9FF]" />
            Host Capability Discovery Matrix
          </h2>
          <span className="font-mono-num text-[10px] text-[#8194AA]">
            {capabilities
              ? `${capabilities.hardware.cpu_count} vCPU · ${capabilities.hardware.ram_mb ?? "?"} MiB RAM · GPU: ${capabilities.hardware.gpu_available ? "Yes" : "No"}`
              : "Live probe offline (2 vCPU · 4 GiB RAM · no GPU host discovered during setup)"}
          </span>
        </div>

        {capabilities ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-[#00D9FF]/20 text-[10px] uppercase text-[#8194AA]">
                  <th className="py-1.5 pr-3">Capability</th>
                  <th className="py-1.5 pr-3">Status</th>
                  <th className="py-1.5 pr-3">Provider</th>
                  <th className="py-1.5">Honest Note</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#00D9FF]/10">
                {capabilities.matrix.map((row) => (
                  <tr key={row.capability}>
                    <td className="py-2 pr-3 font-medium text-[#EAF6FF]">{row.capability}</td>
                    <td className="py-2 pr-3 font-mono-num text-[11px] uppercase">
                      <span className={row.status.includes("available") || row.status === "active" ? "text-[#B6FF00]" : "text-[#FFB020]"}>
                        {row.status}
                      </span>
                    </td>
                    <td className="py-2 pr-3 font-mono-num text-[11px] text-[#00D9FF]">{row.provider}</td>
                    <td className="py-2 text-[#8194AA]">{row.note}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="rounded border border-[#FFB020]/30 bg-[#050A12]/70 p-3 text-xs text-[#8194AA]">
            FastAPI is currently offline, so the live matrix probe is unavailable. Local discovery verified{" "}
            <span className="font-mono-num text-[#EAF6FF]">ffmpeg</span>,{" "}
            <span className="font-mono-num text-[#EAF6FF]">python3</span>, and{" "}
            <span className="font-mono-num text-[#EAF6FF]">node</span> are installed;{" "}
            <span className="font-mono-num text-[#FFB020]">hermes</span>,{" "}
            <span className="font-mono-num text-[#FFB020]">ollama</span>,{" "}
            <span className="font-mono-num text-[#FFB020]">faster-whisper</span>, and{" "}
            <span className="font-mono-num text-[#FFB020]">piper</span> are not installed on this container.
          </div>
        )}
      </section>

      {/* 10-Skill Hermes Financial Team */}
      <section className="fortress-panel rounded-lg p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#00D9FF]/20 pb-2">
          <h2 className="font-display text-xs font-bold tracking-wider uppercase text-[#EAF6FF] flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-[#8B5CF6]" />
            Chief of Staff Orchestrator — 10 Specialist Financial Skills
          </h2>
          <span className="font-mono-num text-[10px] text-[#B6FF00]">
            Allowlisted Deterministic Tools Only · Zero Shell / Zero Raw SQL
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
          {skills.map((sk) => (
            <div key={sk.id} className="rounded border border-[#00D9FF]/20 bg-[#050A12]/75 p-3 flex items-start justify-between gap-3">
              <div className="space-y-1 min-w-0">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-semibold text-[#EAF6FF]">{sk.name}</span>
                  <span className="font-mono-num text-[9px] uppercase text-[#FFD166]">{sk.write_scope}</span>
                </div>
                <p className="text-[11px] text-[#8194AA]">{sk.role}</p>
                <div className="font-mono-num text-[10px] text-[#00D9FF]/85 truncate">
                  Tools: {sk.allowed_tools.join(", ")}
                </div>
              </div>
              <button
                type="button"
                disabled={busySkill === sk.id}
                onClick={() => handleRunSkill(sk)}
                className="shrink-0 flex items-center gap-1 rounded border border-[#00D9FF]/45 px-2.5 py-1.5 text-[11px] text-[#00D9FF] hover:bg-[#00D9FF]/15 disabled:opacity-40 cursor-pointer"
              >
                <Play className="h-3 w-3" />
                {busySkill === sk.id ? "Running" : "Run"}
              </button>
            </div>
          ))}
        </div>

        {skillResult && (
          <div className="rounded border border-[#B6FF00]/40 bg-[#050A12]/90 p-3 space-y-2 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="font-mono-num text-[10px] uppercase text-[#B6FF00]">
                {skillResult.skill} · {skillResult.mode} · Tools: {skillResult.tools.join(", ")}
              </div>
              <button
                type="button"
                onClick={() => void voice.speakText(`${skillResult.skill} summary. ${skillResult.summary}`)}
                className="flex items-center gap-1 rounded border border-[#00D9FF]/50 px-2 py-0.5 text-[10px] text-[#00D9FF] hover:bg-[#00D9FF]/15 cursor-pointer"
              >
                <Volume2 className="h-3 w-3" />
                Read Summary
              </button>
            </div>
            <p className="text-[#EAF6FF] whitespace-pre-wrap">{skillResult.summary}</p>
          </div>
        )}
      </section>

      {/* Optional Approved Automation Scheduler */}
      <section className="fortress-panel rounded-lg p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#00D9FF]/20 pb-2">
          <h2 className="font-display text-xs font-bold tracking-wider uppercase text-[#EAF6FF] flex items-center gap-2">
            <Clock className="h-4 w-4 text-[#FFD166]" />
            Optional Approved Automation Workflows (6)
          </h2>
          <span className="font-mono-num text-[10px] text-[#FFB020]">
            Hermes OS cron pending · Controlled manual test execution
          </span>
        </div>

        {workflows.length > 0 ? (
          <div className="space-y-2">
            {workflows.map((wf) => (
              <div key={wf.id} className="rounded border border-[#00D9FF]/20 bg-[#050A12]/70 p-3 flex flex-wrap items-center justify-between gap-3 text-xs">
                <div className="space-y-0.5">
                  <div className="font-semibold text-[#EAF6FF] flex items-center gap-2">
                    <span>{wf.name}</span>
                    <span className="font-mono-num text-[10px] text-[#8194AA]">{wf.cadence}</span>
                  </div>
                  <div className="font-mono-num text-[10px] text-[#8194AA]">
                    Runs today: {wf.runs_today}/{wf.max_runs_per_day} · Cooldown: {wf.cooldown_seconds}s · Last: {wf.last_status}
                    {wf.last_error ? ` (${wf.last_error})` : ""}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleToggleWorkflow(wf)}
                    className={`rounded border px-2.5 py-1 text-[11px] font-mono-num cursor-pointer ${
                      wf.enabled ? "border-[#B6FF00] text-[#B6FF00]" : "border-[#8194AA]/40 text-[#8194AA]"
                    }`}
                  >
                    {wf.enabled ? "ENABLED" : "OFF"}
                  </button>
                  <button
                    type="button"
                    disabled={!wf.enabled || state.emergencyStopActive}
                    onClick={() => handleRunWorkflow(wf)}
                    className="rounded border border-[#00D9FF]/45 px-2.5 py-1 text-[11px] text-[#00D9FF] disabled:opacity-40 cursor-pointer"
                  >
                    Test Run
                  </button>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="rounded border border-[#00D9FF]/15 bg-[#050A12]/60 p-3 text-xs text-[#8194AA]">
            Connect to the Live SQLite backend in Settings to manage the 6 optional scheduled workflows (with idempotency keys, cooldowns, daily execution caps, and Emergency Stop suspension).
          </div>
        )}
      </section>

      {/* Optional Minimal-Disclosure Telegram Integration */}
      <section className="fortress-panel rounded-lg p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#00D9FF]/20 pb-2">
          <h2 className="font-display text-xs font-bold tracking-wider uppercase text-[#EAF6FF] flex items-center gap-2">
            <Send className="h-4 w-4 text-[#00D9FF]" />
            Optional Telegram Alert Test (Minimal Disclosure)
          </h2>
          <span className="font-mono-num text-[10px] text-[#FFB020]">
            Redacts balances &amp; account IDs by default · Requires TELEGRAM_BOT_TOKEN
          </span>
        </div>

        <form onSubmit={handleTelegramTest} className="grid grid-cols-1 md:grid-cols-12 gap-2.5 text-xs items-end">
          <div className="md:col-span-3">
            <label className="text-[11px] text-[#8194AA] block mb-1">Alert Title</label>
            <input
              type="text"
              value={tgTitle}
              onChange={(e) => setTgTitle(e.target.value)}
              className="w-full rounded border border-[#00D9FF]/30 bg-[#050A12] px-2.5 py-1.5 text-[#EAF6FF]"
            />
          </div>
          <div className="md:col-span-5">
            <label className="text-[11px] text-[#8194AA] block mb-1">Message Body</label>
            <input
              type="text"
              value={tgBody}
              onChange={(e) => setTgBody(e.target.value)}
              className="w-full rounded border border-[#00D9FF]/30 bg-[#050A12] px-2.5 py-1.5 text-[#EAF6FF]"
            />
          </div>
          <label className="md:col-span-2 flex items-center gap-2 text-[11px] text-[#8194AA] pb-1.5 cursor-pointer">
            <input
              type="checkbox"
              checked={tgIncludeAmounts}
              onChange={(e) => setTgIncludeAmounts(e.target.checked)}
              className="accent-[#FFB020]"
            />
            Include amounts
          </label>
          <div className="md:col-span-2">
            <button
              type="submit"
              className="w-full rounded border border-[#00D9FF]/55 bg-[#00D9FF]/15 px-3 py-1.5 text-xs font-semibold text-[#00D9FF] hover:bg-[#00D9FF]/25 cursor-pointer"
            >
              Test Alert
            </button>
          </div>
        </form>

        {tgResult && (
          <div className="rounded border border-[#00D9FF]/25 bg-[#050A12]/80 p-3 text-xs space-y-1">
            <div className="font-mono-num text-[10px] uppercase text-[#FFD166]">
              Status: {tgResult.status} · Sent: {tgResult.sent ? "Yes" : "No"}
              {tgResult.detail ? ` — ${tgResult.detail}` : ""}
            </div>
            <div className="font-mono-num text-[11px] text-[#EAF6FF]">Redacted preview: {tgResult.preview}</div>
          </div>
        )}
      </section>

      {/* Emergency Stop & Manual Control */}
      <div className="fortress-panel-crimson rounded-lg p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs text-[#EAF6FF]">
            <ShieldAlert className="h-5 w-5 text-[#FF355E]" />
            <span>
              Emergency Stop suspends automated dispatch and reports non-cancellable active jobs while preserving manual read-only access.
            </span>
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setManualControl(!state.manualControlActive)}
              className="rounded border border-[#00D9FF]/55 px-3 py-2 text-xs text-[#EAF6FF] cursor-pointer"
            >
              Manual Control: {state.manualControlActive ? "ON" : "OFF"}
            </button>
            {state.emergencyStopActive ? (
              <button
                type="button"
                onClick={() => setConfirmResumeOpen(true)}
                className="rounded bg-[#B6FF00] px-3.5 py-2 text-xs font-bold text-[#050A12] cursor-pointer"
              >
                Resume Operations…
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setEmergencyStop(true)}
                className="rounded bg-[#FF355E] px-3.5 py-2 text-xs font-bold text-white cursor-pointer"
              >
                Engage Emergency Stop
              </button>
            )}
          </div>
        </div>

        {confirmResumeOpen && (
          <div className="rounded border border-[#FFD166]/60 bg-[#050A12]/90 p-3 flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="flex items-center gap-2 text-[#FFD166]">
              <Activity className="h-4 w-4 shrink-0" />
              <span>Explicit admin confirmation required to clear Emergency Stop and allow Hermes/workflow dispatch again.</span>
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setConfirmResumeOpen(false)}
                className="rounded border border-[#8194AA]/50 px-3 py-1.5 text-[#8194AA] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={async () => {
                  await setEmergencyStop(false, true);
                  setConfirmResumeOpen(false);
                }}
                className="rounded bg-[#B6FF00] px-3 py-1.5 font-bold text-[#050A12] cursor-pointer"
              >
                Confirm Resume
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

export function ApprovalsWorkspace() {
  const { state, resolveApproval } = useFinance();
  const { settings } = useVoice();
  const privacy = settings.privacyMode;

  return (
    <div className="space-y-4">
      <div className="fortress-panel rounded-lg p-4">
        <h1 className="font-display text-lg font-bold tracking-[0.12em] uppercase text-[#EAF6FF]">
          Approvals Queue
        </h1>
        <p className="text-xs text-[#8194AA] mt-0.5">Human-in-the-loop sign-off for suggested household financial actions</p>
      </div>

      <div className="space-y-3">
        {state.approvals.map((item) => (
          <div key={item.id} className="fortress-panel corner-bracket rounded-lg p-4 flex flex-wrap items-center justify-between gap-4">
            <div className="flex-1 min-w-0 sm:min-w-[240px]">
              <div className="flex items-center gap-2 text-[10px] font-mono-num uppercase text-[#00D9FF]">
                <span>{item.category}</span>
                <span>·</span>
                <span>{item.proposedBy}</span>
                <span>·</span>
                <span className={item.status === "approved" ? "text-[#B6FF00]" : item.status === "declined" ? "text-[#FF355E]" : "text-[#FFD166]"}>
                  {item.status}
                </span>
              </div>
              <h2 className="text-sm font-semibold text-[#EAF6FF] mt-1">{item.title}</h2>
              <p className="text-xs text-[#8194AA] mt-0.5">{item.summary}</p>
            </div>

            <div className="flex flex-col sm:flex-row items-end sm:items-center gap-3">
              <div className="font-mono-num text-sm font-bold text-[#FFD166]">
                {formatCurrency(item.estimatedImpact, privacy)}
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => resolveApproval(item.id, "approved")}
                  className="rounded bg-[#00D9FF] px-3 py-1.5 text-xs font-semibold text-[#050A12] hover:bg-[#3CE4FF] cursor-pointer"
                >
                  Approve
                </button>
                <button
                  type="button"
                  onClick={() => resolveApproval(item.id, "info-requested")}
                  className="rounded border border-[#FFD166]/60 px-3 py-1.5 text-xs text-[#FFD166] cursor-pointer"
                >
                  Review
                </button>
                <button
                  type="button"
                  onClick={() => resolveApproval(item.id, "declined")}
                  className="rounded border border-[#FF355E]/60 px-3 py-1.5 text-xs text-[#FF355E] cursor-pointer"
                >
                  Decline
                </button>
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

export function SettingsWorkspace() {
  const {
    state,
    serverStatus,
    dataMode,
    authMember,
    loginToBackend,
    registerToBackend,
    logoutFromBackend,
    refreshFromBackend,
    refreshServerStatus,
    setVoiceSettingsOpen,
    importState,
    resetFixtures,
    showNotice,
  } = useFinance();
  const voice = useVoice();

  // Auth form state (no hardcoded auto-login; Bearer token kept strictly in JS memory)
  const [authTab, setAuthTab] = useState<"login" | "register">("login");
  const [authEmail, setAuthEmail] = useState("");
  const [authPassword, setAuthPassword] = useState("");
  const [authDisplayName, setAuthDisplayName] = useState("");
  const [authHousehold, setAuthHousehold] = useState("");
  const [authBusy, setAuthBusy] = useState(false);

  // Import/export state
  const [selectedAccountId, setSelectedAccountId] = useState("");
  const [dateCol, setDateCol] = useState("date");
  const [merchantCol, setMerchantCol] = useState("merchant");
  const [amountCol, setAmountCol] = useState("amount");
  const [categoryCol, setCategoryCol] = useState("category");
  const [dateFormat, setDateFormat] = useState("%Y-%m-%d");
  const [currency, setCurrency] = useState("USD");
  const [uploadFile, setUploadFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<ImportPreviewResult | null>(null);
  const [batches, setBatches] = useState<ImportBatchSummary[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [dataDict, setDataDict] = useState<Array<Record<string, unknown>> | null>(null);
  const [opsBusy, setOpsBusy] = useState(false);

  useEffect(() => {
    if (!selectedAccountId && state.accounts.length > 0) {
      setSelectedAccountId(state.accounts[0].id);
    }
  }, [selectedAccountId, state.accounts]);

  const loadLiveExtras = useCallback(async () => {
    if (dataMode !== "python-sqlite") return;
    try {
      const list = await backendApi.listImports();
      setBatches(list);
    } catch {
      // Ignore if endpoint unavailable
    }
    if (authMember && (authMember.role === "owner" || authMember.role === "admin")) {
      try {
        const logs = await backendApi.getAuditLogs(20);
        setAuditLogs(logs);
      } catch {
        setAuditLogs([]);
      }
    }
  }, [authMember, dataMode]);

  useEffect(() => {
    loadLiveExtras();
  }, [loadLiveExtras]);

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthBusy(true);
    try {
      if (authTab === "login") {
        await loginToBackend(authEmail, authPassword);
      } else {
        await registerToBackend({
          household_name: authHousehold,
          display_name: authDisplayName,
          email: authEmail,
          password: authPassword,
        });
      }
      setAuthPassword("");
    } catch (err) {
      showNotice(err instanceof BackendApiError ? `Auth (${err.status}): ${err.detail}` : "Authentication failed.");
    } finally {
      setAuthBusy(false);
    }
  };

  const handlePreviewSpreadsheet = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!uploadFile || !selectedAccountId) {
      showNotice("Choose a CSV/XLSX file and target account first.");
      return;
    }
    setOpsBusy(true);
    try {
      const result = await backendApi.previewImport({
        file: uploadFile,
        accountId: selectedAccountId,
        columnMapping: {
          date: dateCol.trim(),
          merchant: merchantCol.trim(),
          amount: amountCol.trim(),
          category: categoryCol.trim(),
        },
        dateFormat: dateFormat.trim() || "%Y-%m-%d",
        currency: currency.trim().toUpperCase() || "USD",
      });
      setPreview(result);
      await loadLiveExtras();
      showNotice(`Import preview ready (${result.reconciliation.valid_count ?? 0} valid rows).`);
    } catch (err) {
      showNotice(err instanceof BackendApiError ? `Import (${err.status}): ${err.detail}` : "Preview failed.");
    } finally {
      setOpsBusy(false);
    }
  };

  const handleCommitBatch = async (batchId: string) => {
    setOpsBusy(true);
    try {
      const res = await backendApi.commitImport(batchId);
      setPreview(null);
      await refreshFromBackend();
      await loadLiveExtras();
      showNotice(`Committed ${res.committed_count} row(s) atomically to SQLite.`);
    } catch (err) {
      showNotice(err instanceof BackendApiError ? `Commit (${err.status}): ${err.detail}` : "Commit failed.");
    } finally {
      setOpsBusy(false);
    }
  };

  const handleRollbackBatch = async (batchId: string) => {
    setOpsBusy(true);
    try {
      await backendApi.rollbackImport(batchId);
      await refreshFromBackend();
      await loadLiveExtras();
      showNotice("Import batch rolled back cleanly.");
    } catch (err) {
      showNotice(err instanceof BackendApiError ? `Rollback (${err.status}): ${err.detail}` : "Rollback failed.");
    } finally {
      setOpsBusy(false);
    }
  };

  const handleDownloadSafe = async (path: string, filename: string) => {
    try {
      await backendApi.downloadFile(path, filename);
      showNotice(`Downloaded ${filename}.`);
    } catch (err) {
      showNotice(err instanceof BackendApiError ? `Download (${err.status}): ${err.detail}` : "Download failed.");
    }
  };

  const handleLoadDictionary = async () => {
    try {
      const res = await backendApi.getDataDictionary();
      const rows = Array.isArray(res) ? res : Object.entries(res).map(([field, meta]) => ({ field, ...(typeof meta === "object" && meta ? (meta as Record<string, unknown>) : { description: String(meta) }) }));
      setDataDict(rows);
    } catch (err) {
      showNotice(err instanceof BackendApiError ? `Dictionary (${err.status}): ${err.detail}` : "Failed to load data dictionary.");
    }
  };

  const handleExportJson = () => {
    const blob = new Blob([JSON.stringify(state, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "fortress-financial-fixture-export.json";
    a.click();
    URL.revokeObjectURL(url);
    showNotice("Exported local fixture JSON backup.");
  };

  const handleImportFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const parsed = JSON.parse(String(reader.result)) as FinancialState;
        if (!parsed || !Array.isArray(parsed.accounts) || !Array.isArray(parsed.transactions)) {
          showNotice("Invalid fixture JSON structure.");
          return;
        }
        await importState(parsed);
      } catch {
        showNotice("Failed to parse JSON import file.");
      }
    };
    reader.readAsText(file);
  };

  const pyOnline = serverStatus?.backend.pythonApi === "connected";

  return (
    <div className="space-y-4">
      <div className="fortress-panel rounded-lg p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-lg font-bold tracking-[0.12em] uppercase text-[#EAF6FF]">
            Security, Imports, Exports &amp; Settings
          </h1>
          <p className="text-xs text-[#8194AA] mt-0.5">
            Live SQLite backend connection, formula-safe CSV/XLSX imports, privacy controls, and demo fixtures
          </p>
        </div>
        <button
          type="button"
          onClick={() => refreshServerStatus()}
          className="flex items-center gap-1.5 rounded border border-[#00D9FF]/50 px-3 py-1.5 text-xs text-[#00D9FF] hover:bg-[#00D9FF]/15 cursor-pointer"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          Probe Backend
        </button>
      </div>

      {/* Live SQLite Backend & Auth Console */}
      <section className="fortress-panel-bright rounded-lg p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#00D9FF]/20 pb-2.5">
          <div className="flex items-center gap-2">
            <Database className="h-4 w-4 text-[#00D9FF]" />
            <h2 className="font-display text-xs font-bold tracking-wider uppercase text-[#EAF6FF]">
              Mode &amp; Live SQLite Backend Connection
            </h2>
          </div>
          <div className="flex items-center gap-3 font-mono-num text-[11px]">
            <span className={pyOnline ? "text-[#B6FF00]" : "text-[#FFB020]"}>
              FastAPI: {pyOnline ? "ONLINE" : "OFFLINE"}
            </span>
            <span className={dataMode === "python-sqlite" ? "text-[#B6FF00]" : "text-[#FFD166]"}>
              Active Mode: {dataMode === "python-sqlite" ? "LIVE SQLITE" : "DEMO FIXTURE"}
            </span>
          </div>
        </div>

        {dataMode === "python-sqlite" && authMember ? (
          <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="space-y-0.5">
              <div className="text-[#EAF6FF] font-semibold">
                Signed in as {authMember.display_name} ({authMember.email})
              </div>
              <div className="font-mono-num text-[11px] text-[#8194AA]">
                Role: <span className="text-[#00D9FF] uppercase">{authMember.role}</span> · Session token held strictly in memory (never localStorage)
              </div>
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => refreshFromBackend()}
                className="rounded border border-[#00D9FF]/50 px-3 py-1.5 text-xs text-[#00D9FF] hover:bg-[#00D9FF]/15 cursor-pointer"
              >
                Sync Now
              </button>
              <button
                type="button"
                onClick={() => logoutFromBackend()}
                className="flex items-center gap-1.5 rounded border border-[#FF355E]/55 px-3 py-1.5 text-xs text-[#FF355E] hover:bg-[#FF355E]/15 cursor-pointer"
              >
                <LogOut className="h-3.5 w-3.5" />
                Sign Out to Demo Mode
              </button>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            <div className="lg:col-span-5 text-xs space-y-2 text-[#8194AA]">
              <p>
                Demo Mode uses fictional browser <code className="font-mono-num text-[#00D9FF]">localStorage</code> fixtures.
                To persist real household records in SQLite with exact integer-cent math, start the Python backend locally:
              </p>
              <pre className="rounded border border-[#00D9FF]/25 bg-[#050A12] p-2.5 font-mono-num text-[11px] text-[#EAF6FF] overflow-x-auto">
                ./backend/run_dev.sh
              </pre>
              <p className="text-[11px]">
                Local dev seed account (created only in <span className="font-mono-num">development</span> env):{" "}
                <span className="font-mono-num text-[#FFD166]">owner@fortress.local</span> /{" "}
                <span className="font-mono-num text-[#FFD166]">FortressDemo2026!</span>
              </p>
            </div>

            <form onSubmit={handleAuthSubmit} className="lg:col-span-7 space-y-2.5">
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setAuthTab("login")}
                  className={`rounded px-3 py-1 text-xs font-medium cursor-pointer ${
                    authTab === "login" ? "bg-[#00D9FF] text-[#050A12]" : "border border-[#00D9FF]/30 text-[#8194AA]"
                  }`}
                >
                  Sign In
                </button>
                <button
                  type="button"
                  onClick={() => setAuthTab("register")}
                  className={`rounded px-3 py-1 text-xs font-medium cursor-pointer ${
                    authTab === "register" ? "bg-[#00D9FF] text-[#050A12]" : "border border-[#00D9FF]/30 text-[#8194AA]"
                  }`}
                >
                  Register Household
                </button>
              </div>

              {authTab === "register" && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <input
                    type="text"
                    required
                    placeholder="Household Name"
                    value={authHousehold}
                    onChange={(e) => setAuthHousehold(e.target.value)}
                    className="rounded border border-[#00D9FF]/30 bg-[#050A12] px-3 py-1.5 text-xs text-[#EAF6FF]"
                  />
                  <input
                    type="text"
                    required
                    placeholder="Your Display Name"
                    value={authDisplayName}
                    onChange={(e) => setAuthDisplayName(e.target.value)}
                    className="rounded border border-[#00D9FF]/30 bg-[#050A12] px-3 py-1.5 text-xs text-[#EAF6FF]"
                  />
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <input
                  type="email"
                  required
                  placeholder="Email address"
                  value={authEmail}
                  onChange={(e) => setAuthEmail(e.target.value)}
                  className="rounded border border-[#00D9FF]/30 bg-[#050A12] px-3 py-1.5 text-xs text-[#EAF6FF]"
                />
                <input
                  type="password"
                  required
                  minLength={authTab === "register" ? 10 : 1}
                  placeholder="Password"
                  value={authPassword}
                  onChange={(e) => setAuthPassword(e.target.value)}
                  className="rounded border border-[#00D9FF]/30 bg-[#050A12] px-3 py-1.5 text-xs text-[#EAF6FF]"
                />
              </div>

              <button
                type="submit"
                disabled={authBusy}
                className="flex items-center gap-1.5 rounded bg-[#00D9FF] px-4 py-1.5 text-xs font-semibold text-[#050A12] hover:bg-[#3CE4FF] disabled:opacity-50 cursor-pointer"
              >
                <KeyRound className="h-3.5 w-3.5" />
                {authBusy ? "Connecting..." : authTab === "login" ? "Connect to Live SQLite" : "Create Household & Connect"}
              </button>
            </form>
          </div>
        )}
      </section>

      {/* CSV / XLSX Safe Import & Export Console */}
      <section className="fortress-panel rounded-lg p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#00D9FF]/20 pb-2.5">
          <div className="flex items-center gap-2">
            <FileSpreadsheet className="h-4 w-4 text-[#FFD166]" />
            <h2 className="font-display text-xs font-bold tracking-wider uppercase text-[#EAF6FF]">
              CSV / XLSX Import, Preview, Commit, Rollback &amp; Safe Exports
            </h2>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => handleDownloadSafe("/api/v2/templates/import.csv", "fortress-import-template.csv")}
              className="rounded border border-[#00D9FF]/40 px-2.5 py-1 text-[11px] text-[#00D9FF] hover:bg-[#00D9FF]/15 cursor-pointer"
            >
              CSV Template
            </button>
            <button
              type="button"
              onClick={() => handleDownloadSafe("/api/v2/templates/import.xlsx", "fortress-import-template.xlsx")}
              className="rounded border border-[#00D9FF]/40 px-2.5 py-1 text-[11px] text-[#00D9FF] hover:bg-[#00D9FF]/15 cursor-pointer"
            >
              XLSX Template
            </button>
            <button
              type="button"
              onClick={handleLoadDictionary}
              className="rounded border border-[#8B5CF6]/55 px-2.5 py-1 text-[11px] text-[#EAF6FF] hover:bg-[#8B5CF6]/20 cursor-pointer"
            >
              Data Dictionary
            </button>
          </div>
        </div>

        <form onSubmit={handlePreviewSpreadsheet} className="grid grid-cols-1 md:grid-cols-6 gap-2.5 text-xs items-end">
          <div className="md:col-span-2">
            <label className="text-[11px] text-[#8194AA] block mb-1">Target Account</label>
            <select
              value={selectedAccountId}
              onChange={(e) => setSelectedAccountId(e.target.value)}
              className="w-full rounded border border-[#00D9FF]/30 bg-[#050A12] px-2.5 py-1.5 text-[#EAF6FF]"
            >
              {state.accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="text-[11px] text-[#8194AA] block mb-1">Date Format</label>
            <input
              type="text"
              value={dateFormat}
              onChange={(e) => setDateFormat(e.target.value)}
              className="w-full rounded border border-[#00D9FF]/30 bg-[#050A12] px-2.5 py-1.5 font-mono-num text-[#EAF6FF]"
            />
          </div>
          <div>
            <label className="text-[11px] text-[#8194AA] block mb-1">Currency</label>
            <input
              type="text"
              value={currency}
              onChange={(e) => setCurrency(e.target.value)}
              className="w-full rounded border border-[#00D9FF]/30 bg-[#050A12] px-2.5 py-1.5 font-mono-num text-[#EAF6FF]"
            />
          </div>
          <div className="md:col-span-2">
            <label className="text-[11px] text-[#8194AA] block mb-1">File (.csv or .xlsx — macros blocked)</label>
            <input
              type="file"
              accept=".csv,.xlsx"
              onChange={(e) => setUploadFile(e.target.files?.[0] || null)}
              className="w-full text-[11px] text-[#8194AA] file:mr-2 file:rounded file:border file:border-[#00D9FF]/45 file:bg-[#050A12] file:px-2 file:py-1 file:text-[#00D9FF] cursor-pointer"
            />
          </div>

          <div>
            <label className="text-[11px] text-[#8194AA] block mb-1">Date Col</label>
            <input type="text" value={dateCol} onChange={(e) => setDateCol(e.target.value)} className="w-full rounded border border-[#00D9FF]/30 bg-[#050A12] px-2 py-1.5 font-mono-num text-[#EAF6FF]" />
          </div>
          <div>
            <label className="text-[11px] text-[#8194AA] block mb-1">Merchant Col</label>
            <input type="text" value={merchantCol} onChange={(e) => setMerchantCol(e.target.value)} className="w-full rounded border border-[#00D9FF]/30 bg-[#050A12] px-2 py-1.5 font-mono-num text-[#EAF6FF]" />
          </div>
          <div>
            <label className="text-[11px] text-[#8194AA] block mb-1">Amount Col</label>
            <input type="text" value={amountCol} onChange={(e) => setAmountCol(e.target.value)} className="w-full rounded border border-[#00D9FF]/30 bg-[#050A12] px-2 py-1.5 font-mono-num text-[#EAF6FF]" />
          </div>
          <div>
            <label className="text-[11px] text-[#8194AA] block mb-1">Category Col</label>
            <input type="text" value={categoryCol} onChange={(e) => setCategoryCol(e.target.value)} className="w-full rounded border border-[#00D9FF]/30 bg-[#050A12] px-2 py-1.5 font-mono-num text-[#EAF6FF]" />
          </div>
          <div className="md:col-span-2 flex flex-wrap gap-2">
            <button
              type="submit"
              disabled={opsBusy || dataMode !== "python-sqlite"}
              className="rounded bg-[#FFD166] px-3 py-1.5 text-xs font-semibold text-[#050A12] disabled:opacity-40 cursor-pointer"
            >
              Preview Import
            </button>
            <button
              type="button"
              disabled={dataMode !== "python-sqlite"}
              onClick={() => handleDownloadSafe("/api/v2/exports/transactions.csv", "fortress-transactions-safe.csv")}
              className="rounded border border-[#B6FF00]/50 px-2.5 py-1.5 text-xs text-[#B6FF00] disabled:opacity-40 cursor-pointer"
            >
              Export CSV
            </button>
            <button
              type="button"
              disabled={dataMode !== "python-sqlite"}
              onClick={() => handleDownloadSafe("/api/v2/exports/transactions.xlsx", "fortress-transactions-safe.xlsx")}
              className="rounded border border-[#B6FF00]/50 px-2.5 py-1.5 text-xs text-[#B6FF00] disabled:opacity-40 cursor-pointer"
            >
              Export XLSX
            </button>
          </div>
        </form>

        {preview && (
          <div className="rounded border border-[#FFD166]/45 bg-[#050A12]/80 p-3 space-y-2 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="font-mono-num text-[#FFD166]">
                Preview Ready · Batch {preview.batch_id.slice(0, 12)} · SHA-256 {preview.file_sha256.slice(0, 12)}…
              </div>
              <button
                type="button"
                disabled={opsBusy}
                onClick={() => handleCommitBatch(preview.batch_id)}
                className="rounded bg-[#B6FF00] px-3 py-1 text-xs font-bold text-[#050A12] cursor-pointer"
              >
                Approve &amp; Commit Atomically
              </button>
            </div>
            <div className="font-mono-num text-[11px] text-[#8194AA]">
              Rows: {preview.reconciliation.row_count ?? preview.preview_rows.length} · Duplicates: {preview.reconciliation.duplicate_count ?? 0} · Transfers: {preview.reconciliation.transfer_count ?? 0} · Refunds: {preview.reconciliation.refund_count ?? 0}
            </div>
          </div>
        )}

        {batches.length > 0 && (
          <div className="space-y-1.5 pt-2 border-t border-[#00D9FF]/15">
            <div className="text-[11px] font-semibold text-[#EAF6FF]">Recent Import Batches</div>
            {batches.slice(0, 5).map((b) => (
              <div key={b.id} className="flex flex-wrap items-center justify-between gap-2 rounded border border-[#00D9FF]/20 bg-[#050A12]/60 px-3 py-2 text-[11px]">
                <div className="font-mono-num text-[#EAF6FF]">
                  {b.filename} · <span className="text-[#00D9FF] uppercase">{b.status}</span> · {b.committed_count}/{b.row_count} committed ({b.duplicate_count} dup)
                </div>
                <div className="flex gap-2">
                  {b.status === "previewed" && (
                    <button type="button" onClick={() => handleCommitBatch(b.id)} className="text-[#B6FF00] hover:underline cursor-pointer">
                      Commit
                    </button>
                  )}
                  {b.status === "committed" && (
                    <button type="button" onClick={() => handleRollbackBatch(b.id)} className="flex items-center gap-1 text-[#FF355E] hover:underline cursor-pointer">
                      <RotateCcw className="h-3 w-3" /> Rollback
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}

        {auditLogs.length > 0 && (
          <div className="space-y-1.5 pt-2 border-t border-[#00D9FF]/15">
            <div className="text-[11px] font-semibold text-[#EAF6FF]">Recent Audit Trail (Admin/Owner)</div>
            <div className="max-h-36 overflow-y-auto space-y-1">
              {auditLogs.map((l) => (
                <div key={l.id} className="font-mono-num text-[10px] text-[#8194AA] flex justify-between gap-2 border-b border-[#00D9FF]/10 pb-1">
                  <span className="text-[#00D9FF]">{l.action}</span>
                  <span>{l.entity_type}:{l.entity_id.slice(0, 10)}</span>
                  <span>{l.created_at.slice(0, 19).replace("T", " ")}</span>
                </div>
              ))}
            </div>
          </div>
        )}

        {dataDict && (
          <div className="space-y-1.5 pt-2 border-t border-[#00D9FF]/15">
            <div className="flex items-center justify-between">
              <div className="text-[11px] font-semibold text-[#EAF6FF]">Data Dictionary</div>
              <button type="button" onClick={() => setDataDict(null)} className="text-[10px] text-[#8194AA] hover:text-[#EAF6FF] cursor-pointer">
                Close
              </button>
            </div>
            <pre className="max-h-40 overflow-auto rounded border border-[#00D9FF]/20 bg-[#050A12] p-2.5 font-mono-num text-[10px] text-[#8194AA]">
              {JSON.stringify(dataDict, null, 2)}
            </pre>
          </div>
        )}
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <section className="fortress-panel rounded-lg p-4 space-y-3">
          <h2 className="font-display text-xs font-bold tracking-wider uppercase text-[#EAF6FF]">
            Personality, Privacy &amp; Voice Preferences
          </h2>
          <div className="flex items-center justify-between text-xs border-b border-[#00D9FF]/15 pb-3">
            <div>
              <div className="font-semibold text-[#EAF6FF]">Privacy Mode</div>
              <div className="text-[#8194AA]">Mask all monetary figures and withhold balances from AI prompts</div>
            </div>
            <button
              type="button"
              onClick={() => voice.updateSettings({ privacyMode: !voice.settings.privacyMode })}
              className={`rounded border px-3 py-1.5 font-mono-num cursor-pointer ${
                voice.settings.privacyMode
                  ? "border-[#8B5CF6] bg-[#8B5CF6]/20 text-[#EAF6FF]"
                  : "border-[#00D9FF]/35 text-[#8194AA]"
              }`}
            >
              {voice.settings.privacyMode ? "MASKED" : "VISIBLE"}
            </button>
          </div>
          <div className="flex items-center justify-between gap-3 text-xs">
            <div className="min-w-0 space-y-1">
              <div className="font-semibold text-[#EAF6FF]">
                {voice.settings.personality.assistantName} Chief of Staff &amp; Voice
              </div>
              <div className="text-[#8194AA] truncate">
                Preset: <span className="text-[#00D9FF] uppercase">{voice.settings.personality.preset}</span> · Address:{" "}
                <span className="text-[#EAF6FF]">{voice.settings.personality.userAddress || "sir"}</span> · Length:{" "}
                <span className="text-[#EAF6FF] capitalize">{voice.settings.personality.responseLength}</span>
              </div>
              <div className="text-[#8194AA] truncate">
                Voice: {voice.settings.voiceName} ({voice.settings.language}) via {voice.settings.engine} · Auto-greeting:{" "}
                {voice.settings.personality.autoGreetingEnabled ? "ON" : "OFF"}
              </div>
            </div>
            <button
              type="button"
              onClick={() => setVoiceSettingsOpen(true)}
              className="flex shrink-0 items-center gap-1.5 rounded border border-[#00D9FF]/55 px-3 py-1.5 text-[#00D9FF] hover:bg-[#00D9FF]/15 cursor-pointer"
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
              Configure Personality &amp; Voice
            </button>
          </div>
        </section>

        <section className="fortress-panel rounded-lg p-4 space-y-3">
          <h2 className="font-display text-xs font-bold tracking-wider uppercase text-[#EAF6FF]">
            Demo Fixture JSON Backup &amp; Reset
          </h2>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={handleExportJson}
              className="flex items-center gap-1.5 rounded border border-[#00D9FF]/55 px-3.5 py-2 text-xs text-[#00D9FF] hover:bg-[#00D9FF]/15 cursor-pointer"
            >
              <Download className="h-3.5 w-3.5" />
              Export JSON
            </button>
            <label className="flex items-center gap-1.5 rounded border border-[#FFD166]/55 px-3.5 py-2 text-xs text-[#FFD166] hover:bg-[#FFD166]/10 cursor-pointer">
              <Upload className="h-3.5 w-3.5" />
              Import JSON
              <input type="file" accept="application/json" onChange={handleImportFile} className="hidden" />
            </label>
            <button
              type="button"
              onClick={() => resetFixtures()}
              className="flex items-center gap-1.5 rounded border border-[#FF355E]/55 px-3.5 py-2 text-xs text-[#FF355E] hover:bg-[#FF355E]/15 cursor-pointer"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Reset Fixtures
            </button>
          </div>
          <p className="text-[11px] text-[#8194AA]">
            Demo fixture edits stay strictly inside browser localStorage via <code className="font-mono-num text-[#00D9FF]">MockApiAdapter</code>.
          </p>
        </section>

        <section className="fortress-panel lg:col-span-2 rounded-lg p-4 space-y-2">
          <h2 className="font-display text-xs font-bold tracking-wider uppercase text-[#EAF6FF]">
            Backend Architecture Honesty Summary
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
            <div className="rounded border border-[#00D9FF]/20 bg-[#050A12]/70 p-3">
              <div className="font-semibold text-[#B6FF00] mb-1">Active Express &amp; Proxied Routes</div>
              <ul className="space-y-1 text-[#8194AA]">
                <li>• <span className="font-mono-num text-[#EAF6FF]">GET /api/status</span> — Probes Gemini + Fish Audio keys &amp; FastAPI reachability ({pyOnline ? "online" : "offline"})</li>
                <li>• <span className="font-mono-num text-[#EAF6FF]">/api/v2/*</span> — Reverse proxy to Python FastAPI + SQLite Financial OS</li>
                <li>• <span className="font-mono-num text-[#EAF6FF]">POST /api/tts/fish</span> &amp; <span className="font-mono-num text-[#EAF6FF]">/voices /test /usage</span> — Default Fish Audio TTS proxy (server-side <span className="font-mono-num">FISH_API_KEY</span>)</li>
                <li>• <span className="font-mono-num text-[#EAF6FF]">POST /api/mentor/chat</span> &amp; <span className="font-mono-num text-[#EAF6FF]">/api/tts</span> — Gemini Helium / 3.8 TTS fallback</li>
                <li>• <span className="font-mono-num text-[#EAF6FF]">WS /live</span> — Gemini Live API real-time audio (<span className="font-mono-num">gemini-4-live</span>)</li>
              </ul>
            </div>
            <div className="rounded border border-[#FFB020]/30 bg-[#050A12]/70 p-3">
              <div className="font-semibold text-[#FFB020] mb-1">Optional Local Runtimes Not Installed Here</div>
              <ul className="space-y-1 text-[#8194AA]">
                <li>• External <span className="font-mono-num">hermes</span> CLI binary &amp; OS cron scheduler</li>
                <li>• <span className="font-mono-num">ollama</span> offline LLM (host has 2 vCPU / 4 GiB RAM / no GPU)</li>
                <li>• Local <span className="font-mono-num">faster-whisper</span> STT &amp; <span className="font-mono-num">piper</span> TTS binaries</li>
                <li>• Telegram bot delivery (requires <span className="font-mono-num">TELEGRAM_BOT_TOKEN</span>)</li>
              </ul>
            </div>
          </div>
        </section>
      </div>

      <div className="space-y-3">
        <WorkspaceSeparationPanel />
        <FinancialMemoryPanel />
        <ReportCardPanel />
      </div>
    </div>
  );
}
