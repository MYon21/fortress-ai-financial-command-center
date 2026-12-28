import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  buildJarvisBriefing,
  buildJarvisGreeting,
  DEFAULT_PERSONALITY_CONFIG,
  sanitizeForSpeech,
} from "../config/personality";
import type {
  CoachingMode,
  FishTtsModel,
  FishUsageStats,
  FishVoiceOption,
  MentorMessage,
  PersonalityConfig,
  VoiceSettings,
  VoiceState,
} from "../types/finance";
import {
  computeRmsAmplitude,
  containsSensitiveFinancialText,
  DEFAULT_FISH_VOICE_ID,
  DEFAULT_VOICE_SETTINGS,
  float32ToPcm16Base64,
  pcm16Base64ToFloat32,
  routeVoiceCommandLocal,
  type BrowserVoiceOption,
  type FishConnectionTestResult,
  type PendingCloudConsent,
  type VoiceController,
  type VoiceDeviceOption,
} from "../services/voiceController";
import { buildFinancialSnapshotText } from "../utils/formatters";
import { useFinance } from "./FinanceContext";

const VOICE_SETTINGS_STORAGE_KEY = "fortress_financial_voice_settings_v2";

function createAudioContext(options?: AudioContextOptions): AudioContext {
  const Ctor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) {
    throw new Error("Web Audio API is unavailable on this browser.");
  }
  return options ? new Ctor(options) : new Ctor();
}

function isIosWebKit(): boolean {
  if (typeof navigator === "undefined") return false;
  return (
    /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)
  );
}

function loadVoiceSettings(): VoiceSettings {
  try {
    const raw = localStorage.getItem(VOICE_SETTINGS_STORAGE_KEY);
    if (!raw) return DEFAULT_VOICE_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<VoiceSettings>;
    const parsedPersonality = parsed.personality;
    return {
      ...DEFAULT_VOICE_SETTINGS,
      ...parsed,
      engine: parsed.engine || "fish-audio",
      fishModel: parsed.fishModel || "s3-pro",
      fishVoiceId: parsed.fishVoiceId?.trim() || DEFAULT_FISH_VOICE_ID,
      personality: {
        ...DEFAULT_PERSONALITY_CONFIG,
        ...(parsedPersonality || {}),
        preset: parsedPersonality?.preset || "jarvis",
        briefingTopics: {
          ...DEFAULT_PERSONALITY_CONFIG.briefingTopics,
          ...(parsedPersonality?.briefingTopics || {}),
        },
      },
      // Never silently persist enabled wake-word or continuous listening without fresh session choice
      wakeWordEnabled: false,
      continuousConversation: false,
    };
  } catch {
    return DEFAULT_VOICE_SETTINGS;
  }
}

function buildInitialMessages(settings: VoiceSettings): MentorMessage[] {
  const greeting = buildJarvisGreeting(settings.personality, null, false);
  return [
    {
      id: "m-welcome",
      role: "assistant",
      content: `${greeting} I operate as your composed Financial Mentor and technical Chief of Staff (educational guidance only, never a licensed financial, legal, or tax advisor). Try "Jarvis, give me my morning briefing" or click Talk to begin.`,
      timestamp: "Ready",
      source: "local-notice",
    },
  ];
}

const VoiceContext = createContext<VoiceController | null>(null);

