import { ToolDefinition, ToolPermission, ToolResult } from '../types';
import { logToolExecution } from '../logger';
import { ActionStatus } from '@prisma/client';
import { clipboardWriteDesktop } from '@/lib/desktop/runtime';

interface DesktopClipboardWriteInput {
  text: string;
}

interface DesktopClipboardWriteOutput {
  text: string;
}

function validateInput(input: DesktopClipboardWriteInput): string | null {
  if (typeof input.text !== 'string') {
    return 'text parameter is required and must be a string';
  }
  if (input.text.length > 10000) {
    return 'Text too long (max 10000 characters)';
  }
  return null;
}

async function execute(input: DesktopClipboardWriteInput): Promise<ToolResult<DesktopClipboardWriteOutput>> {
  const validationError = validateInput(input);
  if (validationError) {
    await logToolExecution({
      toolName: 'desktop.clipboard_write',
      entityType: 'Desktop',
      status: ActionStatus.FAILED,
      details: { error: validationError },
    });
    return {
      success: false,
      data: { text: '' },
      error: { code: 'INVALID_INPUT', message: validationError },
    };
  }

  try {
    const result = await clipboardWriteDesktop(input.text);

    if (!result.success) {
      await logToolExecution({
        toolName: 'desktop.clipboard_write',
        entityType: 'Desktop',
        status: ActionStatus.FAILED,
        details: { error: result.error ?? 'Clipboard write failed' },
      });
      return {
        success: false,
        data: { text: '' },
        error: { code: 'CLIPBOARD_FAILED', message: result.error ?? 'Clipboard write failed' },
      };
    }

    await logToolExecution({
      toolName: 'desktop.clipboard_write',
      entityType: 'Desktop',
      status: ActionStatus.COMPLETED,
      details: { textLength: input.text.length },
    });

    return { success: true, data: result.data! };
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    await logToolExecution({
      toolName: 'desktop.clipboard_write',
      entityType: 'Desktop',
      status: ActionStatus.FAILED,
      details: { error: message },
    });
    return {
      success: false,
      data: { text: '' },
      error: { code: 'CLIPBOARD_FAILED', message },
    };
  }
}

export const desktopClipboardWriteTool: ToolDefinition<DesktopClipboardWriteInput, DesktopClipboardWriteOutput> = {
  name: 'desktop.clipboard_write',
  description:
    'Write text to the Windows clipboard. Replaces any existing clipboard content. Can be combined with desktop.keyboard_shortcut("ctrl+v") to paste into a focused field.',
  permission: ToolPermission.EXECUTE,
  inputSchema: {
    type: 'object',
    properties: {
      text: {
        type: 'string',
        description: 'Text to copy to the clipboard',
      },
    },
    required: ['text'],
  },
  execute,
};
