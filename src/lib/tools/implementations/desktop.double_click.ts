import { ToolDefinition, ToolPermission, ToolResult } from '../types';
import { logToolExecution } from '../logger';
import { ActionStatus } from '@prisma/client';
import { doubleClickDesktop } from '@/lib/desktop/runtime';

interface DesktopDoubleClickInput {
  x?: number;
  y?: number;
}

interface DesktopDoubleClickOutput {
  x: number | null;
  y: number | null;
  method: string;
}

function validateInput(input: DesktopDoubleClickInput): string | null {
  if (input.x !== undefined && typeof input.x !== 'number') {
    return 'x must be a number';
  }
  if (input.y !== undefined && typeof input.y !== 'number') {
    return 'y must be a number';
  }
  if ((input.x !== undefined) !== (input.y !== undefined)) {
    return 'Provide both x and y, or neither';
  }
  if (input.x !== undefined && (input.x < 0 || input.x > 10000)) {
    return 'x out of bounds (0-10000)';
  }
  if (input.y !== undefined && (input.y < 0 || input.y > 10000)) {
    return 'y out of bounds (0-10000)';
  }
  return null;
}

async function execute(input: DesktopDoubleClickInput): Promise<ToolResult<DesktopDoubleClickOutput>> {
  const validationError = validateInput(input);
  if (validationError) {
    await logToolExecution({
      toolName: 'desktop.double_click',
      entityType: 'Desktop',
      status: ActionStatus.FAILED,
      details: { error: validationError },
    });
    return {
      success: false,
      data: { x: null, y: null, method: 'sendinput' },
      error: { code: 'INVALID_INPUT', message: validationError },
    };
  }

  try {
    const result = await doubleClickDesktop({ x: input.x, y: input.y });

    if (!result.success) {
      await logToolExecution({
        toolName: 'desktop.double_click',
        entityType: 'Desktop',
        status: ActionStatus.FAILED,
        details: { error: result.error ?? 'Double click failed' },
      });
      return {
        success: false,
        data: { x: null, y: null, method: 'sendinput' },
        error: { code: 'DOUBLECLICK_FAILED', message: result.error ?? 'Double click failed' },
      };
    }

    await logToolExecution({
      toolName: 'desktop.double_click',
      entityType: 'Desktop',
      status: ActionStatus.COMPLETED,
      details: { x: input.x, y: input.y },
    });

    return { success: true, data: result.data! };
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    await logToolExecution({
      toolName: 'desktop.double_click',
      entityType: 'Desktop',
      status: ActionStatus.FAILED,
      details: { error: message },
    });
    return {
      success: false,
      data: { x: null, y: null, method: 'sendinput' },
      error: { code: 'DOUBLECLICK_FAILED', message },
    };
  }
}

export const desktopDoubleClickTool: ToolDefinition<DesktopDoubleClickInput, DesktopDoubleClickOutput> = {
  name: 'desktop.double_click',
  description:
    'Double-click at specific screen coordinates or at the current cursor position. Commonly used to open files, folders, or launch applications from the desktop.',
  permission: ToolPermission.EXECUTE,
  inputSchema: {
    type: 'object',
    properties: {
      x: {
        type: 'number',
        description: 'X screen coordinate in pixels (optional — clicks at current cursor position if omitted)',
      },
      y: {
        type: 'number',
        description: 'Y screen coordinate in pixels (optional — clicks at current cursor position if omitted)',
      },
    },
  },
  execute,
};