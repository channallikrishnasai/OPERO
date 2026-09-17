import { NextRequest, NextResponse } from 'next/server';
import { ExecutionManager } from '@/lib/execution/ExecutionManager';
import { VerificationManager } from '@/lib/verification/VerificationManager';
import { eventBus } from '@/lib/core/events';
import { executeTool } from '@/lib/tools/executor';
import { SessionId, TurnId, ToolCallId } from '@/lib/core/types';
import { timingLogger } from '@/lib/core/timing';

function createToolExecutor() {
  return async (toolName: string, input: Record<string, unknown>): Promise<unknown> => {
    const result = await executeTool({ tool: toolName, input });
    return result;
  };
}

const executionManager = new ExecutionManager(eventBus, createToolExecutor(), {
  maxRetries: 1,
  retryDelayMs: 500,
  timeoutMs: 30000,
});

const verificationManager = new VerificationManager(eventBus, {
  checks: [],
  timeoutMs: 5000,
});

export async function POST(request: NextRequest) {
  const start = performance.now();
  try {
    const body = await request.json();
    const { tool, input, callId, sessionId, turnId } = body;

    if (!tool || typeof tool !== 'string') {
      return NextResponse.json(
        { success: false, error: { code: 'MISSING_TOOL', message: 'The "tool" field is required.' } },
        { status: 400 }
      );
    }

    const sId = (sessionId || 'session-api') as SessionId;
    const tId = (turnId || 'turn-api') as TurnId;
    const cId = (callId || `exec-${Date.now()}`) as ToolCallId;

    timingLogger.log({
      event: 'brain.execute.request',
      timestamp: performance.now(),
      sessionId: sId,
      turnId: tId,
      toolCallId: cId,
      metadata: { tool },
    });

    const execResult = await executionManager.execute({
      sessionId: sId,
      turnId: tId,
      callId: cId,
      toolName: tool,
      input: input || {},
    });

    if (!execResult.success) {
      if (execResult.error?.code === 'EXECUTION_ERROR') {
        const toolResult = execResult.data as { success: boolean; requiresApproval?: boolean; approvalId?: string; data?: unknown; error?: { code: string; message: string } };

        if (toolResult?.requiresApproval) {
          return NextResponse.json({
            success: false,
            requiresApproval: true,
            approvalId: toolResult.approvalId,
            description: `Execute ${tool}`,
            durationMs: execResult.durationMs,
          });
        }

        return NextResponse.json({
          success: toolResult?.success ?? false,
          data: toolResult?.data,
          error: toolResult?.error,
          durationMs: execResult.durationMs,
        });
      }

      return NextResponse.json({
        success: false,
        error: execResult.error,
        durationMs: execResult.durationMs,
      });
    }

    const toolResult = execResult.data as { success: boolean; requiresApproval?: boolean; approvalId?: string; data?: unknown; error?: { code: string; message: string } };

    if (toolResult?.requiresApproval) {
      return NextResponse.json({
        success: false,
        requiresApproval: true,
        approvalId: toolResult.approvalId,
        description: `Execute ${tool}`,
        durationMs: execResult.durationMs,
      });
    }

    try {
      await verificationManager.verify(sId, tId, cId, tool, input || {}, toolResult);
    } catch (_e) {
      // Verification is best-effort; don't fail execution if verification has issues
    }

    timingLogger.log({
      event: 'brain.execute.completed',
      timestamp: performance.now(),
      sessionId: sId,
      turnId: tId,
      toolCallId: cId,
      duration: execResult.durationMs,
      metadata: { tool, success: toolResult?.success },
    });

    return NextResponse.json({
      success: toolResult?.success ?? false,
      data: toolResult?.data,
      error: toolResult?.error,
      durationMs: execResult.durationMs,
    });
  } catch (error) {
    return NextResponse.json(
      {
        success: false,
        error: { code: 'INTERNAL_ERROR', message: error instanceof Error ? error.message : 'Unknown error' },
        durationMs: performance.now() - start,
      },
      { status: 500 }
    );
  }
}
