/**
 * MissionController — thin orchestrator for PLAN→OBSERVE→ACT→VERIFY loops.
 *
 * This module does NOT replace BrainManager, SafetyManager, ExecutionManager,
 * or VerificationManager. It orchestrates them into a bounded multi-step loop.
 *
 * Architecture:
 *   MissionController
 *     → BrainManager (plan next action)
 *     → executeTool() (execute action)
 *     → SafetyManager (permission check)
 *     → VerificationManager (post-action verify)
 *     → MissionController (replan or complete)
 *
 * Inspired by:
 *   - Mark-LIII: LLM as central decision-maker, observation injection
 *   - PersonalJarvis: No-progress guard, duplicate protection, bounded limits
 */

import { EventEmitter } from 'events';
import {
  MissionStatus,
  ALLOWED_TRANSITIONS,
  type MissionState,
  type MissionAction,
  type MissionStepRecord,
  type MissionConfig,
  type MissionEvent,
  DEFAULT_MISSION_CONFIG,
} from './types';

// ─── Dependencies (injected) ────────────────────────────────────────────────

export interface MissionDeps {
  /**
   * Ask the brain what to do next given the current objective and history.
   * Returns either a planned action or a completion/failure signal.
   */
  planNext(params: {
    objective: string;
    history: MissionStepRecord[];
    lastObservation: string;
    currentStep: number;
  }): Promise<{ action: MissionAction | null; done?: boolean; failed?: boolean; error?: string }>;

  /** Execute a tool call. Returns success/failure with optional data. */
  executeTool(params: {
    tool: string;
    input: Record<string, unknown>;
  }): Promise<{ success: boolean; data?: unknown; error?: string; requiresApproval?: boolean; approvalId?: string }>;

  /** Capture the current desktop/screen state for observation. */
  observe(): Promise<string>;

  /** Verify that an action had the expected effect. */
  verify(params: {
    tool: string;
    input: Record<string, unknown>;
    result: unknown;
    expectedOutcome: string;
  }): Promise<{ verified: boolean; reason?: string }>;

  /** Emit a mission event (for UI/status updates). */
  emit(event: MissionEvent): void;
}

// ─── Duplicate Action Key ───────────────────────────────────────────────────

function actionKey(action: MissionAction): string {
  return `${action.tool}:${JSON.stringify(Object.keys(action.input).sort().map(k => `${k}=${JSON.stringify(action.input[k])}`).join('&'))}`;
}

// ─── MissionController ──────────────────────────────────────────────────────

export class MissionController {
  private _state: MissionState;
  private config: MissionConfig;
  private deps: MissionDeps;
  private abortController: AbortController | null = null;
  private actionHistory: Map<string, number> = new Map();
  private lastObservationHash: string = '';
  private approvalResolver: (() => void) | null = null;

  constructor(deps: MissionDeps, config?: Partial<MissionConfig>) {
    this.config = { ...DEFAULT_MISSION_CONFIG, ...config };
    this.deps = deps;
    this._state = this.createInitialState('');
  }

  get state(): Readonly<MissionState> {
    return this._state;
  }

  /** Check if mission is running. */
  get isRunning(): boolean {
    return ![MissionStatus.IDLE, MissionStatus.COMPLETE, MissionStatus.FAILED, MissionStatus.UNCERTAIN, MissionStatus.STOPPED].includes(this._state.status);
  }

  // ─── Start Mission ──────────────────────────────────────────────────────

  async start(objective: string): Promise<MissionState> {
    if (this.isRunning) {
      throw new Error('Mission already running');
    }

    this._state = this.createInitialState(objective);
    this.actionHistory.clear();
    this.lastObservationHash = '';
    this.abortController = new AbortController();

    this.transition(MissionStatus.PLANNING);
    this.emitEvent({ type: 'status_changed', missionId: this._state.missionId, timestamp: Date.now(), data: { status: MissionStatus.PLANNING, objective } });

    // Run the mission loop
    await this.runLoop();

    return this._state;
  }

