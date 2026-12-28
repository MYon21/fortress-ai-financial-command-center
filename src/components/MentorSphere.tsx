import { useEffect, useRef, useState } from "react";
import { formatVoiceStateLabel } from "../config/personality";
import type { VoiceState } from "../types/finance";

interface MentorSphereProps {
  state: VoiceState;
  audioLevel: number;
  compact?: boolean;
  onClick?: () => void;
  title?: string;
  subtitle?: string;
}

interface SphereNode {
  theta: number;
  phi: number;
}

interface OrbitParticle {
  angle: number;
  speed: number;
  radius: number;
  height: number;
  size: number;
  color: string;
}

const STATE_ACCENT: Record<VoiceState, { primary: string; secondary: string; glow: string }> = {
  offline: { primary: "#8194AA", secondary: "#081525", glow: "rgba(129, 148, 170, 0.22)" },
  connecting: { primary: "#FFD166", secondary: "#00D9FF", glow: "rgba(255, 209, 102, 0.42)" },
  ready: { primary: "#00D9FF", secondary: "#007BFF", glow: "rgba(0, 217, 255, 0.38)" },
  listening: { primary: "#B6FF00", secondary: "#00D9FF", glow: "rgba(182, 255, 0, 0.45)" },
  transcribing: { primary: "#00D9FF", secondary: "#B6FF00", glow: "rgba(0, 217, 255, 0.44)" },
  thinking: { primary: "#8B5CF6", secondary: "#00D9FF", glow: "rgba(139, 92, 246, 0.48)" },
  speaking: { primary: "#00D9FF", secondary: "#FFD166", glow: "rgba(0, 217, 255, 0.58)" },
  interrupted: { primary: "#FFB020", secondary: "#007BFF", glow: "rgba(255, 176, 32, 0.42)" },
  muted: { primary: "#8194AA", secondary: "#8B5CF6", glow: "rgba(139, 92, 246, 0.22)" },
  error: { primary: "#FF355E", secondary: "#8B5CF6", glow: "rgba(255, 53, 94, 0.46)" },
};

