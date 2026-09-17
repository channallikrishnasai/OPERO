import { RiskTier, ExecutionIntent, SessionId, TurnId, ToolCallId } from '@/lib/core/types';
import { EventBus } from '@/lib/core/events';
import { timingLogger } from '@/lib/core/timing';

export interface ApprovalRequest {
  sessionId: SessionId;
  turnId: TurnId;
  callId: ToolCallId;
  toolName: string;
  description: string;
  riskLevel: RiskTier;
  input: Record<string, unknown>;
  timestamp: number;
  expiresAt: number;
}

const APPROVAL_TTL_MS = 5 * 60 * 1000;

export class SafetyManager {
  private pendingApprovals = new Map<string, ApprovalRequest>();

  constructor(private eventBus: EventBus) {}

  checkApproval(intent: ExecutionIntent, callId: ToolCallId): {
    allowed: boolean;
    requiresApproval: boolean;
    approvalId: string | undefined;
  } {
    if (intent.riskTier === RiskTier.BLOCK) {
      return { allowed: false, requiresApproval: false, approvalId: undefined };
    }

    if (intent.riskTier === RiskTier.SAFE || intent.riskTier === RiskTier.LOW) {
      return { allowed: true, requiresApproval: false, approvalId: undefined };
    }

    const approvalId = `approval-${callId}-${Date.now()}`;
    const request: ApprovalRequest = {
      sessionId: intent.sessionId,
      turnId: intent.turnId,
      callId,
      toolName: intent.toolName,
      description: intent.description,
      riskLevel: intent.riskTier,
      input: intent.input,
      timestamp: Date.now(),
      expiresAt: Date.now() + APPROVAL_TTL_MS,
    };

    this.pendingApprovals.set(approvalId, request);

    this.eventBus.publish('approval.requested', {
      sessionId: intent.sessionId,
      turnId: intent.turnId,
      callId,
      toolName: intent.toolName,
      description: intent.description,
      riskLevel: intent.riskTier,
      timestamp: Date.now(),
    });

    timingLogger.log({
      event: 'approval.requested',
      timestamp: performance.now(),
      sessionId: intent.sessionId,
      turnId: intent.turnId,
      toolCallId: callId,
      metadata: { toolName: intent.toolName, riskLevel: intent.riskTier },
    });

    return { allowed: false, requiresApproval: true, approvalId };
  }

  approve(approvalId: string): boolean {
    const request = this.pendingApprovals.get(approvalId);
    if (!request) return false;

    if (Date.now() > request.expiresAt) {
      this.pendingApprovals.delete(approvalId);
      return false;
    }

    this.eventBus.publish('approval.approved', {
      sessionId: request.sessionId,
      turnId: request.turnId,
      callId: request.callId,
      timestamp: Date.now(),
    });

    timingLogger.log({
      event: 'approval.approved',
      timestamp: performance.now(),
      sessionId: request.sessionId,
      turnId: request.turnId,
      toolCallId: request.callId,
    });

    this.pendingApprovals.delete(approvalId);
    return true;
  }

  reject(approvalId: string): boolean {
    const request = this.pendingApprovals.get(approvalId);
    if (!request) return false;

    this.eventBus.publish('approval.rejected', {
      sessionId: request.sessionId,
      turnId: request.turnId,
      callId: request.callId,
      timestamp: Date.now(),
    });

    timingLogger.log({
      event: 'approval.rejected',
      timestamp: performance.now(),
      sessionId: request.sessionId,
      turnId: request.turnId,
      toolCallId: request.callId,
    });

    this.pendingApprovals.delete(approvalId);
    return true;
  }

  getPendingApproval(approvalId: string): ApprovalRequest | undefined {
    return this.pendingApprovals.get(approvalId);
  }

  clearExpired(): void {
    const now = Date.now();
    for (const [id, request] of this.pendingApprovals) {
      if (now > request.expiresAt) {
        this.pendingApprovals.delete(id);
      }
    }
  }
}