  /** Stop the running mission. */
  stop(): void {
    if (!this.isRunning) return;

    this.abortController?.abort();
    // abort() signal listener resolves approval wait without granting approval
    this.approvalResolver = null;
    this.transition(MissionStatus.STOPPED);
    this.emitEvent({ type: 'mission_stopped', missionId: this._state.missionId, timestamp: Date.now() });
  }

  /** Approve a pending approval request and resume the mission. */
  approve(): void {
    if (this._state.status !== MissionStatus.WAITING_FOR_APPROVAL) return;
    this.transition(MissionStatus.EXECUTING);
    this.approvalResolver?.();
    this.approvalResolver = null;
  }

  // ─── Main Loop ──────────────────────────────────────────────────────────

  private async runLoop(): Promise<void> {
    while (this.isRunning) {
      // Hard limit checks — duration first (most time-sensitive)
      if (Date.now() - this._state.startedAt > this.config.maxDurationMs) {
        this.transition(MissionStatus.FAILED);
        this.emitEvent({ type: 'mission_failed', missionId: this._state.missionId, timestamp: Date.now(), data: { reason: 'Max duration reached' } });
        return;
      }

      if (this._state.stepsAttempted >= this.config.maxSteps) {
        this.transition(MissionStatus.FAILED);
        this.emitEvent({ type: 'mission_failed', missionId: this._state.missionId, timestamp: Date.now(), data: { reason: 'Max steps reached' } });
        return;
      }

      if (this._state.failureCount >= this.config.maxRetries) {
        this.transition(MissionStatus.FAILED);
        this.emitEvent({ type: 'mission_failed', missionId: this._state.missionId, timestamp: Date.now(), data: { reason: 'Max failures reached' } });
        return;
      }

      if (this._state.stalledCount >= this.config.maxStalledSteps) {
        this.transition(MissionStatus.UNCERTAIN);
        this.emitEvent({ type: 'mission_failed', missionId: this._state.missionId, timestamp: Date.now(), data: { reason: 'Stalled — no progress' } });
        return;
      }

      try {
        await this.runStep();
        if (!this.isRunning) return;
      } catch (error) {
        if (!this.isRunning) return;

        const msg = error instanceof Error ? error.message : 'Unknown error';
        this._state.failureCount++;
        this.transition(MissionStatus.RECOVERING);
        this.emitEvent({ type: 'step_failed', missionId: this._state.missionId, timestamp: Date.now(), data: { error: msg } });

        try {
          this._state.lastObservation = await this.deps.observe();
          this.transition(MissionStatus.PLANNING);
        } catch {
          this.transition(MissionStatus.FAILED);
          this.emitEvent({ type: 'mission_failed', missionId: this._state.missionId, timestamp: Date.now(), data: { reason: `Recovery failed: ${msg}` } });
          return;
        }
      }
    }
  }

  /** Race a promise against the abort signal. Resolves to undefined if aborted. */
  private raceAbort<T>(promise: Promise<T>): Promise<T | undefined> {
    if (!this.abortController) return promise;
    return Promise.race([
      promise,
      new Promise<undefined>((resolve) => {
        this.abortController!.signal.addEventListener('abort', () => resolve(undefined), { once: true });
      }),
    ]);
  }

  // ─── Single Step ────────────────────────────────────────────────────────

