import { SessionId, TurnId, ToolCallId, ExecutionResult } from '@/lib/core/types';

export interface ExecutionRequest {
  sessionId: SessionId;
  turnId: TurnId;
  callId: ToolCallId;
  toolName: string;
  input: Record<string, unknown>;
  approved?: boolean;
}

export interface ExecutionContext {
  sessionId: SessionId;
  turnId: TurnId;
  callId: ToolCallId;
  toolName: string;
  input: Record<string, unknown>;
  approved: boolean;
  startTime: number;
}

export interface ExecutionStrategy {
  name: string;
  execute(context: ExecutionContext): Promise<ExecutionResult>;
}

export interface ExecutionManagerConfig {
  maxRetries?: number;
  retryDelayMs?: number;
  timeoutMs?: number;
}

export interface ExecutionTimedResult extends ExecutionResult {
  durationMs: number;
  toolName: string;
}
