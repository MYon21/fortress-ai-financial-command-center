import { useEffect, useState } from "react";
import {
  Bell,
  ChevronDown,
  ChevronUp,
  Eye,
  EyeOff,
  Mic,
  RefreshCw,
  ShieldCheck,
  SlidersHorizontal,
  Square,
  Volume2,
  X,
} from "lucide-react";
import {
  formatVoiceStateLabel,
  PERSONALITY_PRESETS,
} from "../config/personality";
import { useVoice } from "../context/VoiceContext";
import { FISH_TTS_MODEL_OPTIONS, GEMINI_VOICE_OPTIONS } from "../services/voiceController";
import type { FishTtsModel, PersonalityConfig, PersonalityPreset, VoiceEngine } from "../types/finance";

interface VoiceSettingsModalProps {
  open: boolean;
  onClose: () => void;
}

type SettingsTab = "personality" | "voice" | "privacy";

const BRIEFING_TOPIC_OPTIONS: Array<{
  key: keyof PersonalityConfig["briefingTopics"];
  label: string;
  desc: string;
}> = [
  { key: "bills", label: "Upcoming Bills", desc: "Unpaid obligations & next due date" },
  { key: "risks", label: "Risk Alerts", desc: "Open Risk Officer warnings" },
  { key: "budget", label: "Budget Drift", desc: "Categories exceeding monthly caps" },
  { key: "approvals", label: "Pending Approvals", desc: "Items awaiting explicit sign-off" },
  { key: "kanban", label: "Action Center", desc: "Active & high-priority Kanban tasks" },
  { key: "academy", label: "Academy Progress", desc: "Completed core learning lessons" },
];

const SHORT_PRESET_LABELS: Record<PersonalityPreset, string> = {
  jarvis: "J.A.R.V.I.S.",
  executive: "Executive Chief",
  mentor: "Patient Mentor",
  minimal: "Minimal Analyst",
};

function ConfigToggleRow({
  label,
  enabled,
  onToggle,
  subtitle,
  activeTone = "cyan",
}: {
  label: string;
  enabled: boolean;
  onToggle: () => void;
  subtitle?: string;
  activeTone?: "cyan" | "lime" | "amber";
}) {
  const activeClass =
    activeTone === "lime"
      ? "border-[#B6FF00] bg-[#B6FF00]/18 text-[#B6FF00]"
      : activeTone === "amber"
      ? "border-[#FFB020] bg-[#FFB020]/18 text-[#FFB020]"
      : "border-[#00D9FF] bg-[#00D9FF]/18 text-[#00D9FF]";

  return (
    <div className="flex items-center justify-between gap-3 py-1.5">
      <div className="min-w-0">
        <div className="text-xs sm:text-[13px] font-medium text-[#EAF6FF]">{label}</div>
        {subtitle && <div className="text-[10px] text-[#8194AA] truncate">{subtitle}</div>}
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={enabled}
        aria-label={label}
        onClick={onToggle}
        className={`shrink-0 min-w-[70px] rounded border px-3 py-1 font-mono-num text-[11px] font-bold tracking-[0.08em] uppercase transition-colors cursor-pointer ${
          enabled
            ? activeClass
            : "border-[#00D9FF]/22 bg-[#050A12] text-[#8194AA] hover:border-[#00D9FF]/45 hover:text-[#EAF6FF]"
        }`}
      >
        {enabled ? "ON" : "OFF"}
      </button>
    </div>
  );
}

