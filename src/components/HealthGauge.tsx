interface HealthGaugeProps {
  score: number;
  size?: number;
  label?: string;
}

export function HealthGauge({ score, size = 104, label = "HEALTH" }: HealthGaugeProps) {
  const clamped = Math.max(0, Math.min(100, score));
  const strokeWidth = 8;
  const radius = (size - strokeWidth * 2) / 2;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference - (clamped / 100) * circumference;

  const color =
    clamped >= 80 ? "#00D9FF" : clamped >= 65 ? "#B6FF00" : clamped >= 50 ? "#FFD166" : "#FF355E";

  return (
    <div className="relative flex flex-col items-center justify-center shrink-0" style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90">
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke="rgba(0, 217, 255, 0.14)"
          strokeWidth={strokeWidth}
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke={color}
          strokeWidth={strokeWidth}
          strokeDasharray={circumference}
          strokeDashoffset={offset}
          strokeLinecap="round"
          style={{ filter: `drop-shadow(0 0 6px ${color})` }}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="font-mono-num text-xl font-bold text-[#EAF6FF] leading-none">{clamped}</span>
        <span className="font-display text-[9px] tracking-[0.14em] text-[#8194AA] mt-1">{label}</span>
      </div>
    </div>
  );
}
