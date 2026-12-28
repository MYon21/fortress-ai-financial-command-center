import { useMemo, useState } from "react";
import {
  AlertTriangle,
  Bot,
  Calendar,
  CheckCircle2,
  Cpu,
  Hand,
  Mic,
  PauseCircle,
  Play,
  Plus,
  ShieldAlert,
  Sparkles,
  Square,
  TrendingUp,
  Wallet,
} from "lucide-react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { HealthGauge } from "../components/HealthGauge";
import { MentorSphere } from "../components/MentorSphere";
import { VoiceWaveform } from "../components/VoiceWaveform";
import { useFinance } from "../context/FinanceContext";
import { useVoice } from "../context/VoiceContext";
import { formatVoiceStateLabel } from "../config/personality";
import { formatCurrency, formatSignedCurrency } from "../utils/formatters";

const QUICK_VOICE_COMMANDS = [
  "Jarvis, give me my morning briefing",
  "Jarvis, what bills are due?",
  "Jarvis, show my financial risks",
  "Jarvis, check the status of my agents",
];

export function CommandCenterWorkspace() {
  const {
    state,
    totals,
    dataMode,
    serverStatus,
    setActiveWorkspace,
    resolveApproval,
    setEmergencyStop,
    setManualControl,
  } = useFinance();
  const voice = useVoice();
  const privacy = voice.settings.privacyMode;
  const [confirmResume, setConfirmResume] = useState(false);

  const activeTasks = state.kanbanTasks.filter((t) => t.column !== "completed").slice(0, 3);
  const pendingApprovals = state.approvals.filter((a) => a.status === "pending");
  const openAlerts = state.riskAlerts.filter((a) => !a.resolved).slice(0, 3);
  const upcomingEvents = state.calendarEvents.filter((e) => !e.paid).slice(0, 4);

  const isLive = voice.state === "listening" || voice.state === "speaking" || voice.state === "connecting";

  // Deterministic 6-month cash flow & net worth forecast built from current household totals
  const forecastData = useMemo(() => {
    const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun"];
    const monthlyNet = totals.cashFlow;
    return months.map((month, idx) => ({
      month,
      cashFlow: monthlyNet,
      projectedBalance: Math.round(state.monthlyIncome * 0.15 + monthlyNet * (idx + 1)),
      netWorth: Math.round(totals.netWorth + monthlyNet * (idx + 1) * 1.15),
    }));
  }, [state.monthlyIncome, totals.cashFlow, totals.netWorth]);

  const providerRows = [
    {
      name: "Gemini Live Voice",
      status: serverStatus?.geminiConfigured ? "Configured" : "Key Missing",
      color: serverStatus?.geminiConfigured ? "#B6FF00" : "#FFB020",
    },
    {
      name: "Gemini Chat / TTS",
      status: serverStatus?.geminiConfigured ? "Configured" : "Key Missing",
      color: serverStatus?.geminiConfigured ? "#00D9FF" : "#FFB020",
    },
    {
      name: "Hermes Orchestrator",
      status: dataMode === "python-sqlite" ? "10 Skills" : "Demo Mode",
      color: dataMode === "python-sqlite" ? "#00D9FF" : "#8194AA",
    },
    { name: "Ollama Local LLM", status: "Not Installed", color: "#FFB020" },
  ];

  const conversationPhases: Array<{ id: string; label: string; active: boolean }> = [
    { id: "listening", label: "LISTENING", active: voice.state === "listening" },
    { id: "processing", label: "PROCESSING", active: voice.state === "thinking" || voice.state === "transcribing" || voice.state === "connecting" },
    { id: "speaking", label: "SPEAKING", active: voice.state === "speaking" },
    {
      id: "ready",
      label: voice.state === "muted" ? "MUTED" : voice.state === "offline" ? "OFFLINE" : voice.state === "error" ? "ERROR" : "READY",
      active: voice.state === "ready" || voice.state === "interrupted" || voice.state === "muted" || voice.state === "offline" || voice.state === "error",
    },
  ];

  const handleSafetyToggle = () => {
    if (state.emergencyStopActive) {
      setConfirmResume(true);
    } else {
      setEmergencyStop(true);
      voice.stop();
    }
  };

  return (
    <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-12 gap-4 items-start">
      {/* LEFT REGION (3 cols on xl): Overview, Accounts, Calendar, Risk Alerts */}
      <div className="md:col-span-1 xl:col-span-3 flex flex-col gap-4 min-w-0">
        <section className="fortress-panel corner-bracket rounded-lg p-4 min-w-0">
          <div className="flex items-center justify-between gap-2 border-b border-[#00D9FF]/20 pb-2 mb-3">
            <h2 className="font-display text-xs font-bold tracking-[0.14em] text-[#EAF6FF] uppercase">
              Financial Overview
            </h2>
            <button
              type="button"
              onClick={() => setActiveWorkspace("net-worth")}
              className="font-mono-num text-[10px] text-[#00D9FF] hover:underline cursor-pointer shrink-0"
            >
              Details
            </button>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex-1 space-y-2 text-xs min-w-[140px]">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[#8194AA]">Income</span>
                <span className="font-mono-num font-semibold text-[#B6FF00]">
                  {formatCurrency(state.monthlyIncome, privacy)}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[#8194AA]">Expenses</span>
                <span className="font-mono-num font-semibold text-[#FFB020]">
                  {formatCurrency(state.monthlyExpenses, privacy)}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[#8194AA]">Cash Flow</span>
                <span className="font-mono-num font-semibold text-[#00D9FF]">
                  {formatSignedCurrency(totals.cashFlow, privacy)}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-[#00D9FF]/15">
                <span className="text-[#8194AA]">Net Worth</span>
                <span className="font-mono-num font-bold text-[#FFD166]">
                  {formatCurrency(totals.netWorth, privacy)}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[#8194AA]">Runway</span>
                <span className="font-mono-num text-[#EAF6FF]">{totals.runwayMonths} mo</span>
              </div>
            </div>
            <div className="mx-auto sm:mx-0">
              <HealthGauge score={totals.healthScore} size={96} label="SCORE" />
            </div>
          </div>
        </section>

        <section className="fortress-panel rounded-lg p-4 min-w-0">
          <div className="flex items-center justify-between gap-2 border-b border-[#00D9FF]/20 pb-2 mb-2.5">
            <h2 className="font-display text-xs font-bold tracking-[0.14em] text-[#EAF6FF] uppercase">
              Accounts Status
            </h2>
            <span className="font-mono-num text-[10px] text-[#00D9FF] shrink-0">
              {state.accounts.length} {dataMode === "python-sqlite" ? "LINKED" : "FIXTURES"}
            </span>
          </div>
          <div className="space-y-1.5">
            {state.accounts.map((acc) => (
              <button
                key={acc.id}
                type="button"
                onClick={() => setActiveWorkspace("net-worth")}
                className="flex w-full items-center justify-between gap-2 rounded px-2 py-1.5 text-xs hover:bg-[#00D9FF]/10 transition-colors cursor-pointer text-left min-w-0"
              >
                <div className="min-w-0">
                  <div className="text-[#EAF6FF] font-medium truncate">{acc.name}</div>
                  <div className="text-[10px] text-[#8194AA] truncate">
                    {acc.type} · {dataMode === "python-sqlite" ? "sqlite" : "demo"}
                  </div>
                </div>
                <div className="text-right shrink-0">
                  <div
                    className={`font-mono-num font-semibold ${
                      acc.balance < 0 ? "text-[#FF355E]" : "text-[#EAF6FF]"
                    }`}
                  >
                    {formatCurrency(acc.balance, privacy)}
                  </div>
                  <div
                    className={`font-mono-num text-[9px] uppercase ${
                      acc.status === "attention" ? "text-[#FFB020]" : "text-[#00D9FF]"
                    }`}
                  >
                    {acc.status === "attention" ? "Review" : "Local"}
                  </div>
                </div>
              </button>
            ))}
          </div>
        </section>

        <section className="fortress-panel rounded-lg p-4 min-w-0">
          <div className="flex items-center justify-between gap-2 border-b border-[#00D9FF]/20 pb-2 mb-2.5">
            <h2 className="font-display text-xs font-bold tracking-[0.14em] text-[#EAF6FF] uppercase">
              Financial Calendar
            </h2>
            <button
              type="button"
              onClick={() => setActiveWorkspace("bills-calendar")}
              className="font-mono-num text-[10px] text-[#00D9FF] hover:underline cursor-pointer shrink-0"
            >
              View All
            </button>
          </div>
          <div className="space-y-2">
            {upcomingEvents.map((ev) => (
              <div key={ev.id} className="flex items-center justify-between gap-2 text-xs min-w-0">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="font-mono-num text-[10px] text-[#00D9FF] shrink-0">
                    {ev.dueDate.slice(5)}
                  </span>
                  <span className="text-[#EAF6FF] truncate">{ev.title}</span>
                </div>
                <span
                  className={`font-mono-num text-[11px] shrink-0 ${
                    ev.type === "income" ? "text-[#B6FF00]" : ev.amount > 0 ? "text-[#EAF6FF]" : "text-[#8194AA]"
                  }`}
                >
                  {ev.amount > 0 ? formatCurrency(ev.amount, privacy) : "Review"}
                </span>
              </div>
            ))}
          </div>
        </section>

        <section className="fortress-panel rounded-lg p-4 min-w-0">
          <div className="flex items-center justify-between gap-2 border-b border-[#00D9FF]/20 pb-2 mb-2.5">
            <h2 className="font-display text-xs font-bold tracking-[0.14em] text-[#EAF6FF] uppercase">
              Risk Alerts
            </h2>
            <button
              type="button"
              onClick={() => setActiveWorkspace("early-warning")}
              className="font-mono-num text-[10px] text-[#FFD166] hover:underline cursor-pointer shrink-0"
            >
              {openAlerts.length} OPEN
            </button>
          </div>
          <div className="space-y-2">
            {openAlerts.length === 0 ? (
              <div className="text-xs text-[#8194AA] py-2">All alerts acknowledged.</div>
            ) : (
              openAlerts.map((alert) => (
                <div
                  key={alert.id}
                  className="flex items-start justify-between gap-2 rounded-md border border-[#00D9FF]/18 bg-[#050A12]/70 p-2.5 min-w-0"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 text-[11px] font-medium text-[#EAF6FF]">
                      <AlertTriangle
                        className={`h-3.5 w-3.5 shrink-0 ${
                          alert.severity === "critical"
                            ? "text-[#FF355E]"
                            : alert.severity === "warning"
                            ? "text-[#FFB020]"
                            : "text-[#00D9FF]"
                        }`}
                      />
                      <span className="truncate">{alert.title}</span>
                    </div>
                    <p className="text-[10px] text-[#8194AA] mt-0.5 line-clamp-2">{alert.detail}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setActiveWorkspace(alert.recommendedWorkspace)}
                    className="rounded border border-[#00D9FF]/45 px-2 py-1 text-[10px] font-medium text-[#00D9FF] hover:bg-[#00D9FF]/15 shrink-0 cursor-pointer"
                  >
                    View
                  </button>
                </div>
              ))
            )}
          </div>
        </section>
      </div>

      {/* CENTER REGION (6 cols on xl): AI Mentor Sphere + Voice Core + Cash Flow Forecast */}
      <div className="md:col-span-2 xl:col-span-6 flex flex-col gap-4 min-w-0 order-first xl:order-none">
        {/* Holographic Core Panel */}
        <section className="fortress-panel-bright corner-bracket flex flex-col rounded-lg p-4 overflow-hidden min-w-0">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0">
              <h1 className="font-display text-lg sm:text-xl font-bold tracking-[0.14em] text-[#EAF6FF] fortress-text-glow">
                {voice.settings.personality.assistantName}
              </h1>
              <p className="font-mono-num text-[10px] tracking-[0.13em] uppercase text-[#00D9FF] mt-0.5">
                FORTRESS FINANCIAL INTELLIGENCE CORE ·{" "}
                {dataMode === "python-sqlite" ? "Live SQLite Engine" : "Demo Fixture Mode"}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setActiveWorkspace("mentor")}
              className="rounded-md border border-[#00D9FF]/45 bg-[#00D9FF]/10 px-3 py-1.5 font-display text-[10px] tracking-[0.1em] text-[#EAF6FF] hover:bg-[#00D9FF]/20 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              Open Full Mentor
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-12 gap-4 items-center mt-3">
            {/* Compact Intelligence Strip */}
            <div className="sm:col-span-4 grid grid-cols-2 sm:grid-cols-1 gap-2.5 text-[11px] order-2 sm:order-1 min-w-0">
              {[
                { label: "AI MODEL", value: serverStatus?.geminiConfigured ? "gemini-helium" : "Unconfigured", tone: "text-[#00D9FF]" },
                { label: "LIVE VOICE", value: serverStatus?.geminiConfigured ? "gemini-4-live" : "Standby", tone: "text-[#EAF6FF]" },
                { label: "VOICE PRESET", value: `${voice.settings.voiceName} (${voice.settings.language})`, tone: "text-[#FFD166]" },
                { label: "SAVINGS RATE", value: `${totals.savingsRate}%`, tone: "text-[#B6FF00]" },
                { label: "CREDIT SCORE", value: privacy ? "•••" : String(state.creditScore), tone: "text-[#EAF6FF]" },
                { label: "HERMES TEAM", value: "10 Skills (Tool-Gated)", tone: "text-[#8B5CF6]" },
              ].map((item) => (
                <div key={item.label} className="border-b border-[#00D9FF]/15 pb-1.5 min-w-0">
                  <div className="font-mono-num text-[9px] tracking-[0.14em] text-[#8194AA]">
                    {item.label}
                  </div>
                  <div className={`font-mono-num text-xs font-semibold mt-0.5 truncate ${item.tone}`}>
                    {item.value}
                  </div>
                </div>
              ))}
            </div>

            {/* Strictly Contained Central Interactive Sphere */}
            <div className="sm:col-span-8 flex flex-col items-center justify-center order-1 sm:order-2 min-w-0">
              <MentorSphere
                state={voice.state}
                audioLevel={voice.audioLevel}
                onClick={() => (isLive ? voice.stop() : voice.startConversation())}
                title={voice.settings.personality.assistantName}
                subtitle="FORTRESS FINANCIAL INTELLIGENCE CORE"
              />
            </div>
          </div>

          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[#00D9FF]/20 pt-2.5 text-[11px]">
            <span className="font-mono-num text-[#8194AA]">
              STATUS:{" "}
              <span className="text-[#00D9FF] uppercase">{formatVoiceStateLabel(voice.state)}</span>
            </span>
            <span className="font-mono-num text-[#8194AA]">
              MODE:{" "}
              <span className="text-[#FFD166] uppercase">{voice.coachingMode}</span>
            </span>
          </div>
        </section>

        {/* Voice Waveform & Controls Console */}
        <section className="fortress-panel-bright corner-bracket rounded-lg p-4 min-w-0">
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-center">
            <div className="sm:col-span-9 min-w-0">
              <div className="flex items-center justify-between gap-2 mb-1.5">
                <span className="font-display text-xs font-bold tracking-[0.14em] text-[#EAF6FF]">
                  VOICE CORE
                </span>
                <span className="font-mono-num text-[10px] uppercase text-[#00D9FF]">
                  {formatVoiceStateLabel(voice.state)}
                </span>
              </div>

              <div className="rounded-md border border-[#00D9FF]/25 bg-[#050A12]/80 py-1.5 px-2 overflow-hidden">
                <VoiceWaveform state={voice.state} audioLevel={voice.audioLevel} bars={38} height={44} />
              </div>

              <p className="mt-2 text-xs text-[#8194AA] truncate">
                {voice.errorMessage ? (
                  <span className="text-[#FF355E]">{voice.errorMessage}</span>
                ) : voice.liveOutputCaption ? (
                  <span className="text-[#EAF6FF]">{voice.liveOutputCaption}</span>
                ) : voice.liveInputCaption ? (
                  <span className="text-[#B6FF00]">You: {voice.liveInputCaption}</span>
                ) : (
                  voice.statusMessage
                )}
              </p>

              <div className="mt-3 flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => voice.startConversation()}
                  className="flex items-center gap-1.5 rounded-md border border-[#00D9FF] bg-[#00D9FF]/18 px-3.5 py-2 text-xs font-semibold text-[#EAF6FF] hover:bg-[#00D9FF]/30 transition-colors cursor-pointer"
                >
                  <Play className="h-3.5 w-3.5" />
                  {isLive ? "Listening..." : "Talk"}
                </button>
                <button
                  type="button"
                  onClick={() => voice.interrupt()}
                  className="flex items-center gap-1.5 rounded-md border border-[#FFD166]/60 bg-[#FFD166]/10 px-3 py-2 text-xs font-medium text-[#FFD166] hover:bg-[#FFD166]/20 transition-colors cursor-pointer"
                >
                  <PauseCircle className="h-3.5 w-3.5" />
                  Interrupt
                </button>
                <button
                  type="button"
                  onClick={() => voice.toggleMute()}
                  className={`flex items-center gap-1.5 rounded-md border px-3 py-2 text-xs font-medium transition-colors cursor-pointer ${
                    voice.isMuted
                      ? "border-[#8B5CF6] bg-[#8B5CF6]/20 text-[#EAF6FF]"
                      : "border-[#00D9FF]/35 bg-[#050A12] text-[#8194AA] hover:text-[#EAF6FF]"
                  }`}
                >
                  <Mic className="h-3.5 w-3.5" />
                  {voice.isMuted ? "Unmute" : "Mute"}
                </button>
                <button
                  type="button"
                  onClick={() => voice.stop()}
                  className="flex items-center gap-1.5 rounded-md border border-[#FF355E]/55 bg-[#FF355E]/10 px-3.5 py-2 text-xs font-medium text-[#FF355E] hover:bg-[#FF355E]/20 transition-colors cursor-pointer"
                >
                  <Square className="h-3.5 w-3.5" />
                  Stop
                </button>
                <button
                  type="button"
                  onClick={() => {
                    void voice.deliverBriefing();
                  }}
                  className="flex items-center gap-1.5 rounded-md border border-[#B6FF00]/55 bg-[#B6FF00]/10 px-3 py-2 text-xs font-medium text-[#B6FF00] hover:bg-[#B6FF00]/20 transition-colors cursor-pointer"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  Briefing
                </button>
                <button
                  type="button"
                  onClick={() => {
                    void voice.triggerGreeting();
                  }}
                  className="rounded-md border border-[#00D9FF]/40 bg-[#050A12] px-3 py-2 text-xs font-medium text-[#EAF6FF] hover:border-[#00D9FF] hover:text-[#00D9FF] transition-colors cursor-pointer"
                >
                  Greet
                </button>
              </div>
            </div>

            <div className="sm:col-span-3 grid grid-cols-2 sm:grid-cols-1 gap-2 border-t sm:border-t-0 sm:border-l border-[#00D9FF]/20 pt-3 sm:pt-0 sm:pl-3">
              {conversationPhases.map((p) => (
                <div
                  key={p.id}
                  className={`flex items-center gap-2 font-mono-num text-[10px] tracking-[0.1em] ${
                    p.active ? "text-[#00D9FF] font-semibold" : "text-[#8194AA]/75"
                  }`}
                >
                  <span
                    className={`h-2 w-2 rounded-full border shrink-0 ${
                      p.active
                        ? "border-[#00D9FF] bg-[#00D9FF] shadow-[0_0_8px_#00D9FF]"
                        : "border-[#8194AA]/50 bg-transparent"
                    }`}
                  />
                  <span className="truncate">{p.label}</span>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Cash Flow Forecast Chart (from requested wireframe) */}
        <section className="fortress-panel rounded-lg p-4 min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#00D9FF]/20 pb-2 mb-3">
            <div className="flex items-center gap-2">
              <TrendingUp className="h-4 w-4 text-[#00D9FF]" />
              <h2 className="font-display text-xs font-bold tracking-[0.14em] text-[#EAF6FF] uppercase">
                6-Month Cash Flow Forecast
              </h2>
            </div>
            <div className="flex items-center gap-3 text-[10px] font-mono-num">
              <span className="text-[#8194AA]">
                Monthly Surplus:{" "}
                <strong className={totals.cashFlow >= 0 ? "text-[#B6FF00]" : "text-[#FF355E]"}>
                  {formatSignedCurrency(totals.cashFlow, privacy)}
                </strong>
              </span>
              <button
                type="button"
                onClick={() => setActiveWorkspace("digital-twin")}
                className="text-[#00D9FF] hover:underline cursor-pointer"
              >
                Digital Twin
              </button>
            </div>
          </div>

          <div className="h-[220px] w-full min-w-0">
            {privacy ? (
              <div className="flex h-full items-center justify-center rounded-md border border-dashed border-[#8B5CF6]/45 bg-[#050A12]/60 px-4 text-center text-xs text-[#8194AA]">
                Privacy Mode is ON — cash flow projection values are masked. Toggle Privacy in the footer to view chart figures.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={forecastData} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                  <defs>
                    <linearGradient id="fortressForecastFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#00D9FF" stopOpacity={0.32} />
                      <stop offset="95%" stopColor="#00D9FF" stopOpacity={0.02} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(0,217,255,0.12)" />
                  <XAxis dataKey="month" stroke="#8194AA" fontSize={11} />
                  <YAxis
                    stroke="#8194AA"
                    fontSize={10}
                    width={54}
                    tickFormatter={(v) => `$${Math.round(Number(v) / 1000)}k`}
                  />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: "#081525",
                      border: "1px solid rgba(0,217,255,0.5)",
                      borderRadius: "6px",
                      fontSize: "12px",
                      color: "#EAF6FF",
                    }}
                    formatter={(val) => [formatCurrency(Number(val), false), "Projected Reserve"]}
                  />
                  <Area
                    type="monotone"
                    dataKey="projectedBalance"
                    stroke="#00D9FF"
                    strokeWidth={2}
                    fill="url(#fortressForecastFill)"
                    name="Projected Reserve"
                  />
                </AreaChart>
              </ResponsiveContainer>
            )}
          </div>
          <p className="mt-2 text-[10px] text-[#8194AA]">
            Deterministic baseline assuming current monthly surplus continues unchanged. Not a guaranteed return forecast.
          </p>
        </section>
      </div>

      {/* RIGHT REGION (3 cols on xl, single clean uncrowded stack!) */}
      <div className="md:col-span-1 xl:col-span-3 flex flex-col gap-4 min-w-0">
        {/* Priority Tasks, Approvals & Agent Activity */}
        <section className="fortress-panel rounded-lg p-4 min-w-0 space-y-4">
          <div>
            <div className="flex items-center justify-between gap-2 border-b border-[#00D9FF]/20 pb-2 mb-2.5">
              <h2 className="font-display text-xs font-bold tracking-[0.12em] text-[#EAF6FF] uppercase">
                Priority Tasks
              </h2>
              <button
                type="button"
                onClick={() => setActiveWorkspace("kanban")}
                className="flex items-center gap-1 font-mono-num text-[10px] text-[#00D9FF] hover:underline cursor-pointer shrink-0"
              >
                <Plus className="h-3 w-3" />
                Board
              </button>
            </div>
            <div className="space-y-2.5">
              {activeTasks.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setActiveWorkspace("kanban")}
                  className="block w-full text-left group cursor-pointer"
                >
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="text-[#EAF6FF] group-hover:text-[#00D9FF] transition-colors truncate">
                      {t.title}
                    </span>
                    <span className="font-mono-num text-[10px] text-[#8194AA] shrink-0">
                      {t.progress}%
                    </span>
                  </div>
                  <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-[#050A12]">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-[#007BFF] to-[#00D9FF]"
                      style={{ width: `${t.progress}%` }}
                    />
                  </div>
                </button>
              ))}
            </div>
          </div>

          <div className="border-t border-[#00D9FF]/15 pt-3">
            <div className="flex items-center justify-between gap-2 mb-2">
              <span className="font-display text-[11px] font-bold tracking-[0.12em] text-[#EAF6FF] uppercase">
                Pending Approval
              </span>
              <span className="font-mono-num text-[10px] font-bold text-[#FF355E]">
                {pendingApprovals.length}
              </span>
            </div>
            {pendingApprovals.length === 0 ? (
              <div className="flex items-center gap-2 text-xs text-[#B6FF00] py-1">
                <CheckCircle2 className="h-4 w-4 shrink-0" />
                Approval queue cleared
              </div>
            ) : (
              <div className="rounded-md border border-[#FFD166]/25 bg-[#050A12]/70 p-2.5 space-y-2">
                <div className="text-xs text-[#EAF6FF] font-medium wrap-anywhere">
                  {pendingApprovals[0].title}
                </div>
                <p className="text-[10px] text-[#8194AA] line-clamp-2">{pendingApprovals[0].summary}</p>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => resolveApproval(pendingApprovals[0].id, "approved")}
                    className="flex-1 rounded bg-[#00D9FF] py-1.5 text-[11px] font-semibold text-[#050A12] hover:bg-[#3CE4FF] cursor-pointer"
                  >
                    Approve
                  </button>
                  <button
                    type="button"
                    onClick={() => resolveApproval(pendingApprovals[0].id, "declined")}
                    className="flex-1 rounded border border-[#FF355E]/60 py-1.5 text-[11px] font-medium text-[#FF355E] hover:bg-[#FF355E]/15 cursor-pointer"
                  >
                    Decline
                  </button>
                </div>
              </div>
            )}
          </div>

          <div className="border-t border-[#00D9FF]/15 pt-3">
            <div className="flex items-center justify-between gap-2 mb-2">
              <span className="font-display text-[11px] font-bold tracking-[0.12em] text-[#EAF6FF] uppercase">
                Agent Activity
              </span>
              <button
                type="button"
                onClick={() => setActiveWorkspace("hermes-ops")}
                className="font-mono-num text-[10px] text-[#00D9FF] hover:underline cursor-pointer shrink-0"
              >
                {dataMode === "python-sqlite" ? "SKILLS" : "DEMO"}
              </button>
            </div>
            <div className="space-y-2">
              {state.hermesOperations.slice(0, 2).map((op) => (
                <div key={op.id} className="text-xs min-w-0">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[#EAF6FF] truncate flex items-center gap-1.5 min-w-0">
                      <Bot className="h-3.5 w-3.5 text-[#8B5CF6] shrink-0" />
                      <span className="truncate">{op.name}</span>
                    </span>
                    <span className="font-mono-num text-[10px] text-[#8194AA] shrink-0">
                      {op.progress}%
                    </span>
                  </div>
                  <p className="text-[10px] text-[#8194AA] mt-0.5 truncate">{op.detail}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Quick Actions */}
        <section className="fortress-panel rounded-lg p-4 min-w-0">
          <h2 className="font-display text-xs font-bold tracking-[0.12em] text-[#EAF6FF] uppercase border-b border-[#00D9FF]/20 pb-2 mb-2.5">
            Quick Actions
          </h2>
          <div className="space-y-2">
            <button
              type="button"
              onClick={() => setActiveWorkspace("transactions")}
              className="flex w-full items-center gap-2 rounded-md border border-[#00D9FF]/30 bg-[#050A12]/70 px-3 py-2 text-xs font-medium text-[#EAF6FF] hover:border-[#00D9FF] cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5 text-[#B6FF00] shrink-0" />
              <span>Add Transaction</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveWorkspace("budget")}
              className="flex w-full items-center gap-2 rounded-md border border-[#00D9FF]/30 bg-[#050A12]/70 px-3 py-2 text-xs font-medium text-[#EAF6FF] hover:border-[#00D9FF] cursor-pointer"
            >
              <Wallet className="h-3.5 w-3.5 text-[#FFD166] shrink-0" />
              <span>Review Budget</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveWorkspace("digital-twin")}
              className="flex w-full items-center gap-2 rounded-md border border-[#00D9FF]/30 bg-[#050A12]/70 px-3 py-2 text-xs font-medium text-[#EAF6FF] hover:border-[#00D9FF] cursor-pointer"
            >
              <Sparkles className="h-3.5 w-3.5 text-[#00D9FF] shrink-0" />
              <span>Run Simulation</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveWorkspace("bills-calendar")}
              className="flex w-full items-center gap-2 rounded-md border border-[#00D9FF]/30 bg-[#050A12]/70 px-3 py-2 text-xs font-medium text-[#EAF6FF] hover:border-[#00D9FF] cursor-pointer"
            >
              <Calendar className="h-3.5 w-3.5 text-[#8B5CF6] shrink-0" />
              <span>Open Calendar</span>
            </button>
          </div>
        </section>

        {/* AI Providers & Quick Voice Prompts */}
        <section className="fortress-panel rounded-lg p-4 min-w-0 space-y-3">
          <div>
            <div className="flex items-center justify-between border-b border-[#00D9FF]/20 pb-2 mb-2">
              <h2 className="font-display text-xs font-bold tracking-[0.12em] text-[#EAF6FF] uppercase">
                AI Providers
              </h2>
              <Cpu className="h-3.5 w-3.5 text-[#00D9FF]" />
            </div>
            <div className="space-y-1.5">
              {providerRows.map((p) => (
                <div key={p.name} className="flex items-center justify-between gap-2 text-xs">
                  <span className="text-[#EAF6FF] truncate">{p.name}</span>
                  <span className="font-mono-num text-[10px] shrink-0" style={{ color: p.color }}>
                    {p.status}
                  </span>
                </div>
              ))}
            </div>
          </div>

          <div className="border-t border-[#00D9FF]/15 pt-2.5">
            <div className="font-display text-[10px] font-bold tracking-[0.12em] text-[#8194AA] uppercase mb-1.5">
              Quick Prompts
            </div>
            <div className="space-y-1">
              {QUICK_VOICE_COMMANDS.map((cmd) => (
                <button
                  key={cmd}
                  type="button"
                  onClick={() => {
                    setActiveWorkspace("mentor");
                    voice.sendTextMessage(cmd);
                  }}
                  className="flex w-full items-center gap-2 rounded px-1.5 py-1 text-left text-[11px] text-[#8194AA] hover:bg-[#00D9FF]/10 hover:text-[#EAF6FF] transition-colors cursor-pointer"
                >
                  <Mic className="h-3 w-3 text-[#00D9FF] shrink-0" />
                  <span className="truncate">{cmd}</span>
                </button>
              ))}
            </div>
          </div>
        </section>

        {/* Safety Override (Emergency Stop + Confirmed Resume) */}
        <section className="fortress-panel-crimson rounded-lg p-4 min-w-0">
          <h2 className="font-display text-xs font-bold tracking-[0.12em] text-[#FF355E] uppercase mb-2.5 flex items-center gap-1.5">
            <ShieldAlert className="h-3.5 w-3.5" />
            Safety Override
          </h2>

          {confirmResume ? (
            <div className="rounded-md border border-[#B6FF00]/50 bg-[#050A12]/80 p-3 space-y-2 text-xs">
              <p className="text-[#EAF6FF]/90">
                Confirm explicit admin resume to clear Emergency Stop?
              </p>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setConfirmResume(false)}
                  className="flex-1 rounded border border-[#00D9FF]/30 py-1.5 text-[11px] text-[#8194AA] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    await setEmergencyStop(false, true);
                    setConfirmResume(false);
                  }}
                  className="flex-1 rounded bg-[#B6FF00] py-1.5 text-[11px] font-semibold text-[#050A12] cursor-pointer"
                >
                  Confirm
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-2">
              <button
                type="button"
                onClick={handleSafetyToggle}
                className={`w-full rounded-md px-3 py-2.5 font-display text-[11px] font-bold tracking-[0.12em] uppercase transition-all cursor-pointer ${
                  state.emergencyStopActive
                    ? "bg-[#B6FF00] text-[#050A12] hover:bg-[#C8FF38]"
                    : "bg-[#FF355E] text-white hover:bg-[#FF5275]"
                }`}
              >
                {state.emergencyStopActive ? "Resume Operations" : "Emergency Stop"}
              </button>
              <button
                type="button"
                onClick={() => setManualControl(!state.manualControlActive)}
                className={`flex w-full items-center justify-center gap-1.5 rounded-md border px-3 py-2 font-display text-[10px] font-semibold tracking-[0.12em] uppercase transition-colors cursor-pointer ${
                  state.manualControlActive
                    ? "border-[#00D9FF] bg-[#007BFF]/25 text-[#EAF6FF]"
                    : "border-[#00D9FF]/35 bg-[#050A12] text-[#8194AA]"
                }`}
              >
                <Hand className="h-3.5 w-3.5" />
                Manual Control: {state.manualControlActive ? "ON" : "OFF"}
              </button>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
