import { EventBus } from '@/lib/core/events';
import { timingLogger } from '@/lib/core/timing';
import { TurnController } from './TurnController';
import { Router } from './Router';
import { SafetyManager } from '@/lib/safety/SafetyManager';
import { AckBrain } from '@/lib/voice/AckBrain';
import { SessionId, TurnId, ToolCallId, ExecutionResult } from '@/lib/core/types';

let sessionCounter = 0;

export class Orchestrator {
  readonly turnController: TurnController;
  readonly router: Router;
  readonly safetyManager: SafetyManager;
  readonly ackBrain: AckBrain;

  private currentSessionId: SessionId | null = null;
  private isStopped: boolean = false;

  constructor(private eventBus: EventBus) {
    this.turnController = new TurnController(eventBus);
    this.router = new Router();
    this.safetyManager = new SafetyManager(eventBus);
    this.ackBrain = new AckBrain(eventBus);
  }

  get sessionId(): SessionId | null {
    return this.currentSessionId;
  }

  startSession(): SessionId {
    sessionCounter++;
    this.currentSessionId = `session-${sessionCounter}-${Date.now()}`;
    this.isStopped = false;

    timingLogger.startSession(this.currentSessionId);
    this.eventBus.publish('voice.session.started', {
      sessionId: this.currentSessionId,
      timestamp: Date.now(),
    });

    return this.currentSessionId;
  }

  stopSession(): void {
    if (this.currentSessionId) {
      this.eventBus.publish('voice.session.stopped', {
        sessionId: this.currentSessionId,
        timestamp: Date.now(),
      });
    }
    this.currentSessionId = null;
    this.isStopped = false;
    this.ackBrain.reset();
  }

  handleUserTurn(userText: string): TurnId | null {
    if (!this.currentSessionId || this.isStopped) return null;

    const turnId = this.turnController.startTurn(this.currentSessionId, userText);
    return turnId;
  }

  async handleToolCall(
    turnId: TurnId,
    callId: ToolCallId,
    toolName: string,
    input: Record<string, unknown>
  ): Promise<{
    allowed: boolean;
    requiresApproval: boolean;
    approvalId?: string;
    ack?: string;
  }> {
    if (!this.currentSessionId || this.isStopped) {
      return { allowed: false, requiresApproval: false };
    }

    const ack = this.ackBrain.onToolStarted(toolName);
    if (ack) {
      this.ackBrain.onAckSent(ack);
    }

    const route = this.router.classify(this.currentSessionId, turnId, toolName, input);

    if (route.intent.riskTier === 'block') {
      return { allowed: false, requiresApproval: false };
    }

    const safetyCheck = this.safetyManager.checkApproval(route.intent, callId);

    timingLogger.log({
      event: 'tool.routed',
      timestamp: performance.now(),
      sessionId: this.currentSessionId ?? undefined,
      turnId,
      toolCallId: callId,
      metadata: {
        toolName,
        category: route.category,
        riskTier: route.intent.riskTier,
        requiresApproval: safetyCheck.requiresApproval,
      },
    });

    const result: {
      allowed: boolean;
      requiresApproval: boolean;
      approvalId?: string;
      ack?: string;
    } = {
      allowed: safetyCheck.allowed,
      requiresApproval: safetyCheck.requiresApproval,
    };

    if (ack) {
      result.ack = ack;
    }

    if (safetyCheck.approvalId) {
      result.approvalId = safetyCheck.approvalId;
    }

    return result;
  }

  stop(): void {
    this.isStopped = true;
    this.eventBus.publish('system.stop', { timestamp: Date.now() });

    if (this.currentSessionId) {
      this.turnController.stop(this.currentSessionId);
    }

    timingLogger.log({
      event: 'system.stop',
      timestamp: performance.now(),
    });
  }

  get isSystemStopped(): boolean {
    return this.isStopped;
  }
}
