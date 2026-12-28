# FORTRESS FINANCIAL — Architecture Notes

## 1. Replaceable Backend Adapter

All UI workspaces read and mutate financial records through `FinanceContext`, which calls `FortressApiAdapter`:

- `src/services/apiAdapter.ts`: Backend-agnostic TypeScript contract.
- `src/services/mockApiAdapter.ts`: Phase 1 browser `localStorage` implementation using fictional household fixtures (`src/services/mockData.ts`).
- **Phase 2 Migration**: Implement `PythonSqliteApiAdapter implements FortressApiAdapter` pointing at your local Python FastAPI/Flask + SQLite + Hermes + Ollama server, then swap the exported instance.

## 2. Shared VoiceController Flow

One `VoiceContext` instance drives:
1. Command Center interactive holographic sphere & voice console
2. Dedicated AI Financial Mentor workspace
3. Persistent Global Footer bar & Voice Settings modal

Audio pipeline rules:
- Live capture: 16kHz mono PCM (`audio/pcm;rate=16000`) streamed via WebSocket `/live`.
- Live playback: 24kHz mono PCM scheduled sequentially on a dedicated `AudioContext` for gapless output.
- Unary TTS: `POST /api/tts` returns a complete RIFF/WAV file (`audio/wav`, 24kHz mono 16-bit) played directly via `HTMLAudioElement`.
- Honesty invariant: Amplitude meter and waveform reflect real audio buffers only (flat when idle). Error states propagate transparently.

## 3. Privacy & Safety Controls

- **Privacy Mode**: Masks all rendered monetary figures (`$••••`) and strips the financial fixture snapshot from outbound Gemini chat/live system instructions.
- **Emergency Stop**: Halts active voice sessions, blocks outbound mentor prompts, and highlights safety override status globally across the shell.
- **Manual Control**: Explicit human-in-the-loop toggle synchronized across Command Center and Hermes Operations.
