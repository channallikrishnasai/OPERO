export type SessionId = string;
export type TurnId = string;
export type ToolCallId = string;
export type MissionId = string;

export interface SessionContext {
  sessionId: SessionId;
  startedAt: number;
}

export interface TurnContext {
  sessionId: SessionId;
  turnId: TurnId;
  userText: string;
  startedAt: number;
}

export interface ToolCallContext {
  sessionId: SessionId;
  turnId: TurnId;
  toolCallId: ToolCallId;
  toolName: string;
  input: Record<string, unknown>;
  startedAt: number;
}

export interface MissionContext {
  sessionId: SessionId;
  missionId: MissionId;
  description: string;
  startedAt: number;
}

export enum TurnState {
  IDLE = 'IDLE',
  LISTENING = 'LISTENING',
  UNDERSTANDING = 'UNDERSTANDING',
  ACKNOWLEDGING = 'ACKNOWLEDGING',
  PLANNING = 'PLANNING',
  WAITING_APPROVAL = 'WAITING_APPROVAL',
  EXECUTING = 'EXECUTING',
  VERIFYING = 'VERIFYING',
  RECOVERING = 'RECOVERING',
  COMPLETED = 'COMPLETED',
  FAILED = 'FAILED',
  STOPPED = 'STOPPED',
}

export enum RiskTier {
  SAFE = 'safe',
  LOW = 'low',
  APPROVAL = 'approval',
  HIGH = 'high',
  BLOCK = 'block',
}

export type RiskTierLabel = 'auto' | 'external' | 'critical' | 'blocked';

export enum MissionState {
  CREATED = 'CREATED',
  QUEUED = 'QUEUED',
  RUNNING = 'RUNNING',
  WAITING_APPROVAL = 'WAITING_APPROVAL',
  PAUSED = 'PAUSED',
  VERIFYING = 'VERIFYING',
  RECOVERING = 'RECOVERING',
  COMPLETED = 'COMPLETED',
  FAILED = 'FAILED',
  CANCELLED = 'CANCELLED',
}

export interface TimingEntry {
  event: string;
  timestamp: number;
  sessionId?: SessionId;
  turnId?: TurnId;
  toolCallId?: ToolCallId;
  missionId?: MissionId;
  duration?: number;
  metadata?: Record<string, unknown>;
}

export interface ExecutionIntent {
  sessionId: SessionId;
  turnId: TurnId;
  toolName: string;
  input: Record<string, unknown>;
  riskTier: RiskTier;
  description: string;
}

export interface ExecutionResult {
  success: boolean;
  data?: unknown;
  error?: { code: string; message: string };
  verified?: boolean;
  verificationResult?: string;
}
