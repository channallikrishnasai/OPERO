import { ToolDefinition, ToolPermission, ToolResult } from '../types';
import { logToolExecution } from '../logger';
import { ActionStatus } from '@prisma/client';
import { captureScreenshot } from '@/lib/desktop/runtime';

interface DesktopScreenshotOutput {
  screenshot: string | null;
  width: number;
  height: number;
  timestamp: number;
}

async function execute(): Promise<ToolResult<DesktopScreenshotOutput>> {
  try {
    const result = await captureScreenshot();

    if (!result.screenshot) {
      await logToolExecution({
        toolName: 'desktop.screenshot',
        entityType: 'Desktop',
        status: ActionStatus.FAILED,
        details: { error: 'Screenshot capture returned no data' },
      });

      return {
        success: false,
        data: { screenshot: null, width: 0, height: 0, timestamp: Date.now() },
        error: { code: 'SCREENSHOT_FAILED', message: 'Screenshot capture returned no data' },
      };
    }

    await logToolExecution({
      toolName: 'desktop.screenshot',
      entityType: 'Desktop',
      status: ActionStatus.COMPLETED,
      details: {
        width: result.width,
        height: result.height,
        screenshotLength: result.screenshot.length,
      },
    });

    return { success: true, data: result };
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';

    await logToolExecution({
      toolName: 'desktop.screenshot',
      entityType: 'Desktop',
      status: ActionStatus.FAILED,
      details: { error: message },
    });

    return {
      success: false,
      data: { screenshot: null, width: 0, height: 0, timestamp: Date.now() },
      error: { code: 'SCREENSHOT_FAILED', message },
    };
  }
}

export const desktopScreenshotTool: ToolDefinition<Record<string, never>, DesktopScreenshotOutput> = {
  name: 'desktop.screenshot',
  description:
    'Capture a fresh screenshot of the Windows desktop. Returns the screenshot as a base64-encoded PNG string along with dimensions. This is a fast capture (skips UIA tree extraction). Use for visual analysis or screen grounding.',
  permission: ToolPermission.READ,
  inputSchema: {
    type: 'object',
    properties: {},
  },
  execute,
};