export function VoiceSettingsModal({ open, onClose }: VoiceSettingsModalProps) {
  const voice = useVoice();
  const [activeTab, setActiveTab] = useState<SettingsTab>("voice");
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [testingConn, setTestingConn] = useState(false);
  const [testMessage, setTestMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [loadingVoices, setLoadingVoices] = useState(false);
  const [dailyCap, setDailyCap] = useState(voice.settings.fishDailyCharLimit || 50_000);
  const [monthlyCap, setMonthlyCap] = useState(voice.settings.fishMonthlySpendLimitUsd || 5);
  const [savedToast, setSavedToast] = useState(false);
  const { personality } = voice.settings;

  useEffect(() => {
    if (!open) return;
    setDailyCap(voice.settings.fishDailyCharLimit || 50_000);
    setMonthlyCap(voice.settings.fishMonthlySpendLimitUsd || 5);
    void voice.refreshFishStatus();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose, voice.settings.fishDailyCharLimit, voice.settings.fishMonthlySpendLimitUsd, voice.refreshFishStatus]);

  if (!open) return null;

  const assistantTitle = (personality.assistantName.trim() || "J.A.R.V.I.S.").toUpperCase();

  const handlePreviewVoice = () => {
    const address = personality.userAddress.trim() || "sir";
    const name = personality.assistantName.trim() || "J.A.R.V.I.S.";
    void voice.speakText(
      `Good day, ${address}. ${name} voice calibration is complete. All deterministic household figures remain strictly under your control.`
    );
  };

  const handleTestConnection = async () => {
    setTestingConn(true);
    setTestMessage(null);
    const res = await voice.testFishConnection({
      model: voice.settings.fishModel,
      voiceId: voice.settings.fishVoiceId,
    });
    setTestingConn(false);
    setTestMessage({
      ok: res.connected,
      text: res.connected
        ? res.message || "Fish Audio connection verified."
        : res.error || "Fish Audio connection failed.",
    });
  };

  const handleLoadVoices = async () => {
    setLoadingVoices(true);
    await voice.fetchFishVoices();
    setLoadingVoices(false);
  };

  const handleSaveAll = async () => {
    const safeMonthly = Number.isFinite(Number(monthlyCap)) ? Math.max(0.5, Math.min(500, Number(monthlyCap))) : 5;
    const safeDaily = Number.isFinite(Number(dailyCap)) ? Math.max(1000, Math.min(2_000_000, Number(dailyCap))) : 50_000;
    setMonthlyCap(safeMonthly);
    setDailyCap(safeDaily);
    await voice.saveFishLimits(safeDaily, safeMonthly);
    voice.saveSettings();
    setSavedToast(true);
    window.setTimeout(() => setSavedToast(false), 2200);
  };

  const apiStatusLabel =
    voice.fishStatus === "connected"
      ? "Verified"
      : voice.fishStatus === "configured_unverified"
      ? "Not Verified"
      : voice.fishStatus === "error"
      ? "Error"
      : "Not Configured";

  const apiStatusClass =
    voice.fishStatus === "connected"
      ? "text-[#B6FF00]"
      : voice.fishStatus === "error"
      ? "text-[#FF355E]"
      : "text-[#FFD166]";

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-3 sm:p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="Voice Configuration"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="fortress-panel-bright corner-bracket flex w-full max-w-xl max-h-[90dvh] flex-col overflow-hidden rounded-lg p-4 sm:p-6">
        {/* Header matching J.A.R.V.I.S. | VOICE CONFIGURATION wireframe */}
        <div className="flex items-center justify-between gap-3 border-b-2 border-[#00D9FF]/45 pb-3 shrink-0">
          <div className="min-w-0">
            <h2 className="font-display text-sm sm:text-base font-bold tracking-[0.14em] uppercase text-[#EAF6FF] fortress-text-glow truncate">
              {assistantTitle} <span className="text-[#00D9FF]/70 mx-1">|</span> VOICE CONFIGURATION
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close voice configuration"
            className="rounded-md border border-[#00D9FF]/30 p-1.5 text-[#8194AA] hover:border-[#00D9FF] hover:text-[#EAF6FF] transition-colors cursor-pointer shrink-0"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Navigation Tabs */}
        <div className="mt-3 flex flex-nowrap overflow-x-auto sm:flex-wrap gap-1.5 border-b border-[#00D9FF]/15 pb-2.5 shrink-0" role="tablist">
          {(
            [
              { id: "voice", label: "Voice Configuration", icon: Volume2 },
              { id: "personality", label: "Personality", icon: SlidersHorizontal },
              { id: "privacy", label: "Briefings & Privacy", icon: Bell },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            const selected = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={selected}
                onClick={() => setActiveTab(tab.id)}
                className={`flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  selected
                    ? "border-[#00D9FF] bg-[#00D9FF]/15 text-[#EAF6FF]"
                    : "border-[#00D9FF]/20 bg-[#050A12]/60 text-[#8194AA] hover:border-[#00D9FF]/45 hover:text-[#EAF6FF]"
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {tab.label}
              </button>
            );
          })}
        </div>

        {/* Body */}
        <div className="mt-4 flex-1 overflow-y-auto pr-1 space-y-4">
          {activeTab === "voice" && (
            <div className="space-y-4">
              {/* Key-Value Identity & Status Block */}
              <div className="rounded-md border border-[#00D9FF]/25 bg-[#050A12]/80 divide-y divide-[#00D9FF]/12 px-3.5 sm:px-4">
                <div className="grid grid-cols-[118px_1fr] sm:grid-cols-[150px_1fr] items-center gap-3 py-2.5">
                  <span className="font-mono-num text-[11px] uppercase tracking-[0.14em] text-[#8194AA]">
                    Provider
                  </span>
                  <select
                    aria-label="Voice Provider"
                    value={voice.settings.engine}
                    onChange={(e) => voice.updateSettings({ engine: e.target.value as VoiceEngine })}
                    className="w-full rounded border border-[#00D9FF]/30 bg-[#081525] px-2.5 py-1.5 text-xs font-medium text-[#EAF6FF] focus:border-[#00D9FF] focus:outline-none"
                  >
                    <option value="fish-audio">Fish Audio</option>
                    <option value="gemini-live">Gemini Live Voice</option>
                    <option value="gemini-tts">Gemini TTS</option>
                    <option value="browser-fallback">Browser Speech (Local)</option>
                  </select>
                </div>

                <div className="grid grid-cols-[118px_1fr] sm:grid-cols-[150px_1fr] items-center gap-3 py-2.5">
                  <span className="font-mono-num text-[11px] uppercase tracking-[0.14em] text-[#8194AA]">
                    Model
                  </span>
                  {voice.settings.engine === "fish-audio" ? (
                    <select
                      aria-label="Voice Model"
                      value={voice.settings.fishModel}
                      onChange={(e) => voice.updateSettings({ fishModel: e.target.value as FishTtsModel })}
                      className="w-full rounded border border-[#00D9FF]/30 bg-[#081525] px-2.5 py-1.5 text-xs font-medium text-[#EAF6FF] focus:border-[#00D9FF] focus:outline-none"
                    >
                      {FISH_TTS_MODEL_OPTIONS.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.label}
                        </option>
                      ))}
                    </select>
                  ) : voice.settings.engine === "browser-fallback" ? (
                    <span className="font-mono-num text-xs text-[#EAF6FF]">Local Speech Synthesis</span>
                  ) : (
                    <select
                      aria-label="Gemini TTS Model"
                      value={voice.settings.ttsModel}
                      onChange={(e) =>
                        voice.updateSettings({
                          ttsModel: e.target.value as "gemini-3.8-flash-lite-tts" | "gemini-3.8-flash-tts",
                        })
                      }
                      className="w-full rounded border border-[#00D9FF]/30 bg-[#081525] px-2.5 py-1.5 text-xs font-medium text-[#EAF6FF] focus:border-[#00D9FF] focus:outline-none"
                    >
                      <option value="gemini-3.8-flash-lite-tts">Flash Lite TTS</option>
                      <option value="gemini-3.8-flash-tts">Flash TTS</option>
                    </select>
                  )}
                </div>

                <div className="grid grid-cols-[118px_1fr] sm:grid-cols-[150px_1fr] items-center gap-3 py-2.5">
                  <span className="font-mono-num text-[11px] uppercase tracking-[0.14em] text-[#8194AA]">
                    Voice
                  </span>
                  <div className="flex items-center gap-2 min-w-0">
                    {voice.settings.engine === "fish-audio" ? (
                      <>
                        <select
                          aria-label="Select Fish Audio Voice"
                          value={voice.settings.fishVoiceId}
                          onChange={(e) => voice.updateSettings({ fishVoiceId: e.target.value })}
                          className="min-w-0 flex-1 rounded border border-[#00D9FF]/30 bg-[#081525] px-2.5 py-1.5 text-xs text-[#EAF6FF] focus:border-[#00D9FF] focus:outline-none"
                        >
                          <option value="">Select Voice (Server Default)</option>
                          {voice.settings.fishVoiceId &&
                            !voice.fishVoices.some((v) => v.id === voice.settings.fishVoiceId) && (
                              <option value={voice.settings.fishVoiceId}>
                                Custom ID: {voice.settings.fishVoiceId.slice(0, 14)}…
                              </option>
                            )}
                          {voice.fishVoices.map((v) => (
                            <option key={v.id} value={v.id}>
                              {v.title} ({v.language || "en"})
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          disabled={loadingVoices}
                          onClick={() => void handleLoadVoices()}
                          title="Load available Fish Audio voices"
                          aria-label="Load available Fish Audio voices"
                          className="flex h-[30px] w-[30px] shrink-0 items-center justify-center rounded border border-[#00D9FF]/30 bg-[#081525] text-[#00D9FF] hover:border-[#00D9FF] disabled:opacity-50 cursor-pointer"
                        >
                          <RefreshCw className={`h-3.5 w-3.5 ${loadingVoices ? "animate-spin" : ""}`} />
                        </button>
                      </>
                    ) : voice.settings.engine === "browser-fallback" ? (
                      <select
                        aria-label="Select Browser Voice"
                        value={voice.settings.browserVoiceUri}
                        onChange={(e) => voice.updateSettings({ browserVoiceUri: e.target.value })}
                        className="w-full rounded border border-[#00D9FF]/30 bg-[#081525] px-2.5 py-1.5 text-xs text-[#EAF6FF]"
                      >
                        {voice.browserVoices.length === 0 ? (
                          <option value="">System Default Voice</option>
                        ) : (
                          voice.browserVoices.map((bv) => (
                            <option key={bv.uri} value={bv.uri}>
                              {bv.name} ({bv.lang})
                            </option>
                          ))
                        )}
                      </select>
                    ) : (
                      <select
                        aria-label="Select Gemini Voice"
                        value={voice.settings.voiceName}
                        onChange={(e) => voice.updateSettings({ voiceName: e.target.value })}
                        className="w-full rounded border border-[#00D9FF]/30 bg-[#081525] px-2.5 py-1.5 text-xs text-[#EAF6FF]"
                      >
                        {GEMINI_VOICE_OPTIONS.map((v) => (
                          <option key={v.id} value={v.id}>
                            {v.id} — {v.style}
                          </option>
                        ))}
                      </select>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-[118px_1fr] sm:grid-cols-[150px_1fr] items-center gap-3 py-2.5">
                  <span className="font-mono-num text-[11px] uppercase tracking-[0.14em] text-[#8194AA]">
                    Personality
                  </span>
                  <select
                    aria-label="Assistant Personality"
                    value={personality.preset}
                    onChange={(e) => voice.updatePersonality({ preset: e.target.value as PersonalityPreset })}
                    className="w-full rounded border border-[#00D9FF]/30 bg-[#081525] px-2.5 py-1.5 text-xs font-medium text-[#EAF6FF] focus:border-[#00D9FF] focus:outline-none"
                  >
                    {PERSONALITY_PRESETS.map((p) => (
                      <option key={p.id} value={p.id}>
                        {SHORT_PRESET_LABELS[p.id] || p.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="grid grid-cols-[118px_1fr] sm:grid-cols-[150px_1fr] items-center gap-3 py-2.5">
                  <span className="font-mono-num text-[11px] uppercase tracking-[0.14em] text-[#8194AA]">
                    API Status
                  </span>
                  <div className="flex items-center justify-between gap-2 min-w-0">
                    <span className={`font-mono-num text-xs font-semibold ${apiStatusClass}`}>
                      {apiStatusLabel}
                    </span>
                    <span className="font-mono-num text-[10px] text-[#8194AA] truncate">
                      {voice.fishStatusDetail}
                    </span>
                  </div>
                </div>
              </div>

              {voice.fishVoicesError && voice.settings.engine === "fish-audio" && (
                <div className="rounded border border-[#FFB020]/35 bg-[#FFB020]/8 px-3 py-1.5 text-[11px] text-[#FFD166]">
                  {voice.fishVoicesError}
                </div>
              )}

              {/* Sliders: Speaking Speed & Volume */}
              <div className="rounded-md border border-[#00D9FF]/20 bg-[#050A12]/65 p-3.5 space-y-3">
                <div className="grid grid-cols-[120px_1fr_48px] sm:grid-cols-[140px_1fr_52px] items-center gap-3">
                  <label htmlFor="jarvis-speed" className="text-xs sm:text-[13px] text-[#EAF6FF]">
                    Speaking Speed
                  </label>
                  <input
                    id="jarvis-speed"
                    type="range"
                    min={0.75}
                    max={1.4}
                    step={0.05}
                    value={voice.settings.playbackSpeed}
                    onChange={(e) => voice.updateSettings({ playbackSpeed: Number(e.target.value) })}
                    className="w-full accent-[#00D9FF] cursor-pointer"
                  />
                  <span className="font-mono-num text-xs font-semibold text-right text-[#EAF6FF]">
                    {voice.settings.playbackSpeed.toFixed(1)}x
                  </span>
                </div>

                <div className="grid grid-cols-[120px_1fr_48px] sm:grid-cols-[140px_1fr_52px] items-center gap-3">
                  <label htmlFor="jarvis-volume" className="text-xs sm:text-[13px] text-[#EAF6FF]">
                    Volume
                  </label>
                  <input
                    id="jarvis-volume"
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={voice.settings.volume}
                    onChange={(e) => voice.updateSettings({ volume: Number(e.target.value) })}
                    className="w-full accent-[#00D9FF] cursor-pointer"
                  />
                  <span className="font-mono-num text-xs font-semibold text-right text-[#EAF6FF]">
                    {Math.round(voice.settings.volume * 100)}%
                  </span>
                </div>
              </div>

              {/* Primary Voice Toggles */}
              <div className="rounded-md border border-[#00D9FF]/20 bg-[#050A12]/65 px-3.5 sm:px-4 py-2 divide-y divide-[#00D9FF]/10">
                <ConfigToggleRow
                  label="Speak Responses"
                  enabled={voice.settings.speakResponses}
                  activeTone="cyan"
                  onToggle={() => voice.updateSettings({ speakResponses: !voice.settings.speakResponses })}
                />
                <ConfigToggleRow
                  label="Push-to-Talk"
                  enabled={voice.settings.pushToTalk}
                  activeTone="cyan"
                  onToggle={() => voice.updateSettings({ pushToTalk: !voice.settings.pushToTalk })}
                />
                <ConfigToggleRow
                  label="Continuous Conversation"
                  subtitle="Resets to OFF on page reload"
                  enabled={voice.settings.continuousConversation}
                  activeTone="amber"
                  onToggle={() =>
                    voice.updateSettings({
                      continuousConversation: !voice.settings.continuousConversation,
                    })
                  }
                />
                <ConfigToggleRow
                  label="Wake Word"
                  subtitle="Local-only · Resets to OFF on page reload"
                  enabled={voice.settings.wakeWordEnabled}
                  activeTone="amber"
                  onToggle={() =>
                    voice.updateSettings({ wakeWordEnabled: !voice.settings.wakeWordEnabled })
                  }
                />
                <ConfigToggleRow
                  label="Financial Data Sharing"
                  subtitle="Send dollar figures & account text to cloud TTS without per-reply prompt"
                  enabled={voice.settings.allowSensitiveCloudTts}
                  activeTone="amber"
                  onToggle={() =>
                    voice.updateSettings({
                      allowSensitiveCloudTts: !voice.settings.allowSensitiveCloudTts,
                    })
                  }
                />
              </div>

              {/* Monthly Voice Budget */}
              <div className="flex items-center justify-between gap-3 rounded-md border border-[#00D9FF]/25 bg-[#050A12]/75 px-3.5 sm:px-4 py-2.5">
                <div className="min-w-0">
                  <label htmlFor="monthly-voice-budget" className="block text-xs sm:text-[13px] font-medium text-[#EAF6FF]">
                    Monthly Voice Budget
                  </label>
                  <div className="font-mono-num text-[10px] text-[#8194AA]">
                    Est. month-to-date: ${(voice.fishUsage?.estimatedCostUsdMonth ?? 0).toFixed(4)}
                  </div>
                </div>
                <div className="flex items-center gap-1 rounded border border-[#00D9FF]/35 bg-[#081525] px-2.5 py-1.5">
                  <span className="font-mono-num text-xs text-[#FFD166]">$</span>
                  <input
                    id="monthly-voice-budget"
                    type="number"
                    min={0.5}
                    max={500}
                    step={0.5}
                    value={monthlyCap}
                    onChange={(e) => setMonthlyCap(Number(e.target.value))}
                    onBlur={() => {
                      const clean = Number.isFinite(Number(monthlyCap))
                        ? Math.max(0.5, Math.min(500, Number(monthlyCap)))
                        : 5;
                      setMonthlyCap(clean);
                    }}
                    className="w-16 bg-transparent text-right font-mono-num text-xs font-semibold text-[#EAF6FF] focus:outline-none"
                  />
                </div>
              </div>

              {/* 2×2 Wireframe Action Buttons */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                <button
                  type="button"
                  disabled={testingConn}
                  onClick={() => void handleTestConnection()}
                  className="fortress-chamfer rounded-sm border border-[#FFD166]/65 bg-[#FFD166]/10 px-4 py-2.5 font-display text-[11px] font-bold tracking-[0.12em] uppercase text-[#FFD166] hover:bg-[#FFD166]/20 disabled:opacity-50 transition-colors cursor-pointer"
                >
                  {testingConn ? "TESTING…" : "TEST CONNECTION"}
                </button>
                <button
                  type="button"
                  onClick={handlePreviewVoice}
                  className="fortress-chamfer rounded-sm border border-[#00D9FF]/70 bg-[#00D9FF]/12 px-4 py-2.5 font-display text-[11px] font-bold tracking-[0.12em] uppercase text-[#EAF6FF] hover:bg-[#00D9FF]/22 transition-colors cursor-pointer"
                >
                  PREVIEW VOICE
                </button>
                <button
                  type="button"
                  onClick={() => void handleSaveAll()}
                  className="fortress-chamfer rounded-sm border border-[#B6FF00]/75 bg-[#B6FF00]/14 px-4 py-2.5 font-display text-[11px] font-bold tracking-[0.12em] uppercase text-[#B6FF00] hover:bg-[#B6FF00]/24 transition-colors cursor-pointer"
                >
                  {savedToast ? "SETTINGS SAVED" : "SAVE SETTINGS"}
                </button>
                <button
                  type="button"
                  onClick={() => voice.stop()}
                  className="fortress-chamfer flex items-center justify-center gap-1.5 rounded-sm border border-[#FF355E]/70 bg-[#FF355E]/12 px-4 py-2.5 font-display text-[11px] font-bold tracking-[0.12em] uppercase text-[#FF355E] hover:bg-[#FF355E]/22 transition-colors cursor-pointer"
                >
                  <Square className="h-3 w-3 fill-current" />
                  STOP AUDIO
                </button>
              </div>

              {testMessage && (
                <div
                  className={`rounded border px-3 py-2 text-[11px] ${
                    testMessage.ok
                      ? "border-[#B6FF00]/45 bg-[#B6FF00]/10 text-[#B6FF00]"
                      : "border-[#FF355E]/45 bg-[#FF355E]/10 text-[#FF355E]"
                  }`}
                >
                  {testMessage.text}
                </div>
              )}

              {/* Collapsible Advanced Settings (preserves every existing control cleanly) */}
              <div className="border-t border-[#00D9FF]/15 pt-2">
                <button
                  type="button"
                  onClick={() => setShowAdvanced((v) => !v)}
                  aria-expanded={showAdvanced}
                  className="flex w-full items-center justify-between py-1.5 text-[11px] font-mono-num uppercase tracking-[0.12em] text-[#8194AA] hover:text-[#00D9FF] cursor-pointer"
                >
                  <span>Advanced Audio &amp; Fallback Options</span>
                  {showAdvanced ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                </button>

                {showAdvanced && (
                  <div className="mt-2.5 grid grid-cols-1 sm:grid-cols-2 gap-3 rounded-md border border-[#00D9FF]/20 bg-[#050A12]/70 p-3.5">
                    <div className="sm:col-span-2">
                      <label className="block text-[11px] text-[#8194AA] mb-1">
                        Fish Voice Reference ID (optional override for FISH_VOICE_ID)
                      </label>
                      <input
                        type="text"
                        value={voice.settings.fishVoiceId}
                        onChange={(e) => voice.updateSettings({ fishVoiceId: e.target.value.trim() })}
                        placeholder="e.g., 933563129e564b19a115bedd57b7406a"
                        className="w-full rounded border border-[#00D9FF]/30 bg-[#081525] px-2.5 py-1.5 font-mono-num text-[11px] text-[#EAF6FF]"
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] text-[#8194AA] mb-1">
                        Daily Character Cap (Today: {(voice.fishUsage?.charsToday ?? 0).toLocaleString()})
                      </label>
                      <input
                        type="number"
                        min={1000}
                        max={2000000}
                        step={1000}
                        value={dailyCap}
                        onChange={(e) => setDailyCap(Number(e.target.value) || 50_000)}
                        className="w-full rounded border border-[#00D9FF]/30 bg-[#081525] px-2.5 py-1.5 font-mono-num text-xs text-[#EAF6FF]"
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] text-[#8194AA] mb-1">
                        Processing Scope
                      </label>
                      <select
                        value={voice.settings.processingScope}
                        onChange={(e) =>
                          voice.updateSettings({
                            processingScope: e.target.value as "local-only" | "authorized-external",
                          })
                        }
                        className="w-full rounded border border-[#00D9FF]/30 bg-[#081525] px-2.5 py-1.5 text-xs text-[#EAF6FF]"
                      >
                        <option value="authorized-external">Authorized External API</option>
                        <option value="local-only">Local-Only (Block Cloud)</option>
                      </select>
                    </div>

                    <div>
                      <label className="block text-[11px] text-[#8194AA] mb-1">
                        Interrupt Behavior
                      </label>
                      <select
                        value={voice.settings.interruptBehavior}
                        onChange={(e) =>
                          voice.updateSettings({
                            interruptBehavior: e.target.value as "stop-and-listen" | "stop-only",
                          })
                        }
                        className="w-full rounded border border-[#00D9FF]/30 bg-[#081525] px-2.5 py-1.5 text-xs text-[#EAF6FF]"
                      >
                        <option value="stop-and-listen">Stop &amp; Keep Listening</option>
                        <option value="stop-only">Stop Playback Only</option>
                      </select>
                    </div>

                    <div>
                      <label className="block text-[11px] text-[#8194AA] mb-1">
                        Preferred Accent
                      </label>
                      <select
                        value={voice.settings.language}
                        onChange={(e) =>
                          voice.updateSettings({ language: e.target.value as "en-GB" | "en-US" })
                        }
                        className="w-full rounded border border-[#00D9FF]/30 bg-[#081525] px-2.5 py-1.5 text-xs text-[#EAF6FF]"
                      >
                        <option value="en-GB">en-GB (British)</option>
                        <option value="en-US">en-US (US)</option>
                      </select>
                    </div>

                    <div className="sm:col-span-2">
                      <div className="flex items-center justify-between mb-1">
                        <label className="flex items-center gap-1.5 text-[11px] text-[#8194AA]">
                          <Mic className="h-3 w-3 text-[#00D9FF]" />
                          Microphone Input
                        </label>
                        <button
                          type="button"
                          onClick={() => voice.refreshDevices()}
                          className="text-[10px] text-[#00D9FF] hover:text-[#EAF6FF] cursor-pointer"
                        >
                          Refresh
                        </button>
                      </div>
                      <select
                        value={voice.settings.micDeviceId}
                        onChange={(e) => voice.updateSettings({ micDeviceId: e.target.value })}
                        className="w-full rounded border border-[#00D9FF]/30 bg-[#081525] px-2.5 py-1.5 text-xs text-[#EAF6FF]"
                      >
                        <option value="">System Default Microphone</option>
                        {voice.microphones.map((m) => (
                          <option key={m.deviceId} value={m.deviceId}>
                            {m.label}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="sm:col-span-2 flex items-center justify-between gap-2 text-[11px] text-[#8194AA]">
                      <span>Master Voice System</span>
                      <button
                        type="button"
                        onClick={() => voice.updateSettings({ voiceEnabled: !voice.settings.voiceEnabled })}
                        className={`rounded border px-2.5 py-1 font-mono-num font-bold cursor-pointer ${
                          voice.settings.voiceEnabled
                            ? "border-[#B6FF00]/65 bg-[#B6FF00]/12 text-[#B6FF00]"
                            : "border-[#FF355E]/50 bg-[#FF355E]/10 text-[#FF355E]"
                        }`}
                      >
                        {voice.settings.voiceEnabled ? "ENABLED" : "DISABLED"}
                      </button>
                    </div>

                    <p className="sm:col-span-2 text-[10px] text-[#8194AA]">
                      Credentials remain strictly server-side via environment variables (`FISH_API_KEY` — never stored in browser storage).
                    </p>
                  </div>
                )}
              </div>
            </div>
          )}

          {activeTab === "personality" && (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-[#8194AA] mb-1.5">
                    Assistant Name
                  </label>
                  <input
                    type="text"
                    maxLength={24}
                    value={personality.assistantName}
                    onChange={(e) => voice.updatePersonality({ assistantName: e.target.value })}
                    placeholder="J.A.R.V.I.S."
                    className="w-full rounded-md border border-[#00D9FF]/35 bg-[#050A12] px-3 py-2 text-sm text-[#EAF6FF] focus:border-[#00D9FF] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#8194AA] mb-1.5">
                    Preferred User Address
                  </label>
                  <input
                    type="text"
                    maxLength={24}
                    value={personality.userAddress}
                    onChange={(e) => voice.updatePersonality({ userAddress: e.target.value })}
                    placeholder="sir"
                    className="w-full rounded-md border border-[#00D9FF]/35 bg-[#050A12] px-3 py-2 text-sm text-[#EAF6FF] focus:border-[#00D9FF] focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-[#8194AA] mb-1.5">
                  Personality Preset
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {PERSONALITY_PRESETS.map((preset) => {
                    const active = personality.preset === preset.id;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => voice.updatePersonality({ preset: preset.id as PersonalityPreset })}
                        className={`rounded-md border px-3 py-2 text-left transition-colors cursor-pointer ${
                          active
                            ? "border-[#00D9FF] bg-[#00D9FF]/15 text-[#EAF6FF]"
                            : "border-[#00D9FF]/20 bg-[#050A12]/60 text-[#8194AA] hover:border-[#00D9FF]/45 hover:text-[#EAF6FF]"
                        }`}
                      >
                        <div className="text-xs font-semibold">{preset.label}</div>
                        <div className="text-[11px] opacity-80 mt-0.5">{preset.description}</div>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-[#8194AA] mb-1.5">
                    Response Length
                  </label>
                  <select
                    value={personality.responseLength}
                    onChange={(e) =>
                      voice.updatePersonality({
                        responseLength: e.target.value as PersonalityConfig["responseLength"],
                      })
                    }
                    className="w-full rounded-md border border-[#00D9FF]/35 bg-[#050A12] px-3 py-2 text-xs text-[#EAF6FF]"
                  >
                    <option value="concise">Concise (Voice-First)</option>
                    <option value="balanced">Balanced</option>
                    <option value="detailed">Detailed</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#8194AA] mb-1.5">
                    Humor / Dry Wit
                  </label>
                  <select
                    value={personality.humorLevel}
                    onChange={(e) =>
                      voice.updatePersonality({
                        humorLevel: e.target.value as PersonalityConfig["humorLevel"],
                      })
                    }
                    className="w-full rounded-md border border-[#00D9FF]/35 bg-[#050A12] px-3 py-2 text-xs text-[#EAF6FF]"
                  >
                    <option value="off">Off (Strictly Formal)</option>
                    <option value="subtle">Subtle Dry Wit</option>
                    <option value="witty">Measured Wit</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#8194AA] mb-1.5">
                    Coaching Intensity
                  </label>
                  <select
                    value={personality.coachingIntensity}
                    onChange={(e) =>
                      voice.updatePersonality({
                        coachingIntensity: e.target.value as PersonalityConfig["coachingIntensity"],
                      })
                    }
                    className="w-full rounded-md border border-[#00D9FF]/35 bg-[#050A12] px-3 py-2 text-xs text-[#EAF6FF]"
                  >
                    <option value="gentle">Gentle</option>
                    <option value="balanced">Balanced</option>
                    <option value="direct">Direct</option>
                  </select>
                </div>
              </div>

              <p className="rounded-md border border-[#00D9FF]/20 bg-[#050A12]/70 p-2.5 text-[11px] text-[#8194AA]">
                Safety boundary: Personality settings tune tone and pacing only. Server-side financial accuracy,
                approval gating, prompt-injection defense, and no-autonomous-transactions rules cannot be overridden.
              </p>
            </>
          )}

          {activeTab === "privacy" && (
            <>
              <div className="space-y-2.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-[#EAF6FF]">Proactive Briefings &amp; Greeting</span>
                  <span className="font-mono-num text-[10px] text-[#8194AA]">ON-DEMAND</span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                  <button
                    type="button"
                    onClick={() =>
                      voice.updatePersonality({ proactiveBriefings: !personality.proactiveBriefings })
                    }
                    className={`rounded-md border px-3 py-2 font-medium cursor-pointer ${
                      personality.proactiveBriefings
                        ? "border-[#00D9FF] bg-[#00D9FF]/15 text-[#EAF6FF]"
                        : "border-[#00D9FF]/25 bg-[#050A12] text-[#8194AA]"
                    }`}
                  >
                    Briefing Summaries: {personality.proactiveBriefings ? "ON" : "OFF"}
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      voice.updatePersonality({
                        autoGreetingEnabled: !personality.autoGreetingEnabled,
                      })
                    }
                    className={`rounded-md border px-3 py-2 font-medium cursor-pointer ${
                      personality.autoGreetingEnabled
                        ? "border-[#FFD166] bg-[#FFD166]/15 text-[#FFD166]"
                        : "border-[#00D9FF]/25 bg-[#050A12] text-[#8194AA]"
                    }`}
                  >
                    Auto Spoken Greeting: {personality.autoGreetingEnabled ? "ON" : "OFF"}
                  </button>
                </div>
              </div>

              <div>
                <div className="text-xs font-medium text-[#8194AA] mb-2">
                  Briefing Topics
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {BRIEFING_TOPIC_OPTIONS.map((t) => {
                    const enabled = personality.briefingTopics[t.key];
                    return (
                      <button
                        key={t.key}
                        type="button"
                        onClick={() =>
                          voice.updatePersonality({
                            briefingTopics: {
                              ...personality.briefingTopics,
                              [t.key]: !enabled,
                            },
                          })
                        }
                        className={`rounded-md border px-3 py-2 text-left text-xs transition-colors cursor-pointer ${
                          enabled
                            ? "border-[#00D9FF]/60 bg-[#00D9FF]/12 text-[#EAF6FF]"
                            : "border-[#00D9FF]/18 bg-[#050A12]/60 text-[#8194AA]"
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          <span className="font-medium">{t.label}</span>
                          <span className="font-mono-num text-[10px]">
                            {enabled ? "ON" : "OFF"}
                          </span>
                        </div>
                        <div className="text-[10px] opacity-80 mt-0.5">{t.desc}</div>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 border-t border-[#00D9FF]/15 pt-4 text-xs">
                <button
                  type="button"
                  onClick={() =>
                    voice.updateSettings({
                      transcriptRetention: !voice.settings.transcriptRetention,
                    })
                  }
                  className={`rounded-md border px-3 py-2 font-medium cursor-pointer ${
                    voice.settings.transcriptRetention
                      ? "border-[#00D9FF]/55 bg-[#00D9FF]/12 text-[#EAF6FF]"
                      : "border-[#8B5CF6]/55 bg-[#8B5CF6]/15 text-[#EAF6FF]"
                  }`}
                >
                  Transcript Retention: {voice.settings.transcriptRetention ? "ON" : "OFF"}
                </button>
                <button
                  type="button"
                  onClick={() =>
                    voice.updateSettings({
                      micConsentGranted: !voice.settings.micConsentGranted,
                    })
                  }
                  className={`flex items-center justify-center gap-1.5 rounded-md border px-3 py-2 font-medium cursor-pointer ${
                    voice.settings.micConsentGranted
                      ? "border-[#B6FF00]/55 bg-[#B6FF00]/12 text-[#B6FF00]"
                      : "border-[#FFB020]/55 bg-[#050A12] text-[#FFB020]"
                  }`}
                >
                  <ShieldCheck className="h-3.5 w-3.5" />
                  Mic Consent: {voice.settings.micConsentGranted ? "GRANTED" : "REQUIRED"}
                </button>
                <button
                  type="button"
                  onClick={() => voice.updateSettings({ privacyMode: !voice.settings.privacyMode })}
                  className={`sm:col-span-2 flex items-center justify-center gap-1.5 rounded-md border px-3 py-2 font-medium cursor-pointer ${
                    voice.settings.privacyMode
                      ? "border-[#8B5CF6] bg-[#8B5CF6]/20 text-[#EAF6FF]"
                      : "border-[#00D9FF]/25 bg-[#050A12] text-[#8194AA]"
                  }`}
                >
                  {voice.settings.privacyMode ? (
                    <EyeOff className="h-3.5 w-3.5" />
                  ) : (
                    <Eye className="h-3.5 w-3.5" />
                  )}
                  Privacy Mode:{" "}
                  {voice.settings.privacyMode ? "MASKED (local TTS / text only)" : "VISIBLE"}
                </button>
              </div>
              <p className="text-[10px] text-[#8194AA]">
                Wake-word and continuous listening always reset to OFF on page reload. Private Mode blocks Fish Audio cloud speech and uses local browser speech or text-only fallback.
              </p>
            </>
          )}
        </div>

        {/* Minimal Footer */}
        <div className="mt-4 flex items-center justify-between gap-3 border-t border-[#00D9FF]/20 pt-3 shrink-0">
          <div className="min-w-0">
            <div className="text-[11px] text-[#8194AA] truncate">
              State:{" "}
              <span className="font-mono-num text-[#00D9FF]">
                {formatVoiceStateLabel(voice.state)}
              </span>{" "}
              — {voice.statusMessage}
            </div>
            <div className="text-[10px] text-[#8194AA]/80 truncate">
              Saved settings sync automatically across desktop, tablet &amp; mobile (mic consent stays per-device).
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded border border-[#00D9FF]/45 px-3.5 py-1.5 text-xs font-medium text-[#EAF6FF] hover:bg-[#00D9FF]/15 transition-colors cursor-pointer shrink-0"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
