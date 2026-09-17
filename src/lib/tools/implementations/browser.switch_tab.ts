import { ToolDefinition, ToolPermission, ToolResult } from '../types';
import { logToolExecution } from '../logger';
import { ActionStatus } from '@prisma/client';
import session from '@/lib/browser/session';
import type { TabInfo } from '@/lib/browser/session';

export interface BrowserSwitchTabInput {
  tabId: string;
}

async function execute(input: BrowserSwitchTabInput): Promise<ToolResult<TabInfo>> {
  try {
    const tab = await session.switchTab(input.tabId);

    await logToolExecution({
      toolName: 'browser.switch_tab',
      entityType: 'Browser',
      status: ActionStatus.COMPLETED,
      details: { tabId: tab.tabId, url: tab.url, title: tab.title },
    });

    return { success: true, data: tab };
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    await logToolExecution({
      toolName: 'browser.switch_tab',
      entityType: 'Browser',
      status: ActionStatus.FAILED,
      details: { error: message },
    });

    return {
      success: false,
      data: { tabId: '', url: '', title: '', active: false },
      error: { code: 'BROWSER_SWITCH_TAB_FAILED', message: `Failed to switch tab: ${message}` },
    };
  }
}

export const browserSwitchTabTool: ToolDefinition<BrowserSwitchTabInput, TabInfo> = {
  name: 'browser.switch_tab',
  description:
    'Switch the active browser tab to an existing tab by its tab ID. Use browser.list_tabs first to see available tab IDs. Subsequent browser actions will operate on the switched tab.',
  permission: ToolPermission.READ,
  inputSchema: {
    type: 'object',
    properties: {
      tabId: {
        type: 'string',
        description: 'The tab ID to switch to (e.g., "tab-1", "tab-2")',
      },
    },
    required: ['tabId'],
  },
  execute,
};
