import { ToolDefinition, ToolPermission, ToolResult } from '../types';
import { logToolExecution } from '../logger';
import { ActionStatus } from '@prisma/client';
import { scrollDesktop } from '@/lib/desktop/runtime';

interface DesktopScrollInput {
  clicks: number;
  x?: number;
  y?: number;
}

interface DesktopScrollOutput {
  clicks: number;
  x: number | null;
  y: number | null;
  method: string;
}

function validateInput(input: DesktopScrollInput): string | null {
  if (typeof input.clicks !== 'number' || !Number.isInteger(input.clicks)) {
    return 'clicks must be an integer (positive = up, negative = down)';
  }
  if (input.clicks < -20 || input.clicks > 20) {
    return 'clicks must be between -20 and 20';
  }
  if (input.x !== undefined && typeof input.x !== 'number') {
    return 'x must be a number';
  }
  if (input.y !== undefined && typeof input.y !== 'number') {
    return 'y must be a number';
  }
  if ((input.x !== undefined) !== (input.y !== undefined)) {
    return 'Provide both x and y, or neither';
  }
  return null;
}

async function execute(input: DesktopScrollInput): Promise<ToolResult<DesktopScrollOutput>> {
  const validationError = validateInput(input);
  if (validationError) {
    await logToolExecution({
      toolName: 'desktop.scroll',
      entityType: 'Desktop',
      status: ActionStatus.FAILED,
      details: { error: validationError },
    });
    return {
      success: false,
      data: { clicks: 0, x: null, y: null, method: 'sendinput' },
      error: { code: 'INVALID_INPUT', message: validationError },
    };
  }

  try {
    const result = await scrollDesktop({
      clicks: input.clicks,
      x: input.x,
      y: input.y,
    });

    if (!result.success) {
      await logToolExecution({
        toolName: 'desktop.scroll',
        entityType: 'Desktop',
        status: ActionStatus.FAILED,
        details: { error: result.error ?? 'Scroll failed' },
      });
      return {
        success: false,
        data: { clicks: 0, x: null, y: null, method: 'sendinput' },
        error: { code: 'SCROLL_FAILED', message: result.error ?? 'Scroll failed' },
      };
    }

    await logToolExecution({
      toolName: 'desktop.scroll',
      entityType: 'Desktop',
      status: ActionStatus.COMPLETED,
      details: { clicks: input.clicks, x: input.x, y: input.y },
    });

    return { success: true, data: result.data! };
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    await logToolExecution({
      toolName: 'desktop.scroll',
      entityType: 'Desktop',
      status: ActionStatus.FAILED,
      details: { error: message },
    });
    return {
      success: false,
      data: { clicks: 0, x: null, y: null, method: 'sendinput' },
      error: { code: 'SCROLL_FAILED', message },
    };
  }
}

export const desktopScrollTool: ToolDefinition<DesktopScrollInput, DesktopScrollOutput> = {
  name: 'desktop.scroll',
  description:
    'Scroll the mouse wheel at the current cursor position or at specific screen coordinates. Positive clicks = scroll up, negative = scroll down. Use x,y to scroll at a specific location (e.g. over a scrollable pane).',
  permission: ToolPermission.EXECUTE,
  inputSchema: {
    type: 'object',
    properties: {
      clicks: {
        type: 'number',
        description: 'Number of scroll clicks. Positive = up, negative = down (e.g. 3 for 3 notches up, -5 for 5 notches down)',
      },
      x: {
        type: 'number',
        description: 'Optional X screen coordinate to scroll at',
      },
      y: {
        type: 'number',
        description: 'Optional Y screen coordinate to scroll at',
      },
    },
    required: ['clicks'],
  },
  execute,
};
