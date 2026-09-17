import { describe, it, expect, vi, beforeEach } from 'vitest';
import { EventBus } from '@/lib/core/events';
import { BrowserHarness } from '../BrowserHarness';
import { SessionId, TurnId } from '@/lib/core/types';

vi.mock('@/lib/tools/executor', () => ({
  executeTool: vi.fn().mockResolvedValue({
    success: true,
    data: { url: 'https://example.com', title: 'Example' },
  }),
}));

describe('BrowserHarness', () => {
  let bus: EventBus;
  let harness: BrowserHarness;

  beforeEach(() => {
    bus = new EventBus();
    harness = new BrowserHarness(bus);
  });

  it('initializes browser session', async () => {
    const { executeTool } = await import('@/lib/tools/executor');
    (executeTool as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      success: true,
      data: { tabs: [{ id: 'tab-1', url: 'about:blank', title: 'New Tab' }], activeTabId: 'tab-1' },
    });

    await harness.initialize('s1' as SessionId);

    const state = harness.getState();
    expect(state.session).not.toBeNull();
    expect(state.session?.tabs).toHaveLength(1);
  });

  it('opens URL and updates session', async () => {
    const handler = vi.fn();
    bus.subscribe('tool.call', handler);

    const result = await harness.open('s1' as SessionId, 't1' as TurnId, 'https://example.com');

    expect(result.success).toBe(true);
    expect(result.url).toBe('https://example.com');
    expect(result.title).toBe('Example');
    expect(handler).toHaveBeenCalledOnce();
  });

  it('navigates to URL', async () => {
    const result = await harness.navigate('s1' as SessionId, 't1' as TurnId, 'https://example.com');

    expect(result.success).toBe(true);
    expect(result.url).toBe('https://example.com');
  });

  it('clicks element', async () => {
    const result = await harness.click('s1' as SessionId, 't1' as TurnId, 'Submit Button');

    expect(result.success).toBe(true);
  });

  it('types text', async () => {
    const result = await harness.type('s1' as SessionId, 't1' as TurnId, 'input[nameemail]', 'test@example.com');

    expect(result.success).toBe(true);
  });

  it('takes screenshot', async () => {
    const { executeTool } = await import('@/lib/tools/executor');
    (executeTool as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      success: true,
      data: { screenshot: 'base64data' },
    });

    const result = await harness.screenshot('s1' as SessionId, 't1' as TurnId);

    expect(result.success).toBe(true);
    expect(result.screenshot).toBe('base64data');
    expect(harness.getState().lastScreenshot).toBe('base64data');
  });

  it('gets page content', async () => {
    const { executeTool } = await import('@/lib/tools/executor');
    (executeTool as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      success: true,
      data: { content: 'Page content here' },
    });

    const result = await harness.getPageContent('s1' as SessionId, 't1' as TurnId);

    expect(result.success).toBe(true);
    expect(result.content).toBe('Page content here');
  });

  it('extracts page data', async () => {
    const { executeTool } = await import('@/lib/tools/executor');
    (executeTool as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      success: true,
      data: { headings: ['Title'], links: [] },
    });

    const result = await harness.extract('s1' as SessionId, 't1' as TurnId);

    expect(result.success).toBe(true);
    expect(result.data).toEqual({ headings: ['Title'], links: [] });
  });

  it('presses key', async () => {
    const result = await harness.press('s1' as SessionId, 't1' as TurnId, 'Enter');

    expect(result.success).toBe(true);
  });

  it('scrolls page', async () => {
    const result = await harness.scroll('s1' as SessionId, 't1' as TurnId, 'down', 500);

    expect(result.success).toBe(true);
  });

  it('goes back', async () => {
    const result = await harness.back('s1' as SessionId, 't1' as TurnId);

    expect(result.success).toBe(true);
  });

  it('creates new tab', async () => {
    const { executeTool } = await import('@/lib/tools/executor');
    (executeTool as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      success: true,
      data: { tabId: 'tab-2' },
    });

    const result = await harness.newTab('s1' as SessionId, 't1' as TurnId, 'https://example.com');

    expect(result.success).toBe(true);
    expect(result.tabId).toBe('tab-2');
  });

  it('switches tab', async () => {
    const result = await harness.switchTab('s1' as SessionId, 't1' as TurnId, 'tab-2');

    expect(result.success).toBe(true);
  });

  it('closes tab', async () => {
    const result = await harness.closeTab('s1' as SessionId, 't1' as TurnId, 'tab-1');

    expect(result.success).toBe(true);
  });

  it('resets state', async () => {
    await harness.open('s1' as SessionId, 't1' as TurnId, 'https://example.com');

    harness.reset();

    const state = harness.getState();
    expect(state.session).toBeNull();
    expect(state.lastScreenshot).toBeNull();
  });
});
