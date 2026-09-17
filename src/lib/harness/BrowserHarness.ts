import { EventBus } from '@/lib/core/events';
import { SessionId, TurnId, ToolCallId } from '@/lib/core/types';
import { timingLogger } from '@/lib/core/timing';
import { executeTool } from '@/lib/tools/executor';

export interface BrowserSession {
  id: string;
  activeTabId: string;
  tabs: BrowserTab[];
  createdAt: number;
}

export interface BrowserTab {
  id: string;
  url: string;
  title: string;
}

export interface BrowserState {
  session: BrowserSession | null;
  lastScreenshot: string | null;
  lastPageContent: string | null;
}

export interface NavigateResult {
  success: boolean;
  url?: string;
  title?: string;
  error?: string;
}

export interface ScreenshotResult {
  success: boolean;
  screenshot?: string;
  error?: string;
}

export class BrowserHarness {
  private state: BrowserState = {
    session: null,
    lastScreenshot: null,
    lastPageContent: null,
  };

  constructor(private eventBus: EventBus) {}

  getState(): BrowserState {
    return { ...this.state };
  }

  async initialize(sessionId: SessionId): Promise<void> {
    timingLogger.log({
      event: 'browser.init',
      timestamp: performance.now(),
      sessionId,
    });

    const result = await executeTool({ tool: 'browser.list_tabs', input: {} });
    if (result.success && result.data) {
      const data = result.data as { tabs: BrowserTab[]; activeTabId: string };
      this.state.session = {
        id: `browser-${Date.now()}`,
        activeTabId: data.activeTabId,
        tabs: data.tabs,
        createdAt: Date.now(),
      };
    }
  }

  async open(sessionId: SessionId, turnId: TurnId, url: string): Promise<NavigateResult> {
    const callId = `browser-open-${Date.now()}` as ToolCallId;

    this.eventBus.publish('tool.call', {
      sessionId,
      turnId,
      callId,
      toolName: 'browser.open',
      input: { url },
      timestamp: Date.now(),
    });

    const result = await executeTool({ tool: 'browser.open', input: { url } });

    if (result.success && result.data) {
      const data = result.data as { url: string; title: string };
      this.updateSession(data.url, data.title);
    }

    return {
      success: result.success,
      url: result.data ? (result.data as { url: string }).url : undefined,
      title: result.data ? (result.data as { title: string }).title : undefined,
      error: result.error?.message,
    };
  }

  async navigate(sessionId: SessionId, turnId: TurnId, url: string): Promise<NavigateResult> {
    const callId = `browser-nav-${Date.now()}` as ToolCallId;

    this.eventBus.publish('tool.call', {
      sessionId,
      turnId,
      callId,
      toolName: 'browser.navigate',
      input: { url },
      timestamp: Date.now(),
    });

    const result = await executeTool({ tool: 'browser.navigate', input: { url } });

    if (result.success && result.data) {
      const data = result.data as { url: string; title: string };
      this.updateSession(data.url, data.title);
    }

    return {
      success: result.success,
      url: result.data ? (result.data as { url: string }).url : undefined,
      title: result.data ? (result.data as { title: string }).title : undefined,
      error: result.error?.message,
    };
  }

  async click(sessionId: SessionId, turnId: TurnId, target: string): Promise<{ success: boolean; error?: string }> {
    const callId = `browser-click-${Date.now()}` as ToolCallId;

    this.eventBus.publish('tool.call', {
      sessionId,
      turnId,
      callId,
      toolName: 'browser.click',
      input: { target },
      timestamp: Date.now(),
    });

    const result = await executeTool({ tool: 'browser.click', input: { target } });
    return { success: result.success, error: result.error?.message };
  }

  async type(sessionId: SessionId, turnId: TurnId, target: string, text: string): Promise<{ success: boolean; error?: string }> {
    const callId = `browser-type-${Date.now()}` as ToolCallId;

    this.eventBus.publish('tool.call', {
      sessionId,
      turnId,
      callId,
      toolName: 'browser.type',
      input: { target, text },
      timestamp: Date.now(),
    });

    const result = await executeTool({ tool: 'browser.type', input: { target, text } });
    return { success: result.success, error: result.error?.message };
  }

  async screenshot(sessionId: SessionId, turnId: TurnId): Promise<ScreenshotResult> {
    const callId = `browser-screenshot-${Date.now()}` as ToolCallId;

    this.eventBus.publish('tool.call', {
      sessionId,
      turnId,
      callId,
      toolName: 'browser.screenshot',
      input: {},
      timestamp: Date.now(),
    });

    const result = await executeTool({ tool: 'browser.screenshot', input: {} });

    if (result.success && result.data) {
      const data = result.data as { screenshot: string };
      this.state.lastScreenshot = data.screenshot;
    }

    return {
      success: result.success,
      screenshot: result.data ? (result.data as { screenshot: string }).screenshot : undefined,
      error: result.error?.message,
    };
  }

  async getPageContent(sessionId: SessionId, turnId: TurnId): Promise<{ success: boolean; content?: string; error?: string }> {
    const callId = `browser-getpage-${Date.now()}` as ToolCallId;

    this.eventBus.publish('tool.call', {
      sessionId,
      turnId,
      callId,
      toolName: 'browser.get_page',
      input: {},
      timestamp: Date.now(),
    });

    const result = await executeTool({ tool: 'browser.get_page', input: {} });

    if (result.success && result.data) {
      const data = result.data as { content: string };
      this.state.lastPageContent = data.content;
    }

    return {
      success: result.success,
      content: result.data ? (result.data as { content: string }).content : undefined,
      error: result.error?.message,
    };
  }

