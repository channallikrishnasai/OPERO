import { ToolDefinition, ToolPermission, ToolResult } from '../types';
import { logToolExecution } from '../logger';
import { ActionStatus } from '@prisma/client';
import session from '@/lib/browser/session';
import type { TabInfo } from '@/lib/browser/session';

export interface BrowserNewTabInput {
  url?: string;
}

async function execute(input: BrowserNewTabInput): Promise<ToolResult<TabInfo>> {
  try {
    const tab = await session.createNewTab(input.url);

    await logToolExecution({
      toolName: 'browser.new_tab',
      entityType: 'Browser',
      status: ActionStatus.COMPLETED,
      details: { tabId: tab.tabId, url: tab.url, title: tab.title },
    });

    return { success: true, data: tab };
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    await logToolExecution({
      toolName: 'browser.new_tab',
      entityType: 'Browser',
      status: ActionStatus.FAILED,
      details: { error: message },
    });

    return {
      success: false,
      data: { tabId: '', url: '', title: '', active: false },
      error: { code: 'BROWSER_NEW_TAB_FAILED', message: `Failed to create new tab: ${message}` },
    };
  }
}

export const browserNewTabTool: ToolDefinition<BrowserNewTabInput, TabInfo> = {
  name: 'browser.new_tab',
  description:
    'Open a new browser tab. Optionally navigate it to a URL. The new tab becomes the active tab for subsequent browser actions. Returns the new tab ID, URL, and title.',
  permission: ToolPermission.READ,
  inputSchema: {
    type: 'object',
    properties: {
      url: {
        type: 'string',
        description: 'Optional URL to open in the new tab (e.g., "https://google.com")',
      },
    },
  },
  execute,
};
