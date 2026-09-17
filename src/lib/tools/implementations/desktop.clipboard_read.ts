import { ToolDefinition, ToolPermission, ToolResult } from '../types';
import { logToolExecution } from '../logger';
import { ActionStatus } from '@prisma/client';
import { clipboardReadDesktop } from '@/lib/desktop/runtime';

interface DesktopClipboardReadOutput {
  text: string;
}

async function execute(): Promise<ToolResult<DesktopClipboardReadOutput>> {
  try {
    const result = await clipboardReadDesktop();

    if (!result.success) {
      await logToolExecution({
        toolName: 'desktop.clipboard_read',
        entityType: 'Desktop',
        status: ActionStatus.FAILED,
        details: { error: result.error ?? 'Clipboard read failed' },
      });
      return {
        success: false,
        data: { text: '' },
        error: { code: 'CLIPBOARD_FAILED', message: result.error ?? 'Clipboard read failed' },
      };
    }

    await logToolExecution({
      toolName: 'desktop.clipboard_read',
      entityType: 'Desktop',
      status: ActionStatus.COMPLETED,
      details: { textLength: result.data?.text?.length ?? 0 },
    });

    return { success: true, data: result.data! };
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    await logToolExecution({
      toolName: 'desktop.clipboard_read',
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

export const desktopClipboardReadTool: ToolDefinition<Record<string, never>, DesktopClipboardReadOutput> = {
  name: 'desktop.clipboard_read',
  description:
    'Read the current text content of the Windows clipboard. Returns the clipboard text. This is a READ operation — it does not modify the clipboard or desktop state.',
  permission: ToolPermission.READ,
  inputSchema: {
    type: 'object',
    properties: {},
  },
  execute,
};