  private async runStep(): Promise<void> {
    // 1. PLAN — ask brain what to do next
    this.transition(MissionStatus.PLANNING);
    const planResult = await this.raceAbort(
      this.deps.planNext({
        objective: this._state.objective,
        history: this._state.steps,
        lastObservation: this._state.lastObservation,
        currentStep: this._state.currentStep,
      })
    );

    // Abort signaled — exit cleanly
    if (!planResult) return;

    // Check if mission is done
    if (planResult.done) {
      this.transition(MissionStatus.COMPLETE);
      this.emitEvent({ type: 'mission_complete', missionId: this._state.missionId, timestamp: Date.now() });
      return;
    }

    // Check if brain says failed
    if (planResult.failed) {
      this.transition(MissionStatus.FAILED);
      this.emitEvent({ type: 'mission_failed', missionId: this._state.missionId, timestamp: Date.now(), data: { reason: planResult.error || 'Brain decided mission cannot continue' } });
      return;
    }

    // No action returned — mission is complete
    if (!planResult.action) {
      this.transition(MissionStatus.COMPLETE);
      this.emitEvent({ type: 'mission_complete', missionId: this._state.missionId, timestamp: Date.now() });
      return;
    }

    const action = planResult.action;

    // Now count this as an attempted step (only when there's an actual action)
    this._state.currentStep++;
    this._state.stepsAttempted++;
    this.emitEvent({ type: 'action_planned', missionId: this._state.missionId, timestamp: Date.now(), data: action });

    // Duplicate action detection
    const key = actionKey(action);
    const prevCount = this.actionHistory.get(key) ?? 0;
    if (prevCount >= 2) {
      this._state.stalledCount++;
      this.emitEvent({ type: 'progress', missionId: this._state.missionId, timestamp: Date.now(), data: { message: `Duplicate action detected (${prevCount}x): ${action.tool}` } });
      return; // Skip this step, will be caught by stall guard on next iteration
    }
    this.actionHistory.set(key, prevCount + 1);

    // 2. OBSERVE (if needed — before action)
    if (this.requiresObservation(action)) {
      this.transition(MissionStatus.OBSERVING);
      this._state.lastObservation = await this.deps.observe();
      this.emitEvent({ type: 'observation', missionId: this._state.missionId, timestamp: Date.now(), data: { observation: this._state.lastObservation.slice(0, 200) } });

      // Check for stalled observation (same observation repeated)
      const obsHash = this._state.lastObservation;
      if (obsHash === this.lastObservationHash) {
        this._state.stalledCount++;
      } else {
        this._state.stalledCount = Math.max(0, this._state.stalledCount - 1);
      }
      this.lastObservationHash = obsHash;
    }

    // 3. ACT — execute the action
    this.transition(MissionStatus.EXECUTING);
    const stepRecord: MissionStepRecord = {
      stepNumber: this._state.currentStep,
      action,
      startedAt: Date.now(),
    };

    const execResult = await this.deps.executeTool({ tool: action.tool, input: action.input });

    // Handle approval required — pause mission
    if (execResult.requiresApproval) {
      this.transition(MissionStatus.WAITING_FOR_APPROVAL);
      this.emitEvent({ type: 'approval_requested', missionId: this._state.missionId, timestamp: Date.now(), data: { tool: action.tool, approvalId: execResult.approvalId } });

      // Wait for external approval (resolved by approve() method, stop(), or timeout)
      const remainingMs = Math.max(0, this.config.maxDurationMs - (Date.now() - this._state.startedAt));
      let approvalGranted = false;
      await new Promise<void>((resolve) => {
        this.approvalResolver = () => { approvalGranted = true; resolve(); };
        const timer = setTimeout(() => resolve(undefined), remainingMs);
        this.abortController?.signal.addEventListener('abort', () => {
          clearTimeout(timer);
          resolve(undefined);
        }, { once: true });
      });

      // If approval not granted (timeout, stop, or abort), exit
      if (!approvalGranted) return;

      // Re-execute with approval granted
      const approvedResult = await this.deps.executeTool({ tool: action.tool, input: { ...action.input, approved: true } });
      stepRecord.result = approvedResult;
      stepRecord.completedAt = Date.now();
      this._state.lastAction = stepRecord;
      this._state.steps.push(stepRecord);

      if (!approvedResult.success) {
        this._state.failureCount++;
        this.transition(MissionStatus.RECOVERING);
        this.emitEvent({ type: 'step_failed', missionId: this._state.missionId, timestamp: Date.now(), data: { step: this._state.currentStep, error: approvedResult.error } });
        this._state.lastObservation = await this.deps.observe();
        this.transition(MissionStatus.PLANNING);
        return;
      }
    } else {
      stepRecord.result = execResult;
      stepRecord.completedAt = Date.now();
      this._state.lastAction = stepRecord;
      this._state.steps.push(stepRecord);

      if (!execResult.success) {
        this._state.failureCount++;
        this.transition(MissionStatus.RECOVERING);
        this.emitEvent({ type: 'step_failed', missionId: this._state.missionId, timestamp: Date.now(), data: { step: this._state.currentStep, error: execResult.error } });

        // Observe and replan
        this._state.lastObservation = await this.deps.observe();
        this.transition(MissionStatus.PLANNING);
        return;
      }
    }

    this.emitEvent({ type: 'step_completed', missionId: this._state.missionId, timestamp: Date.now(), data: { step: this._state.currentStep, tool: action.tool } });

    // 4. VERIFY — check if action had the expected effect
    this.transition(MissionStatus.VERIFYING);
    try {
      const verifyResult = await this.deps.verify({
        tool: action.tool,
        input: action.input,
        result: execResult.data,
        expectedOutcome: action.expectedOutcome,
      });

      stepRecord.verified = verifyResult.verified;
      stepRecord.verificationResult = verifyResult.reason;

      if (verifyResult.verified) {
        this._state.stepsCompleted++;
        this._state.failureCount = Math.max(0, this._state.failureCount - 1);
        this.transition(MissionStatus.PLANNING);
      } else {
        // Verification failed — try one recovery
        this._state.failureCount++;
        this.transition(MissionStatus.RECOVERING);

        // Observe and replan
        this._state.lastObservation = await this.deps.observe();
        this.transition(MissionStatus.PLANNING);
      }
    } catch {
      // Verification error — assume success and continue
      stepRecord.verified = undefined;
      stepRecord.verificationResult = 'Verification skipped (error)';
      this._state.stepsCompleted++;
      this.transition(MissionStatus.PLANNING);
    }

    this._state.updatedAt = Date.now();
  }