export function MentorSphere({
  state,
  audioLevel,
  compact = false,
  onClick,
  title = "J.A.R.V.I.S.",
  subtitle = "FORTRESS FINANCIAL INTELLIGENCE CORE",
}: MentorSphereProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stateRef = useRef<VoiceState>(state);
  const levelRef = useRef<number>(audioLevel);
  const [canvasUnavailable, setCanvasUnavailable] = useState(false);

  stateRef.current = state;
  levelRef.current = audioLevel;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      setCanvasUnavailable(true);
      return;
    }

    const prefersReducedMotion =
      typeof window !== "undefined" &&
      Boolean(window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches);

    // Precompute geodesic points on unit sphere
    const nodes: SphereNode[] = [];
    const latSteps = 7;
    for (let i = 1; i < latSteps; i++) {
      const phi = (Math.PI * i) / latSteps;
      const ringCount = Math.max(8, Math.round(Math.sin(phi) * 20));
      for (let j = 0; j < ringCount; j++) {
        nodes.push({ phi, theta: (Math.PI * 2 * j) / ringCount });
      }
    }

    // Floating depth energy particles
    const particles: OrbitParticle[] = Array.from({ length: 36 }, (_, i) => ({
      angle: (Math.PI * 2 * i) / 36 + Math.random() * 0.3,
      speed: (0.002 + (i % 5) * 0.0007) * (i % 2 === 0 ? 1 : -1),
      radius: 1.2 + (i % 5) * 0.08,
      height: ((i % 9) - 4) * 0.14,
      size: 1.1 + (i % 3) * 0.6,
      color: i % 5 === 0 ? "#FFD166" : i % 4 === 0 ? "#8B5CF6" : "#00D9FF",
    }));

    let rafId = 0;
    let time = 0;
    let currentWidth = 0;
    let currentHeight = 0;

    const renderFrame = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const rect = canvas.getBoundingClientRect();
      const width = Math.max(160, Math.round(rect.width || currentWidth));
      const height = Math.max(160, Math.round(rect.height || currentHeight));
      currentWidth = width;
      currentHeight = height;

      if (canvas.width !== Math.round(width * dpr) || canvas.height !== Math.round(height * dpr)) {
        canvas.width = Math.round(width * dpr);
        canvas.height = Math.round(height * dpr);
      }

      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.clearRect(0, 0, width, height);

      const cx = width / 2;
      const cy = height / 2 - (compact ? 2 : 4);
      const palette = STATE_ACCENT[stateRef.current];
      const amp = Math.max(0, Math.min(1, levelRef.current));
      const pulse = 1 + amp * 0.06 + (stateRef.current === "speaking" ? Math.sin(time * 0.14) * 0.02 : 0);
      // Strict containment: outermost gold orbit is 1.54x baseRadius + shadowBlur (~14px),
      // so dividing min(width, height) by 3.55 guarantees zero clipping on all screen sizes.
      const safeRadius = Math.max(42, (Math.min(width, height) - 18) / 3.45);
      const baseRadius = safeRadius * pulse;

      // Holographic floor concentric projection rings (strictly bounded inside container)
      const floorY = Math.min(height - 10, cy + baseRadius * 1.18);
      for (let r = 1; r <= 3; r++) {
        ctx.beginPath();
        ctx.ellipse(
          cx,
          floorY,
          Math.min(cx - 8, baseRadius * (0.64 + r * 0.22)),
          Math.max(4, baseRadius * (0.09 + r * 0.04)),
          0,
          0,
          Math.PI * 2
        );
        ctx.strokeStyle = `rgba(0, 217, 255, ${0.30 - r * 0.07})`;
        ctx.lineWidth = r === 1 ? 1.4 : 0.9;
        ctx.stroke();
      }

      // Outer atmospheric bloom (clamped to container edge so zero clipping)
      const bloomR = Math.min(cx - 2, cy - 2, baseRadius * 1.68);
      const outerGrad = ctx.createRadialGradient(cx, cy, baseRadius * 0.2, cx, cy, bloomR);
      outerGrad.addColorStop(0, palette.glow);
      outerGrad.addColorStop(0.45, "rgba(0, 123, 255, 0.16)");
      outerGrad.addColorStop(0.8, "rgba(5, 10, 18, 0.04)");
      outerGrad.addColorStop(1, "rgba(5, 10, 18, 0)");
      ctx.fillStyle = outerGrad;
      ctx.beginPath();
      ctx.arc(cx, cy, bloomR, 0, Math.PI * 2);
      ctx.fill();

      // Technical compass tick ring behind sphere
      const compassR = baseRadius * 1.38;
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(time * 0.002);
      for (let i = 0; i < 72; i++) {
        const a = (Math.PI * 2 * i) / 72;
        const inner = i % 6 === 0 ? compassR - 9 : compassR - 4;
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * inner, Math.sin(a) * inner);
        ctx.lineTo(Math.cos(a) * compassR, Math.sin(a) * compassR);
        ctx.strokeStyle = i % 6 === 0 ? "rgba(0, 217, 255, 0.52)" : "rgba(0, 217, 255, 0.16)";
        ctx.lineWidth = i % 6 === 0 ? 1.5 : 0.8;
        ctx.stroke();
      }
      ctx.restore();

      // Helper to draw half of a tilted elliptical orbit (back or front for true 3D depth)
      const drawOrbit = (
        rx: number,
        ry: number,
        tilt: number,
        color: string,
        phase: number,
        half: "back" | "front",
        lineWidth: number
      ) => {
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(tilt);
        ctx.beginPath();
        const start = half === "back" ? Math.PI : 0;
        const end = half === "back" ? Math.PI * 2 : Math.PI;
        ctx.ellipse(0, 0, rx, ry, 0, start, end);
        ctx.strokeStyle = color;
        ctx.lineWidth = lineWidth;
        ctx.shadowColor = color;
        ctx.shadowBlur = half === "front" ? 12 : 4;
        ctx.globalAlpha = half === "front" ? 0.92 : 0.36;
        ctx.stroke();

        // Orbiting energy node on that half
        const nodeAngle = (phase + time * 0.015) % (Math.PI * 2);
        const isFront = nodeAngle >= 0 && nodeAngle <= Math.PI;
        if ((half === "front" && isFront) || (half === "back" && !isFront)) {
          const nx = Math.cos(nodeAngle) * rx;
          const ny = Math.sin(nodeAngle) * ry;
          ctx.beginPath();
          ctx.arc(nx, ny, half === "front" ? 4.2 : 2.6, 0, Math.PI * 2);
          ctx.fillStyle = "#EAF6FF";
          ctx.shadowColor = color;
          ctx.shadowBlur = 16;
          ctx.globalAlpha = 1;
          ctx.fill();
        }
        ctx.restore();
      };

      // Three elliptical orbital paths — BACK halves (+38° blue, -38° purple, 80° gold)
      const DEG = Math.PI / 180;
      drawOrbit(baseRadius * 1.44, baseRadius * 0.40, 38 * DEG, "#007BFF", 0.4, "back", 2.0);
      drawOrbit(baseRadius * 1.44, baseRadius * 0.40, -38 * DEG, "#8B5CF6", 2.5, "back", 2.0);
      drawOrbit(baseRadius * 1.54, baseRadius * 0.46, 80 * DEG, "#FFD166", 4.6, "back", 1.8);

      // Core dark glowing sphere backdrop
      const coreGrad = ctx.createRadialGradient(
        cx - baseRadius * 0.25,
        cy - baseRadius * 0.25,
        baseRadius * 0.12,
        cx,
        cy,
        baseRadius
      );
      coreGrad.addColorStop(0, "rgba(0, 217, 255, 0.40)");
      coreGrad.addColorStop(0.55, "rgba(0, 82, 194, 0.42)");
      coreGrad.addColorStop(1, "rgba(5, 14, 30, 0.92)");
      ctx.beginPath();
      ctx.arc(cx, cy, baseRadius, 0, Math.PI * 2);
      ctx.fillStyle = coreGrad;
      ctx.fill();
      ctx.strokeStyle = palette.primary;
      ctx.lineWidth = 2;
      ctx.shadowColor = palette.primary;
      ctx.shadowBlur = 18;
      ctx.stroke();
      ctx.shadowBlur = 0;

      // Project rotating geodesic mesh inside sphere
      const rotY = time * (stateRef.current === "thinking" ? 0.018 : 0.007);
      const rotX = 0.22;
      const projected = nodes.map((n) => {
        const sx = Math.sin(n.phi) * Math.cos(n.theta + rotY);
        const sy = Math.cos(n.phi);
        const sz = Math.sin(n.phi) * Math.sin(n.theta + rotY);

        const y1 = sy * Math.cos(rotX) - sz * Math.sin(rotX);
        const z1 = sy * Math.sin(rotX) + sz * Math.cos(rotX);
        return {
          x: cx + sx * baseRadius * 0.94,
          y: cy + y1 * baseRadius * 0.94,
          z: z1,
        };
      });

      // Neural connecting edges
      ctx.lineWidth = 0.8;
      for (let i = 0; i < projected.length; i++) {
        const a = projected[i];
        for (let j = i + 1; j < projected.length; j++) {
          const b = projected[j];
          const dist = Math.hypot(a.x - b.x, a.y - b.y);
          const threshold = baseRadius * 0.46;
          if (dist < threshold) {
            const depthAlpha = Math.max(0.06, ((a.z + b.z) * 0.5 + 1) * 0.34);
            ctx.strokeStyle = a.z > 0.2 ? palette.primary : palette.secondary;
            ctx.globalAlpha = depthAlpha * (1 - dist / threshold);
            ctx.beginPath();
            ctx.moveTo(a.x, a.y);
            ctx.lineTo(b.x, b.y);
            ctx.stroke();
          }
        }
      }

      // Nodes
      for (const p of projected) {
        const alpha = Math.max(0.15, (p.z + 1) * 0.46);
        ctx.globalAlpha = alpha;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.z > 0 ? 2.1 : 1.1, 0, Math.PI * 2);
        ctx.fillStyle = p.z > 0.45 ? "#EAF6FF" : palette.primary;
        ctx.fill();
      }
      ctx.globalAlpha = 1;

      // Ambient particles
      for (const pt of particles) {
        pt.angle += prefersReducedMotion ? 0 : pt.speed;
        const px = cx + Math.cos(pt.angle) * baseRadius * pt.radius;
        const py = cy + Math.sin(pt.angle) * baseRadius * 0.42 + pt.height * baseRadius;
        const depth = Math.sin(pt.angle);
        ctx.globalAlpha = 0.28 + (depth + 1) * 0.32;
        ctx.beginPath();
        ctx.arc(px, py, pt.size, 0, Math.PI * 2);
        ctx.fillStyle = pt.color;
        ctx.fill();
      }
      ctx.globalAlpha = 1;

      // Three elliptical orbital paths — FRONT halves (+38° blue, -38° purple, 80° gold)
      drawOrbit(baseRadius * 1.44, baseRadius * 0.40, 38 * DEG, "#007BFF", 0.4, "front", 2.2);
      drawOrbit(baseRadius * 1.44, baseRadius * 0.40, -38 * DEG, "#8B5CF6", 2.5, "front", 2.2);
      drawOrbit(baseRadius * 1.54, baseRadius * 0.46, 80 * DEG, "#FFD166", 4.6, "front", 2.0);

      ctx.restore();

      if (!prefersReducedMotion) {
        time += 1;
        rafId = requestAnimationFrame(renderFrame);
      }
    };

    renderFrame();
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(() => renderFrame()) : null;
    if (ro) ro.observe(canvas);
    return () => {
      cancelAnimationFrame(rafId);
      ro?.disconnect();
    };
  }, [compact]);

  const fallbackAccent = STATE_ACCENT[state];

  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={`AI Financial Mentor sphere, current state: ${state}. Click to toggle conversation.`}
      className={`group relative mx-auto flex w-full items-center justify-center overflow-hidden rounded-xl cursor-pointer focus-visible:outline-2 focus-visible:outline-[#00D9FF] ${
        compact
          ? "max-w-[260px] aspect-square min-h-[180px] max-h-[245px]"
          : "max-w-[340px] aspect-square min-h-[210px] max-h-[310px]"
      }`}
    >
      {canvasUnavailable ? (
        <div
          aria-hidden="true"
          className="h-[62%] w-[62%] rounded-full border-2"
          style={{
            borderColor: fallbackAccent.primary,
            background: `radial-gradient(circle at 35% 35%, ${fallbackAccent.glow}, rgba(0,82,194,0.35) 55%, rgba(5,14,30,0.92))`,
            boxShadow: `0 0 28px ${fallbackAccent.glow}`,
          }}
        />
      ) : (
        <canvas ref={canvasRef} className="h-full w-full block" />
      )}
      <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center select-none px-8 text-center">
        <span
          className={`max-w-[78%] font-display font-extrabold tracking-[0.14em] text-[#EAF6FF] fortress-text-glow leading-tight ${
            compact ? "text-base sm:text-xl" : "text-lg sm:text-2xl"
          }`}
        >
          {title}
        </span>
        <span
          className={`max-w-[78%] font-display font-semibold tracking-[0.2em] text-[#00D9FF] mt-1 leading-tight ${
            compact ? "text-[10px]" : "text-[11px] sm:text-xs"
          }`}
        >
          {subtitle}
        </span>
        <span className="mt-1.5 font-mono-num text-[10px] uppercase tracking-[0.18em] text-[#EAF6FF]/85">
          {formatVoiceStateLabel(state)}
        </span>
      </div>
    </button>
  );
}
