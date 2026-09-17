'use client';

import { useState, type KeyboardEvent } from 'react';
import type { VoiceState } from '@/hooks/useVoiceRuntime';

interface OperoControlsProps {
  voiceState: VoiceState;
  onStart: () => void;
  onStop: () => void;
  onStopMission?: () => void;
  onSendText?: (text: string) => void;
}

export function OperoControls({ voiceState, onStart, onStop, onStopMission, onSendText }: OperoControlsProps) {
  const [inputText, setInputText] = useState('');
  const isActive = voiceState !== 'IDLE' && voiceState !== 'ERROR' && voiceState !== 'DISCONNECTED';
  const isMissionRunning = voiceState === 'THINKING';

  const handleSend = () => {
    const text = inputText.trim();
    if (!text) return;
    onSendText?.(text);
    setInputText('');
  };

  const handleKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: '6px',
        padding: '8px 10px',
        borderTop: '1px solid rgba(255, 255, 255, 0.03)',
        flexShrink: 0,
      }}
    >
      {/* Command input */}
      <div style={{ display: 'flex', gap: '4px' }}>
        <input
          type="text"
          value={inputText}
          onChange={(e) => setInputText(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder="Type a command..."
          style={{
            flex: 1,
            height: '30px',
            borderRadius: '4px',
            border: '1px solid #0d3347',
            background: '#010f18',
            color: '#8ffcff',
            padding: '0 8px',
            fontSize: '10px',
            fontFamily: 'monospace',
            outline: 'none',
          }}
          onFocus={(e) => {
            e.currentTarget.style.borderColor = '#1a5c7a';
          }}
          onBlur={(e) => {
            e.currentTarget.style.borderColor = '#0d3347';
          }}
        />
        <button
          onClick={handleSend}
          style={{
            height: '30px',
            padding: '0 10px',
            borderRadius: '4px',
            border: '1px solid #00d4ff30',
            background: '#00d4ff08',
            color: '#00d4ff',
            fontSize: '9px',
            fontWeight: 600,
            letterSpacing: '0.1em',
            cursor: 'pointer',
          }}
        >
          SEND
        </button>
      </div>

      {/* Control buttons */}
      <div style={{ display: 'flex', gap: '6px' }}>
        {!isActive ? (
          <button
            onClick={onStart}
            aria-label="Start voice session"
            style={{
              flex: 1,
              height: '34px',
              borderRadius: '4px',
              border: '1.5px solid rgba(52, 211, 153, 0.2)',
              background: 'rgba(52, 211, 153, 0.06)',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '6px',
              color: '#34d399',
              fontSize: '9px',
              fontWeight: 600,
              letterSpacing: '0.1em',
              transition: 'all 0.3s ease',
            }}
          >
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z" />
              <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
              <line x1="12" x2="12" y1="19" y2="22" />
            </svg>
            MICROPHONE
          </button>
        ) : (
          <>
            {isMissionRunning && onStopMission && (
              <button
                onClick={onStopMission}
                aria-label="Stop mission"
                title="Stop current mission"
                style={{
                  height: '34px',
                  padding: '0 12px',
                  borderRadius: '4px',
                  border: '1.5px solid rgba(251, 191, 36, 0.3)',
                  background: 'rgba(251, 191, 36, 0.06)',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '6px',
                  color: '#fbbf24',
                  fontSize: '9px',
                  fontWeight: 600,
                  letterSpacing: '0.1em',
                  transition: 'all 0.3s ease',
                }}
              >
                <div style={{ width: '8px', height: '8px', borderRadius: '2px', background: '#fbbf24' }} />
                STOP
              </button>
            )}

            <button
              onClick={onStop}
              aria-label="End voice session"
              style={{
                flex: 1,
                height: '34px',
                borderRadius: '4px',
                border: '1.5px solid rgba(248, 113, 113, 0.2)',
                background: 'rgba(248, 113, 113, 0.06)',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '6px',
                color: '#f87171',
                fontSize: '9px',
                fontWeight: 600,
                letterSpacing: '0.1em',
                transition: 'all 0.3s ease',
              }}
            >
              <div style={{ width: '8px', height: '8px', borderRadius: '2px', background: '#f87171' }} />
              END SESSION
            </button>
          </>
        )}
      </div>

      {/* Interrupt hint */}
      {isActive && (
        <div style={{ fontSize: '7px', color: '#3a8a9a', textAlign: 'center', letterSpacing: '0.1em' }}>
          [ESC] INTERRUPT
        </div>
      )}
    </div>
  );
}
