"use client";

import { useEffect, useRef, useState, createContext, useCallback } from "react";
import { GradientOrb, type GradientOrbConfig } from "./GradientOrb";
import dynamic from "next/dynamic";
import { eventBus } from "@/lib/core/events";
import { ArchitectureHUD } from "./hud/ArchitectureHUD";
import { OperoSysMonitor } from "./hud/OperoSysMonitor";
import { OperoFooter } from "./hud/OperoFooter";
import { OperoContentPanel } from "./hud/OperoContentPanel";
import type { VoiceState } from "@/hooks/useVoiceRuntime";

const OperoHUD = dynamic(
  () => import("./hud/OperoHUD").then((m) => m.OperoHUD),
  { ssr: false }
);

export const VoiceStateContext = createContext<VoiceState>("IDLE");

/* ═══════════════════════════════════════════════
   TYPES & CONSTANTS
   ═══════════════════════════════════════════════ */

type Stage =
  | "idle"
  | "listening"
  | "thinking"
  | "planning"
  | "executing"
  | "approval"
  | "verified"
  | "stopped";

const STAGE_LABEL: Record<Stage, string> = {
  idle: "READY",
  listening: "LISTENING",
  thinking: "THINKING",
  planning: "PLANNING",
  executing: "EXECUTING",
  approval: "APPROVAL REQUIRED",
  verified: "VERIFIED",
  stopped: "STOPPED",
};

const STAGE_MSG: Record<Stage, string> = {
  idle: 'Say "Hey OPERO" to begin',
  listening: "Listening...",
  thinking: "Understanding your request...",
  planning: "Creating action plan...",
  executing: "Performing action...",
  approval: "Waiting for approval...",
  verified: "Operation completed",
  stopped: "Operation cancelled",
};

const STAGE_COLOR: Record<Stage, string> = {
  idle: "#FFD700",
  listening: "#4169E1",
  thinking: "#6495ED",
  planning: "#7B68EE",
  executing: "#DC143C",
  approval: "#FFBF00",
  verified: "#FFA500",
  stopped: "#B8860B",
};

const VOICE_TO_STAGE: Record<VoiceState, Stage> = {
  IDLE: "idle",
  CONNECTING: "thinking",
  LISTENING: "listening",
  THINKING: "thinking",
  SPEAKING: "executing",
  ERROR: "stopped",
  DISCONNECTED: "stopped",
};

/* eslint-disable @typescript-eslint/no-unused-vars */
type ColorTriple = [number, number, number];
/* eslint-enable @typescript-eslint/no-unused-vars */

const STAGE_ORB: Record<Stage, GradientOrbConfig> = {
  idle: {
    colors: [
      [1.0, 0.843, 0.0],
      [1.0, 0.549, 0.0],
      [0.196, 0.804, 0.196],
    ],
    rotationSpeed: 0.3,
    noiseScale: 0.65,
    innerRadius: 0.1,
  },
  listening: {
    colors: [
      [0.255, 0.412, 0.882],
      [0.541, 0.169, 0.886],
      [0.18, 0.18, 0.55],
    ],
    rotationSpeed: 0.5,
    noiseScale: 0.7,
    innerRadius: 0.12,
  },
  thinking: {
    colors: [
      [0.392, 0.584, 0.925],
      [0.45, 0.3, 0.85],
      [0.25, 0.25, 0.7],
    ],
    rotationSpeed: 0.8,
    noiseScale: 0.8,
    innerRadius: 0.15,
  },
  planning: {
    colors: [
      [0.36, 0.5, 0.9],
      [0.4, 0.25, 0.82],
      [0.3, 0.2, 0.78],
    ],
    rotationSpeed: 0.65,
    noiseScale: 0.75,
    innerRadius: 0.13,
  },
  executing: {
    colors: [
      [0.863, 0.078, 0.078],
      [0.722, 0.09, 0.15],
      [0.5, 0.05, 0.05],
    ],
    rotationSpeed: 1.0,
    noiseScale: 0.9,
    innerRadius: 0.18,
  },
  approval: {
    colors: [
      [1.0, 0.753, 0.0],
      [1.0, 0.5, 0.0],
      [0.85, 0.65, 0.129],
    ],
    rotationSpeed: 0.35,
    noiseScale: 0.55,
    innerRadius: 0.11,
  },
  verified: {
    colors: [
      [1.0, 0.88, 0.0],
      [1.0, 0.6, 0.0],
      [0.25, 0.87, 0.25],
    ],
    rotationSpeed: 0.5,
    noiseScale: 0.6,
    innerRadius: 0.12,
  },
  stopped: {
    colors: [
      [0.722, 0.525, 0.04],
      [0.65, 0.35, 0.02],
      [0.4, 0.32, 0.05],
    ],
    rotationSpeed: 0.15,
    noiseScale: 0.35,
    innerRadius: 0.08,
  },
};

