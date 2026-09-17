'use client';

import type { ToolActivity } from '@/hooks/useVoiceRuntime';

interface OperoActivityProps {
  activities: ToolActivity[];
}

const STATUS_CONFIG: Record<string, { color: string; icon: string; label: string }> = {
  started: { color: '#fbbf24', icon: '○', label: 'STARTED' },
  waiting_approval: { color: '#f59e0b', icon: '●', label: 'APPROVAL' },
  completed: { color: '#34d399', icon: '✓', label: 'DONE' },
  failed: { color: '#f87171', icon: '✗', label: 'FAILED' },
};

export function OperoActivity({ activities }: OperoActivityProps) {
  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        flex: 1,
        minHeight: 0,
        overflow: 'hidden',
      }}
    >
      <div
        style={{
          fontSize: '8px',
          fontWeight: 600,
          letterSpacing: '0.25em',
          textTransform: 'uppercase',
          color: 'rgba(255, 255, 255, 0.2)',
          padding: '8px 10px 6px',
          borderBottom: '1px solid rgba(255, 255, 255, 0.03)',
          flexShrink: 0,
        }}
      >
        ◈ ACTIVITY LOG
      </div>

      <div
        style={{
          flex: 1,
          overflowY: 'auto',
          padding: '4px 6px',
        }}
      >
        {activities.length === 0 ? (
          <div
            style={{
              fontSize: '9px',
              color: '#3a8a9a',
              padding: '12px 8px',
              fontStyle: 'italic',
            }}
          >
            No activity yet...
          </div>
        ) : (
          activities.slice(0, 12).map((activity, i) => {
            const config = STATUS_CONFIG[activity.status] || { color: '#94a3b8', icon: '○', label: '' };
            const isLast = i === activities.length - 1 && activity.status === 'started';

            return (
              <div
                key={activity.id}
                className="opero-slide-in"
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '8px',
                  padding: '5px 7px',
                  borderRadius: '4px',
                  marginBottom: '2px',
                  background: isLast ? `${config.color}08` : 'transparent',
                  border: isLast ? `1px solid ${config.color}12` : '1px solid transparent',
                  transition: 'all 0.3s ease',
                }}
              >
                <span
                  style={{
                    fontSize: '9px',
                    color: config.color,
                    animation: activity.status === 'started' ? 'opero-breathe 1.5s ease-in-out infinite' : undefined,
                    flexShrink: 0,
                    width: '12px',
                    textAlign: 'center',
                  }}
                >
                  {config.icon}
                </span>

                <div style={{ flex: 1, minWidth: 0 }}>
                  <div
                    style={{
                      fontSize: '10px',
                      color: 'rgba(226, 232, 240, 0.6)',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                      lineHeight: '1.3',
                    }}
                  >
                    {activity.displayName || activity.toolName}
                  </div>
                </div>

                {config.label && (
                  <span
                    style={{
                      fontSize: '7px',
                      fontWeight: 600,
                      letterSpacing: '0.08em',
                      color: `${config.color}80`,
                      flexShrink: 0,
                    }}
                  >
                    {config.label}
                  </span>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
