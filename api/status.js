/**
 * Vercel Serverless Function — GET /api/status
 *
 * Reports capability status for the deployed frontend. When FORTRESS_BACKEND_URL
 * is configured it probes the tunneled FastAPI backend (/api/v2/health) so the UI
 * reflects real reachability instead of a hardcoded state. Gemini / Fish Audio /
 * local runtimes are never available on Vercel and are reported as unconfigured.
 */
const BACKEND = (process.env.FORTRESS_BACKEND_URL || "").trim().replace(/\/+$/, "");

async function probeBackend() {
  if (!BACKEND) return false;
  try {
    const res = await fetch(`${BACKEND}/api/v2/health`, { signal: AbortSignal.timeout(4_000) });
    return res.ok;
  } catch {
    return false;
  }
}

export default async function handler(req, res) {
  const online = await probeBackend();
  res.setHeader("Cache-Control", "no-store");
  res.status(200).json({
    geminiConfigured: false,
    fishConfigured: false,
    providers: {
      fishAudio: {
        name: "Fish Audio TTS",
        status: "unconfigured",
        model: "s3-pro",
        voiceConfigured: false,
        detail: "Voice synthesis is disabled on Vercel. Run locally with FISH_API_KEY to enable it.",
      },
      geminiChat: {
        name: "Gemini Helium Mentor",
        status: "unconfigured",
        model: "gemini-helium",
      },
      geminiTts: {
        name: "Gemini TTS",
        status: "unconfigured",
        model: "gemini-3.8-flash-lite-tts",
      },
      geminiLive: {
        name: "Gemini Live Voice",
        status: "unconfigured",
        model: "gemini-4-live",
      },
      ollama: {
        name: "Ollama Local LLM",
        status: "not_installed",
        detail: "Not available on Vercel (local-only runtime).",
      },
      hermes: {
        name: "Hermes Agent Runtime",
        status: online ? "in_process_skills" : "offline",
        detail: online
          ? "10 deterministic skills served by the live backend"
          : "Live backend tunnel is not reachable right now.",
      },
    },
    backend: {
      pythonApi: online ? "connected" : "offline",
      sqliteLedger: online ? "connected" : "offline",
      hermesOrchestrator: online ? "in_process_skills" : "offline",
      ollamaRuntime: "not_installed",
      mockFixtureMode: !online,
    },
  });
}