  // ─── Observation Strategy ───────────────────────────────────────────────

  /** Determine if an action requires a fresh observation before execution. */
  private requiresObservation(action: MissionAction): boolean {
    // Always observe before actions that read/modify visible state
    const observeTools = [
      'desktop.screen_find', 'desktop.screenshot', 'desktop.get_state',
      'browser.get_page', 'browser.screenshot',
    ];
    if (observeTools.includes(action.tool)) return false; // These ARE observations

    // Observe before click/type actions to ensure fresh frame
    const actionTools = [
      'desktop.click', 'desktop.type_text', 'desktop.keyboard_shortcut',
      'desktop.scroll', 'desktop.right_click', 'desktop.double_click',
      'browser.click', 'browser.type', 'browser.press',
    ];
    if (actionTools.includes(action.tool)) return true;

    // Don't observe before read-only actions
    return false;
  }

  // ─── State Machine ──────────────────────────────────────────────────────

  private transition(newStatus: MissionStatus): void {
    if (this._state.status === newStatus) return; // Already in this state
    const allowed = ALLOWED_TRANSITIONS[this._state.status];
    if (!allowed.includes(newStatus)) {
      throw new Error(`Invalid transition: ${this._state.status} → ${newStatus}`);
    }
    this._state.status = newStatus;
    this._state.updatedAt = Date.now();
  }

  private createInitialState(objective: string): MissionState {
    return {
      missionId: `mission-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      objective,
      status: MissionStatus.IDLE,
      currentStep: 0,
      stepsCompleted: 0,
      stepsAttempted: 0,
      lastObservation: '',
      lastAction: null,
      failureCount: 0,
      stalledCount: 0,
      startedAt: Date.now(),
      updatedAt: Date.now(),
      steps: [],
    };
  }

  private emitEvent(event: MissionEvent): void {
    this.deps.emit(event);
  }
}
