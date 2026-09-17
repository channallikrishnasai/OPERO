import { EventBus, OperoEvents } from '@/lib/core/events';
import { SessionId, TurnId } from '@/lib/core/types';

const ACK_POOLS: Record<string, string[]> = {
  browser: [
    "Let me check that in the browser.",
    "I'll look that up for you.",
    "Pulling that up now.",
  ],
  desktop: [
    "Opening that for you.",
    "I'll get that ready.",
    "Launching that now.",
  ],
  machines: [
    "Let me check your machines.",
    "Looking into that.",
    "I'll pull up the details.",
  ],
  orders: [
    "Let me check your orders.",
    "Looking into that.",
    "I'll pull up the details.",
  ],
  inventory: [
    "Let me check inventory.",
    "Looking into that.",
    "I'll pull up the details.",
  ],
  tasks: [
    "Let me check your tasks.",
    "Looking into that.",
    "I'll pull up the details.",
  ],
  incidents: [
    "Let me check incidents.",
    "Looking into that.",
    "I'll pull up the details.",
  ],
  default: [
    "Sure, I'll check on that.",
    "Let me look into that.",
    "I'll get that for you.",
  ],
};

const USER_ACK_POOL = [
  'One moment, let me look into that.',
  'Sure, I\'ll check on that.',
  'Let me see what I can find.',
  'Looking into that now.',
  'I\'ll get right on it.',
];

const SKIP_TOOLS = new Set([
  'browser.get_page',
  'browser.screenshot',
  'browser.list_tabs',
  'desktop.get_state',
]);

export class AckBrain {
  private recentAcks: string[] = [];
  private currentTurnId: TurnId | null = null;
  private currentSessionId: SessionId | null = null;

  constructor(private eventBus: EventBus) {}

  setTurnContext(sessionId: SessionId, turnId: TurnId): void {
    this.currentSessionId = sessionId;
    this.currentTurnId = turnId;
  }

  generateAck(toolName: string): string | null {
    if (SKIP_TOOLS.has(toolName)) {
      return null;
    }

    const pool = ACK_POOLS[toolName.split('.')[0]] ?? ACK_POOLS.default;
    const available = pool.filter((ack) => !this.recentAcks.includes(ack));
    const candidates = available.length > 0 ? available : pool;

    const ack = candidates[Math.floor(Math.random() * candidates.length)];

    this.recentAcks.push(ack);
    if (this.recentAcks.length > 4) {
      this.recentAcks.shift();
    }

    return ack;
  }

  generateUserAck(): string {
    const available = USER_ACK_POOL.filter((ack) => !this.recentAcks.includes(ack));
    const candidates = available.length > 0 ? available : USER_ACK_POOL;
    const ack = candidates[Math.floor(Math.random() * candidates.length)];
    this.recentAcks.push(ack);
    if (this.recentAcks.length > 4) {
      this.recentAcks.shift();
    }
    return ack;
  }

  onUserTurnStarted(): string | null {
    if (!this.currentTurnId || !this.currentSessionId) return null;
    const ack = this.generateUserAck();
    this.eventBus.publish('ack.requested', {
      sessionId: this.currentSessionId,
      turnId: this.currentTurnId,
      toolName: 'user.turn',
      timestamp: Date.now(),
    });
    return ack;
  }

  onToolStarted(toolName: string): string | null {
    const ack = this.generateAck(toolName);
    if (ack && this.currentTurnId && this.currentSessionId) {
      this.eventBus.publish('ack.requested', {
        sessionId: this.currentSessionId,
        turnId: this.currentTurnId,
        toolName,
        timestamp: Date.now(),
      });
    }
    return ack;
  }

  onAckSent(text: string): void {
    if (this.currentTurnId && this.currentSessionId) {
      this.eventBus.publish('ack.sent', {
        sessionId: this.currentSessionId,
        turnId: this.currentTurnId,
        text,
        timestamp: Date.now(),
      });
    }
  }

  reset(): void {
    this.recentAcks = [];
    this.currentTurnId = null;
    this.currentSessionId = null;
  }
}
