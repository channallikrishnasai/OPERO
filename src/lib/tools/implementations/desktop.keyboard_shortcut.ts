import { ToolDefinition, ToolPermission, ToolResult } from '../types';
import { logToolExecution } from '../logger';
import { ActionStatus } from '@prisma/client';
import { keyboardShortcutDesktop } from '@/lib/desktop/runtime';

interface DesktopKeyboardShortcutInput {
  keys: string;
}

interface DesktopKeyboardShortcutOutput {
  keys: string;
  method: string;
}

function validateInput(input: DesktopKeyboardShortcutInput): string | null {
  if (!input.keys || typeof input.keys !== 'string') {
    return 'keys parameter is required (e.g. "ctrl+c", "alt+tab", "f5")';
  }
  if (input.keys.length > 100) {
    return 'keys string too long (max 100 characters)';
  }
  // Basic format check: must contain at least one key, keys separated by +
  const parts = input.keys.split('+').map(p => p.trim().toLowerCase());
  if (parts.length === 0 || parts.some(p => p.length === 0)) {
    return 'Invalid key format. Use modifier+key format like "ctrl+c" or just "f5"';
  }
  return null;
}

async function execute(input: DesktopKeyboardShortcutInput): Promise<ToolResult<DesktopKeyboardShortcutOutput>> {
  const validationError = validateInput(input);
  if (validationError) {
    await logToolExecution({
      toolName: 'desktop.keyboard_shortcut',
      entityType: 'Desktop',
      status: ActionStatus.FAILED,
      details: { error: validationError },
    });
    return {
      success: false,
      data: { keys: input.keys ?? '', method: 'sendinput' },
      error: { code: 'INVALID_INPUT', message: validationError },
    };
  }

  try {
    const result = await keyboardShortcutDesktop(input.keys);

    if (!result.success) {
      await logToolExecution({
        toolName: 'desktop.keyboard_shortcut',
        entityType: 'Desktop',
        status: ActionStatus.FAILED,
        details: { error: result.error ?? 'Keyboard shortcut failed' },
      });
      return {
        success: false,
        data: { keys: input.keys, method: 'sendinput' },
        error: { code: 'KEYBOARD_FAILED', message: result.error ?? 'Keyboard shortcut failed' },
      };
    }

    await logToolExecution({
      toolName: 'desktop.keyboard_shortcut',
      entityType: 'Desktop',
      status: ActionStatus.COMPLETED,
      details: { keys: input.keys, method: result.data?.method },
    });

    return { success: true, data: result.data! };
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    await logToolExecution({
      toolName: 'desktop.keyboard_shortcut',
      entityType: 'Desktop',
      status: ActionStatus.FAILED,
      details: { error: message },
    });
    return {
      success: false,
      data: { keys: input.keys, method: 'sendinput' },
      error: { code: 'KEYBOARD_FAILED', message },
    };
  }
}

export const desktopKeyboardShortcutTool: ToolDefinition<DesktopKeyboardShortcutInput, DesktopKeyboardShortcutOutput> = {
  name: 'desktop.keyboard_shortcut',
  description:
    'Send a keyboard shortcut to the active desktop application. Keys are specified as a combo string like "ctrl+c", "alt+tab", "ctrl+shift+s", "f5". Supports modifiers: ctrl, alt, shift, win. Supports function keys: f1-f12. Supports special keys: enter, tab, escape, backspace, delete, home, end, pageup, pagedown, arrows (left, right, up, down).',
  permission: ToolPermission.EXECUTE,
  inputSchema: {
    type: 'object',
    properties: {
      keys: {
        type: 'string',
        description: 'Key combination (e.g. "ctrl+c", "alt+tab", "ctrl+shift+s", "f5", "ctrl+alt+delete")',
      },
    },
    required: ['keys'],
  },
  execute,
};
