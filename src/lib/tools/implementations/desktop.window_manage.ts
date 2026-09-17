import { ToolDefinition, ToolPermission, ToolResult } from '../types';
import { logToolExecution } from '../logger';
import { ActionStatus } from '@prisma/client';
import { windowManageDesktop } from '@/lib/desktop/runtime';

interface DesktopWindowManageInput {
  action: 'minimize' | 'maximize' | 'restore' | 'close' | 'focus' | 'move' | 'resize';
  hwnd?: number;
  title?: string;
  x?: number;
  y?: number;
  width?: number;
  height?: number;
}

interface DesktopWindowManageOutput {
  action: string;
  hwnd?: number;
  title?: string;
  success: boolean;
}

const VALID_ACTIONS = ['minimize', 'maximize', 'restore', 'close', 'focus', 'move', 'resize'];

function validateInput(input: DesktopWindowManageInput): string | null {
  if (!input.action || !VALID_ACTIONS.includes(input.action)) {
    return `action must be one of: ${VALID_ACTIONS.join(', ')}`;
  }
  if (!input.hwnd && !input.title) {
    return 'Provide hwnd (window handle) or title (window title substring) to identify the target window';
  }
  if (input.hwnd !== undefined && typeof input.hwnd !== 'number') {
    return 'hwnd must be a number';
  }
  if (input.title !== undefined && typeof input.title !== 'string') {
    return 'title must be a string';
  }
  if (input.action === 'move') {
    if (typeof input.x !== 'number' || typeof input.y !== 'number') {
      return 'move action requires x and y parameters';
    }
  }
  if (input.action === 'resize') {
    if (typeof input.width !== 'number' || typeof input.height !== 'number') {
      return 'resize action requires width and height parameters';
    }
    if (input.width < 100 || input.height < 100) {
      return 'Minimum window size is 100x100';
    }
  }
  return null;
}

async function execute(input: DesktopWindowManageInput): Promise<ToolResult<DesktopWindowManageOutput>> {
  const validationError = validateInput(input);
  if (validationError) {
    await logToolExecution({
      toolName: 'desktop.window_manage',
      entityType: 'Desktop',
      status: ActionStatus.FAILED,
      details: { error: validationError },
    });
    return {
      success: false,
      data: { action: input.action ?? '', success: false },
      error: { code: 'INVALID_INPUT', message: validationError },
    };
  }

  try {
    const result = await windowManageDesktop({
      action: input.action,
      hwnd: input.hwnd,
      title: input.title,
      x: input.x,
      y: input.y,
      width: input.width,
      height: input.height,
    });

    if (!result.success) {
      await logToolExecution({
        toolName: 'desktop.window_manage',
        entityType: 'Desktop',
        status: ActionStatus.FAILED,
        details: { error: result.error ?? 'Window manage failed' },
      });
      return {
        success: false,
        data: { action: input.action, success: false },
        error: { code: 'WINDOW_FAILED', message: result.error ?? 'Window manage failed' },
      };
    }

    await logToolExecution({
      toolName: 'desktop.window_manage',
      entityType: 'Desktop',
      status: ActionStatus.COMPLETED,
      details: { action: input.action, title: input.title, hwnd: input.hwnd },
    });

    return { success: true, data: result.data! };
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    await logToolExecution({
      toolName: 'desktop.window_manage',
      entityType: 'Desktop',
      status: ActionStatus.FAILED,
      details: { error: message },
    });
    return {
      success: false,
      data: { action: input.action, success: false },
      error: { code: 'WINDOW_FAILED', message },
    };
  }
}

export const desktopWindowManageTool: ToolDefinition<DesktopWindowManageInput, DesktopWindowManageOutput> = {
  name: 'desktop.window_manage',
  description:
    'Manage desktop windows: minimize, maximize, restore, close, focus, move, or resize. Identify the target window by hwnd (from desktop.get_state) or by title substring match. Actions: minimize (hide to taskbar), maximize (fill screen), restore (normal size), close (send close signal), focus (bring to front), move (set position), resize (set dimensions).',
  permission: ToolPermission.EXECUTE,
  inputSchema: {
    type: 'object',
    properties: {
      action: {
        type: 'string',
        enum: ['minimize', 'maximize', 'restore', 'close', 'focus', 'move', 'resize'],
        description: 'Window management action to perform',
      },
      hwnd: {
        type: 'number',
        description: 'Window handle (from desktop.get_state windowList[].hwnd)',
      },
      title: {
        type: 'string',
        description: 'Window title substring to match (case-insensitive)',
      },
      x: {
        type: 'number',
        description: 'X position for move action',
      },
      y: {
        type: 'number',
        description: 'Y position for move action',
      },
      width: {
        type: 'number',
        description: 'Width for resize action (minimum 100)',
      },
      height: {
        type: 'number',
        description: 'Height for resize action (minimum 100)',
      },
    },
    required: ['action'],
  },
  execute,
};