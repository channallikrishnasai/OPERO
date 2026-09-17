import { describe, it, expect, vi, beforeEach } from 'vitest';
import { EventBus } from '@/lib/core/events';
import { DesktopHarness } from '../DesktopHarness';
import { SessionId, TurnId } from '@/lib/core/types';

vi.mock('@/lib/tools/executor', () => ({
  executeTool: vi.fn().mockResolvedValue({
    success: true,
    data: {},
  }),
}));

describe('DesktopHarness', () => {
  let bus: EventBus;
  let harness: DesktopHarness;

  beforeEach(() => {
    bus = new EventBus();
    harness = new DesktopHarness(bus);
  });

  it('gets fresh desktop state', async () => {
    const { executeTool } = await import('@/lib/tools/executor');
    (executeTool as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      success: true,
      data: {
        activeWindow: { title: 'Test Window', processName: 'test.exe', pid: 1234 },
        elements: [{ elementIndex: 1, controlType: 'Button', name: 'OK', automationId: 'btn1', isEnabled: true }],
        screenshot: 'base64data',
      },
    });

    const state = await harness.getStateFresh('s1' as SessionId, 't1' as TurnId);

    expect(state.activeWindow?.title).toBe('Test Window');
    expect(state.elements).toHaveLength(1);
    expect(state.screenshot).toBe('base64data');
  });

  it('clicks element', async () => {
    const handler = vi.fn();
    bus.subscribe('tool.call', handler);

    const result = await harness.click('s1' as SessionId, 't1' as TurnId, { elementIndex: 1 });

    expect(result.success).toBe(true);
    expect(handler).toHaveBeenCalledOnce();
  });

  it('clicks by coordinates', async () => {
    const result = await harness.click('s1' as SessionId, 't1' as TurnId, { x: 100, y: 200 });

    expect(result.success).toBe(true);
  });

  it('types text', async () => {
    const result = await harness.typeText('s1' as SessionId, 't1' as TurnId, 5, 'Hello World');

    expect(result.success).toBe(true);
  });

  it('launches app', async () => {
    const { executeTool } = await import('@/lib/tools/executor');
    (executeTool as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      success: true,
      data: { launched: true },
    });

    const result = await harness.launchApp('s1' as SessionId, 't1' as TurnId, 'Notepad');

    expect(result.success).toBe(true);
    expect(result.launched).toBe(true);
  });

  it('resets state', async () => {
    await harness.getStateFresh('s1' as SessionId, 't1' as TurnId);

    harness.reset();

    const state = harness.getState();
    expect(state.activeWindow).toBeNull();
    expect(state.elements).toHaveLength(0);
  });
});