export function VoiceProvider({ children }: { children: ReactNode }) {
  const { state: financeState, dataMode, serverStatus, setActiveWorkspace, setEmergencyStop } = useFinance();

  const [settings, setSettings] = useState<VoiceSettings>(loadVoiceSettings);
  const [voiceState, setVoiceState] = useState<VoiceState>("ready");
  const [statusMessage, setStatusMessage] = useState("Ready — click Talk to connect (requires mic consent)");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [audioLevel, setAudioLevel] = useState(0);
  const [coachingMode, setCoachingModeState] = useState<CoachingMode>("chief-of-staff");
  const [microphones, setMicrophones] = useState<VoiceDeviceOption[]>([]);
  const [browserVoices, setBrowserVoices] = useState<BrowserVoiceOption[]>([]);
  const [transcript, setTranscript] = useState<MentorMessage[]>(() => buildInitialMessages(loadVoiceSettings()));
  const [liveInputCaption, setLiveInputCaption] = useState("");
  const [liveOutputCaption, setLiveOutputCaption] = useState("");
  const [isMuted, setIsMuted] = useState(false);
  const [micConsentPromptOpen, setMicConsentPromptOpen] = useState(false);
  const [fishStatus, setFishStatus] = useState<"connected" | "configured_unverified" | "unconfigured" | "error">("unconfigured");
  const [fishStatusDetail, setFishStatusDetail] = useState("Checking Fish Audio configuration...");
  const [fishVoices, setFishVoices] = useState<FishVoiceOption[]>([]);
  const [fishVoicesError, setFishVoicesError] = useState<string | null>(null);
  const [fishUsage, setFishUsage] = useState<FishUsageStats | null>(null);
  const [pendingCloudConsent, setPendingCloudConsent] = useState<PendingCloudConsent | null>(null);

  const wsRef = useRef<WebSocket | null>(null);
  const inputAudioCtxRef = useRef<AudioContext | null>(null);
  const outputAudioCtxRef = useRef<AudioContext | null>(null);
  const meterAudioCtxRef = useRef<AudioContext | null>(null);
  const meterRafRef = useRef<number>(0);
  const ttsAbortRef = useRef<AbortController | null>(null);
  const objectUrlRef = useRef<string | null>(null);
  const micStreamRef = useRef<MediaStream | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const nextStartTimeRef = useRef<number>(0);
  const activeSourcesRef = useRef<AudioBufferSourceNode[]>([]);
  const wavAudioRef = useRef<HTMLAudioElement | null>(null);
  const settingsRef = useRef<VoiceSettings>(settings);
  const financeRef = useRef(financeState);
  const dataModeRef = useRef(dataMode);
  const serverStatusRef = useRef(serverStatus);
  const coachingModeRef = useRef<CoachingMode>(coachingMode);
  const isMutedRef = useRef(false);
  const startingRef = useRef(false);
  const inputBufferTextRef = useRef("");
  const outputBufferTextRef = useRef("");
  const autoGreetedRef = useRef(false);
  const lastSyncedUpdatedAtRef = useRef<string | null>(null);

  settingsRef.current = settings;
  financeRef.current = financeState;
  dataModeRef.current = dataMode;
  serverStatusRef.current = serverStatus;
  coachingModeRef.current = coachingMode;
  isMutedRef.current = isMuted;

  const geminiConfigured = Boolean(serverStatus?.geminiConfigured);
  const fishConfigured = Boolean(serverStatus?.fishConfigured);

  // Sync initial Fish Audio honest status from /api/status
  useEffect(() => {
    const fish = serverStatus?.providers?.fishAudio;
    if (!fish) return;
    setFishStatus(fish.status);
    setFishStatusDetail(fish.detail || "Fish Audio status unavailable.");
    if (fish.usage) setFishUsage(fish.usage);
    if (fish.defaultVoiceId && !settingsRef.current.fishVoiceId) {
      setSettings((prev) => (prev.fishVoiceId ? prev : { ...prev, fishVoiceId: fish.defaultVoiceId || "" }));
    }
  }, [serverStatus]);

  // Sync offline state honestly when voice is globally disabled
  useEffect(() => {
    if (!settings.voiceEnabled) {
      setVoiceState("offline");
      setStatusMessage("Voice system disabled in Personality & Voice Settings");
    } else if (voiceState === "offline") {
      setVoiceState("ready");
      setStatusMessage("Ready — click Talk to connect");
    }
  }, [settings.voiceEnabled, voiceState]);

  const appendTranscript = useCallback((entry: MentorMessage) => {
    if (!settingsRef.current.transcriptRetention && entry.role !== "system") return;
    setTranscript((prev) => [...prev, entry]);
  }, []);

  const stopMetering = useCallback(() => {
    if (meterRafRef.current) {
      cancelAnimationFrame(meterRafRef.current);
      meterRafRef.current = 0;
    }
    if (meterAudioCtxRef.current) {
      meterAudioCtxRef.current.close().catch(() => {});
      meterAudioCtxRef.current = null;
    }
  }, []);

  const attachAudioMeter = useCallback(
    (audio: HTMLAudioElement) => {
      stopMetering();
      try {
        const ctx = createAudioContext();
        meterAudioCtxRef.current = ctx;
        if (ctx.state === "suspended") {
          ctx.resume().catch(() => {});
        }
        const src = ctx.createMediaElementSource(audio);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 256;
        src.connect(analyser);
        analyser.connect(ctx.destination);
        const buf = new Uint8Array(analyser.frequencyBinCount);
        const tick = () => {
          if (wavAudioRef.current !== audio || audio.paused || audio.ended) {
            setAudioLevel(0);
            return;
          }
          analyser.getByteTimeDomainData(buf);
          let sumSq = 0;
          for (let i = 0; i < buf.length; i++) {
            const norm = (buf[i] - 128) / 128;
            sumSq += norm * norm;
          }
          const rms = Math.min(1, Math.sqrt(sumSq / buf.length) * 3.1);
          setAudioLevel(rms);
          meterRafRef.current = requestAnimationFrame(tick);
        };
        meterRafRef.current = requestAnimationFrame(tick);
      } catch {
        // Fallback when MediaElementSource isn't permitted in environment
        setAudioLevel(0.45);
      }
    },
    [stopMetering]
  );

  const stopPlaybackOnly = useCallback(() => {
    if (ttsAbortRef.current) {
      try {
        ttsAbortRef.current.abort();
      } catch {
        // ignore abort errors
      }
      ttsAbortRef.current = null;
    }
    stopMetering();
    for (const src of activeSourcesRef.current) {
      try {
        src.stop();
      } catch {
        // ignore already stopped nodes
      }
    }
    activeSourcesRef.current = [];
    if (outputAudioCtxRef.current) {
      nextStartTimeRef.current = outputAudioCtxRef.current.currentTime;
    }
    if (wavAudioRef.current) {
      try {
        wavAudioRef.current.pause();
        wavAudioRef.current.src = "";
      } catch {
        // ignore
      }
      wavAudioRef.current = null;
    }
    if (objectUrlRef.current) {
      URL.revokeObjectURL(objectUrlRef.current);
      objectUrlRef.current = null;
    }
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
    setAudioLevel(0);
  }, [stopMetering]);

  const teardownLiveSession = useCallback(() => {
    startingRef.current = false;
    stopPlaybackOnly();
    if (processorRef.current) {
      processorRef.current.disconnect();
      processorRef.current.onaudioprocess = null;
      processorRef.current = null;
    }
    if (micStreamRef.current) {
      micStreamRef.current.getTracks().forEach((t) => t.stop());
      micStreamRef.current = null;
    }
    if (inputAudioCtxRef.current) {
      inputAudioCtxRef.current.close().catch(() => {});
      inputAudioCtxRef.current = null;
    }
    if (wsRef.current) {
      try {
        if (wsRef.current.readyState === WebSocket.OPEN) {
          wsRef.current.send(JSON.stringify({ type: "stop" }));
        }
        wsRef.current.close();
      } catch {
        // ignore
      }
      wsRef.current = null;
    }
    inputBufferTextRef.current = "";
    outputBufferTextRef.current = "";
    setLiveInputCaption("");
    setLiveOutputCaption("");
    setAudioLevel(0);
  }, [stopPlaybackOnly]);

  const stop = useCallback(() => {
    teardownLiveSession();
    setErrorMessage(null);
    setVoiceState(settingsRef.current.voiceEnabled ? "ready" : "offline");
    setStatusMessage(settingsRef.current.voiceEnabled ? "Standing by — session stopped" : "Voice disabled");
  }, [teardownLiveSession]);

  const persistSettings = useCallback((next: VoiceSettings) => {
    try {
      localStorage.setItem(VOICE_SETTINGS_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignore storage errors
    }
  }, []);

  const pushVoiceConfigToServer = useCallback(async (cfg: VoiceSettings) => {
    try {
      const payload = {
        voiceEnabled: cfg.voiceEnabled,
        voiceName: cfg.voiceName,
        fishVoiceId: cfg.fishVoiceId,
        fishModel: cfg.fishModel,
        engine: cfg.engine,
        ttsModel: cfg.ttsModel,
        language: cfg.language,
        playbackSpeed: cfg.playbackSpeed,
        volume: cfg.volume,
        speakResponses: cfg.speakResponses,
        pushToTalk: cfg.pushToTalk,
        interruptBehavior: cfg.interruptBehavior,
        transcriptRetention: cfg.transcriptRetention,
        processingScope: cfg.processingScope,
        allowSensitiveCloudTts: cfg.allowSensitiveCloudTts,
        privacyMode: cfg.privacyMode,
        fishDailyCharLimit: cfg.fishDailyCharLimit,
        fishMonthlySpendLimitUsd: cfg.fishMonthlySpendLimitUsd,
        personality: cfg.personality,
      };
      const res = await fetch("/api/voice/config", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (res.ok) {
        const data = (await res.json()) as { updatedAt?: string; usage?: FishUsageStats };
        if (data.updatedAt) lastSyncedUpdatedAtRef.current = data.updatedAt;
        if (data.usage) setFishUsage(data.usage);
      }
    } catch {
      // Offline/demo mode continues with localStorage persistence
    }
  }, []);

  const pullVoiceConfigFromServer = useCallback(async () => {
    try {
      const res = await fetch("/api/voice/config", { cache: "no-store" });
      if (!res.ok) return;
      const data = (await res.json()) as { config?: Partial<VoiceSettings> | null; updatedAt?: string | null };
      if (!data.config || !data.updatedAt) return;
      if (lastSyncedUpdatedAtRef.current === data.updatedAt) return;
      lastSyncedUpdatedAtRef.current = data.updatedAt;
      const remote = data.config;
      setSettings((prev) => {
        const next: VoiceSettings = {
          ...prev,
          ...remote,
          // Keep device-local permissions and session-only listening flags strictly per device
          micConsentGranted: prev.micConsentGranted,
          micDeviceId: prev.micDeviceId,
          browserVoiceUri: prev.browserVoiceUri,
          wakeWordEnabled: prev.wakeWordEnabled,
          continuousConversation: prev.continuousConversation,
          personality: remote.personality
            ? {
                ...prev.personality,
                ...remote.personality,
                briefingTopics: {
                  ...prev.personality.briefingTopics,
                  ...(remote.personality.briefingTopics || {}),
                },
              }
            : prev.personality,
        };
        persistSettings(next);
        return next;
      });
    } catch {
      // Ignore offline sync probe errors
    }
  }, [persistSettings]);

  const saveSettings = useCallback(() => {
    persistSettings(settingsRef.current);
    void pushVoiceConfigToServer(settingsRef.current);
    setStatusMessage("Voice settings saved & synced across devices.");
  }, [persistSettings, pushVoiceConfigToServer]);

  const refreshFishStatus = useCallback(async () => {
    try {
      const res = await fetch("/api/tts/fish/usage");
      if (!res.ok) return;
      const data = (await res.json()) as {
        status?: "connected" | "configured_unverified" | "unconfigured" | "error";
        usage?: FishUsageStats;
        defaultVoiceId?: string;
      };
      if (data.status) setFishStatus(data.status);
      if (data.usage) {
        setFishUsage(data.usage);
        if (data.usage.lastError) setFishStatusDetail(data.usage.lastError);
      }
      if (data.defaultVoiceId && !settingsRef.current.fishVoiceId) {
        setSettings((prev) => (prev.fishVoiceId ? prev : { ...prev, fishVoiceId: data.defaultVoiceId || "" }));
      }
    } catch {
      // Ignore offline status probe errors
    }
  }, []);

  const fetchFishVoices = useCallback(async () => {
    setFishVoicesError(null);
    try {
      const res = await fetch("/api/tts/fish/voices");
      const data = (await res.json()) as {
        configured?: boolean;
        voices?: FishVoiceOption[];
        detail?: string;
        error?: string;
      };
      if (!res.ok) {
        setFishVoices([]);
        setFishVoicesError(data.error || "Could not fetch Fish Audio voices.");
        return;
      }
      setFishVoices(data.voices || []);
      if (!data.configured && data.detail) {
        setFishVoicesError(data.detail);
      }
    } catch {
      setFishVoices([]);
      setFishVoicesError("Network error while fetching Fish Audio voices.");
    }
  }, []);

  const testFishConnection = useCallback(
    async (override?: { model?: FishTtsModel; voiceId?: string }): Promise<FishConnectionTestResult> => {
      try {
        const res = await fetch("/api/tts/fish/test", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            model: override?.model ?? settingsRef.current.fishModel,
            voiceId: override?.voiceId ?? settingsRef.current.fishVoiceId,
          }),
        });
        const data = (await res.json()) as FishConnectionTestResult & { usage?: FishUsageStats };
        if (data.usage) setFishUsage(data.usage);
        if (res.ok && data.connected) {
          setFishStatus("connected");
          setFishStatusDetail(data.message || "Fish Audio connection verified.");
          setErrorMessage(null);
          return data;
        }
        setFishStatus(data.code === "unconfigured" ? "unconfigured" : "error");
        setFishStatusDetail(data.error || "Fish Audio verification failed.");
        return { connected: false, error: data.error || "Verification failed.", code: data.code };
      } catch {
        setFishStatus("error");
        const msg = "Could not reach server to test Fish Audio connection.";
        setFishStatusDetail(msg);
        return { connected: false, error: msg, code: "network_error" };
      }
    },
    []
  );

  const saveFishLimits = useCallback(async (dailyCharLimit: number, monthlySpendLimitUsd: number) => {
    try {
      const res = await fetch("/api/tts/fish/limits", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ dailyCharLimit, monthlySpendLimitUsd }),
      });
      if (res.ok) {
        const data = (await res.json()) as { usage?: FishUsageStats };
        if (data.usage) setFishUsage(data.usage);
      }
      setSettings((prev) => {
        const next = { ...prev, fishDailyCharLimit: dailyCharLimit, fishMonthlySpendLimitUsd: monthlySpendLimitUsd };
        persistSettings(next);
        return next;
      });
      setStatusMessage("Fish Audio spending limits saved.");
    } catch {
      setErrorMessage("Could not update Fish Audio limits on the server.");
    }
  }, [persistSettings]);

  const updateSettings = useCallback(
    (patch: Partial<VoiceSettings>) => {
      const requiresRestart =
        wsRef.current &&
        wsRef.current.readyState === WebSocket.OPEN &&
        ("voiceName" in patch || "engine" in patch || "language" in patch);

      setSettings((prev) => {
        const next: VoiceSettings = {
          ...prev,
          ...patch,
          personality: patch.personality
            ? {
                ...prev.personality,
                ...patch.personality,
                briefingTopics: {
                  ...prev.personality.briefingTopics,
                  ...(patch.personality.briefingTopics || {}),
                },
              }
            : prev.personality,
        };
        persistSettings(next);

        if (
          wsRef.current &&
          wsRef.current.readyState === WebSocket.OPEN &&
          !requiresRestart &&
          ("privacyMode" in patch || "personality" in patch)
        ) {
          wsRef.current.send(
            JSON.stringify({
              type: "contextUpdate",
              mode: coachingModeRef.current,
              privacyMode: next.privacyMode,
              personality: next.personality,
              snapshot: next.privacyMode ? undefined : buildFinancialSnapshotText(financeRef.current),
            })
          );
        }
        return next;
      });

      if (requiresRestart) {
        teardownLiveSession();
        setVoiceState("ready");
        setStatusMessage("Voice or provider changed — please press Talk to start a fresh session with the new profile.");
      }
    },
    [persistSettings, teardownLiveSession]
  );

  const updatePersonality = useCallback(
    (patch: Partial<PersonalityConfig>) => {
      setSettings((prev) => {
        const next: VoiceSettings = {
          ...prev,
          personality: {
            ...prev.personality,
            ...patch,
            briefingTopics: {
              ...prev.personality.briefingTopics,
              ...(patch.briefingTopics || {}),
            },
          },
        };
        persistSettings(next);

        if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
          wsRef.current.send(
            JSON.stringify({
              type: "contextUpdate",
              mode: coachingModeRef.current,
              privacyMode: next.privacyMode,
              personality: next.personality,
              snapshot: next.privacyMode ? undefined : buildFinancialSnapshotText(financeRef.current),
            })
          );
        }
        return next;
      });
    },
    [persistSettings]
  );

  const setCoachingMode = useCallback((mode: CoachingMode) => {
    setCoachingModeState(mode);
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(
        JSON.stringify({
          type: "contextUpdate",
          mode,
          privacyMode: settingsRef.current.privacyMode,
          personality: settingsRef.current.personality,
          snapshot: settingsRef.current.privacyMode ? undefined : buildFinancialSnapshotText(financeRef.current),
        })
      );
    }
  }, []);

  const toggleMute = useCallback(() => {
    setIsMuted((prev) => {
      const next = !prev;
      if (micStreamRef.current) {
        micStreamRef.current.getAudioTracks().forEach((t) => {
          t.enabled = !next;
        });
      }
      if (next) {
        setVoiceState("muted");
        setStatusMessage("Microphone muted");
        setAudioLevel(0);
      } else if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
        setVoiceState("listening");
        setStatusMessage("Listening live — microphone unmuted");
      } else {
        setVoiceState(settingsRef.current.voiceEnabled ? "ready" : "offline");
        setStatusMessage("Ready");
      }
      return next;
    });
  }, []);

  const interrupt = useCallback(() => {
    stopPlaybackOnly();
    if (
      settingsRef.current.interruptBehavior === "stop-and-listen" &&
      wsRef.current &&
      wsRef.current.readyState === WebSocket.OPEN
    ) {
      setVoiceState("listening");
      setStatusMessage("Interrupted — listening for your next instruction");
    } else {
      setVoiceState("interrupted");
      setStatusMessage("Playback interrupted");
    }
  }, [stopPlaybackOnly]);

  const refreshDevices = useCallback(async () => {
    if (typeof navigator !== "undefined" && navigator.mediaDevices?.enumerateDevices) {
      try {
        const list = await navigator.mediaDevices.enumerateDevices();
        const inputs = list
          .filter((d) => d.kind === "audioinput")
          .map((d, i) => ({
            deviceId: d.deviceId,
            label: d.label || `Microphone ${i + 1}`,
          }));
        setMicrophones(inputs);
      } catch {
        setMicrophones([]);
      }
    }

    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      const voices = window.speechSynthesis.getVoices();
      const mapped = voices.map((v) => ({
        uri: v.voiceURI,
        name: v.name,
        lang: v.lang,
        isBritish: v.lang.toLowerCase().startsWith("en-gb"),
      }));
      mapped.sort((a, b) => Number(b.isBritish) - Number(a.isBritish) || a.name.localeCompare(b.name));
      setBrowserVoices(mapped);

      setSettings((prev) => {
        if (prev.browserVoiceUri) return prev;
        // Prefer a British male-sounding browser voice when available
        const britishMale = mapped.find(
          (v) => v.isBritish && /(george|daniel|arthur|oliver|brian|ryan|male|google uk english male)/i.test(v.name)
        );
        const british = britishMale || mapped.find((v) => v.isBritish) || mapped[0];
        return british ? { ...prev, browserVoiceUri: british.uri } : prev;
      });
    }
  }, []);

  useEffect(() => {
    refreshDevices();
    void pullVoiceConfigFromServer();
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.onvoiceschanged = refreshDevices;
    }
    const handleSync = () => {
      if (document.visibilityState === "visible") {
        void pullVoiceConfigFromServer();
      }
    };
    window.addEventListener("focus", handleSync);
    document.addEventListener("visibilitychange", handleSync);
    return () => {
      window.removeEventListener("focus", handleSync);
      document.removeEventListener("visibilitychange", handleSync);
      teardownLiveSession();
    };
  }, [pullVoiceConfigFromServer, refreshDevices, teardownLiveSession]);

  const schedulePcmPlayback = useCallback((base64: string, sampleRate = 24000) => {
    try {
      if (!outputAudioCtxRef.current || outputAudioCtxRef.current.state === "closed") {
        outputAudioCtxRef.current = createAudioContext({ sampleRate });
      }
      const ctx = outputAudioCtxRef.current;
      if (ctx.state === "suspended") ctx.resume().catch(() => {});

      const floats = pcm16Base64ToFloat32(base64);
      const buffer = ctx.createBuffer(1, floats.length, sampleRate);
      buffer.getChannelData(0).set(floats);

      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.playbackRate.value = settingsRef.current.playbackSpeed || 0.95;

      const gain = ctx.createGain();
      gain.gain.value = settingsRef.current.volume;
      source.connect(gain);
      gain.connect(ctx.destination);

      const now = ctx.currentTime;
      if (nextStartTimeRef.current < now) nextStartTimeRef.current = now + 0.02;
      source.start(nextStartTimeRef.current);
      nextStartTimeRef.current += buffer.duration / (settingsRef.current.playbackSpeed || 0.95);

      activeSourcesRef.current.push(source);
      setAudioLevel(computeRmsAmplitude(floats));
      setVoiceState("speaking");
      setStatusMessage(`${settingsRef.current.personality.assistantName} speaking (Gemini Live 24kHz)`);

      source.onended = () => {
        activeSourcesRef.current = activeSourcesRef.current.filter((s) => s !== source);
        if (activeSourcesRef.current.length === 0) {
          setAudioLevel(0);
          if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
            setVoiceState(isMutedRef.current ? "muted" : "listening");
            setStatusMessage(isMutedRef.current ? "Microphone muted" : "Listening via Gemini Live (16kHz PCM)");
          }
        }
      };
    } catch {
      // ignore scheduling errors
    }
  }, []);

  const speakWithBrowserFallback = useCallback((text: string) => {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) {
      setErrorMessage("Browser speech synthesis is unavailable.");
      setVoiceState("error");
      return;
    }
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.rate = settingsRef.current.playbackSpeed;
    utterance.volume = settingsRef.current.volume;
    utterance.lang = settingsRef.current.language;

    const voices = window.speechSynthesis.getVoices();
    const selected =
      voices.find((v) => v.voiceURI === settingsRef.current.browserVoiceUri) ||
      voices.find((v) => v.lang.toLowerCase().startsWith("en-gb")) ||
      voices[0];
    if (selected) utterance.voice = selected;

    utterance.onstart = () => {
      setVoiceState("speaking");
      setStatusMessage(`Speaking locally via browser voice (${selected?.lang || "default"})`);
      setAudioLevel(0.42);
    };
    utterance.onend = () => {
      setAudioLevel(0);
      setVoiceState(settingsRef.current.voiceEnabled ? "ready" : "offline");
      setStatusMessage("Ready");
    };
    utterance.onerror = () => {
      setAudioLevel(0);
      setVoiceState("error");
      setStatusMessage("Browser speech failed");
    };
    window.speechSynthesis.speak(utterance);
  }, []);

  const playMp3ViaWebAudio = useCallback(
    async (mp3Buffer: ArrayBuffer, speakingLabel: string, signal?: AbortSignal): Promise<boolean> => {
      if (signal?.aborted) return true;
      try {
        if (!outputAudioCtxRef.current || outputAudioCtxRef.current.state === "closed") {
          outputAudioCtxRef.current = createAudioContext();
        }
        const ctx = outputAudioCtxRef.current;
        if (ctx.state === "suspended") {
          await ctx.resume().catch(() => {});
        }
        const decoded = await ctx.decodeAudioData(mp3Buffer.slice(0));
        if (signal?.aborted) return true;

        const source = ctx.createBufferSource();
        source.buffer = decoded;
        source.playbackRate.value = Math.max(0.5, Math.min(2.0, settingsRef.current.playbackSpeed));

        const gain = ctx.createGain();
        gain.gain.value = Math.max(0, Math.min(1, settingsRef.current.volume));

        const analyser = ctx.createAnalyser();
        analyser.fftSize = 256;

        source.connect(gain);
        gain.connect(analyser);
        analyser.connect(ctx.destination);

        activeSourcesRef.current.push(source);
        setErrorMessage(null);
        setVoiceState("speaking");
        setStatusMessage(speakingLabel);

        const data = new Uint8Array(analyser.frequencyBinCount);
        const tick = () => {
          if (!activeSourcesRef.current.includes(source)) return;
          analyser.getByteTimeDomainData(data);
          let sum = 0;
          for (let i = 0; i < data.length; i++) {
            const v = (data[i] - 128) / 128;
            sum += v * v;
          }
          setAudioLevel(Math.min(1, Math.sqrt(sum / data.length) * 4.5));
          meterRafRef.current = requestAnimationFrame(tick);
        };
        meterRafRef.current = requestAnimationFrame(tick);

        await new Promise<void>((resolve) => {
          source.onended = () => {
            activeSourcesRef.current = activeSourcesRef.current.filter((n) => n !== source);
            stopMetering();
            setAudioLevel(0);
            if (!signal?.aborted) {
              setVoiceState(settingsRef.current.voiceEnabled ? "ready" : "offline");
              setStatusMessage("Ready");
            }
            resolve();
          };
          source.start(0);
        });
        return true;
      } catch {
        stopMetering();
        setAudioLevel(0);
        return false;
      }
    },
    [stopMetering]
  );

  const playAudioElement = useCallback(
    async (
      audio: HTMLAudioElement,
      speakingLabel: string,
      fallbackText?: string,
      onDecodeError?: () => Promise<boolean>
    ) => {
      audio.volume = Math.max(0, Math.min(1, settingsRef.current.volume));
      audio.playbackRate = Math.max(0.5, Math.min(2.0, settingsRef.current.playbackSpeed));
      audio.setAttribute("playsinline", "true");
      (audio as HTMLAudioElement & { playsInline?: boolean }).playsInline = true;
      wavAudioRef.current = audio;

      let handledError = false;
      const handleFailure = async () => {
        if (handledError) return;
        handledError = true;
        stopMetering();
        wavAudioRef.current = null;
        if (objectUrlRef.current) {
          URL.revokeObjectURL(objectUrlRef.current);
          objectUrlRef.current = null;
        }
        setAudioLevel(0);
        if (onDecodeError) {
          const recovered = await onDecodeError();
          if (recovered) return;
        }
        if (fallbackText) {
          setErrorMessage("Cloud audio playback failed — falling back to local voice.");
          speakWithBrowserFallback(fallbackText);
        } else {
          setVoiceState("error");
          setErrorMessage("Audio playback failed in the browser.");
        }
      };

      audio.onplay = () => {
        setErrorMessage(null);
        setVoiceState("speaking");
        setStatusMessage(speakingLabel);
        attachAudioMeter(audio);
      };
      audio.onended = () => {
        stopMetering();
        wavAudioRef.current = null;
        if (objectUrlRef.current) {
          URL.revokeObjectURL(objectUrlRef.current);
          objectUrlRef.current = null;
        }
        setAudioLevel(0);
        setVoiceState(settingsRef.current.voiceEnabled ? "ready" : "offline");
        setStatusMessage("Ready");
      };
      audio.onerror = () => {
        void handleFailure();
      };
      try {
        await audio.play();
      } catch {
        await handleFailure();
      }
    },
    [attachAudioMeter, speakWithBrowserFallback, stopMetering]
  );

  const speakWithFishAudio = useCallback(
    async (clean: string, allowSensitiveOnce = false) => {
      const controller = new AbortController();
      ttsAbortRef.current = controller;
      setVoiceState("thinking");
      setStatusMessage(`Synthesizing via Fish Audio (${settingsRef.current.fishModel})...`);

      try {
        const res = await fetch("/api/tts/fish", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          signal: controller.signal,
          body: JSON.stringify({
            text: clean.slice(0, 1900),
            model: settingsRef.current.fishModel,
            voiceId: settingsRef.current.fishVoiceId || undefined,
            speed: settingsRef.current.playbackSpeed,
            volume: settingsRef.current.volume,
            privacyMode: settingsRef.current.privacyMode,
            allowSensitiveCloudTts: allowSensitiveOnce || settingsRef.current.allowSensitiveCloudTts,
          }),
        });

        if (!res.ok) {
          const errJson = (await res.json().catch(() => ({}))) as { error?: string; code?: string };
          if (errJson.code === "sensitive_consent_required") {
            setPendingCloudConsent({
              text: clean,
              reason: errJson.error || "Response contains financial amounts or account identifiers.",
            });
            setVoiceState("ready");
            setStatusMessage("Confirm cloud voice transmission or switch to local voice.");
            return;
          }
          if (errJson.code === "privacy_blocked") {
            speakWithBrowserFallback(clean);
            return;
          }
          setFishStatus(errJson.code === "unconfigured" ? "unconfigured" : "error");
          setFishStatusDetail(errJson.error || "Fish Audio request failed.");
          throw new Error(errJson.error || "Fish Audio synthesis failed.");
        }

        // Buffer the complete MP3 directly instead of MSE streaming: Fish Audio MP3s include
        // ID3/PRIV metadata frames that frequently cause MediaSource("audio/mpeg") to reject or stall.
        const mp3Buffer = await res.arrayBuffer();
        if (controller.signal.aborted) return;
        if (!mp3Buffer || mp3Buffer.byteLength < 128) {
          throw new Error("Fish Audio returned an empty audio stream.");
        }

        const label = `${settingsRef.current.personality.assistantName} speaking (Fish Audio ${settingsRef.current.fishModel})`;
        const blob = new Blob([mp3Buffer], { type: "audio/mpeg" });
        const url = URL.createObjectURL(blob);
        objectUrlRef.current = url;
        const audio = new Audio(url);
        audio.preload = "auto";

        await playAudioElement(audio, label, clean, () =>
          playMp3ViaWebAudio(mp3Buffer, label, controller.signal)
        );

        void refreshFishStatus();
      } catch (err) {
        if (controller.signal.aborted) return;
        const msg = err instanceof Error ? err.message : "Fish Audio synthesis error.";
        setErrorMessage(`${msg} Falling back to local voice / text.`);
        speakWithBrowserFallback(clean);
      } finally {
        if (ttsAbortRef.current === controller) {
          ttsAbortRef.current = null;
        }
      }
    },
    [playAudioElement, playMp3ViaWebAudio, refreshFishStatus, speakWithBrowserFallback]
  );

  const speakText = useCallback(
    async (text: string, opts?: { allowSensitiveOnce?: boolean }) => {
      const clean = sanitizeForSpeech(text);
      if (!clean || !settingsRef.current.voiceEnabled) return;
      stopPlaybackOnly();
      setErrorMessage(null);
      setPendingCloudConsent(null);

      // Strict privacy invariant: private mode or local-only never hits external cloud TTS
      if (
        settingsRef.current.engine === "browser-fallback" ||
        settingsRef.current.processingScope === "local-only" ||
        settingsRef.current.privacyMode
      ) {
        speakWithBrowserFallback(clean);
        return;
      }

      // Default Fish Audio path (used when Fish Audio selected, or for standalone TTS inside Live mode)
      if (settingsRef.current.engine === "fish-audio" || settingsRef.current.engine === "gemini-live") {
        if (
          !opts?.allowSensitiveOnce &&
          !settingsRef.current.allowSensitiveCloudTts &&
          containsSensitiveFinancialText(clean)
        ) {
          setPendingCloudConsent({
            text: clean,
            reason:
              "This response includes financial amounts or account identifiers. Confirm before sending to Fish Audio cloud, or use local voice.",
          });
          setVoiceState("ready");
          setStatusMessage("Approval required before sending financial text to Fish Audio.");
          return;
        }
        await speakWithFishAudio(clean, Boolean(opts?.allowSensitiveOnce));
        return;
      }

      // Gemini TTS path (preserved)
      const controller = new AbortController();
      ttsAbortRef.current = controller;
      setVoiceState("thinking");
      setStatusMessage(`Synthesizing via ${settingsRef.current.ttsModel} (${settingsRef.current.voiceName})...`);

      try {
        const res = await fetch("/api/tts", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          signal: controller.signal,
          body: JSON.stringify({
            text: clean.slice(0, 1400),
            model: settingsRef.current.ttsModel,
            voice: settingsRef.current.voiceName,
            language: settingsRef.current.language,
          }),
        });
        const data = (await res.json()) as { audioBase64?: string; mimeType?: string; error?: string };
        if (!res.ok || !data.audioBase64) throw new Error(data.error || "TTS synthesis failed.");

        const audio = new Audio(`data:${data.mimeType || "audio/wav"};base64,${data.audioBase64}`);
        await playAudioElement(
          audio,
          `${settingsRef.current.personality.assistantName} speaking (${settingsRef.current.voiceName})`,
          clean
        );
      } catch (err) {
        if (controller.signal.aborted) return;
        const msg = err instanceof Error ? err.message : "Speech synthesis error.";
        setErrorMessage(msg);
        setVoiceState("error");
        setStatusMessage("TTS unavailable — see message");
      } finally {
        if (ttsAbortRef.current === controller) {
          ttsAbortRef.current = null;
        }
      }
    },
    [playAudioElement, speakWithBrowserFallback, speakWithFishAudio, stopPlaybackOnly]
  );

  const approveCloudConsentAndSpeak = useCallback(
    async (remember = false) => {
      const pending = pendingCloudConsent;
      setPendingCloudConsent(null);
      if (remember) {
        updateSettings({ allowSensitiveCloudTts: true });
      }
      if (pending) {
        await speakText(pending.text, { allowSensitiveOnce: true });
      }
    },
    [pendingCloudConsent, speakText, updateSettings]
  );

  const speakLocalFallbackForConsent = useCallback(() => {
    const pending = pendingCloudConsent;
    setPendingCloudConsent(null);
    if (pending) {
      speakWithBrowserFallback(pending.text);
    }
  }, [pendingCloudConsent, speakWithBrowserFallback]);

  const dismissCloudConsent = useCallback(() => {
    setPendingCloudConsent(null);
    setStatusMessage("Cloud voice canceled — response kept as text.");
  }, []);

  const deliverBriefing = useCallback(
    async (speak?: boolean) => {
      const text = buildJarvisBriefing({
        state: financeRef.current,
        serverStatus: serverStatusRef.current,
        personality: settingsRef.current.personality,
        privacyMode: settingsRef.current.privacyMode,
        dataMode: dataModeRef.current,
      });
      appendTranscript({
        id: `brief-${Date.now()}`,
        role: "assistant",
        content: text,
        timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
        source: "local-notice",
      });
      setStatusMessage("Briefing prepared from verified local data.");
      const shouldSpeak = speak ?? (settingsRef.current.speakResponses && settingsRef.current.voiceEnabled);
      if (shouldSpeak) {
        await speakText(text);
      }
    },
    [appendTranscript, speakText]
  );

  const triggerGreeting = useCallback(
    async (speak?: boolean) => {
      const greeting = buildJarvisGreeting(
        settingsRef.current.personality,
        serverStatusRef.current,
        financeRef.current.emergencyStopActive
      );
      appendTranscript({
        id: `greet-${Date.now()}`,
        role: "assistant",
        content: greeting,
        timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
        source: "local-notice",
      });
      setStatusMessage(`${settingsRef.current.personality.assistantName} at your service.`);
      const shouldSpeak = speak ?? (settingsRef.current.speakResponses && settingsRef.current.voiceEnabled);
      if (shouldSpeak) {
        await speakText(greeting);
      }
    },
    [appendTranscript, speakText]
  );

  // Optional automatic spoken greeting (OFF by default)
  useEffect(() => {
    if (
      !autoGreetedRef.current &&
      settings.personality.autoGreetingEnabled &&
      settings.voiceEnabled &&
      serverStatus !== null
    ) {
      autoGreetedRef.current = true;
      void triggerGreeting(true);
    }
  }, [settings.personality.autoGreetingEnabled, settings.voiceEnabled, serverStatus, triggerGreeting]);

  const executeAllowlistedAction = useCallback(
    async (rawText: string, fromLiveTranscript: boolean): Promise<boolean> => {
      const routed = routeVoiceCommandLocal(rawText);
      const nowLabel = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
      const addr = settingsRef.current.personality.userAddress || "sir";

      if (!routed.allowed) {
        appendTranscript({
          id: `blk-${Date.now()}`,
          role: "system",
          content: routed.reason || "Command blocked by allowlist policy.",
          timestamp: nowLabel,
          source: "local-notice",
        });
        setStatusMessage(routed.reason || "Command blocked");
        return true;
      }

      if (routed.action === "stop_speaking") {
        stopPlaybackOnly();
        setVoiceState(settingsRef.current.voiceEnabled ? "ready" : "offline");
        setStatusMessage(`Standing by, ${addr}.`);
        return true;
      }

      if (routed.action === "emergency_stop") {
        await setEmergencyStop(true);
        teardownLiveSession();
        appendTranscript({
          id: `estop-${Date.now()}`,
          role: "system",
          content: `Emergency Stop engaged, ${addr}. Voice sessions and automated queues are suspended until you confirm resumption.`,
          timestamp: nowLabel,
          source: "local-notice",
        });
        setStatusMessage("Emergency Stop engaged.");
        return true;
      }

      if (routed.action === "morning_briefing") {
        await deliverBriefing(!fromLiveTranscript && settingsRef.current.speakResponses);
        return true;
      }

      if (routed.action === "set_mode" && routed.mode) {
        setCoachingMode(routed.mode);
        appendTranscript({
          id: `mode-${Date.now()}`,
          role: "assistant",
          content: `Certainly, ${addr}. ${routed.message || `Mode switched to ${routed.mode}.`}`,
          timestamp: nowLabel,
          source: "local-notice",
        });
        return true;
      }

      if (routed.action === "open_workspace" && routed.workspace) {
        if (routed.mode) setCoachingMode(routed.mode);
        setActiveWorkspace(routed.workspace);
        if (!fromLiveTranscript) {
          appendTranscript({
            id: `nav-${Date.now()}`,
            role: "assistant",
            content: `Right away, ${addr}. ${routed.message || `Opening ${routed.workspace.replace("-", " ")}.`}`,
            timestamp: nowLabel,
            source: "local-notice",
          });
        }
        return true;
      }

      return false;
    },
    [appendTranscript, deliverBriefing, setActiveWorkspace, setCoachingMode, setEmergencyStop, stopPlaybackOnly, teardownLiveSession]
  );

  const beginLiveSession = useCallback(async () => {
    if (startingRef.current || (wsRef.current && wsRef.current.readyState === WebSocket.OPEN)) {
      stop();
      return;
    }

    if (!settingsRef.current.voiceEnabled) {
      setVoiceState("offline");
      setStatusMessage("Voice is disabled in Personality & Voice Settings.");
      return;
    }

    if (financeRef.current.emergencyStopActive) {
      setErrorMessage("Emergency stop is active. Clear Emergency Stop with admin confirmation before starting a voice session.");
      setVoiceState("error");
      setStatusMessage("Blocked by Emergency Stop");
      return;
    }

    if (settingsRef.current.processingScope === "local-only") {
      setErrorMessage(
        "Local-only processing is active. No local STT (faster-whisper) binary is installed on this host; switch to Authorized External Processing or use text chat / browser TTS."
      );
      setVoiceState("offline");
      setStatusMessage("Local STT unavailable — use text fallback");
      return;
    }

    if (!navigator.mediaDevices?.getUserMedia) {
      setVoiceState("error");
      setErrorMessage("This browser does not expose microphone capture APIs.");
      setStatusMessage("Microphone unavailable");
      return;
    }

    startingRef.current = true;
    setErrorMessage(null);
    setVoiceState("connecting");
    setStatusMessage(`Connecting ${settingsRef.current.personality.assistantName} live voice...`);

    try {
      const constraints: MediaStreamConstraints = {
        audio: settingsRef.current.micDeviceId
          ? { deviceId: { exact: settingsRef.current.micDeviceId }, echoCancellation: true, noiseSuppression: true }
          : { echoCancellation: true, noiseSuppression: true },
      };
      const stream = await navigator.mediaDevices.getUserMedia(constraints);
      micStreamRef.current = stream;
      await refreshDevices();

      const wsProtocol = window.location.protocol === "https:" ? "wss:" : "ws:";
      const ws = new WebSocket(`${wsProtocol}//${window.location.host}/live`);
      wsRef.current = ws;

      ws.onopen = () => {
        startingRef.current = false;
        ws.send(
          JSON.stringify({
            type: "start",
            voice: settingsRef.current.voiceName,
            mode: coachingModeRef.current,
            privacyMode: settingsRef.current.privacyMode,
            personality: settingsRef.current.personality,
            snapshot: settingsRef.current.privacyMode
              ? undefined
              : buildFinancialSnapshotText(financeRef.current),
          })
        );
      };

      ws.onmessage = (event) => {
        let msg: Record<string, unknown>;
        try {
          msg = JSON.parse(String(event.data));
        } catch {
          return;
        }

        if (msg.type === "status") {
          const s = String(msg.state);
          if (s === "connecting") {
            setVoiceState("connecting");
            setStatusMessage("Connecting to Gemini Live session...");
          } else if (s === "listening") {
            setVoiceState(isMutedRef.current ? "muted" : "listening");
            setStatusMessage(isMutedRef.current ? "Microphone muted" : "Listening live — speak naturally");
          } else if (s === "idle") {
            setVoiceState(settingsRef.current.voiceEnabled ? "ready" : "offline");
            setStatusMessage("Ready");
          }
        } else if (msg.type === "audio" && typeof msg.data === "string") {
          schedulePcmPlayback(msg.data, Number(msg.sampleRate) || 24000);
        } else if (msg.type === "inputTranscript" && typeof msg.text === "string") {
          setVoiceState("transcribing");
          inputBufferTextRef.current += msg.text;
          setLiveInputCaption(inputBufferTextRef.current);
        } else if (msg.type === "outputTranscript" && typeof msg.text === "string") {
          outputBufferTextRef.current += msg.text;
          setLiveOutputCaption(outputBufferTextRef.current);
        } else if (msg.type === "interrupted") {
          stopPlaybackOnly();
          setVoiceState("interrupted");
          setStatusMessage("Interrupted — standing by");
        } else if (msg.type === "turnComplete") {
          const nowLabel = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
          const inText = inputBufferTextRef.current.trim();
          const outText = outputBufferTextRef.current.trim();
          if (inText) {
            void executeAllowlistedAction(inText, true);
            appendTranscript({
              id: `u-${Date.now()}`,
              role: "user",
              content: inText,
              timestamp: nowLabel,
              source: "gemini-4-live",
            });
          }
          if (outText) {
            appendTranscript({
              id: `a-${Date.now() + 1}`,
              role: "assistant",
              content: outText,
              timestamp: nowLabel,
              source: "gemini-4-live",
            });
          }
          inputBufferTextRef.current = "";
          outputBufferTextRef.current = "";
          setLiveInputCaption("");
          setLiveOutputCaption("");
        } else if (msg.type === "error") {
          const detail = typeof msg.message === "string" ? msg.message : "Live voice session error.";
          setErrorMessage(detail);
          setVoiceState("error");
          setStatusMessage("Live voice error");
        }
      };

      ws.onerror = () => {
        startingRef.current = false;
        setErrorMessage("Could not maintain WebSocket connection to /live.");
        setVoiceState("error");
        setStatusMessage("Connection failed");
      };

      ws.onclose = () => {
        if (micStreamRef.current) teardownLiveSession();
      };

      const inputCtx = createAudioContext({ sampleRate: 16000 });
      inputAudioCtxRef.current = inputCtx;
      const source = inputCtx.createMediaStreamSource(stream);
      const processor = inputCtx.createScriptProcessor(4096, 1, 1);
      processorRef.current = processor;

      processor.onaudioprocess = (e) => {
        if (isMutedRef.current) {
          setAudioLevel(0);
          return;
        }
        const channel = e.inputBuffer.getChannelData(0);
        const amp = computeRmsAmplitude(channel);
        if (activeSourcesRef.current.length === 0) setAudioLevel(amp);
        if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
          wsRef.current.send(
            JSON.stringify({
              type: "audio",
              data: float32ToPcm16Base64(channel),
            })
          );
        }
      };

      source.connect(processor);
      processor.connect(inputCtx.destination);
    } catch (err) {
      teardownLiveSession();
      const message =
        err instanceof Error ? err.message : "Microphone permission was denied or no audio input is available.";
      setErrorMessage(message);
      setVoiceState("error");
      setStatusMessage("Microphone permission required");
    }
  }, [appendTranscript, executeAllowlistedAction, refreshDevices, schedulePcmPlayback, stop, stopPlaybackOnly, teardownLiveSession]);

  const startConversation = useCallback(async () => {
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      stop();
      return;
    }
    if (!settingsRef.current.micConsentGranted) {
      setMicConsentPromptOpen(true);
      setStatusMessage("Explicit microphone consent required before listening.");
      return;
    }
    await beginLiveSession();
  }, [beginLiveSession, stop]);

  const grantMicConsentAndStart = useCallback(async () => {
    updateSettings({ micConsentGranted: true });
    setMicConsentPromptOpen(false);
    await beginLiveSession();
  }, [beginLiveSession, updateSettings]);

  // Global keyboard shortcut: Alt+J toggles Talk / Stop cleanly without hijacking typing
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.altKey && e.key.toLowerCase() === "j") {
        const tag = (document.activeElement?.tagName || "").toLowerCase();
        if (tag === "input" || tag === "textarea" || tag === "select") return;
        e.preventDefault();
        void startConversation();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [startConversation]);

  const sendTextMessage = useCallback(
    async (rawText: string) => {
      const text = rawText.trim();
      if (!text) return;
      if (financeRef.current.emergencyStopActive) {
        setErrorMessage("Emergency stop is active. Release it with admin confirmation before sending commands.");
        setVoiceState("error");
        return;
      }

      const nowLabel = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
      appendTranscript({ id: `u-${Date.now()}`, role: "user", content: text, timestamp: nowLabel });
      setErrorMessage(null);

      // Run allowlisted command router BEFORE sending to any AI provider
      const handled = await executeAllowlistedAction(text, false);
      if (handled) return;

      if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
        wsRef.current.send(JSON.stringify({ type: "text", text }));
        setVoiceState("thinking");
        setStatusMessage(`Sent to active ${settingsRef.current.personality.assistantName} session...`);
        return;
      }

      if (settingsRef.current.processingScope === "local-only") {
        appendTranscript({
          id: `loc-${Date.now()}`,
          role: "system",
          content:
            "Local-only processing is enabled and Ollama is not installed on this host. Switch to Authorized External Processing in Personality & Voice Settings to consult Gemini Helium, or ask for a 'morning briefing' for verified local data.",
          timestamp: nowLabel,
          source: "local-notice",
        });
        setVoiceState("ready");
        setStatusMessage("Local LLM unavailable — external calls blocked by preference");
        return;
      }

      setVoiceState("thinking");
      setStatusMessage(`Consulting ${settingsRef.current.personality.assistantName} (gemini-helium)...`);

      try {
        const recentHistory = transcript.slice(-8).map((m) => ({
          role: m.role === "assistant" ? "assistant" : "user",
          content: m.content,
        }));
        const res = await fetch("/api/mentor/chat", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            message: text,
            mode: coachingModeRef.current,
            privacyMode: settingsRef.current.privacyMode,
            personality: settingsRef.current.personality,
            snapshot: settingsRef.current.privacyMode
              ? undefined
              : buildFinancialSnapshotText(financeRef.current),
            history: recentHistory,
          }),
        });
        const data = (await res.json()) as { reply?: string; error?: string };
        if (!res.ok || !data.reply) throw new Error(data.error || "Mentor response failed.");

        appendTranscript({
          id: `a-${Date.now()}`,
          role: "assistant",
          content: data.reply,
          timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
          source: "gemini-helium",
        });

        if (settingsRef.current.speakResponses && settingsRef.current.voiceEnabled) {
          await speakText(data.reply);
        } else {
          setVoiceState("ready");
          setStatusMessage("Reply received — ready");
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Failed to reach mentor endpoint.";
        setErrorMessage(msg);
        setVoiceState("error");
        setStatusMessage("Mentor unavailable");
        appendTranscript({
          id: `err-${Date.now()}`,
          role: "system",
          content: msg,
          timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
          source: "local-notice",
        });
      }
    },
    [appendTranscript, executeAllowlistedAction, speakText, transcript]
  );

  const clearTranscript = useCallback(() => {
    setTranscript(buildInitialMessages(settingsRef.current));
    setErrorMessage(null);
  }, []);

  const value = useMemo<VoiceController>(
    () => ({
      state: voiceState,
      statusMessage,
      errorMessage,
      audioLevel,
      settings,
      coachingMode,
      microphones,
      browserVoices,
      transcript,
      liveInputCaption,
      liveOutputCaption,
      geminiConfigured,
      fishConfigured,
      fishStatus,
      fishStatusDetail,
      fishVoices,
      fishVoicesError,
      fishUsage,
      pendingCloudConsent,
      isSpeaking: voiceState === "speaking",
      isMuted,
      micConsentPromptOpen,
      setMicConsentPromptOpen,
      grantMicConsentAndStart,
      toggleMute,
      updateSettings,
      saveSettings,
      updatePersonality,
      setCoachingMode,
      refreshDevices,
      refreshFishStatus,
      fetchFishVoices,
      testFishConnection,
      saveFishLimits,
      approveCloudConsentAndSpeak,
      speakLocalFallbackForConsent,
      dismissCloudConsent,
      startConversation,
      interrupt,
      stop,
      sendTextMessage,
      speakText,
      deliverBriefing,
      triggerGreeting,
      clearTranscript,
    }),
    [
      voiceState,
      statusMessage,
      errorMessage,
      audioLevel,
      settings,
      coachingMode,
      microphones,
      browserVoices,
      transcript,
      liveInputCaption,
      liveOutputCaption,
      geminiConfigured,
      fishConfigured,
      fishStatus,
      fishStatusDetail,
      fishVoices,
      fishVoicesError,
      fishUsage,
      pendingCloudConsent,
      isMuted,
      micConsentPromptOpen,
      grantMicConsentAndStart,
      toggleMute,
      updateSettings,
      saveSettings,
      updatePersonality,
      setCoachingMode,
      refreshDevices,
      refreshFishStatus,
      fetchFishVoices,
      testFishConnection,
      saveFishLimits,
      approveCloudConsentAndSpeak,
      speakLocalFallbackForConsent,
      dismissCloudConsent,
      startConversation,
      interrupt,
      stop,
      sendTextMessage,
      speakText,
      deliverBriefing,
      triggerGreeting,
      clearTranscript,
    ]
  );

  return <VoiceContext.Provider value={value}>{children}</VoiceContext.Provider>;
}

export function useVoice() {
  const ctx = useContext(VoiceContext);
  if (!ctx) throw new Error("useVoice must be used inside VoiceProvider");
  return ctx;
}
