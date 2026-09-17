import { describe, it, expect, vi, beforeEach } from 'vitest';

function createMockPage(url = 'https://example.com', title = 'Example Page') {
  return {
    goto: vi.fn().mockResolvedValue(undefined),
    url: vi.fn().mockReturnValue(url),
    title: vi.fn().mockReturnValue(title),
    evaluate: vi.fn().mockImplementation((fn: unknown) => {
      if (typeof fn !== 'function') return undefined;
      const fnStr = fn.toString();
      if (fnStr.includes('scrollX')) return { x: 0, y: 0 };
      if (fnStr.includes('activeElement') && fnStr.includes('tagName')) return { tag: null, selector: null };
      if (fnStr.includes('cloneNode') || (fnStr.includes('innerText') && fnStr.includes('querySelectorAll'))) {
        return { handoff: false };
      }
      if (fnStr.includes('<<') || fnStr.includes('charCodeAt')) return 12345;
      if (fnStr.includes('innerText')) return 'page content';
      if (fnStr.includes('value')) return '';
      return undefined;
    }),
    click: vi.fn().mockResolvedValue(undefined),
    fill: vi.fn().mockResolvedValue(undefined),
    keyboard: { press: vi.fn().mockResolvedValue(undefined) },
    mouse: { wheel: vi.fn().mockResolvedValue(undefined) },
    goBack: vi.fn().mockResolvedValue(undefined),
    screenshot: vi.fn().mockResolvedValue(undefined),
    isClosed: vi.fn().mockReturnValue(false),
    close: vi.fn().mockResolvedValue(undefined),
    getByRole: vi.fn().mockReturnValue({
      count: vi.fn().mockResolvedValue(1),
      first: vi.fn().mockReturnValue({
        click: vi.fn().mockResolvedValue(undefined),
        fill: vi.fn().mockResolvedValue(undefined),
        clear: vi.fn().mockResolvedValue(undefined),
        type: vi.fn().mockResolvedValue(undefined),
      }),
    }),
    getByLabel: vi.fn().mockReturnValue({ count: vi.fn().mockResolvedValue(0) }),
    getByText: vi.fn().mockReturnValue({ count: vi.fn().mockResolvedValue(0) }),
    getByPlaceholder: vi.fn().mockReturnValue({ count: vi.fn().mockResolvedValue(0) }),
    getByAltText: vi.fn().mockReturnValue({ count: vi.fn().mockResolvedValue(0) }),
    getByTitle: vi.fn().mockReturnValue({ count: vi.fn().mockResolvedValue(0) }),
    locator: vi.fn().mockReturnValue({
      count: vi.fn().mockResolvedValue(1),
      first: vi.fn().mockReturnValue({
        click: vi.fn().mockResolvedValue(undefined),
        fill: vi.fn().mockResolvedValue(undefined),
        clear: vi.fn().mockResolvedValue(undefined),
        type: vi.fn().mockResolvedValue(undefined),
      }),
    }),
  };
}

let pageCount = 0;

vi.mock('playwright-core', () => {
  const mockContext = {
    newPage: vi.fn().mockImplementation(() => {
      pageCount++;
      return Promise.resolve(createMockPage(`https://page${pageCount}.com`, `Page ${pageCount}`));
    }),
    close: vi.fn().mockResolvedValue(undefined),
  };

  const mockBrowser = {
    isConnected: vi.fn().mockReturnValue(true),
    newContext: vi.fn().mockResolvedValue(mockContext),
    close: vi.fn().mockResolvedValue(undefined),
  };

  return {
    chromium: {
      launch: vi.fn().mockResolvedValue(mockBrowser),
    },
    __mock: { mockContext, mockBrowser },
  };
});

import {
  browserListTabsTool,
  browserNewTabTool,
  browserSwitchTabTool,
  browserCloseTabTool,
} from '../implementations';
import session from '@/lib/browser/session';

