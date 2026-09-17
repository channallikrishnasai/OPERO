import { SessionId, TurnId, ToolCallId } from '@/lib/core/types';

export interface VerificationResult {
  success: boolean;
  verified: boolean;
  reason?: string;
  evidence?: unknown;
}

export interface VerificationCheck {
  name: string;
  description: string;
  check(context: VerificationContext): Promise<VerificationResult>;
}

export interface VerificationContext {
  sessionId: SessionId;
  turnId: TurnId;
  callId: ToolCallId;
  toolName: string;
  input: Record<string, unknown>;
  result: unknown;
  timestamp: number;
}

export interface VerificationManagerConfig {
  checks: VerificationCheck[];
  timeoutMs?: number;
}
