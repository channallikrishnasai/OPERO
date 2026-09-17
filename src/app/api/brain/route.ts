import { NextRequest, NextResponse } from 'next/server';
import { createBrainManager, OPERO_SYSTEM_PROMPT, OPERO_BRAIN_TOOLS } from '@/lib/brain/config';
import { eventBus } from '@/lib/core/events';
import { BrainManager } from '@/lib/brain/BrainManager';

let brainManagerInstance: BrainManager | null = null;

function getBrainManager(): BrainManager {
  if (!brainManagerInstance) {
    brainManagerInstance = createBrainManager(eventBus);
  }
  return brainManagerInstance;
}

export function resetBrainManagerForTesting(): void {
  brainManagerInstance = null;
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const { transcript, history, sessionId, turnId } = body;

    if (!transcript || typeof transcript !== 'string') {
      return NextResponse.json(
        { error: 'transcript is required' },
        { status: 400 }
      );
    }

    const brainManager = getBrainManager();

    const messages = [
      { role: 'system' as const, content: OPERO_SYSTEM_PROMPT },
      ...(history || []).map((m: Record<string, unknown>) => ({
        role: m.role,
        content: m.content ?? null,
        ...(m.tool_call_id ? { toolCallId: m.tool_call_id } : {}),
        ...(m.toolName ? { toolName: m.toolName } : {}),
        ...(m.tool_calls ? {
          toolCalls: (m.tool_calls as Array<Record<string, unknown>>).map((tc) => ({
            id: tc.id,
            name: (tc.function as Record<string, unknown>)?.name ?? tc.name,
            arguments: typeof (tc.function as Record<string, unknown>)?.arguments === 'string'
              ? JSON.parse((tc.function as Record<string, unknown>).arguments as string)
              : tc.arguments ?? {},
          })),
        } : {}),
      })),
      { role: 'user' as const, content: transcript },
    ];

    const result = await brainManager.chat({
      messages,
      tools: OPERO_BRAIN_TOOLS,
      sessionId,
      turnId,
    });

    return NextResponse.json({
      success: true,
      content: result.content,
      toolCalls: result.toolCalls.map((tc) => ({
        id: tc.id,
        name: tc.name,
        arguments: tc.arguments,
      })),
      provider: result.provider.name,
      latencyMs: result.latencyMs,
    });
  } catch (error) {
    console.error('[Brain API] Error:', error);
    return NextResponse.json(
      {
        success: false,
        error: error instanceof Error ? error.message : 'Unknown error',
      },
      { status: 500 }
    );
  }
}
