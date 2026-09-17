import { NextRequest, NextResponse } from 'next/server';
import { executeTool } from '@/lib/tools/executor';

export async function POST(request: NextRequest) {
  const _apiStart = performance.now();
  let _callId = 'unknown';
  try {
    const body = await request.json();
    _callId = body?.callId || body?.input?.callId || `api-${Date.now()}`;
    console.log(`[OPERO TIMING][${_callId}] /api/tools POST received: 0ms  tool=${body?.tool}`);

    if (!body || typeof body !== 'object') {
      return NextResponse.json(
        { success: false, error: { code: 'INVALID_REQUEST', message: 'Request body must be a JSON object.' } },
        { status: 400 }
      );
    }

    const result = await executeTool({
      tool: body.tool,
      input: body.input,
      callId: _callId,
    });

    const elapsed = (performance.now() - _apiStart).toFixed(0);
    console.log(`[OPERO TIMING][${_callId}] /api/tools done: +${elapsed}ms  success=${result.success}`);

    return NextResponse.json(result, {
      status: result.success ? 200 : result.requiresApproval ? 200 : 422,
    });
  } catch (error) {
    console.error(`[OPERO TIMING][${_callId}] /api/tools ERROR: +${(performance.now() - _apiStart).toFixed(0)}ms`, error);
    return NextResponse.json(
      { success: false, error: { code: 'INTERNAL_ERROR', message: 'An unexpected error occurred while processing your request.' } },
      { status: 500 }
    );
  }
}

export async function GET() {
  const { getToolNames } = await import('@/lib/tools');
  const tools = getToolNames();
  return NextResponse.json({ tools });
}