  async extract(sessionId: SessionId, turnId: TurnId): Promise<{ success: boolean; data?: unknown; error?: string }> {
    const callId = `browser-extract-${Date.now()}` as ToolCallId;

    this.eventBus.publish('tool.call', {
      sessionId,
      turnId,
      callId,
      toolName: 'browser.extract',
      input: {},
      timestamp: Date.now(),
    });

    const result = await executeTool({ tool: 'browser.extract', input: {} });
    return { success: result.success, data: result.data, error: result.error?.message };
  }

  async press(sessionId: SessionId, turnId: TurnId, key: string): Promise<{ success: boolean; error?: string }> {
    const callId = `browser-press-${Date.now()}` as ToolCallId;

    this.eventBus.publish('tool.call', {
      sessionId,
      turnId,
      callId,
      toolName: 'browser.press',
      input: { key },
      timestamp: Date.now(),
    });

    const result = await executeTool({ tool: 'browser.press', input: { key } });
    return { success: result.success, error: result.error?.message };
  }

  async scroll(sessionId: SessionId, turnId: TurnId, direction: string, amount?: number): Promise<{ success: boolean; error?: string }> {
    const callId = `browser-scroll-${Date.now()}` as ToolCallId;

    this.eventBus.publish('tool.call', {
      sessionId,
      turnId,
      callId,
      toolName: 'browser.scroll',
      input: { direction, amount },
      timestamp: Date.now(),
    });

    const result = await executeTool({ tool: 'browser.scroll', input: { direction, amount } });
    return { success: result.success, error: result.error?.message };
  }

  async back(sessionId: SessionId, turnId: TurnId): Promise<{ success: boolean; error?: string }> {
    const callId = `browser-back-${Date.now()}` as ToolCallId;

    this.eventBus.publish('tool.call', {
      sessionId,
      turnId,
      callId,
      toolName: 'browser.back',
      input: {},
      timestamp: Date.now(),
    });

    const result = await executeTool({ tool: 'browser.back', input: {} });
    return { success: result.success, error: result.error?.message };
  }

  async newTab(sessionId: SessionId, turnId: TurnId, url?: string): Promise<{ success: boolean; tabId?: string; error?: string }> {
    const callId = `browser-newtab-${Date.now()}` as ToolCallId;

    this.eventBus.publish('tool.call', {
      sessionId,
      turnId,
      callId,
      toolName: 'browser.new_tab',
      input: { url },
      timestamp: Date.now(),
    });

    const result = await executeTool({ tool: 'browser.new_tab', input: { url } });

    if (result.success && result.data) {
      const data = result.data as { tabId: string };
      this.updateSession(undefined, undefined, data.tabId);
    }

    return {
      success: result.success,
      tabId: result.data ? (result.data as { tabId: string }).tabId : undefined,
      error: result.error?.message,
    };
  }

  async switchTab(sessionId: SessionId, turnId: TurnId, tabId: string): Promise<{ success: boolean; error?: string }> {
    const callId = `browser-switchtab-${Date.now()}` as ToolCallId;

    this.eventBus.publish('tool.call', {
      sessionId,
      turnId,
      callId,
      toolName: 'browser.switch_tab',
      input: { tabId },
      timestamp: Date.now(),
    });

    const result = await executeTool({ tool: 'browser.switch_tab', input: { tabId } });

    if (result.success && this.state.session) {
      this.state.session.activeTabId = tabId;
    }

    return { success: result.success, error: result.error?.message };
  }

  async closeTab(sessionId: SessionId, turnId: TurnId, tabId: string): Promise<{ success: boolean; error?: string }> {
    const callId = `browser-closetab-${Date.now()}` as ToolCallId;

    this.eventBus.publish('tool.call', {
      sessionId,
      turnId,
      callId,
      toolName: 'browser.close_tab',
      input: { tabId },
      timestamp: Date.now(),
    });

    const result = await executeTool({ tool: 'browser.close_tab', input: { tabId } });

    if (result.success && this.state.session) {
      this.state.session.tabs = this.state.session.tabs.filter((t) => t.id !== tabId);
      if (this.state.session.activeTabId === tabId && this.state.session.tabs.length > 0) {
        this.state.session.activeTabId = this.state.session.tabs[0].id;
      }
    }

    return { success: result.success, error: result.error?.message };
  }

  private updateSession(url?: string, title?: string, newTabId?: string): void {
    if (!this.state.session) {
      this.state.session = {
        id: `browser-${Date.now()}`,
        activeTabId: newTabId || 'default',
        tabs: [],
        createdAt: Date.now(),
      };
    }

    if (newTabId) {
      this.state.session.tabs.push({
        id: newTabId,
        url: url || '',
        title: title || '',
      });
      this.state.session.activeTabId = newTabId;
    } else if (url && title) {
      const activeTab = this.state.session.tabs.find(
        (t) => t.id === this.state.session!.activeTabId
      );
      if (activeTab) {
        activeTab.url = url;
        activeTab.title = title;
      } else {
        this.state.session.tabs.push({
          id: this.state.session.activeTabId,
          url,
          title,
        });
      }
    }
  }

  reset(): void {
    this.state = {
      session: null,
      lastScreenshot: null,
      lastPageContent: null,
    };
  }
}
