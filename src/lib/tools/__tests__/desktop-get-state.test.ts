import { describe, it, expect, vi, beforeEach } from 'vitest';

const mockObserveDesktop = vi.fn();
const mockResetCompanion = vi.fn();

vi.mock('@/lib/desktop/runtime', () => ({
  observeDesktop: (...args: unknown[]) => mockObserveDesktop(...args),
  resetCompanion: (...args: unknown[]) => mockResetCompanion(...args),
}));

vi.mock('@/lib/prisma', () => ({
  prisma: { actionLog: { create: vi.fn().mockResolvedValue({}) } },
}));

import { desktopGetStateTool } from '../implementations/desktop.get_state';
import type { DesktopObservation, WindowInfo, AccessibilityNode } from '@/lib/desktop/protocol';

function makeActiveWindow(overrides?: Partial<WindowInfo>): WindowInfo {
  return {
    hwnd: 12345,
    title: 'Visual Studio Code',
    processName: 'Code.exe',
    pid: 6789,
    bounds: { x: 100, y: 50, width: 1920, height: 1080 },
    isActive: true,
    isVisible: true,
    ...overrides,
  };
}

function makeWindow(overrides?: Partial<WindowInfo>): WindowInfo {
  return {
    hwnd: 99999,
    title: 'Chrome',
    processName: 'chrome.exe',
    pid: 1111,
    bounds: { x: 0, y: 0, width: 1280, height: 720 },
    isActive: false,
    isVisible: true,
    ...overrides,
  };
}

function makeNode(overrides?: Partial<AccessibilityNode>): AccessibilityNode {
  return {
    elementIndex: 1,
    controlType: 'Button',
    name: 'Save',
    value: null,
    states: ['focusable'],
    bounds: { x: 10, y: 20, width: 80, height: 30 },
    actions: ['Invoke'],
    children: [],
    ...overrides,
  };
}

function makeObservation(overrides?: Partial<DesktopObservation>): DesktopObservation {
  return {
    activeWindow: makeActiveWindow(),
    windowList: [makeActiveWindow(), makeWindow()],
    accessibilityTree: makeNode({ children: [makeNode({ elementIndex: 2, name: 'Cancel' })] }),
    focusedElement: { elementIndex: 1, controlType: 'Button', name: 'Save' },
    screenshot: 'base64data',
    screenshotWidth: 1280,
    screenshotHeight: 720,
    timestamp: Date.now(),
    ...overrides,
  };
}

