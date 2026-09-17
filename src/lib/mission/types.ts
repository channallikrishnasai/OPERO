/**
 * Mission types — minimal state model for the PLAN→OBSERVE→ACT→VERIFY loop.
 *
 * This module defines the state machine and data structures for multi-step
 * computer tasks. It does NOT replace existing components (BrainManager,
 * SafetyManager, ExecutionManager, VerificationManager). It orchestrates them.
 */

// ─── Mission Status ─────────────────────────────────────────────────────────

export enum MissionStatus {
  IDLE = 'IDLE',
  PLANNING = 'PLANNING',
  OBSERVING = 'OBSERVING',
  EXECUTING = 'EXECUTING',
  VERIFYING = 'VERIFYING',
  WAITING_FOR_APPROVAL = 'WAITING_FOR_APPROVAL',
  RECOVERING = 'RECOVERING',
  COMPLETE = 'COMPLETE',
  FAILED = 'FAILED',
  UNCERTAIN = 'UNCERTAIN',
  STOPPED = 'STOPPED',
}

// ─── Allowed Transitions ────────────────────────────────────────────────────

export const ALLOWED_TRANSITIONS: Record<MissionStatus, MissionStatus[]> = {
  [MissionStatus.IDLE]: [MissionStatus.PLANNING, MissionStatus.STOPPED],
  [MissionStatus.PLANNING]: [MissionStatus.OBSERVING, MissionStatus.EXECUTING, MissionStatus.RECOVERING, MissionStatus.COMPLETE, MissionStatus.FAILED, MissionStatus.UNCERTAIN, MissionStatus.STOPPED],
  [MissionStatus.OBSERVING]: [MissionStatus.PLANNING, MissionStatus.EXECUTING, MissionStatus.RECOVERING, MissionStatus.COMPLETE, MissionStatus.FAILED, MissionStatus.UNCERTAIN, MissionStatus.STOPPED],
  [MissionStatus.EXECUTING]: [MissionStatus.WAITING_FOR_APPROVAL, MissionStatus.VERIFYING, MissionStatus.RECOVERING, MissionStatus.FAILED, MissionStatus.STOPPED],
  [MissionStatus.VERIFYING]: [MissionStatus.PLANNING, MissionStatus.COMPLETE, MissionStatus.FAILED, MissionStatus.RECOVERING, MissionStatus.UNCERTAIN, MissionStatus.STOPPED],
  [MissionStatus.WAITING_FOR_APPROVAL]: [MissionStatus.EXECUTING, MissionStatus.FAILED, MissionStatus.STOPPED],
  [MissionStatus.RECOVERING]: [MissionStatus.PLANNING, MissionStatus.FAILED, MissionStatus.STOPPED],
  [MissionStatus.STOPPED]: [MissionStatus.IDLE],
  [MissionStatus.COMPLETE]: [MissionStatus.IDLE],
  [MissionStatus.FAILED]: [MissionStatus.IDLE],
  [MissionStatus.UNCERTAIN]: [MissionStatus.IDLE],
};

// ─── Mission Action ─────────────────────────────────────────────────────────

/** A single action the mission loop wants to execute. */
export interface MissionAction {
  tool: string;
  input: Record<string, unknown>;
  reason: string;
  expectedOutcome: string;
}

// ─── Mission Step Record ────────────────────────────────────────────────────

/** One completed or attempted step in the mission. */
export interface MissionStepRecord {
  stepNumber: number;
  action: MissionAction;
  result?: { success: boolean; data?: unknown; error?: string };
  verified?: boolean;
  verificationResult?: string;
  startedAt: number;
  completedAt?: number;
}

// ─── Mission State ──────────────────────────────────────────────────────────

export interface MissionState {
  missionId: string;
  objective: string;
  status: MissionStatus;
  currentStep: number;
  stepsCompleted: number;
  stepsAttempted: number;
  lastObservation: string;
  lastAction: MissionStepRecord | null;
  failureCount: number;
  stalledCount: number;
  startedAt: number;
  updatedAt: number;
  steps: MissionStepRecord[];
}

// ─── Mission Config ─────────────────────────────────────────────────────────

export interface MissionConfig {
  maxSteps: number;
  maxRetries: number;
  maxStalledSteps: number;
  maxDurationMs: number;
}

export const DEFAULT_MISSION_CONFIG: MissionConfig = {
  maxSteps: 20,
  maxRetries: 2,
  maxStalledSteps: 3,
  maxDurationMs: 5 * 60 * 1000, // 5 minutes
};

// ─── Mission Events ─────────────────────────────────────────────────────────

export interface MissionEvent {
  type: 'status_changed' | 'step_started' | 'step_completed' | 'step_failed' |
        'observation' | 'action_planned' | 'approval_requested' | 'mission_complete' |
        'mission_failed' | 'mission_stopped' | 'progress';
  missionId: string;
  timestamp: number;
  data?: unknown;
}

// ─── MissionManager Types (legacy, used by MissionManager.ts) ──────────────

export interface MissionStep {
  id: string;
  name: string;
  status: 'pending' | 'in_progress' | 'completed' | 'failed' | 'skipped';
  result?: unknown;
  error?: string;
  startedAt?: number;
  completedAt?: number;
}

export interface MissionContext {
  sessionId: string;
  missionId: string;
  stepId: string;
  previousResults: Map<string, unknown>;
}

export interface MissionStepDefinition {
  name: string;
  action: (context: MissionContext) => Promise<unknown>;
  skip?: (context: MissionContext) => boolean;
}

export interface MissionDefinition {
  name: string;
  description: string;
  steps: MissionStepDefinition[];
}

export interface Mission {
  id: string;
  sessionId: string;
  name: string;
  description: string;
  state: string;
  steps: MissionStep[];
  currentStepIndex: number;
  createdAt: number;
  startedAt?: number;
  completedAt?: number;
  result?: unknown;
  error?: string;
}
