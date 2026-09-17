import { ToolDefinition, ToolPermission, ToolResult } from '../types';
import { logToolExecution } from '../logger';
import { ActionStatus } from '@prisma/client';
import { observeDesktop } from '@/lib/desktop/runtime';
import type { DesktopObservation } from '@/lib/desktop/protocol';

async function execute(): Promise<ToolResult<DesktopObservation>> {
  try {
    const observation = await observeDesktop();

    if (observation.error) {
      await logToolExecution({
        toolName: 'desktop.get_state',
        entityType: 'Desktop',
        status: ActionStatus.FAILED,
        details: { error: observation.error },
      });

      return {
        success: false,
        data: observation,
        error: { code: 'DESKTOP_OBSERVATION_FAILED', message: observation.error },
      };
    }

    await logToolExecution({
      toolName: 'desktop.get_state',
      entityType: 'Desktop',
      status: ActionStatus.COMPLETED,
      details: {
        activeWindow: observation.activeWindow?.title ?? null,
        windowCount: observation.windowList.length,
        hasTree: observation.accessibilityTree !== null,
        hasScreenshot: observation.screenshot !== null,
      },
    });

    return { success: true, data: observation };
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';

    await logToolExecution({
      toolName: 'desktop.get_state',
      entityType: 'Desktop',
      status: ActionStatus.FAILED,
      details: { error: message },
    });

    return {
      success: false,
      data: {
        activeWindow: null,
        windowList: [],
        accessibilityTree: null,
        focusedElement: null,
        screenshot: null,
        screenshotWidth: 0,
        screenshotHeight: 0,
        timestamp: Date.now(),
        error: message,
      },
      error: { code: 'DESKTOP_OBSERVATION_FAILED', message },
    };
  }
}

export const desktopGetStateTool: ToolDefinition<Record<string, never>, DesktopObservation> = {
  name: 'desktop.get_state',
  description:
    'Observe the current Windows desktop state. Returns the active window, visible windows, accessibility tree (bounded), focused element, and a screenshot. This is a READ-ONLY observation — it never modifies the desktop.',
  permission: ToolPermission.READ,
  inputSchema: {
    type: 'object',
    properties: {},
  },
  execute,
};
