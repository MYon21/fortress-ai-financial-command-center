import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  AlertTriangle,
  Eye,
  EyeOff,
  Menu,
  Mic,
  MicOff,
  Search,
  Shield,
  ShieldAlert,
  SlidersHorizontal,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import { IS_VERCEL_DEMO_MODE } from "../config/appMode";
import { PRIMARY_HEADER_TABS, WORKSPACES } from "../config/workspaces";
import { useFinance } from "../context/FinanceContext";
import { useVoice } from "../context/VoiceContext";
import type { WorkspaceId } from "../types/finance";
import { VoiceSettingsModal } from "./VoiceSettingsModal";

interface SearchHit {
  id: string;
  label: string;
  meta: string;
  workspace: WorkspaceId;
  kind: "Workspace" | "Task" | "Transaction" | "Alert";
}

export function AppShell({ children }: { children: ReactNode }) {
  const {
    state,
    serverStatus,
    dataMode,
    activeWorkspace,
    setActiveWorkspace,
    voiceSettingsOpen,
    setVoiceSettingsOpen,
    setEmergencyStop,
    notice,
  } = useFinance();
  const voice = useVoice();

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const [confirmResumeOpen, setConfirmResumeOpen] = useState(false);
  const [clock, setClock] = useState(() => new Date());
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const searchWrapRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const id = window.setInterval(() => setClock(new Date()), 1000);
    return () => window.clearInterval(id);
  }, []);

  // Global keyboard shortcuts: Escape closes overlays; "/" focuses global search
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setDrawerOpen(false);
        setSearchOpen(false);
        setConfirmResumeOpen(false);
        if (voice.micConsentPromptOpen) voice.setMicConsentPromptOpen(false);
        if (voice.pendingCloudConsent) voice.dismissCloudConsent();
        return;
      }
      if (e.key === "/" && !e.metaKey && !e.ctrlKey && !e.altKey) {
        const tag = (document.activeElement?.tagName || "").toLowerCase();
        if (tag !== "input" && tag !== "textarea" && tag !== "select") {
          e.preventDefault();
          searchInputRef.current?.focus();
          setSearchOpen(true);
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [voice]);

  // Close search dropdown on outside pointer click
  useEffect(() => {
    if (!searchOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (searchWrapRef.current && !searchWrapRef.current.contains(e.target as Node)) {
        setSearchOpen(false);
      }
    };
    document.addEventListener("mousedown", onPointerDown);
    return () => document.removeEventListener("mousedown", onPointerDown);
  }, [searchOpen]);

  const searchResults = useMemo<SearchHit[]>(() => {
    const q = searchQuery.trim().toLowerCase();
    const wsHits: SearchHit[] = WORKSPACES.filter(
      (w) => !q || w.label.toLowerCase().includes(q) || w.description.toLowerCase().includes(q) || w.group.toLowerCase().includes(q)
    )
      .slice(0, q ? 5 : 6)
      .map((w) => ({
        id: `ws-${w.id}`,
        label: w.label,
        meta: w.description,
        workspace: w.id,
        kind: "Workspace",
      }));

    if (!q) return wsHits;

    const taskHits: SearchHit[] = state.kanbanTasks
      .filter((t) => t.title.toLowerCase().includes(q) || t.category.toLowerCase().includes(q))
      .slice(0, 3)
      .map((t) => ({
        id: `task-${t.id}`,
        label: t.title,
        meta: `${t.column} · ${t.priority} priority`,
        workspace: "kanban",
        kind: "Task",
      }));

    const txHits: SearchHit[] = state.transactions
      .filter((tx) => tx.merchant.toLowerCase().includes(q) || tx.category.toLowerCase().includes(q))
      .slice(0, 3)
      .map((tx) => ({
        id: `tx-${tx.id}`,
        label: tx.merchant,
        meta: `${tx.category} · ${tx.date}`,
        workspace: "transactions",
        kind: "Transaction",
      }));

    const alertHits: SearchHit[] = state.riskAlerts
      .filter((a) => !a.resolved && (a.title.toLowerCase().includes(q) || a.detail.toLowerCase().includes(q)))
      .slice(0, 2)
      .map((a) => ({
        id: `alert-${a.id}`,
        label: a.title,
        meta: a.severity.toUpperCase(),
        workspace: a.recommendedWorkspace,
        kind: "Alert",
      }));

    return [...wsHits, ...taskHits, ...txHits, ...alertHits];
  }, [searchQuery, state.kanbanTasks, state.transactions, state.riskAlerts]);

  const handleSelectSearchHit = (hit: SearchHit) => {
    setActiveWorkspace(hit.workspace);
    setSearchQuery("");
    setSearchOpen(false);
    searchInputRef.current?.blur();
  };

  const openAlertsCount = state.riskAlerts.filter((a) => !a.resolved).length;
  const pendingApprovalsCount = state.approvals.filter((a) => a.status === "pending").length;
  const totalNotifications = openAlertsCount + pendingApprovalsCount;
  const currentWs = WORKSPACES.find((w) => w.id === activeWorkspace) || WORKSPACES[0];

  const isLive = voice.state === "listening" || voice.state === "speaking" || voice.state === "connecting";

  const groupedWorkspaces = (["Core", "Planning", "Wealth", "Intelligence"] as const).map((group) => ({
    group,
    items: WORKSPACES.filter((w) => w.group === group),
  }));

  const statusLabel = state.emergencyStopActive
    ? "STOPPED"
    : dataMode === "python-sqlite"
    ? "LIVE SQLITE"
    : serverStatus?.geminiConfigured
    ? "DEMO · LIVE AI"
    : "DEMO FIXTURE";

  const statusDotClass = state.emergencyStopActive
    ? "bg-[#FF355E]"
    : dataMode === "python-sqlite" || serverStatus?.geminiConfigured
    ? "bg-[#B6FF00]"
    : "bg-[#FFB020]";

  const handleEmergencyButton = () => {
    if (state.emergencyStopActive) {
      setConfirmResumeOpen(true);
    } else {
      setEmergencyStop(true);
      voice.stop();
    }
  };

  return (
    <div className="fortress-grid-bg min-h-[100dvh] flex flex-col text-[#EAF6FF]">
      {IS_VERCEL_DEMO_MODE && (
        <div className="bg-[#FFD166]/15 border-b border-[#FFD166]/45 px-3 py-1.5 text-center font-mono-num text-[11px] text-[#FFD166]">
          PORTFOLIO DEMO MODE — Fictional household data only · Live backend, SQLite, Hermes, and private documents are disabled.
        </div>
      )}

      {/* Clean 2-Row Sticky Header */}
      <header className="sticky top-0 z-30 border-b border-[#00D9FF]/30 bg-[#050A12]/95 backdrop-blur-md pt-[env(safe-area-inset-top)]">
        {/* Row 1: Brand + Global Search + Status + Profile */}
        <div className="mx-auto flex min-h-14 max-w-[1680px] items-center justify-between gap-2 sm:gap-3 px-3 sm:px-5 py-2">
          {/* Left: Drawer trigger + Brand Crest */}
          <div className="flex items-center gap-2.5 min-w-0 shrink-0">
            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              aria-label="Open all 20 workspaces menu"
              className="flex h-9 w-9 items-center justify-center rounded-md border border-[#00D9FF]/40 bg-[#081525] text-[#00D9FF] hover:border-[#00D9FF] hover:bg-[#00D9FF]/15 transition-colors cursor-pointer shrink-0"
            >
              <Menu className="h-4.5 w-4.5" />
            </button>

            <button
              type="button"
              onClick={() => setActiveWorkspace("command-center")}
              className="flex items-center gap-2.5 text-left cursor-pointer shrink-0"
            >
              <div className="flex h-9 w-9 items-center justify-center rounded-full border border-[#37DDF5]/80 bg-[#080D17] shadow-[0_0_12px_rgba(55,221,245,0.25)] shrink-0 overflow-hidden">
                <img
                  src="/assets/aistudio/Fortress_Financial_OS_Emblem_8d6842c1.png"
                  alt="Fortress Financial Emblem"
                  className="h-full w-full object-cover"
                />
              </div>
              <div className="leading-tight hidden sm:block">
                <div className="flex items-center gap-2">
                  <span className="font-display text-sm font-bold tracking-[0.15em] text-[#F7F8FB] fortress-text-glow whitespace-nowrap">
                    FORTRESS FINANCIAL
                  </span>
                  <span className="rounded bg-[#37DDF5]/15 px-1.5 py-0.5 font-mono-num text-[9px] font-semibold text-[#37DDF5] tracking-wider">
                    FINANCIAL OS
                  </span>
                </div>
                <div className="font-mono-num text-[9px] tracking-[0.16em] text-[#B8FF00] mt-0.5 whitespace-nowrap">
                  PLAN • BUILD • PROTECT • GROW
                </div>
              </div>
            </button>
          </div>

          {/* Center: Global Search */}
          <div ref={searchWrapRef} className="relative flex-1 min-w-0 max-w-md mx-1 sm:mx-3">
            <Search className="pointer-events-none h-3.5 w-3.5 text-[#8194AA] absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              ref={searchInputRef}
              type="search"
              value={searchQuery}
              onFocus={() => setSearchOpen(true)}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setSearchOpen(true);
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" && searchResults.length > 0) {
                  e.preventDefault();
                  handleSelectSearchHit(searchResults[0]);
                }
              }}
              placeholder="Search workspaces, tasks, bills..."
              aria-label="Global search across workspaces, tasks, transactions, and alerts"
              className="w-full rounded-md border border-[#00D9FF]/30 bg-[#081525]/90 pl-8 pr-3 py-1.5 text-xs text-[#EAF6FF] placeholder:text-[#8194AA]/80 focus:border-[#00D9FF]"
            />

            {searchOpen && (
              <div
                role="listbox"
                aria-label="Global search results"
                className="absolute left-0 right-0 top-full mt-1.5 z-50 max-h-80 overflow-y-auto rounded-lg border border-[#00D9FF]/45 bg-[#050A12]/98 p-1.5 shadow-[0_12px_32px_rgba(0,0,0,0.65)]"
              >
                {searchResults.length === 0 ? (
                  <div className="px-3 py-3 text-xs text-[#8194AA]">No matching workspaces or records.</div>
                ) : (
                  searchResults.map((hit) => (
                    <button
                      key={hit.id}
                      type="button"
                      role="option"
                      aria-selected="false"
                      onClick={() => handleSelectSearchHit(hit)}
                      className="flex w-full items-center justify-between gap-2 rounded-md px-2.5 py-2 text-left text-xs hover:bg-[#00D9FF]/12 transition-colors cursor-pointer"
                    >
                      <div className="min-w-0">
                        <div className="font-medium text-[#EAF6FF] truncate">{hit.label}</div>
                        <div className="text-[10px] text-[#8194AA] truncate">{hit.meta}</div>
                      </div>
                      <span className="font-mono-num text-[9px] uppercase tracking-wider text-[#00D9FF] shrink-0">
                        {hit.kind}
                      </span>
                    </button>
                  ))
                )}
              </div>
            )}
          </div>

          {/* Right: Status + Alerts + Voice Settings + Profile */}
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <div className="hidden lg:flex items-center gap-2 rounded-md border border-[#00D9FF]/30 bg-[#081525]/85 px-2.5 py-1.5">
              <span className={`h-2 w-2 rounded-full ${statusDotClass}`} />
              <span className="font-mono-num text-[10px] tracking-wider uppercase text-[#EAF6FF] whitespace-nowrap">
                {statusLabel}
              </span>
            </div>

            <button
              type="button"
              onClick={() => setActiveWorkspace("approvals")}
              aria-label={`View alerts and approvals (${totalNotifications} open)`}
              className="relative flex h-9 w-9 items-center justify-center rounded-md border border-[#00D9FF]/30 bg-[#081525] text-[#EAF6FF] hover:border-[#00D9FF] cursor-pointer"
            >
              <AlertTriangle className="h-4 w-4 text-[#FFD166]" />
              {totalNotifications > 0 && (
                <span className="absolute -right-1 -top-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[#FF355E] px-1 font-mono-num text-[9px] font-bold text-white">
                  {totalNotifications}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => setVoiceSettingsOpen(true)}
              aria-label="Open voice settings"
              className="flex h-9 w-9 items-center justify-center rounded-md border border-[#00D9FF]/30 bg-[#081525] text-[#00D9FF] hover:border-[#00D9FF] cursor-pointer"
            >
              <SlidersHorizontal className="h-4 w-4" />
            </button>

            <button
              type="button"
              onClick={() => setActiveWorkspace("settings")}
              aria-label="Open household profile and settings"
              className="hidden sm:flex items-center gap-2 rounded-md border border-[#00D9FF]/30 bg-[#081525] px-2 py-1.5 text-left hover:border-[#00D9FF] cursor-pointer"
            >
              <div className="flex h-6 w-6 items-center justify-center rounded-full bg-[#007BFF]/25 border border-[#00D9FF]/60 font-display text-[10px] font-bold text-[#EAF6FF]">
                FF
              </div>
              <span className="hidden xl:inline text-xs font-medium text-[#EAF6FF] whitespace-nowrap">
                {dataMode === "python-sqlite" ? state.householdName : "Fortress Family"}
              </span>
            </button>
          </div>
        </div>

        {/* Row 2: Responsive Primary Navigation Bar (always accessible on mobile, tablet, desktop) */}
        <nav
          aria-label="Primary workspaces"
          className="border-t border-[#00D9FF]/18 bg-[#081525]/75"
        >
          <div className="mx-auto flex max-w-[1680px] items-center justify-between gap-2 px-3 sm:px-5 py-1.5">
            <div className="flex items-center gap-1.5 overflow-x-auto max-w-full py-0.5">
              {PRIMARY_HEADER_TABS.map((id) => {
                const ws = WORKSPACES.find((w) => w.id === id)!;
                const active = activeWorkspace === id;
                return (
                  <button
                    key={id}
                    type="button"
                    aria-current={active ? "page" : undefined}
                    onClick={() => setActiveWorkspace(id)}
                    className={`fortress-chamfer px-3 sm:px-4 py-1.5 font-display text-[10px] sm:text-[11px] font-semibold tracking-[0.11em] uppercase transition-all whitespace-nowrap shrink-0 cursor-pointer ${
                      active
                        ? "fortress-tab-active"
                        : "border border-[#00D9FF]/22 bg-[#050A12]/70 text-[#8194AA] hover:border-[#00D9FF]/55 hover:text-[#EAF6FF]"
                    }`}
                  >
                    {id === "command-center" ? "Command Center" : ws.shortLabel}
                  </button>
                );
              })}
            </div>

            <div className="hidden md:flex items-center gap-2 text-[11px] shrink-0">
              {activeWorkspace !== "command-center" && (
                <span className="text-[#8194AA] truncate max-w-[220px]">
                  Active: <strong className="text-[#EAF6FF] font-medium">{currentWs.label}</strong>
                </span>
              )}
              <span
                className={`font-mono-num text-[10px] uppercase tracking-wider whitespace-nowrap ${
                  dataMode === "python-sqlite" ? "text-[#B6FF00]" : "text-[#FFD166]"
                }`}
              >
                {dataMode === "python-sqlite" ? "Live SQLite" : "Demo Fixture"}
              </span>
            </div>
          </div>
        </nav>
      </header>

      {/* Emergency Stop Banner */}
      {state.emergencyStopActive && (
        <div
          role="alert"
          className="bg-[#FF355E]/20 border-b border-[#FF355E]/60 px-4 py-2 text-center text-xs font-medium text-[#EAF6FF]"
        >
          EMERGENCY STOP ACTIVE — Voice sessions, mentor prompts, and automated queues are halted. Confirm resume below or in Safety Override to restore operations.
        </div>
      )}

      {/* Transient Toast Notice (positioned cleanly above footer, never covering header) */}
      {notice && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-20 left-3 right-3 sm:left-auto sm:right-4 sm:max-w-sm z-40 rounded-md border border-[#00D9FF]/65 bg-[#081525]/96 px-4 py-2.5 text-xs text-[#EAF6FF] shadow-[0_8px_24px_rgba(0,0,0,0.55)] wrap-anywhere"
        >
          {notice}
        </div>
      )}

      {/* Full 20-Workspace Navigation Drawer */}
      {drawerOpen && (
        <div className="fixed inset-0 z-50 flex" role="dialog" aria-modal="true" aria-label="Workspace navigation">
          <button
            type="button"
            aria-label="Close menu backdrop"
            onClick={() => setDrawerOpen(false)}
            className="fixed inset-0 bg-black/70 backdrop-blur-xs cursor-pointer"
          />
          <aside className="relative z-10 flex h-full w-80 max-w-[88vw] flex-col border-r border-[#00D9FF]/45 bg-[#050A12] shadow-[0_0_40px_rgba(0,0,0,0.65)]">
            <div className="flex items-center justify-between border-b border-[#00D9FF]/25 px-4 py-4">
              <div>
                <div className="font-display text-sm font-bold tracking-[0.16em] text-[#EAF6FF]">
                  20 WORKSPACES
                </div>
                <div className="text-[11px] text-[#8194AA] mt-0.5">Select any financial module</div>
              </div>
              <button
                type="button"
                onClick={() => setDrawerOpen(false)}
                aria-label="Close workspaces menu"
                className="rounded-md border border-[#00D9FF]/30 p-1.5 text-[#8194AA] hover:text-[#EAF6FF] cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto px-3 py-3 space-y-4">
              {groupedWorkspaces.map(({ group, items }) => (
                <div key={group}>
                  <div className="px-2 pb-1.5 font-display text-[10px] font-semibold tracking-[0.18em] text-[#00D9FF]/85 uppercase">
                    {group}
                  </div>
                  <div className="space-y-1">
                    {items.map((ws) => {
                      const Icon = ws.icon;
                      const active = activeWorkspace === ws.id;
                      return (
                        <button
                          key={ws.id}
                          type="button"
                          aria-current={active ? "page" : undefined}
                          onClick={() => {
                            setActiveWorkspace(ws.id);
                            setDrawerOpen(false);
                          }}
                          className={`flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-left text-xs transition-colors cursor-pointer ${
                            active
                              ? "border border-[#00D9FF]/70 bg-[#00D9FF]/15 text-[#EAF6FF]"
                              : "border border-transparent text-[#8194AA] hover:border-[#00D9FF]/30 hover:bg-[#081525] hover:text-[#EAF6FF]"
                          }`}
                        >
                          <Icon className={`h-4 w-4 shrink-0 ${active ? "text-[#00D9FF]" : "text-[#8194AA]"}`} />
                          <span className="truncate font-medium">{ws.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
            <div className="border-t border-[#00D9FF]/20 px-4 py-3 text-[11px] text-[#8194AA]">
              {dataMode === "python-sqlite"
                ? "Connected to local Python/SQLite backend · Hermes 10-skill orchestrator active."
                : "Demo Fixture Mode · Connect Live SQLite backend in Settings."}
            </div>
          </aside>
        </div>
      )}

      {/* Main Content Viewport */}
      <main className="mx-auto w-full max-w-[1680px] flex-1 min-w-0 px-3 py-3 sm:px-4 sm:py-4 pb-[calc(6rem+env(safe-area-inset-bottom))] sm:pb-24">
        {children}
      </main>

      {/* Global Persistent Footer Bar */}
      <footer className="fixed bottom-0 left-0 right-0 z-30 border-t border-[#00D9FF]/35 bg-[#050A12]/96 backdrop-blur-md pb-[env(safe-area-inset-bottom)]">
        <div className="mx-auto flex min-h-14 max-w-[1680px] items-center justify-between gap-2 px-2.5 sm:px-5 py-1.5">
          {/* Left: System Status */}
          <div className="hidden lg:flex items-center gap-3 text-[11px] font-mono-num shrink-0">
            <div className="flex items-center gap-1.5">
              <Shield className="h-3.5 w-3.5 text-[#00D9FF]" />
              <span className="text-[#EAF6FF]">FORTRESS</span>
              <span className="text-[#8194AA]">·</span>
              <span className={serverStatus?.geminiConfigured ? "text-[#B6FF00]" : "text-[#FFB020]"}>
                {serverStatus?.geminiConfigured ? "Voice API Ready" : "Voice Standby"}
              </span>
            </div>
            <span className="text-[#8194AA]">
              Hermes: {dataMode === "python-sqlite" ? "Skills Mode" : "Demo"}
            </span>
          </div>

          {/* Center: Mic + Talk/Stop + Mute */}
          <div className="flex flex-1 lg:flex-none items-center justify-start sm:justify-center gap-1.5 sm:gap-2 min-w-0">
            <button
              type="button"
              onClick={() => (isLive ? voice.stop() : voice.startConversation())}
              aria-label={isLive ? "Stop microphone session" : "Start microphone session"}
              className={`flex h-9 w-9 items-center justify-center rounded-full border transition-all cursor-pointer shrink-0 ${
                isLive
                  ? "border-[#B6FF00] bg-[#B6FF00]/20 text-[#B6FF00]"
                  : "border-[#00D9FF]/45 bg-[#081525] text-[#00D9FF] hover:border-[#00D9FF]"
              }`}
            >
              {isLive ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
            </button>

            <button
              type="button"
              onClick={() => (isLive ? voice.stop() : voice.startConversation())}
              title="Toggle voice session (Alt+J)"
              className={`fortress-chamfer flex h-9 items-center gap-1.5 px-3 sm:px-5 font-display text-[10px] sm:text-[11px] font-bold tracking-[0.12em] uppercase transition-all cursor-pointer whitespace-nowrap ${
                isLive
                  ? "border border-[#B6FF00] bg-[#B6FF00]/18 text-[#EAF6FF]"
                  : "border border-[#00D9FF]/80 bg-gradient-to-r from-[#007BFF]/35 via-[#00D9FF]/28 to-[#007BFF]/35 text-[#EAF6FF] hover:from-[#007BFF]/50 hover:to-[#007BFF]/50"
              }`}
            >
              {isLive ? `STOP ${voice.settings.personality.assistantName}` : `TALK`}
              <span className="hidden sm:inline">
                {isLive ? "" : ` TO ${voice.settings.personality.assistantName}`}
              </span>
            </button>

            <button
              type="button"
              onClick={() => {
                setActiveWorkspace("mentor");
                void voice.deliverBriefing();
              }}
              aria-label="Deliver J.A.R.V.I.S. morning briefing"
              className="hidden md:flex h-9 items-center gap-1 rounded-md border border-[#FFD166]/45 bg-[#081525] px-2.5 text-[11px] font-medium text-[#FFD166] hover:bg-[#FFD166]/12 cursor-pointer whitespace-nowrap"
            >
              Briefing
            </button>

            <button
              type="button"
              onClick={() => voice.toggleMute()}
              aria-label={voice.isMuted ? "Unmute microphone" : "Mute microphone"}
              className={`hidden sm:flex h-9 items-center gap-1 rounded-md border px-2.5 text-[11px] font-medium cursor-pointer whitespace-nowrap ${
                voice.isMuted
                  ? "border-[#8B5CF6] bg-[#8B5CF6]/20 text-[#EAF6FF]"
                  : "border-[#00D9FF]/25 bg-[#081525] text-[#8194AA] hover:text-[#EAF6FF]"
              }`}
            >
              {voice.isMuted ? <MicOff className="h-3.5 w-3.5" /> : <Mic className="h-3.5 w-3.5" />}
              <span>{voice.isMuted ? "Muted" : "Mute"}</span>
            </button>
          </div>

          {/* Right: Speak, Privacy, Emergency Stop */}
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => voice.updateSettings({ speakResponses: !voice.settings.speakResponses })}
              aria-label="Toggle speak responses"
              className={`flex h-9 items-center gap-1 rounded-md border px-2 text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
                voice.settings.speakResponses
                  ? "border-[#00D9FF]/55 bg-[#00D9FF]/15 text-[#EAF6FF]"
                  : "border-[#00D9FF]/20 bg-[#081525] text-[#8194AA]"
              }`}
            >
              {voice.settings.speakResponses ? <Volume2 className="h-3.5 w-3.5" /> : <VolumeX className="h-3.5 w-3.5" />}
              <span className="hidden md:inline">Speak</span>
            </button>

            <button
              type="button"
              onClick={() => voice.updateSettings({ privacyMode: !voice.settings.privacyMode })}
              aria-label="Toggle privacy masking mode"
              className={`flex h-9 items-center gap-1 rounded-md border px-2 text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
                voice.settings.privacyMode
                  ? "border-[#8B5CF6]/75 bg-[#8B5CF6]/20 text-[#EAF6FF]"
                  : "border-[#00D9FF]/20 bg-[#081525] text-[#8194AA]"
              }`}
            >
              {voice.settings.privacyMode ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
              <span className="hidden md:inline">{voice.settings.privacyMode ? "Private" : "Privacy"}</span>
            </button>

            <button
              type="button"
              onClick={handleEmergencyButton}
              aria-label={state.emergencyStopActive ? "Resume operations after emergency stop" : "Engage emergency stop"}
              className={`flex h-9 items-center gap-1 rounded-md border px-2 sm:px-2.5 text-[10px] font-display font-bold uppercase tracking-wider cursor-pointer whitespace-nowrap ${
                state.emergencyStopActive
                  ? "border-[#B6FF00] bg-[#B6FF00]/20 text-[#B6FF00]"
                  : "border-[#FF355E]/70 bg-[#FF355E]/15 text-[#FF355E] hover:bg-[#FF355E]/25"
              }`}
            >
              <ShieldAlert className="h-3.5 w-3.5 shrink-0" />
              <span className="hidden sm:inline">{state.emergencyStopActive ? "Resume" : "E-Stop"}</span>
            </button>
          </div>
        </div>
      </footer>

      <VoiceSettingsModal open={voiceSettingsOpen} onClose={() => setVoiceSettingsOpen(false)} />

      {/* Inline Resume Confirmation Modal (replaces unconfirmed resume) */}
      {confirmResumeOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-label="Confirm resume operations"
          onClick={(e) => {
            if (e.target === e.currentTarget) setConfirmResumeOpen(false);
          }}
        >
          <div className="fortress-panel-bright corner-bracket w-full max-w-md max-h-[90dvh] overflow-y-auto rounded-lg p-5 space-y-3">
            <h2 className="font-display text-sm font-bold tracking-wider uppercase text-[#EAF6FF] flex items-center gap-2">
              <ShieldAlert className="h-4 w-4 text-[#B6FF00]" />
              Confirm Resume Operations
            </h2>
            <p className="text-xs leading-relaxed text-[#EAF6FF]/85">
              Clearing Emergency Stop restores manual voice sessions and optional automation queue checks. No automated bank or payment actions are executed.
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setConfirmResumeOpen(false)}
                className="rounded border border-[#00D9FF]/30 px-3 py-1.5 text-xs text-[#8194AA] hover:text-[#EAF6FF] cursor-pointer"
              >
                Keep Stopped
              </button>
              <button
                type="button"
                onClick={async () => {
                  await setEmergencyStop(false, true);
                  setConfirmResumeOpen(false);
                }}
                className="rounded bg-[#B6FF00] px-4 py-1.5 text-xs font-semibold text-[#050A12] hover:bg-[#C8FF38] cursor-pointer"
              >
                Confirm &amp; Resume
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Explicit Mic Consent Modal */}
      {voice.micConsentPromptOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-label="Microphone consent"
          onClick={(e) => {
            if (e.target === e.currentTarget) voice.setMicConsentPromptOpen(false);
          }}
        >
          <div className="fortress-panel-bright corner-bracket w-full max-w-md max-h-[90dvh] overflow-y-auto rounded-lg p-5 space-y-3">
            <div className="flex items-center gap-2 text-[#00D9FF]">
              <Mic className="h-5 w-5" />
              <h2 className="font-display text-sm font-bold tracking-wider uppercase text-[#EAF6FF]">
                Microphone Consent Required
              </h2>
            </div>
            <p className="text-xs leading-relaxed text-[#EAF6FF]/85">
              FORTRESS FINANCIAL only listens while you explicitly start a live voice session. Wake-word and continuous background listening are disabled by default.
            </p>
            <p className="text-[11px] text-[#8194AA]">
              Processing scope: <span className="font-mono-num text-[#FFD166]">{voice.settings.processingScope}</span>.
              Audio is sent to the authorized server-side Gemini Live bridge when enabled.
            </p>
            <div className="flex flex-wrap justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => voice.setMicConsentPromptOpen(false)}
                className="rounded border border-[#00D9FF]/30 px-3 py-1.5 text-xs text-[#8194AA] hover:text-[#EAF6FF] cursor-pointer"
              >
                Use Text Only
              </button>
              <button
                type="button"
                onClick={() => voice.grantMicConsentAndStart()}
                className="rounded bg-[#00D9FF] px-4 py-1.5 text-xs font-semibold text-[#050A12] hover:bg-[#3CE4FF] cursor-pointer"
              >
                Allow &amp; Start Listening
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Explicit Cloud TTS Consent Modal (Fish Audio sensitive financial text) */}
      {voice.pendingCloudConsent && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-label="Confirm external voice synthesis"
          onClick={(e) => {
            if (e.target === e.currentTarget) voice.dismissCloudConsent();
          }}
        >
          <div className="fortress-panel-bright corner-bracket w-full max-w-md max-h-[90dvh] overflow-y-auto rounded-lg p-5 space-y-3">
            <h2 className="font-display text-sm font-bold tracking-wider uppercase text-[#FFD166]">
              External Cloud Voice Approval
            </h2>
            <p className="text-xs leading-relaxed text-[#EAF6FF]/85">
              {voice.pendingCloudConsent.reason}
            </p>
            <div className="flex flex-wrap justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => voice.dismissCloudConsent()}
                className="rounded border border-[#00D9FF]/30 px-3 py-1.5 text-xs text-[#8194AA] hover:text-[#EAF6FF] cursor-pointer"
              >
                Text Only
              </button>
              <button
                type="button"
                onClick={() => voice.speakLocalFallbackForConsent()}
                className="rounded border border-[#00D9FF]/60 px-3 py-1.5 text-xs text-[#00D9FF] hover:bg-[#00D9FF]/15 cursor-pointer"
              >
                Use Local Voice
              </button>
              <button
                type="button"
                onClick={() => void voice.approveCloudConsentAndSpeak(false)}
                className="rounded border border-[#FFD166]/65 bg-[#FFD166]/15 px-3 py-1.5 text-xs font-medium text-[#FFD166] hover:bg-[#FFD166]/25 cursor-pointer"
              >
                Allow Once
              </button>
              <button
                type="button"
                onClick={() => void voice.approveCloudConsentAndSpeak(true)}
                className="rounded bg-[#00D9FF] px-3 py-1.5 text-xs font-semibold text-[#050A12] hover:bg-[#3CE4FF] cursor-pointer"
              >
                Always Allow
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
