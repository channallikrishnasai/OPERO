import { EventBus } from '@/lib/core/events';
import { timingLogger } from '@/lib/core/timing';
import { TurnState, TurnId, SessionId } from '@/lib/core/types';

let turnCounter = 0;

export class TurnController {
  private currentTurnId: TurnId | null = null;
  private currentState: TurnState = TurnState.IDLE;
  private turnStartTime: number = 0;
  private stateHistory: Array<{ state: TurnState; timestamp: number }> = [];

  constructor(private eventBus: EventBus) {}

  get currentTurn(): TurnId | null {
    return this.currentTurnId;
  }

  get state(): TurnState {
    return this.currentState;
  }

  startTurn(sessionId: SessionId, userText: string): TurnId {
    turnCounter++;
    const turnId = `turn-${turnCounter}-${Date.now()}`;
    this.currentTurnId = turnId;
    this.turnStartTime = performance.now();
    this.stateHistory = [];

    this.transition(sessionId, TurnState.LISTENING);
    this.transition(sessionId, TurnState.UNDERSTANDING);

    this.eventBus.publish('turn.started', {
      sessionId,
      turnId,
      userText,
      timestamp: Date.now(),
    });

    timingLogger.log({
      event: 'turn.started',
      timestamp: performance.now(),
      sessionId,
      turnId,
      metadata: { userText: userText.slice(0, 100) },
    });

    return turnId;
  }

  acknowledge(sessionId: SessionId, ackText: string): void {
    this.transition(sessionId, TurnState.ACKNOWLEDGING);
    timingLogger.log({
      event: 'ack.prepared',
      timestamp: performance.now(),
      sessionId,
      turnId: this.currentTurnId ?? undefined,
      metadata: { text: ackText },
    });
  }

  plan(sessionId: SessionId): void {
    this.transition(sessionId, TurnState.PLANNING);
  }

  execute(sessionId: SessionId): void {
    this.transition(sessionId, TurnState.EXECUTING);
  }

  waitForApproval(sessionId: SessionId): void {
    this.transition(sessionId, TurnState.WAITING_APPROVAL);
  }

  verify(sessionId: SessionId): void {
    this.transition(sessionId, TurnState.VERIFYING);
  }

  recover(sessionId: SessionId): void {
    this.transition(sessionId, TurnState.RECOVERING);
  }

  complete(sessionId: SessionId): void {
    this.transition(sessionId, TurnState.COMPLETED);
    const duration = performance.now() - this.turnStartTime;

    if (this.currentTurnId) {
      this.eventBus.publish('turn.completed', {
        sessionId,
        turnId: this.currentTurnId,
        timestamp: Date.now(),
      });

      timingLogger.logWithLatency('turn.completed', this.turnStartTime, {
        sessionId,
        turnId: this.currentTurnId,
        metadata: { duration },
      });
    }

    this.reset();
  }

  fail(sessionId: SessionId, error: string): void {
    this.transition(sessionId, TurnState.FAILED);
    const duration = performance.now() - this.turnStartTime;

    timingLogger.log({
      event: 'turn.failed',
      timestamp: performance.now(),
      sessionId,
      turnId: this.currentTurnId ?? undefined,
      duration: Math.round(duration),
      metadata: { error },
    });

    this.reset();
  }

  stop(sessionId: SessionId): void {
    this.transition(sessionId, TurnState.STOPPED);

    if (this.currentTurnId) {
      this.eventBus.publish('turn.interrupted', {
        sessionId,
        turnId: this.currentTurnId,
        timestamp: Date.now(),
      });
    }

    this.reset();
  }

  interrupt(sessionId: SessionId): void {
    if (this.currentState === TurnState.EXECUTING || this.currentState === TurnState.PLANNING) {
      timingLogger.log({
        event: 'turn.interrupted',
        timestamp: performance.now(),
        sessionId,
        turnId: this.currentTurnId ?? undefined,
        metadata: { interruptedAt: this.currentState },
      });
    }
    this.reset();
  }

  private transition(sessionId: SessionId, newState: TurnState): void {
    const oldState = this.currentState;
    this.currentState = newState;
    this.stateHistory.push({ state: newState, timestamp: performance.now() });

    timingLogger.log({
      event: `turn.state.${newState.toLowerCase()}`,
      timestamp: performance.now(),
      sessionId,
      turnId: this.currentTurnId ?? undefined,
      metadata: { from: oldState, to: newState },
    });
  }

  private reset(): void {
    this.currentTurnId = null;
    this.currentState = TurnState.IDLE;
    this.turnStartTime = 0;
    this.stateHistory = [];
  }

  getStateHistory(): ReadonlyArray<{ state: TurnState; timestamp: number }> {
    return this.stateHistory;
  }
}
