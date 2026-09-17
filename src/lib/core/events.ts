export interface OperoEvents {
  'voice.session.started': { sessionId: string; timestamp: number };
  'voice.session.stopped': { sessionId: string; timestamp: number };
  'voice.speech.started': { sessionId: string; timestamp: number };
  'voice.speech.stopped': { sessionId: string; timestamp: number };
  'voice.transcript': { sessionId: string; turnId: string; text: string; isFinal: boolean; timestamp: number };
  'voice.agent.delta': { sessionId: string; turnId: string; text: string; timestamp: number };
  'voice.reply.started': { sessionId: string; turnId: string; timestamp: number };
  'voice.reply.done': { sessionId: string; turnId: string; status: string; timestamp: number };

  'turn.started': { sessionId: string; turnId: string; userText: string; timestamp: number };
  'turn.completed': { sessionId: string; turnId: string; timestamp: number };
  'turn.interrupted': { sessionId: string; turnId: string; timestamp: number };

  'ack.requested': { sessionId: string; turnId: string; toolName: string; timestamp: number };
  'ack.sent': { sessionId: string; turnId: string; text: string; timestamp: number };

  'tool.call': { sessionId: string; turnId: string; callId: string; toolName: string; input: Record<string, unknown>; timestamp: number };
  'tool.started': { sessionId: string; turnId: string; callId: string; toolName: string; timestamp: number };
  'tool.completed': { sessionId: string; turnId: string; callId: string; toolName: string; success: boolean; timestamp: number };
  'tool.failed': { sessionId: string; turnId: string; callId: string; toolName: string; error: string; timestamp: number };
  'tool.result': { sessionId: string; turnId: string; callId: string; result: unknown; timestamp: number };

  'approval.requested': { sessionId: string; turnId: string; callId: string; toolName: string; description: string; riskLevel: string; timestamp: number };
  'approval.approved': { sessionId: string; turnId: string; callId: string; timestamp: number };
  'approval.rejected': { sessionId: string; turnId: string; callId: string; timestamp: number };

  'mission.created': { sessionId: string; missionId: string; description: string; timestamp: number };
  'mission.started': { sessionId: string; missionId: string; timestamp: number };
  'mission.progress': { sessionId: string; missionId: string; progress: string; timestamp: number };
  'mission.completed': { sessionId: string; missionId: string; timestamp: number };
  'mission.failed': { sessionId: string; missionId: string; error: string; timestamp: number };

  'verification.started': { sessionId: string; turnId: string; callId: string; timestamp: number };
  'verification.completed': { sessionId: string; turnId: string; callId: string; success: boolean; timestamp: number };
  'verification.failed': { sessionId: string; turnId: string; callId: string; reason: string; timestamp: number };

  'system.error': { code: string; message: string; recoverable: boolean; timestamp: number };
  'system.stop': { timestamp: number };

  'brain.response': { sessionId: string; turnId: string; provider: string; hasContent: boolean; toolCallCount: number; latencyMs: number; timestamp: number };
}

type EventKey = keyof OperoEvents;

interface Subscription {
  unsubscribe: () => void;
}

export class EventBus {
  private listeners = new Map<EventKey, Set<(event: never) => void>>();

  subscribe<K extends EventKey>(event: K, handler: (event: OperoEvents[K]) => void): Subscription {
    if (!this.listeners.has(event)) {
      this.listeners.set(event, new Set());
    }
    const handlers = this.listeners.get(event)!;
    handlers.add(handler as (event: never) => void);

    return {
      unsubscribe: () => {
        handlers.delete(handler as (event: never) => void);
        if (handlers.size === 0) {
          this.listeners.delete(event);
        }
      },
    };
  }

  publish<K extends EventKey>(event: K, data: OperoEvents[K]): void {
    const handlers = this.listeners.get(event);
    if (!handlers) return;

    for (const handler of handlers) {
      try {
        (handler as (event: OperoEvents[K]) => void)(data);
      } catch (err) {
        console.error(`[EventBus] Error in handler for "${event}":`, err);
      }
    }
  }

  subscriberCount(event: EventKey): number {
    return this.listeners.get(event)?.size ?? 0;
  }

  clear(): void {
    this.listeners.clear();
  }
}

export const eventBus = new EventBus();
