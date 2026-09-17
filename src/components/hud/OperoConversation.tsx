'use client';

import { useEffect, useRef } from 'react';
import type { TranscriptEntry } from '@/hooks/useVoiceRuntime';

interface OperoConversationProps {
  entries: TranscriptEntry[];
}

export function OperoConversation({ entries }: OperoConversationProps) {
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [entries]);

  if (entries.length === 0) return null;

  const visibleEntries = entries.filter((e) => e.text.trim().length > 0);
  if (visibleEntries.length === 0) return null;

  // Show only last 4 entries for compact display
  const recentEntries = visibleEntries.slice(-4);

  return (
    <div
      ref={scrollRef}
      className="opero-conversation opero-fade-up"
      style={{
        position: 'fixed',
        bottom: '80px',
        left: '50%',
        transform: 'translateX(-50%)',
        width: 'min(420px, 75vw)',
        maxHeight: '20vh',
        overflowY: 'auto',
        display: 'flex',
        flexDirection: 'column',
        gap: '4px',
        padding: '10px 14px',
        borderRadius: '10px',
        background: 'rgba(3, 3, 8, 0.5)',
        border: '1px solid rgba(255, 255, 255, 0.03)',
        backdropFilter: 'blur(24px) saturate(1.2)',
        WebkitBackdropFilter: 'blur(24px) saturate(1.2)',
        zIndex: 20,
      }}
    >
      {recentEntries.map((entry, i) => {
        const isUser = entry.role === 'user';
        const showLabel = i === 0 || recentEntries[i - 1]?.role !== entry.role;

        return (
          <div
            key={`${entry.timestamp.getTime()}-${entry.role}-${i}`}
            className="opero-text-reveal"
            style={{
              display: 'flex',
              flexDirection: 'column',
              alignItems: isUser ? 'flex-end' : 'flex-start',
              animationDelay: `${Math.min(i * 0.05, 0.2)}s`,
            }}
          >
            {showLabel && (
              <div
                style={{
                  fontSize: '8px',
                  fontWeight: 600,
                  letterSpacing: '0.15em',
                  textTransform: 'uppercase',
                  color: isUser
                    ? 'rgba(102, 126, 234, 0.4)'
                    : 'rgba(255, 255, 255, 0.18)',
                  marginBottom: '2px',
                  paddingLeft: isUser ? undefined : '4px',
                  paddingRight: isUser ? '4px' : undefined,
                }}
              >
                {isUser ? 'You' : 'OPERO'}
              </div>
            )}
            <div
              style={{
                maxWidth: '85%',
                padding: '6px 10px',
                borderRadius: isUser
                  ? '8px 8px 2px 8px'
                  : '8px 8px 8px 2px',
                background: isUser
                  ? 'rgba(102, 126, 234, 0.08)'
                  : 'rgba(255, 255, 255, 0.02)',
                border: isUser
                  ? '1px solid rgba(102, 126, 234, 0.12)'
                  : '1px solid rgba(255, 255, 255, 0.03)',
                fontSize: '12px',
                lineHeight: '1.4',
                color: isUser
                  ? 'rgba(226, 232, 240, 0.85)'
                  : 'rgba(226, 232, 240, 0.65)',
              }}
            >
              {entry.text}
            </div>
          </div>
        );
      })}
    </div>
  );
}
