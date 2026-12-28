import type { VoiceState } from "../types/finance";

interface VoiceWaveformProps {
  state: VoiceState;
  audioLevel: number;
  bars?: number;
  height?: number;
}

export function VoiceWaveform({ state, audioLevel, bars = 42, height = 52 }: VoiceWaveformProps) {
  const active =
    state === "listening" ||
    state === "speaking" ||
    state === "connecting" ||
    state === "transcribing" ||
    state === "thinking";
  const color =
    state === "listening"
      ? "#B6FF00"
      : state === "speaking"
      ? "#00D9FF"
      : state === "transcribing"
      ? "#FFD166"
      : state === "thinking"
      ? "#8B5CF6"
      : state === "interrupted"
      ? "#FFB020"
      : state === "muted"
      ? "#8194AA"
      : state === "error"
      ? "#FF355E"
      : state === "connecting"
      ? "#FFD166"
      : state === "ready"
      ? "#00D9FF"
      : "#4B5E73";

  return (
    <div
      className="flex w-full items-center justify-center gap-[3px] px-2"
      style={{ height }}
      aria-label={active ? `Active voice waveform (${state})` : `Voice waveform ${state}`}
    >
      {Array.from({ length: bars }, (_, idx) => {
        const centerDist = Math.abs(idx - (bars - 1) / 2) / ((bars - 1) / 2);
        const envelope = Math.max(0.16, 1 - centerDist * 0.85);
        const waveFactor = active
          ? Math.max(0.12, audioLevel * (0.55 + Math.abs(Math.sin(idx * 0.72 + audioLevel * 12)) * 0.85))
          : 0.06;
        const barHeight = Math.round(Math.max(3, Math.min(height - 6, height * envelope * waveFactor)));

        return (
          <span
            key={idx}
            className="w-[3px] rounded-full transition-transform duration-100"
            style={{
              height: `${barHeight}px`,
              backgroundColor: color,
              opacity: active ? 0.55 + envelope * 0.45 : 0.28,
              boxShadow: active ? `0 0 8px ${color}` : "none",
            }}
          />
        );
      })}
    </div>
  );
}
