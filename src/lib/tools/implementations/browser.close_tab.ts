import { ToolDefinition, ToolPermission, ToolResult } from '../types';
import { logToolExecution } from '../logger';
import { ActionStatus } from '@prisma/client';
import session from '@/lib/browser/session';
import type { TabInfo } from '@/lib/browser/session';

export interface BrowserCloseTabInput {
  tabId: string;
}

export interface BrowserCloseTabOutput {
  closed: boolean;
  activeTab: TabInfo;
}

async function execute(input: BrowserCloseTabInput): Promise<ToolResult<BrowserCloseTabOutput>> {
  try {
    const result = await session.closeTab(input.tabId);

    await logToolExecution({
      toolName: 'browser.close_tab',
      entityType: 'Browser',
      status: ActionStatus.COMPLETED,
      details: { closedTabId: input.tabId, newActiveTabId: result.activeTab.tabId },
    });

    return { success: true, data: result };
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    await logToolExecution({
      toolName: 'browser.close_tab',
      entityType: 'Browser',
      status: ActionStatus.FAILED,
      details: { error: message },
    });

    return {
      success: false,
      data: { closed: false, activeTab: { tabId: '', url: '', title: '', active: false } },
      error: { code: 'BROWSER_CLOSE_TAB_FAILED', message: `Failed to close tab: ${message}` },
    };
  }
}

export const browserCloseTabTool: ToolDefinition<BrowserCloseTabInput, BrowserCloseTabOutput> = {
  name: 'browser.close_tab',
  description:
    'Close a browser tab by its tab ID. If closing the active tab, another tab becomes active. If it is the last tab, a fresh blank tab is created. Use browser.list_tabs to see available tab IDs.',
  permission: ToolPermission.READ,
  inputSchema: {
    type: 'object',
    properties: {
      tabId: {
        type: 'string',
        description: 'The tab ID to close (e.g., "tab-1", "tab-2")',
      },
    },
    required: ['tabId'],
  },
  execute,
};
