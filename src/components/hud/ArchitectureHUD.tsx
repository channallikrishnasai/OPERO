'use client';

import { useState, useEffect } from 'react';
import { EventBus, OperoEvents } from '@/lib/core/events';

interface ArchitectureHUDProps {
  eventBus: EventBus;
}

interface EventEntry {
  id: number;
  event: string;
  data: unknown;
  timestamp: Date;
}

interface Stats {
  totalEvents: number;
  toolCalls: number;
  brainResponses: number;
  verifications: number;
  missions: number;
}

export function ArchitectureHUD({ eventBus }: ArchitectureHUDProps) {
  const [events, setEvents] = useState<EventEntry[]>([]);
  const [stats, setStats] = useState<Stats>({
    totalEvents: 0,
    toolCalls: 0,
    brainResponses: 0,
    verifications: 0,
    missions: 0,
  });
  const [isExpanded, setIsExpanded] = useState(false);

  useEffect(() => {
    let eventId = 0;

    const eventNames: Array<keyof OperoEvents> = [
      'tool.call',
      'tool.started',
      'tool.completed',
      'tool.failed',
      'brain.response',
      'verification.started',
      'verification.completed',
      'mission.created',
      'mission.completed',
      'turn.started',
      'turn.completed',
    ];

    const subscriptions = eventNames.map((eventName) =>
      eventBus.subscribe(eventName, (data) => {
        eventId++;
        const entry: EventEntry = {
          id: eventId,
          event: eventName,
          data,
          timestamp: new Date(),
        };

        setEvents((prev) => [entry, ...prev].slice(0, 50));

        setStats((prev) => ({
          ...prev,
          totalEvents: prev.totalEvents + 1,
          toolCalls: prev.toolCalls + (eventName.startsWith('tool.') ? 1 : 0),
          brainResponses: prev.brainResponses + (eventName === 'brain.response' ? 1 : 0),
          verifications: prev.verifications + (eventName.startsWith('verification.') ? 1 : 0),
          missions: prev.missions + (eventName.startsWith('mission.') ? 1 : 0),
        }));
      })
    );

    return () => {
      subscriptions.forEach((sub) => sub.unsubscribe());
    };
  }, [eventBus]);

  return (
    <div
      className="fixed bottom-4 right-4 z-50 transition-all duration-300"
      style={{
        width: isExpanded ? '400px' : '200px',
        maxHeight: isExpanded ? '500px' : '120px',
      }}
    >
      <div
        className="rounded-lg border overflow-hidden"
        style={{
          background: 'rgba(3, 3, 8, 0.9)',
          borderColor: 'rgba(102, 126, 234, 0.2)',
          backdropFilter: 'blur(12px)',
        }}
      >
        {/* Header */}
        <div
          className="flex items-center justify-between px-3 py-2 cursor-pointer"
          onClick={() => setIsExpanded(!isExpanded)}
          style={{
            borderBottom: isExpanded ? '1px solid rgba(102, 126, 234, 0.1)' : 'none',
          }}
        >
          <div className="flex items-center gap-2">
            <div
              className="w-2 h-2 rounded-full"
              style={{
                background: '#4ade80',
                boxShadow: '0 0 6px rgba(74, 222, 128, 0.5)',
              }}
            />
            <span className="text-[10px] font-medium tracking-wider text-white/60 uppercase">
              Architecture
            </span>
          </div>
          <span className="text-[10px] text-white/30">
            {isExpanded ? '▼' : '▶'}
          </span>
        </div>

        {/* Stats */}
        <div className="px-3 py-2 grid grid-cols-2 gap-2">
          <div className="text-center">
            <div className="text-[10px] text-white/30">Events</div>
            <div className="text-sm font-semibold text-white/70">{stats.totalEvents}</div>
          </div>
          <div className="text-center">
            <div className="text-[10px] text-white/30">Tools</div>
            <div className="text-sm font-semibold text-white/70">{stats.toolCalls}</div>
          </div>
          <div className="text-center">
            <div className="text-[10px] text-white/30">Brain</div>
            <div className="text-sm font-semibold text-white/70">{stats.brainResponses}</div>
          </div>
          <div className="text-center">
            <div className="text-[10px] text-white/30">Verify</div>
            <div className="text-sm font-semibold text-white/70">{stats.verifications}</div>
          </div>
        </div>

        {/* Expanded Event Log */}
        {isExpanded && (
          <div className="px-3 pb-3 max-h-80 overflow-y-auto">
            <div className="text-[10px] text-white/30 mb-2 uppercase tracking-wider">
              Recent Events
            </div>
            <div className="space-y-1">
              {events.map((entry) => (
                <div
                  key={entry.id}
                  className="flex items-start gap-2 text-[10px] py-1"
                  style={{ borderBottom: '1px solid rgba(255,255,255,0.03)' }}
                >
                  <span className="text-white/20 shrink-0">
                    {entry.timestamp.toLocaleTimeString()}
                  </span>
                  <span
                    className="shrink-0 font-medium"
                    style={{
                      color: entry.event.startsWith('tool.')
                        ? '#60a5fa'
                        : entry.event === 'brain.response'
                        ? '#a78bfa'
                        : entry.event.startsWith('verification.')
                        ? '#34d399'
                        : entry.event.startsWith('mission.')
                        ? '#fbbf24'
                        : '#94a3b8',
                    }}
                  >
                    {entry.event}
                  </span>
                </div>
              ))}
              {events.length === 0 && (
                <div className="text-[10px] text-white/20 text-center py-4">
                  No events yet
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