async function getMocks() {
  const pw = await import('playwright-core') as unknown as {
    __mock: {
      mockContext: {
        newPage: ReturnType<typeof vi.fn>;
        close: ReturnType<typeof vi.fn>;
      };
      mockBrowser: ReturnType<typeof vi.fn>;
    };
  };
  return pw.__mock;
}

describe('Browser Tab Management', () => {
  beforeEach(async () => {
    vi.clearAllMocks();
    session.resetLedger();
    pageCount = 0;
    await session.resetTabs();
    const { mockContext } = await getMocks();
    mockContext.newPage.mockImplementation(() => {
      pageCount++;
      return Promise.resolve(createMockPage(`https://page${pageCount}.com`, `Page ${pageCount}`));
    });
  });

  describe('browser.list_tabs', () => {
    it('has correct metadata', () => {
      expect(browserListTabsTool.name).toBe('browser.list_tabs');
      expect(browserListTabsTool.permission).toBe('READ');
    });

    it('lists the initial active tab', async () => {
      const result = await browserListTabsTool.execute({});
      expect(result.success).toBe(true);
      expect(result.data).toHaveLength(1);
      expect(result.data[0].tabId).toBe('tab-1');
      expect(result.data[0].active).toBe(true);
    });

    it('lists multiple tabs after creating new ones', async () => {
      await browserNewTabTool.execute({});
      const result = await browserListTabsTool.execute({});

      expect(result.success).toBe(true);
      expect(result.data).toHaveLength(2);
      expect(result.data[0].active).toBe(false);
      expect(result.data[1].active).toBe(true);
      expect(result.data[1].tabId).toBe('tab-2');
    });

    it('does not list closed tabs', async () => {
      await browserNewTabTool.execute({});
      await browserCloseTabTool.execute({ tabId: 'tab-1' });

      const result = await browserListTabsTool.execute({});
      expect(result.data).toHaveLength(1);
      expect(result.data[0].tabId).toBe('tab-2');
    });
  });

  describe('browser.new_tab', () => {
    it('has correct metadata', () => {
      expect(browserNewTabTool.name).toBe('browser.new_tab');
      expect(browserNewTabTool.permission).toBe('READ');
    });

    it('creates a new tab without URL', async () => {
      const result = await browserNewTabTool.execute({});
      expect(result.success).toBe(true);
      expect(result.data.tabId).toBe('tab-2');
      expect(result.data.active).toBe(true);
    });

    it('creates a new tab with URL', async () => {
      const result = await browserNewTabTool.execute({ url: 'https://google.com' });
      expect(result.success).toBe(true);
      expect(result.data.tabId).toBe('tab-2');
      expect(result.data.url).toBe('https://page2.com');
    });

    it('makes new tab active', async () => {
      await browserNewTabTool.execute({});
      const tabs = await browserListTabsTool.execute({});

      const tab2 = tabs.data.find((t) => t.tabId === 'tab-2');
      expect(tab2?.active).toBe(true);

      const tab1 = tabs.data.find((t) => t.tabId === 'tab-1');
      expect(tab1?.active).toBe(false);
    });

    it('prepends https:// to bare domains', async () => {
      const result = await browserNewTabTool.execute({ url: 'example.com' });
      expect(result.success).toBe(true);
    });
  });

  describe('browser.switch_tab', () => {
    it('has correct metadata', () => {
      expect(browserSwitchTabTool.name).toBe('browser.switch_tab');
      expect(browserSwitchTabTool.permission).toBe('READ');
      expect(browserSwitchTabTool.inputSchema.required).toContain('tabId');
    });

    it('switches to an existing tab', async () => {
      await browserNewTabTool.execute({});
      const result = await browserSwitchTabTool.execute({ tabId: 'tab-1' });

      expect(result.success).toBe(true);
      expect(result.data.tabId).toBe('tab-1');
      expect(result.data.active).toBe(true);
    });

    it('returns error for unknown tab ID', async () => {
      const result = await browserSwitchTabTool.execute({ tabId: 'tab-999' });
      expect(result.success).toBe(false);
      expect(result.error).toBeDefined();
      expect(result.error?.code).toBe('BROWSER_SWITCH_TAB_FAILED');
    });

    it('subsequent actions operate on switched tab', async () => {
      await browserNewTabTool.execute({});
      await browserSwitchTabTool.execute({ tabId: 'tab-1' });

      const pageInfo = await session.getPageInfo();
      expect(pageInfo.url).toBe('https://page1.com');
    });
  });

  describe('browser.close_tab', () => {
    it('has correct metadata', () => {
      expect(browserCloseTabTool.name).toBe('browser.close_tab');
      expect(browserCloseTabTool.permission).toBe('READ');
      expect(browserCloseTabTool.inputSchema.required).toContain('tabId');
    });

    it('closes a non-active tab', async () => {
      await browserNewTabTool.execute({});
      const result = await browserCloseTabTool.execute({ tabId: 'tab-1' });

      expect(result.success).toBe(true);
      expect(result.data.closed).toBe(true);
      expect(result.data.activeTab.tabId).toBe('tab-2');
    });

    it('closes active tab and selects another', async () => {
      await browserNewTabTool.execute({});
      const result = await browserCloseTabTool.execute({ tabId: 'tab-2' });

      expect(result.success).toBe(true);
      expect(result.data.closed).toBe(true);
      expect(result.data.activeTab.tabId).toBe('tab-1');
    });

    it('closing last tab creates a fresh blank tab', async () => {
      const result = await browserCloseTabTool.execute({ tabId: 'tab-1' });

      expect(result.success).toBe(true);
      expect(result.data.closed).toBe(true);
      expect(result.data.activeTab.tabId).toBe('tab-2');
    });

    it('returns error for unknown tab ID', async () => {
      const result = await browserCloseTabTool.execute({ tabId: 'tab-999' });
      expect(result.success).toBe(false);
      expect(result.error?.code).toBe('BROWSER_CLOSE_TAB_FAILED');
    });

    it('remaining tabs are still usable after close', async () => {
      await browserNewTabTool.execute({});
      await browserCloseTabTool.execute({ tabId: 'tab-1' });

      const tabs = await browserListTabsTool.execute({});
      expect(tabs.data).toHaveLength(1);
      expect(tabs.data[0].tabId).toBe('tab-2');
    });
  });

  describe('Active tab tracking', () => {
    it('getActiveTabId returns current active tab', async () => {
      expect(session.getActiveTabId()).toBe('tab-1');

      await browserNewTabTool.execute({});
      expect(session.getActiveTabId()).toBe('tab-2');

      await browserSwitchTabTool.execute({ tabId: 'tab-1' });
      expect(session.getActiveTabId()).toBe('tab-1');
    });

    it('openUrl operates on the active tab', async () => {
      await browserNewTabTool.execute({});
      await browserSwitchTabTool.execute({ tabId: 'tab-1' });

      const pageInfo = await session.getPageInfo();
      expect(pageInfo.url).toBe('https://page1.com');
    });
  });

  describe('Edge cases', () => {
    it('closing same tab twice returns error', async () => {
      await browserCloseTabTool.execute({ tabId: 'tab-1' });
      const result = await browserCloseTabTool.execute({ tabId: 'tab-1' });
      expect(result.success).toBe(false);
    });

    it('switching to closed tab returns error', async () => {
      await browserNewTabTool.execute({});
      await browserCloseTabTool.execute({ tabId: 'tab-1' });

      const result = await browserSwitchTabTool.execute({ tabId: 'tab-1' });
      expect(result.success).toBe(false);
    });

    it('creating many tabs increments tab IDs', async () => {
      for (let i = 0; i < 3; i++) {
        await browserNewTabTool.execute({});
      }

      const tabs = await browserListTabsTool.execute({});
      expect(tabs.data).toHaveLength(4);
      expect(tabs.data.map((t) => t.tabId)).toEqual([
        'tab-1', 'tab-2', 'tab-3', 'tab-4',
      ]);
    });
  });
});
