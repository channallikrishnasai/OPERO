import { ToolDefinition, ToolPermission, ToolResult } from '../types';
import { logToolExecution } from '../logger';
import { ActionStatus } from '@prisma/client';
import session from '@/lib/browser/session';
import type { TabInfo } from '@/lib/browser/session';

async function execute(): Promise<ToolResult<TabInfo[]>> {
  try {
    const tabs = await session.listTabs();

    await logToolExecution({
      toolName: 'browser.list_tabs',
      entityType: 'Browser',
      status: ActionStatus.COMPLETED,
      details: { tabCount: tabs.length, activeTabId: session.getActiveTabId() },
    });

    return { success: true, data: tabs };
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    await logToolExecution({
      toolName: 'browser.list_tabs',
      entityType: 'Browser',
      status: ActionStatus.FAILED,
      details: { error: message },
    });

    return {
      success: false,
      data: [],
      error: { code: 'BROWSER_LIST_TABS_FAILED', message: `Failed to list tabs: ${message}` },
    };
  }
}

export const browserListTabsTool: ToolDefinition<Record<string, never>, TabInfo[]> = {
  name: 'browser.list_tabs',
  description:
    'List all currently open browser tabs. Returns each tab ID, URL, title, and whether it is the active tab. Use this to see what tabs are available before switching or closing.',
  permission: ToolPermission.READ,
  inputSchema: {
    type: 'object',
    properties: {},
  },
  execute,
};
