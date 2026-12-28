/**
 * Vercel Serverless Function — GET /api/status
 *
 * The Vercel deployment is the portfolio demo: there is no Express server,
 * no FastAPI backend, and no Gemini/Fish Audio keys. Report that honestly so
 * the UI shows "demo / unconfigured" instead of probing a backend that is
 * not there. Mirrors the response shape of the Express /api/status route.
 */
export default function handler(req, res) {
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
        detail: "Vercel portfolio demo: voice synthesis is disabled. Run locally with FISH_API_KEY to enable it.",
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
        status: "not_installed",
        detail: "Not available on Vercel; the 10 deterministic skills run in the local Python backend.",
      },
    },
    backend: {
      pythonApi: "offline",
      sqliteLedger: "offline",
      hermesOrchestrator: "offline",
      ollamaRuntime: "not_installed",
      mockFixtureMode: true,
    },
  });
}