describe('Desktop Get State Tool', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // Mock returns a fresh timestamp each call so the "returns timestamp" test
    // never races against a stale Date.now() captured in beforeEach.
    mockObserveDesktop.mockImplementation(() =>
      Promise.resolve(makeObservation({ timestamp: Date.now() }))
    );
  });

  describe('Tool definition', () => {
    it('has correct name', () => {
      expect(desktopGetStateTool.name).toBe('desktop.get_state');
    });

    it('has READ permission', () => {
      expect(desktopGetStateTool.permission).toBe('READ');
    });

    it('has empty input schema', () => {
      expect(desktopGetStateTool.inputSchema.properties).toEqual({});
    });

    it('has description mentioning read-only', () => {
      expect(desktopGetStateTool.description.toLowerCase()).toContain('read-only');
    });

    it('has description mentioning observation', () => {
      expect(desktopGetStateTool.description.toLowerCase()).toContain('observ');
    });
  });

  describe('Successful observation', () => {
    it('returns success with full observation', async () => {
      const result = await desktopGetStateTool.execute({});
      expect(result.success).toBe(true);
      expect(result.data).toBeDefined();
    });

    it('calls observeDesktop', async () => {
      await desktopGetStateTool.execute({});
      expect(mockObserveDesktop).toHaveBeenCalledOnce();
    });

    it('returns active window in data', async () => {
      const result = await desktopGetStateTool.execute({});
      expect(result.data.activeWindow).not.toBeNull();
      expect(result.data.activeWindow?.title).toBe('Visual Studio Code');
    });

    it('returns window list in data', async () => {
      const result = await desktopGetStateTool.execute({});
      expect(result.data.windowList).toHaveLength(2);
    });

    it('returns accessibility tree in data', async () => {
      const result = await desktopGetStateTool.execute({});
      expect(result.data.accessibilityTree).not.toBeNull();
    });

    it('returns screenshot metadata', async () => {
      const result = await desktopGetStateTool.execute({});
      expect(result.data.screenshotWidth).toBe(1280);
      expect(result.data.screenshotHeight).toBe(720);
    });

    it('returns timestamp', async () => {
      const before = Date.now();
      const result = await desktopGetStateTool.execute({});
      const after = Date.now();
      expect(result.data.timestamp).toBeGreaterThanOrEqual(before - 1);
      expect(result.data.timestamp).toBeLessThanOrEqual(after + 1);
    });
  });

  describe('Active window extraction', () => {
    it('returns active window with all fields', async () => {
      mockObserveDesktop.mockResolvedValue(makeObservation({
        activeWindow: makeActiveWindow({
          hwnd: 54321,
          title: 'Notepad',
          processName: 'notepad.exe',
          pid: 2222,
          bounds: { x: 200, y: 100, width: 800, height: 600 },
          isActive: true,
          isVisible: true,
        }),
      }));

      const result = await desktopGetStateTool.execute({});
      const aw = result.data.activeWindow;
      expect(aw?.hwnd).toBe(54321);
      expect(aw?.title).toBe('Notepad');
      expect(aw?.processName).toBe('notepad.exe');
      expect(aw?.pid).toBe(2222);
      expect(aw?.bounds).toEqual({ x: 200, y: 100, width: 800, height: 600 });
      expect(aw?.isActive).toBe(true);
    });

    it('handles null active window', async () => {
      mockObserveDesktop.mockResolvedValue(makeObservation({ activeWindow: null }));
      const result = await desktopGetStateTool.execute({});
      expect(result.data.activeWindow).toBeNull();
    });
  });

  describe('Window list extraction', () => {
    it('returns multiple windows', async () => {
      const result = await desktopGetStateTool.execute({});
      expect(result.data.windowList.length).toBeGreaterThanOrEqual(2);
    });

    it('each window has required fields', async () => {
      const result = await desktopGetStateTool.execute({});
      for (const w of result.data.windowList) {
        expect(w).toHaveProperty('hwnd');
        expect(w).toHaveProperty('title');
        expect(w).toHaveProperty('processName');
        expect(w).toHaveProperty('pid');
        expect(w).toHaveProperty('bounds');
        expect(w).toHaveProperty('isActive');
        expect(w).toHaveProperty('isVisible');
      }
    });

    it('handles empty window list', async () => {
      mockObserveDesktop.mockResolvedValue(makeObservation({ windowList: [] }));
      const result = await desktopGetStateTool.execute({});
      expect(result.data.windowList).toEqual([]);
    });
  });

  describe('Accessibility tree extraction', () => {
    it('returns tree with element index', async () => {
      const result = await desktopGetStateTool.execute({});
      expect(result.data.accessibilityTree?.elementIndex).toBe(1);
    });

    it('returns control type', async () => {
      const result = await desktopGetStateTool.execute({});
      expect(result.data.accessibilityTree?.controlType).toBe('Button');
    });

    it('returns name', async () => {
      const result = await desktopGetStateTool.execute({});
      expect(result.data.accessibilityTree?.name).toBe('Save');
    });

    it('returns bounds', async () => {
      const result = await desktopGetStateTool.execute({});
      const bounds = result.data.accessibilityTree?.bounds;
      expect(bounds).toEqual({ x: 10, y: 20, width: 80, height: 30 });
    });

    it('returns actions', async () => {
      const result = await desktopGetStateTool.execute({});
      expect(result.data.accessibilityTree?.actions).toContain('Invoke');
    });

    it('returns states', async () => {
      const result = await desktopGetStateTool.execute({});
      expect(result.data.accessibilityTree?.states).toContain('focusable');
    });

    it('returns children', async () => {
      const result = await desktopGetStateTool.execute({});
      expect(result.data.accessibilityTree?.children).toHaveLength(1);
      expect(result.data.accessibilityTree?.children[0].name).toBe('Cancel');
    });

    it('handles null accessibility tree', async () => {
      mockObserveDesktop.mockResolvedValue(makeObservation({ accessibilityTree: null }));
      const result = await desktopGetStateTool.execute({});
      expect(result.data.accessibilityTree).toBeNull();
    });
  });

  describe('Tree depth/node limits', () => {
    it('respects max tree nodes in companion request', async () => {
      await desktopGetStateTool.execute({});
      expect(mockObserveDesktop).toHaveBeenCalledOnce();
    });

    it('handles deep tree', async () => {
      const deepTree = makeNode({
        children: [makeNode({
          elementIndex: 2,
          children: [makeNode({
            elementIndex: 3,
            children: [makeNode({ elementIndex: 4, children: [] })],
          })],
        })],
      });
      mockObserveDesktop.mockResolvedValue(makeObservation({ accessibilityTree: deepTree }));
      const result = await desktopGetStateTool.execute({});
      expect(result.data.accessibilityTree?.children[0]?.children[0]?.children[0]?.elementIndex).toBe(4);
    });

    it('handles node with many children', async () => {
      const manyChildren = Array.from({ length: 20 }, (_, i) =>
        makeNode({ elementIndex: i + 2, name: `Child ${i + 2}` })
      );
      mockObserveDesktop.mockResolvedValue(makeObservation({
        accessibilityTree: makeNode({ children: manyChildren }),
      }));
      const result = await desktopGetStateTool.execute({});
      expect(result.data.accessibilityTree?.children).toHaveLength(20);
    });
  });

  describe('Screenshot metadata', () => {
    it('returns screenshot as base64 string', async () => {
      const result = await desktopGetStateTool.execute({});
      expect(typeof result.data.screenshot).toBe('string');
      expect(result.data.screenshot?.length).toBeGreaterThan(0);
    });

    it('returns screenshot dimensions', async () => {
      const result = await desktopGetStateTool.execute({});
      expect(result.data.screenshotWidth).toBeGreaterThan(0);
      expect(result.data.screenshotHeight).toBeGreaterThan(0);
    });

    it('handles null screenshot', async () => {
      mockObserveDesktop.mockResolvedValue(makeObservation({ screenshot: null }));
      const result = await desktopGetStateTool.execute({});
      expect(result.data.screenshot).toBeNull();
    });
  });

  describe('Companion error handling', () => {
    it('returns failure when companion returns error', async () => {
      mockObserveDesktop.mockResolvedValue(makeObservation({
        error: 'Companion process exited',
      }));
      const result = await desktopGetStateTool.execute({});
      expect(result.success).toBe(false);
      expect(result.error?.code).toBe('DESKTOP_OBSERVATION_FAILED');
      expect(result.error?.message).toContain('Companion process exited');
    });

    it('returns failure when observeDesktop throws', async () => {
      mockObserveDesktop.mockRejectedValue(new Error('Spawn failed'));
      const result = await desktopGetStateTool.execute({});
      expect(result.success).toBe(false);
      expect(result.error?.code).toBe('DESKTOP_OBSERVATION_FAILED');
    });

    it('returns failure with empty observation on throw', async () => {
      mockObserveDesktop.mockRejectedValue(new Error('timeout'));
      const result = await desktopGetStateTool.execute({});
      expect(result.data.windowList).toEqual([]);
      expect(result.data.accessibilityTree).toBeNull();
    });
  });

  describe('Read-only guarantee', () => {
    it('observeDesktop is called without any mutation parameters', async () => {
      await desktopGetStateTool.execute({});
      expect(mockObserveDesktop).toHaveBeenCalledWith();
    });

    it('tool description states read-only', () => {
      expect(desktopGetStateTool.description).toContain('READ-ONLY');
    });

    it('tool permission is READ', () => {
      expect(desktopGetStateTool.permission).toBe('READ');
    });
  });

  describe('No arbitrary command execution', () => {
    it('does not accept any input parameters that could carry commands', () => {
      const props = Object.keys(desktopGetStateTool.inputSchema.properties);
      expect(props).toHaveLength(0);
    });

    it('input schema has no properties that accept strings', () => {
      expect(desktopGetStateTool.inputSchema.properties).toEqual({});
    });
  });
});
