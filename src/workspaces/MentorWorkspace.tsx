import { useState } from "react";
import {
  Activity,
  CheckCircle2,
  Circle,
  PauseCircle,
  Play,
  Send,
  Square,
  Trash2,
  Volume2,
} from "lucide-react";
import { MentorSphere } from "../components/MentorSphere";
import { VoiceWaveform } from "../components/VoiceWaveform";
import {
  formatVoiceStateLabel,
  JARVIS_OPERATING_MODES,
} from "../config/personality";
import { useFinance } from "../context/FinanceContext";
import { useVoice } from "../context/VoiceContext";
import { formatCurrency } from "../utils/formatters";

export function MentorWorkspace() {
  const {
    state,
    totals,
    setActiveWorkspace,
    toggleCommitment,
    addCommitment,
  } = useFinance();
  const voice = useVoice();
  const privacy = voice.settings.privacyMode;

  const [inputText, setInputText] = useState("");
  const [newCommitment, setNewCommitment] = useState("");

  const totalLessons = state.academyModules.reduce((acc, m) => acc + m.lessons.length, 0);
  const doneLessons = state.academyModules.reduce(
    (acc, m) => acc + m.lessons.filter((l) => l.completed).length,
    0
  );
  const academyPct = totalLessons > 0 ? Math.round((doneLessons / totalLessons) * 100) : 0;

  const isLive = voice.state === "listening" || voice.state === "speaking" || voice.state === "connecting";

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inputText.trim()) return;
    const msg = inputText.trim();
    setInputText("");
    await voice.sendTextMessage(msg);
  };

  const handleAddCommitment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCommitment.trim()) return;
    await addCommitment(newCommitment.trim(), "2027-01-31");
    setNewCommitment("");
  };

  return (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-stretch">
      {/* Left: Sphere, Voice Controls, 13 Coaching Modes */}
      <div className="xl:col-span-4 flex flex-col gap-4 min-w-0">
        <section className="fortress-panel-bright corner-bracket rounded-lg p-4 min-w-0">
          <div className="flex items-center justify-between mb-1">
            <h1 className="font-display text-sm font-bold tracking-[0.14em] text-[#EAF6FF] uppercase">
              {voice.settings.personality.assistantName}
            </h1>
            <span className="font-mono-num text-[10px] uppercase text-[#00D9FF]">
              {formatVoiceStateLabel(voice.state)}
            </span>
          </div>

          <MentorSphere
            state={voice.state}
            audioLevel={voice.audioLevel}
            compact
            title={voice.settings.personality.assistantName}
            subtitle="FORTRESS FINANCIAL INTELLIGENCE CORE"
            onClick={() => (isLive ? voice.stop() : voice.startConversation())}
          />

          <div className="rounded-md border border-[#00D9FF]/25 bg-[#050A12]/80 py-1.5 mt-1">
            <VoiceWaveform state={voice.state} audioLevel={voice.audioLevel} bars={30} height={38} />
          </div>

          <p className="mt-2 text-xs text-[#8194AA]">
            {voice.errorMessage ? (
              <span className="text-[#FF355E]">{voice.errorMessage}</span>
            ) : (
              voice.statusMessage
            )}
          </p>

          <div className="mt-3 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => voice.startConversation()}
              className="flex flex-1 items-center justify-center gap-1.5 rounded-md bg-[#00D9FF] px-3 py-2 text-xs font-semibold text-[#050A12] hover:bg-[#3CE4FF] cursor-pointer"
            >
              <Play className="h-3.5 w-3.5" />
              {isLive ? "Live Active" : "Talk Live"}
            </button>
            <button
              type="button"
              onClick={() => voice.interrupt()}
              className="flex items-center gap-1.5 rounded-md border border-[#FFD166]/60 px-2.5 py-2 text-xs text-[#FFD166] hover:bg-[#FFD166]/15 cursor-pointer"
            >
              <PauseCircle className="h-3.5 w-3.5" />
              Interrupt
            </button>
            <button
              type="button"
              onClick={() => voice.toggleMute()}
              className="rounded-md border border-[#8B5CF6]/60 px-2.5 py-2 text-xs text-[#EAF6FF] hover:bg-[#8B5CF6]/15 cursor-pointer"
            >
              {voice.isMuted ? "Unmute" : "Mute"}
            </button>
            <button
              type="button"
              onClick={() => voice.stop()}
              className="flex items-center gap-1.5 rounded-md border border-[#FF355E]/60 px-2.5 py-2 text-xs text-[#FF355E] hover:bg-[#FF355E]/15 cursor-pointer"
            >
              <Square className="h-3.5 w-3.5" />
              Stop
            </button>
          </div>
          <div className="mt-2 grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => void voice.deliverBriefing()}
              className="rounded-md border border-[#B6FF00]/55 bg-[#B6FF00]/10 px-2.5 py-1.5 text-[11px] font-medium text-[#B6FF00] hover:bg-[#B6FF00]/20 cursor-pointer"
            >
              Morning Briefing
            </button>
            <button
              type="button"
              onClick={() => void voice.triggerGreeting()}
              className="rounded-md border border-[#00D9FF]/40 bg-[#050A12] px-2.5 py-1.5 text-[11px] font-medium text-[#EAF6FF] hover:border-[#00D9FF] cursor-pointer"
            >
              Greeting
            </button>
          </div>
        </section>

        <section className="fortress-panel rounded-lg p-4">
          <div className="flex items-center justify-between mb-2.5">
            <h2 className="font-display text-xs font-bold tracking-[0.14em] text-[#EAF6FF] uppercase">
              11 Operating Modes
            </h2>
            <span className="font-mono-num text-[10px] text-[#FFD166] uppercase">
              {voice.coachingMode}
            </span>
          </div>
          <div className="grid grid-cols-2 gap-1.5 max-h-72 overflow-y-auto pr-1">
            {JARVIS_OPERATING_MODES.map((m) => {
              const active = voice.coachingMode === m.id;
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => voice.setCoachingMode(m.id)}
                  className={`rounded-md border px-2.5 py-2 text-left text-[11px] transition-colors cursor-pointer ${
                    active
                      ? "border-[#00D9FF] bg-[#00D9FF]/15 text-[#EAF6FF]"
                      : "border-[#00D9FF]/18 bg-[#050A12]/60 text-[#8194AA] hover:border-[#00D9FF]/50 hover:text-[#EAF6FF]"
                  }`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="font-semibold truncate">{m.label}</span>
                  </div>
                  <div className="text-[9px] uppercase tracking-wider text-[#00D9FF]/75">{m.group}</div>
                  <div className="text-[10px] opacity-80 truncate">{m.desc}</div>
                </button>
              );
            })}
          </div>
          <p className="mt-2.5 text-[10px] text-[#8194AA]">
            Educational guidance only — never claims to be a licensed financial advisor or guarantee returns.
          </p>
        </section>
      </div>

      {/* Center: Live Text Conversation */}
      <div className="xl:col-span-5 flex flex-col min-w-0">
        <section className="fortress-panel corner-bracket flex flex-1 flex-col rounded-lg p-4 min-h-[400px] sm:min-h-[540px] min-w-0">
          <div className="flex items-center justify-between border-b border-[#00D9FF]/20 pb-3 mb-3">
            <div>
              <h2 className="font-display text-xs font-bold tracking-[0.14em] text-[#EAF6FF] uppercase">
                Mentor Conversation
              </h2>
              <p className="text-[11px] text-[#8194AA]">
                {privacy
                  ? "Privacy mode ON — balances withheld from model context"
                  : "Fictional fixture snapshot shared with Gemini Mentor"}
              </p>
            </div>
            <button
              type="button"
              onClick={() => voice.clearTranscript()}
              aria-label="Clear conversation transcript"
              className="flex items-center gap-1 rounded border border-[#00D9FF]/25 px-2 py-1 text-[10px] text-[#8194AA] hover:text-[#EAF6FF] cursor-pointer"
            >
              <Trash2 className="h-3 w-3" />
              Clear
            </button>
          </div>

          <div className="flex-1 overflow-y-auto space-y-3 pr-1">
            {voice.transcript.map((m) => (
              <div
                key={m.id}
                className={`rounded-lg border p-3 text-xs leading-relaxed ${
                  m.role === "user"
                    ? "ml-8 border-[#00D9FF]/45 bg-[#007BFF]/15 text-[#EAF6FF]"
                    : m.role === "system"
                    ? "border-[#FF355E]/45 bg-[#FF355E]/10 text-[#EAF6FF]"
                    : "mr-6 border-[#00D9FF]/22 bg-[#050A12]/80 text-[#EAF6FF]"
                }`}
              >
                <div className="flex items-center justify-between gap-2 text-[10px] text-[#8194AA] mb-1">
                  <span className="font-mono-num uppercase text-[#00D9FF]">
                    {m.role === "user"
                      ? voice.settings.personality.userAddress || "You"
                      : m.role === "system"
                      ? "System Notice"
                      : voice.settings.personality.assistantName}
                    {m.source && m.role === "assistant" ? ` · ${m.source}` : ""}
                  </span>
                  <div className="flex items-center gap-2">
                    <span className="font-mono-num">{m.timestamp}</span>
                    {m.role === "assistant" && (
                      <button
                        type="button"
                        onClick={() => voice.speakText(m.content)}
                        aria-label="Read message aloud"
                        className="text-[#00D9FF] hover:text-[#EAF6FF] cursor-pointer"
                      >
                        <Volume2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>
                <p className="whitespace-pre-wrap">{m.content}</p>
              </div>
            ))}

            {voice.liveInputCaption && (
              <div className="ml-8 rounded-lg border border-dashed border-[#B6FF00]/50 bg-[#B6FF00]/10 p-2.5 text-xs text-[#B6FF00]">
                Listening: {voice.liveInputCaption}
              </div>
            )}
            {voice.liveOutputCaption && (
              <div className="mr-6 rounded-lg border border-dashed border-[#00D9FF]/50 bg-[#00D9FF]/10 p-2.5 text-xs text-[#EAF6FF]">
                Speaking: {voice.liveOutputCaption}
              </div>
            )}
          </div>

          <form onSubmit={handleSend} className="mt-3 flex gap-2 border-t border-[#00D9FF]/20 pt-3">
            <input
              type="text"
              value={inputText}
              onChange={(e) => setInputText(e.target.value)}
              placeholder={`Address ${voice.settings.personality.assistantName} — e.g. "Jarvis, give me my morning briefing"...`}
              className="flex-1 rounded-md border border-[#00D9FF]/35 bg-[#050A12] px-3 py-2.5 text-xs text-[#EAF6FF] focus:border-[#00D9FF] focus:outline-none"
            />
            <button
              type="submit"
              disabled={voice.state === "thinking"}
              className="flex items-center gap-1.5 rounded-md bg-[#00D9FF] px-4 py-2.5 text-xs font-semibold text-[#050A12] hover:bg-[#3CE4FF] disabled:opacity-50 cursor-pointer"
            >
              <Send className="h-3.5 w-3.5" />
              Send
            </button>
          </form>
        </section>
      </div>

      {/* Right: Financial Snapshot, Academy Progress, Commitments, Simulator */}
      <div className="xl:col-span-3 flex flex-col gap-4 min-w-0">
        <section className="fortress-panel rounded-lg p-4 min-w-0">
          <h2 className="font-display text-xs font-bold tracking-[0.14em] text-[#EAF6FF] uppercase mb-2.5">
            Financial Snapshot
          </h2>
          <div className="space-y-2 text-xs">
            <div className="flex justify-between">
              <span className="text-[#8194AA]">Net Worth</span>
              <span className="font-mono-num font-bold text-[#FFD166]">
                {formatCurrency(totals.netWorth, privacy)}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#8194AA]">Monthly Cash Flow</span>
              <span className="font-mono-num text-[#00D9FF]">
                {formatCurrency(totals.cashFlow, privacy)}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#8194AA]">Savings Rate</span>
              <span className="font-mono-num text-[#B6FF00]">{totals.savingsRate}%</span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#8194AA]">Emergency Runway</span>
              <span className="font-mono-num text-[#EAF6FF]">{totals.runwayMonths} mo</span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#8194AA]">Health Score</span>
              <span className="font-mono-num text-[#00D9FF]">{totals.healthScore}/100</span>
            </div>
          </div>
        </section>

        <section className="fortress-panel rounded-lg p-4">
          <div className="flex items-center justify-between mb-2">
            <h2 className="font-display text-xs font-bold tracking-[0.14em] text-[#EAF6FF] uppercase">
              Academy Progress
            </h2>
            <span className="font-mono-num text-xs text-[#B6FF00]">{academyPct}%</span>
          </div>
          <div className="h-2 w-full overflow-hidden rounded-full bg-[#050A12]">
            <div className="h-full bg-[#B6FF00]" style={{ width: `${academyPct}%` }} />
          </div>
          <p className="mt-2 text-[11px] text-[#8194AA]">
            {doneLessons} of {totalLessons} lessons completed.
          </p>
          <button
            type="button"
            onClick={() => setActiveWorkspace("academy")}
            className="mt-2.5 w-full rounded border border-[#00D9FF]/45 py-1.5 text-xs text-[#00D9FF] hover:bg-[#00D9FF]/15 cursor-pointer"
          >
            Continue Learning
          </button>
        </section>

        <section className="fortress-panel rounded-lg p-4 flex-1 flex flex-col">
          <h2 className="font-display text-xs font-bold tracking-[0.14em] text-[#EAF6FF] uppercase mb-2.5">
            Accountability Commitments
          </h2>
          <div className="space-y-2 flex-1">
            {state.commitments.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => toggleCommitment(c.id)}
                className="flex w-full items-start gap-2 rounded border border-[#00D9FF]/15 bg-[#050A12]/65 p-2 text-left text-xs hover:border-[#00D9FF]/45 cursor-pointer"
              >
                {c.done ? (
                  <CheckCircle2 className="h-4 w-4 text-[#B6FF00] shrink-0 mt-0.5" />
                ) : (
                  <Circle className="h-4 w-4 text-[#8194AA] shrink-0 mt-0.5" />
                )}
                <div className="min-w-0">
                  <div className={c.done ? "line-through text-[#8194AA]" : "text-[#EAF6FF]"}>{c.text}</div>
                  <div className="font-mono-num text-[10px] text-[#8194AA] mt-0.5">Due {c.dueDate}</div>
                </div>
              </button>
            ))}
          </div>
          <form onSubmit={handleAddCommitment} className="mt-3 flex gap-1.5">
            <input
              type="text"
              value={newCommitment}
              onChange={(e) => setNewCommitment(e.target.value)}
              placeholder="New weekly commitment..."
              className="flex-1 rounded border border-[#00D9FF]/30 bg-[#050A12] px-2.5 py-1.5 text-xs text-[#EAF6FF]"
            />
            <button
              type="submit"
              className="rounded border border-[#00D9FF]/60 px-2.5 py-1.5 text-xs text-[#00D9FF] hover:bg-[#00D9FF]/15 cursor-pointer"
            >
              Add
            </button>
          </form>
        </section>

        <section className="fortress-panel rounded-lg p-4">
          <h2 className="font-display text-xs font-bold tracking-[0.14em] text-[#EAF6FF] uppercase mb-2">
            Decision Simulators
          </h2>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setActiveWorkspace("digital-twin")}
              className="flex items-center justify-center gap-1 rounded border border-[#00D9FF]/45 bg-[#050A12] py-2 text-[11px] text-[#EAF6FF] hover:border-[#00D9FF] cursor-pointer"
            >
              <Activity className="h-3.5 w-3.5 text-[#00D9FF]" />
              Digital Twin
            </button>
            <button
              type="button"
              onClick={() => setActiveWorkspace("purchase-advisor")}
              className="rounded border border-[#FFD166]/45 bg-[#050A12] py-2 text-[11px] text-[#FFD166] hover:bg-[#FFD166]/10 cursor-pointer"
            >
              Purchase Test
            </button>
          </div>
        </section>
      </div>
    </div>
  );
}