/* ═══════════════════════════════════════════════
   BACKGROUND PARTICLES (Canvas 2D)
   ═══════════════════════════════════════════════ */

function BackgroundParticles() {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const resize = () => {
      canvas.width = window.innerWidth;
      canvas.height = window.innerHeight;
    };
    resize();
    window.addEventListener("resize", resize);

    const particles = Array.from({ length: 60 }, () => ({
      x: Math.random() * canvas.width,
      y: Math.random() * canvas.height,
      vx: (Math.random() - 0.5) * 0.08,
      vy: (Math.random() - 0.5) * 0.08,
      r: 0.3 + Math.random() * 0.6,
      o: 0.02 + Math.random() * 0.06,
    }));

    let raf: number;
    const draw = () => {
      raf = requestAnimationFrame(draw);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      for (const p of particles) {
        p.x += p.vx;
        p.y += p.vy;
        if (p.x < 0) p.x = canvas.width;
        if (p.x > canvas.width) p.x = 0;
        if (p.y < 0) p.y = canvas.height;
        if (p.y > canvas.height) p.y = 0;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(102, 126, 234, ${p.o})`;
        ctx.fill();
      }
    };
    draw();

    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", resize);
    };
  }, []);

  return (
    <canvas ref={ref} className="absolute inset-0 w-full h-full" style={{ opacity: 0.6 }} />
  );
}

/* ═══════════════════════════════════════════════
   REACTOR CORE — Mark-LIV-inspired SVG HUD
   ═══════════════════════════════════════════════ */

function OrbRings({ stage }: { stage: Stage }) {
  const color = STAGE_COLOR[stage];
  const isActive = stage !== "idle" && stage !== "stopped";
  const isThinking = stage === "thinking" || stage === "planning";
  const isExecuting = stage === "executing";

  const arcRate = 1.0 + (isThinking ? 1.9 : 0) + (isExecuting ? 1.2 : 0);

  return (
    <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
      <svg
        className="absolute"
        style={{ width: "120%", height: "120%" }}
        viewBox="0 0 400 400"
      >
        <defs>
          <radialGradient id="opero-atmosphere" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor={color} stopOpacity={isActive ? 0.12 : 0.04} />
            <stop offset="45%" stopColor={color} stopOpacity={isActive ? 0.06 : 0.02} />
            <stop offset="78%" stopColor={color} stopOpacity={isActive ? 0.02 : 0.005} />
            <stop offset="100%" stopColor={color} stopOpacity="0" />
          </radialGradient>
        </defs>

        <circle cx="200" cy="200" r="140" fill="url(#opero-atmosphere)" />

        {[
          { x: 20, y: 20, sx: 1, sy: 1 },
          { x: 380, y: 20, sx: -1, sy: 1 },
          { x: 20, y: 380, sx: 1, sy: -1 },
          { x: 380, y: 380, sx: -1, sy: -1 },
        ].map((c, i) => (
          <g key={`corner-${i}`} stroke={color} strokeWidth="1.2" strokeOpacity={isActive ? 0.35 : 0.12} fill="none">
            <line x1={c.x} y1={c.y} x2={c.x + c.sx * 18} y2={c.y} />
            <line x1={c.x} y1={c.y} x2={c.x} y2={c.y + c.sy * 18} />
          </g>
        ))}

        <g stroke={color} strokeWidth="0.6" strokeOpacity={isActive ? 0.12 : 0.05}>
          <line x1="0" y1="200" x2="130" y2="200" />
          <line x1="270" y1="200" x2="400" y2="200" />
          <line x1="200" y1="0" x2="200" y2="130" />
          <line x1="200" y1="270" x2="200" y2="400" />
        </g>

        <circle cx="200" cy="200" r="180" fill="none" stroke={color} strokeWidth="0.5" strokeOpacity={isActive ? 0.25 : 0.08} />
        <circle cx="200" cy="200" r="168" fill="none" stroke={color} strokeWidth="0.4" strokeOpacity={isActive ? 0.12 : 0.04} />

        {Array.from({ length: 72 }, (_, i) => {
          const angle = (i * 5 * Math.PI) / 180;
          const cos = Math.cos(angle);
          const sin = Math.sin(angle);
          const isMajor = i % 3 === 0;
          const r1 = isMajor ? 160 : 170;
          const r2 = 178;
          return (
            <line
              key={`grad-${i}`}
              x1={200 + cos * r1}
              y1={200 + sin * r1}
              x2={200 + cos * r2}
              y2={200 + sin * r2}
              stroke={color}
              strokeWidth={isMajor ? "1" : "0.5"}
              strokeOpacity={isActive ? (isMajor ? 0.35 : 0.15) : (isMajor ? 0.12 : 0.05)}
            />
          );
        })}

        {[
          { r: 173, span: 118, count: 2, dir: 1, opacity: 0.6, width: 1.8, colorRef: "acc" },
          { r: 153, span: 82, count: 3, dir: -1, opacity: 0.3, width: 1.2, colorRef: "main" },
          { r: 137, span: 150, count: 1, dir: 1, opacity: 0.35, width: 1.4, colorRef: "acc" },
          { r: 119, span: 64, count: 4, dir: -1, opacity: 0.2, width: 1.0, colorRef: "main" },
          { r: 98, span: 128, count: 2, dir: 1, opacity: 0.22, width: 1.1, colorRef: "main" },
        ].map((arc, k) => {
          const arcColor = arc.colorRef === "acc" ? "#f59e0b" : color;
          return Array.from({ length: arc.count }, (_, s) => {
            const baseAngle = ((k * 47 + s * (360 / arc.count)) % 360);
            const sweep = arc.span;
            const startAngle = baseAngle;
            const endAngle = startAngle + sweep;
            const startRad = (startAngle * Math.PI) / 180;
            const endRad = (endAngle * Math.PI) / 180;
            const x1 = 200 + Math.cos(startRad) * arc.r;
            const y1 = 200 + Math.sin(startRad) * arc.r;
            const x2 = 200 + Math.cos(endRad) * arc.r;
            const y2 = 200 + Math.sin(endRad) * arc.r;
            const largeArc = sweep > 180 ? 1 : 0;
            return (
              <path
                key={`arc-${k}-${s}`}
                d={`M ${x1} ${y1} A ${arc.r} ${arc.r} 0 ${largeArc} 1 ${x2} ${y2}`}
                fill="none"
                stroke={arcColor}
                strokeWidth={arc.width}
                strokeOpacity={isActive ? arc.opacity : arc.opacity * 0.4}
                style={{
                  transformOrigin: "200px 200px",
                  animation: `opero-orbit${arc.dir < 0 ? "-reverse" : ""} ${isActive ? `${20 / arcRate}s` : "40s"} linear infinite`,
                }}
              />
            );
          });
        })}

        {Array.from({ length: 60 }, (_, i) => {
          const angle = (i * 6 * Math.PI) / 180;
          const cos = Math.cos(angle);
          const sin = Math.sin(angle);
          const ringR = 75;
          const spikeH = isActive ? 6 + Math.sin(i * 0.7) * 3 : 2;
          return (
            <line
              key={`spike-${i}`}
              x1={200 + cos * ringR}
              y1={200 + sin * ringR}
              x2={200 + cos * (ringR + spikeH)}
              y2={200 + sin * (ringR + spikeH)}
              stroke={color}
              strokeWidth="1.2"
              strokeOpacity={isActive ? 0.2 : 0.06}
            />
          );
        })}

        <circle
          cx="200"
          cy="200"
          r="64"
          fill="none"
          stroke="#f59e0b"
          strokeWidth="1.2"
          strokeOpacity={isActive ? 0.3 : 0.1}
        />
      </svg>
    </div>
  );
}

/* ═══════════════════════════════════════════════
   GRID BACKGROUND
   ═══════════════════════════════════════════════ */

function GridBackground() {
  return (
    <div
      className="absolute inset-0 pointer-events-none"
      style={{
        backgroundImage: `
          linear-gradient(rgba(102, 126, 234, 0.015) 1px, transparent 1px),
          linear-gradient(90deg, rgba(102, 126, 234, 0.015) 1px, transparent 1px)
        `,
        backgroundSize: "48px 48px",
        opacity: 0.5,
      }}
    />
  );
}

/* ═══════════════════════════════════════════════
   HEADER — Mark-LIV style (54px)
   ═══════════════════════════════════════════════ */

function Header({ stage, debugMode, onToggleDebug }: { stage: Stage; debugMode: boolean; onToggleDebug: () => void }) {
  const [clock, setClock] = useState('');
  const stateColor = STAGE_COLOR[stage];

  useEffect(() => {
    const update = () => {
      const now = new Date();
      setClock(now.toLocaleTimeString('en-US', { hour12: false }));
    };
    update();
    const interval = setInterval(update, 1000);
    return () => clearInterval(interval);
  }, []);

  return (
    <header
      style={{
        height: '54px',
        minHeight: '54px',
        background: '#000d14',
        borderBottom: '1px solid #1a5c7a',
        display: 'flex',
        alignItems: 'center',
        padding: '0 16px',
        gap: '16px',
        flexShrink: 0,
        zIndex: 30,
      }}
    >
      {/* Left: Logo + Branding */}
      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
        <div
          style={{
            width: '28px',
            height: '28px',
            borderRadius: '6px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            fontWeight: 900,
            fontSize: '12px',
            background: 'rgba(255,255,255,0.88)',
            color: '#030308',
            boxShadow: '0 0 12px rgba(255,255,255,0.1)',
          }}
        >
          O
        </div>
        <div>
          <div style={{ fontWeight: 600, fontSize: '14px', color: '#d8f8ff', letterSpacing: '0.05em' }}>
            OPERO
          </div>
          <div style={{ fontSize: '7px', color: '#3a8a9a', letterSpacing: '0.3em', textTransform: 'uppercase' }}>
            Universal AI Operator
          </div>
        </div>
      </div>

      {/* Debug toggle */}
      <button
        onClick={onToggleDebug}
        style={{
          fontSize: '8px',
          letterSpacing: '0.12em',
          textTransform: 'uppercase',
          padding: '2px 8px',
          borderRadius: '3px',
          border: 'none',
          cursor: 'pointer',
          color: debugMode ? 'rgba(74, 222, 128, 0.7)' : 'rgba(255,255,255,0.15)',
          background: debugMode ? 'rgba(74, 222, 128, 0.08)' : 'transparent',
        }}
      >
        Debug
      </button>

      <div style={{ flex: 1 }} />

      {/* Center: State label */}
      <div style={{ textAlign: 'center' }}>
        <div
          style={{
            fontSize: '13px',
            fontWeight: 700,
            letterSpacing: '0.2em',
            color: `${stateColor}cc`,
            fontFamily: 'monospace',
          }}
        >
          {STAGE_LABEL[stage]}
        </div>
        <div style={{ fontSize: '7px', color: '#3a8a9a', letterSpacing: '0.15em' }}>
          {STAGE_MSG[stage]}
        </div>
      </div>

      <div style={{ flex: 1 }} />

      {/* Right: Clock */}
      <div style={{ textAlign: 'right' }}>
        <div style={{ fontSize: '12px', fontWeight: 600, color: '#8ffcff', fontFamily: 'monospace', letterSpacing: '0.1em' }}>
          {clock}
        </div>
        <div style={{ fontSize: '7px', color: '#3a8a9a', letterSpacing: '0.05em' }}>
          {new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}
        </div>
      </div>
    </header>
  );
}

/* ═══════════════════════════════════════════════
   OPERATOR CORE — MAIN EXPORT (Mark-LIV 3-column)
   ═══════════════════════════════════════════════ */

export default function OperatorCore() {
  const [voiceState, setVoiceState] = useState<VoiceState>("IDLE");
  const [debugMode, setDebugMode] = useState(false);

  const stage: Stage = VOICE_TO_STAGE[voiceState] || "idle";
  const stateColor = STAGE_COLOR[stage];

  const handleStateChange = useCallback((state: VoiceState) => {
    setVoiceState(state);
  }, []);

  return (
    <VoiceStateContext.Provider value={voiceState}>
      <main
        style={{
          height: '100vh',
          width: '100vw',
          overflow: 'hidden',
          display: 'flex',
          flexDirection: 'column',
          background: '#030308',
          color: '#e2e8f0',
        }}
      >
        {/* ═══ HEADER ═══ */}
        <Header stage={stage} debugMode={debugMode} onToggleDebug={() => setDebugMode(!debugMode)} />

        {/* ═══ BODY — 3-column layout ═══ */}
        <div style={{ flex: 1, display: 'flex', minHeight: 0, overflow: 'hidden' }}>
          {/* LEFT PANEL — Sys Monitor */}
          <OperoSysMonitor />

          {/* CENTER — HUD + Content */}
          <div style={{ flex: 5, display: 'flex', flexDirection: 'column', minHeight: 0, overflow: 'hidden', position: 'relative' }}>
            {/* Background layers */}
            <BackgroundParticles />
            <GridBackground />
            <div
              style={{
                position: 'absolute',
                inset: 0,
                pointerEvents: 'none',
                background: 'radial-gradient(ellipse at 50% 42%, rgba(102, 126, 234, 0.025), transparent 55%)',
              }}
            />

            {/* HUD Canvas — Reactor Core */}
            <div style={{ flex: 3, position: 'relative', minHeight: 0, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              {/* Orb container */}
              <div
                style={{
                  position: 'relative',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  width: 'min(340px, 45vw)',
                  height: 'min(340px, 45vh)',
                }}
              >
                <OrbRings stage={stage} />
                <div style={{ position: 'absolute', inset: 0 }}>
                  <GradientOrb config={STAGE_ORB[stage]} />
                </div>
                <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', pointerEvents: 'none', zIndex: 10 }}>
                  <div
                    style={{
                      fontSize: '12px',
                      fontWeight: 600,
                      letterSpacing: '0.2em',
                      transition: 'color 0.7s ease',
                      color: `${stateColor}cc`,
                      textTransform: 'uppercase',
                    }}
                  >
                    {STAGE_LABEL[stage]}
                  </div>
                </div>
              </div>
            </div>

            {/* Content Panel */}
            <OperoContentPanel />
          </div>

          {/* RIGHT PANEL — Activity + Controls */}
          <div
            style={{
              width: '340px',
              minWidth: '340px',
              background: '#000d14',
              borderLeft: '1px solid #0d3347',
              display: 'flex',
              flexDirection: 'column',
              overflow: 'hidden',
            }}
          >
            <OperoHUD onStateChange={handleStateChange} />
          </div>
        </div>

        {/* ═══ FOOTER ═══ */}
        <OperoFooter />

        {/* ═══ STOPPED OVERLAY ═══ */}
        {stage === "stopped" && (
          <div className="fixed inset-0 z-40 flex items-center justify-center pointer-events-none opero-fade-in">
            <div className="text-center">
              <div className="text-lg font-semibold" style={{ color: 'rgba(255,255,255,0.6)' }}>
                Operation Stopped
              </div>
              <div className="text-sm" style={{ color: 'rgba(255,255,255,0.2)' }}>
                No pending actions were executed
              </div>
            </div>
          </div>
        )}

        {/* ═══ VERIFIED OVERLAY ═══ */}
        {stage === "verified" && (
          <div className="fixed inset-0 z-40 flex items-center justify-center pointer-events-none opero-fade-in">
            <div className="text-center">
              <div className="flex items-center justify-center gap-2 mb-2">
                <svg
                  className="w-5 h-5"
                  style={{ color: '#34d399' }}
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    d="M9 12.75L11.25 15 15 9.75M21 12a9 9 0 11-18 0 9 9 0 0118 0z"
                    style={{
                      strokeDasharray: 24,
                      animation: "opero-check-draw 0.6s ease-out 0.3s both",
                    }}
                  />
                </svg>
                <span className="text-lg font-semibold" style={{ color: 'rgba(52, 211, 153, 0.85)' }}>
                  Verified
                </span>
              </div>
              <div className="text-sm" style={{ color: 'rgba(255,255,255,0.25)' }}>{stage}</div>
            </div>
          </div>
        )}

        {/* Debug HUD */}
        {debugMode && <ArchitectureHUD eventBus={eventBus} />}
      </main>
    </VoiceStateContext.Provider>
  );
}
