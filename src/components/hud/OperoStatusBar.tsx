'use client';

import type { VoiceState } from '@/hooks/useVoiceRuntime';

interface OperoStatusBarProps {
  voiceState: VoiceState;
  error: string | null;
}

const STATE_CONFIG: Record<VoiceState, { label: string; color: string }> = {
  IDLE: { label: 'Ready', color: '#94a3b8' },
  CONNECTING: { label: 'Connecting', color: '#fbbf24' },
  LISTENING: { label: 'Listening', color: '#34d399' },
  THINKING: { label: 'Reasoning', color: '#60a5fa' },
  SPEAKING: { label: 'Speaking', color: '#a78bfa' },
  ERROR: { label: 'Error', color: '#f87171' },
  DISCONNECTED: { label: 'Offline', color: '#64748b' },
};

export function OperoStatusBar({ voiceState, error }: OperoStatusBarProps) {
  const config = STATE_CONFIG[voiceState];

  return (
    <div
      style={{
        position: 'fixed',
        bottom: '0',
        left: '0',
        right: '0',
        height: '24px',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        gap: '6px',
        background: 'rgba(3, 3, 8, 0.5)',
        borderTop: '1px solid rgba(255, 255, 255, 0.02)',
        backdropFilter: 'blur(16px)',
        WebkitBackdropFilter: 'blur(16px)',
        zIndex: 25,
      }}
    >
      <div
        style={{
          width: '4px',
          height: '4px',
          borderRadius: '50%',
          background: config.color,
          boxShadow: `0 0 6px ${config.color}50`,
          animation: voiceState === 'LISTENING' ? 'opero-breathe 2s ease-in-out infinite' : undefined,
        }}
      />
      <span
        style={{
          fontSize: '9px',
          fontWeight: 500,
          letterSpacing: '0.1em',
          textTransform: 'uppercase',
          color: `${config.color}80`,
        }}
      >
        {error ? error.slice(0, 35) : config.label}
      </span>
    </div>
  );
}
