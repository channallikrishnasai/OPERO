import { describe, it, expect, vi, beforeEach } from 'vitest';

const mockClickDesktop = vi.fn();
const mockObserveDesktop = vi.fn();

vi.mock('@/lib/desktop/runtime', () => ({
  clickDesktop: (...args: unknown[]) => mockClickDesktop(...args),
  observeDesktop: (...args: unknown[]) => mockObserveDesktop(...args),
  resetCompanion: vi.fn(),
}));

vi.mock('@/lib/prisma', () => ({
  prisma: { actionLog: { create: vi.fn().mockResolvedValue({}) } },
}));

import { desktopClickTool } from '../implementations/desktop.click';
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

describe('Desktop Click Tool', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockObserveDesktop.mockResolvedValue(makeObservation());
    mockClickDesktop.mockResolvedValue({
      success: true,
      data: {
        method: 'uia_invoke',
        elementIndex: 1,
        x: null,
        y: null,
        beforeActiveWindow: 'Visual Studio Code',
        afterActiveWindow: 'Visual Studio Code',
        changed: false,
      },
    });
  });

  describe('Tool definition', () => {
    it('has correct name', () => {
      expect(desktopClickTool.name).toBe('desktop.click');
    });

    it('has EXECUTE permission', () => {
      expect(desktopClickTool.permission).toBe('EXECUTE');
    });

    it('has elementIndex property in schema', () => {
      expect(desktopClickTool.inputSchema.properties.elementIndex).toBeDefined();
    });

    it('has x property in schema', () => {
      expect(desktopClickTool.inputSchema.properties.x).toBeDefined();
    });

    it('has y property in schema', () => {
      expect(desktopClickTool.inputSchema.properties.y).toBeDefined();
    });

    it('does not require any parameters', () => {
      expect(desktopClickTool.inputSchema.required).toBeUndefined();
    });

    it('has description mentioning click', () => {
      expect(desktopClickTool.description.toLowerCase()).toContain('click');
    });

    it('has description mentioning approval', () => {
      expect(desktopClickTool.description.toLowerCase()).toContain('approval');
    });
  });

  describe('Input validation', () => {
    it('rejects empty input', async () => {
      const result = await desktopClickTool.execute({});
      expect(result.success).toBe(false);
      expect(result.error?.code).toBe('INVALID_INPUT');
      expect(result.error?.message).toContain('elementIndex');
    });

    it('rejects elementIndex of 0', async () => {
      const result = await desktopClickTool.execute({ elementIndex: 0 });
      expect(result.success).toBe(false);
      expect(result.error?.code).toBe('INVALID_INPUT');
    });

    it('rejects negative elementIndex', async () => {
      const result = await desktopClickTool.execute({ elementIndex: -5 });
      expect(result.success).toBe(false);
      expect(result.error?.code).toBe('INVALID_INPUT');
    });

    it('rejects elementIndex > 10000', async () => {
      const result = await desktopClickTool.execute({ elementIndex: 99999 });
      expect(result.success).toBe(false);
      expect(result.error?.code).toBe('INVALID_INPUT');
      expect(result.error?.message).toContain('range');
    });

    it('rejects negative x coordinate', async () => {
      const result = await desktopClickTool.execute({ x: -10, y: 100 });
      expect(result.success).toBe(false);
      expect(result.error?.code).toBe('INVALID_INPUT');
      expect(result.error?.message).toContain('bounds');
    });

    it('rejects negative y coordinate', async () => {
      const result = await desktopClickTool.execute({ x: 100, y: -10 });
      expect(result.success).toBe(false);
      expect(result.error?.code).toBe('INVALID_INPUT');
    });

    it('rejects x > 10000', async () => {
      const result = await desktopClickTool.execute({ x: 10001, y: 100 });
      expect(result.success).toBe(false);
      expect(result.error?.code).toBe('INVALID_INPUT');
    });

    it('rejects y > 10000', async () => {
      const result = await desktopClickTool.execute({ x: 100, y: 10001 });
      expect(result.success).toBe(false);
      expect(result.error?.code).toBe('INVALID_INPUT');
    });

    it('rejects both elementIndex and coordinates', async () => {
      const result = await desktopClickTool.execute({ elementIndex: 5, x: 100, y: 200 });
      expect(result.success).toBe(false);
      expect(result.error?.code).toBe('INVALID_INPUT');
      expect(result.error?.message).toContain('either');
    });

    it('rejects non-number elementIndex', async () => {
      const result = await desktopClickTool.execute({ elementIndex: 'abc' as unknown as number });
      expect(result.success).toBe(false);
      expect(result.error?.code).toBe('INVALID_INPUT');
    });

    it('rejects x without y', async () => {
      const result = await desktopClickTool.execute({ x: 100 });
      expect(result.success).toBe(false);
      expect(result.error?.code).toBe('INVALID_INPUT');
    });

    it('rejects y without x', async () => {
      const result = await desktopClickTool.execute({ y: 100 });
      expect(result.success).toBe(false);
      expect(result.error?.code).toBe('INVALID_INPUT');
    });
  });

  describe('Successful click with elementIndex', () => {
    it('calls clickDesktop with elementIndex', async () => {
      await desktopClickTool.execute({ elementIndex: 5 });
      expect(mockClickDesktop).toHaveBeenCalledWith({ elementIndex: 5, x: undefined, y: undefined });
    });

    it('returns success with click result', async () => {
      const result = await desktopClickTool.execute({ elementIndex: 5 });
      expect(result.success).toBe(true);
      expect(result.data.method).toBe('uia_invoke');
      expect(result.data.elementIndex).toBe(1);
    });

    it('includes verification object', async () => {
      const result = await desktopClickTool.execute({ elementIndex: 5 });
      expect(result.data.verification).toBeDefined();
      expect(result.data.verification.status).toBeDefined();
      expect(result.data.verification.reason).toBeDefined();
    });
  });

  describe('Successful click with coordinates', () => {
    it('calls clickDesktop with coordinates', async () => {
      await desktopClickTool.execute({ x: 500, y: 300 });
      expect(mockClickDesktop).toHaveBeenCalledWith({ elementIndex: undefined, x: 500, y: 300 });
    });

    it('returns success with coordinate result', async () => {
      mockClickDesktop.mockResolvedValue({
        success: true,
        data: {
          method: 'coordinate',
          elementIndex: null,
          x: 500,
          y: 300,
          beforeActiveWindow: 'Notepad',
          afterActiveWindow: 'Notepad',
          changed: false,
        },
      });

      const result = await desktopClickTool.execute({ x: 500, y: 300 });
      expect(result.success).toBe(true);
      expect(result.data.method).toBe('coordinate');
      expect(result.data.x).toBe(500);
      expect(result.data.y).toBe(300);
    });
  });

  describe('Click failure', () => {
    it('returns failure when clickDesktop fails', async () => {
      mockClickDesktop.mockResolvedValue({
        success: false,
        error: 'Could not click element: UIA pattern not available',
      });

      const result = await desktopClickTool.execute({ elementIndex: 5 });
      expect(result.success).toBe(false);
      expect(result.error?.code).toBe('CLICK_FAILED');
      expect(result.error?.message).toContain('UIA pattern not available');
    });

    it('returns failure when clickDesktop throws', async () => {
      mockClickDesktop.mockRejectedValue(new Error('Companion crashed'));

      const result = await desktopClickTool.execute({ elementIndex: 5 });
      expect(result.success).toBe(false);
      expect(result.error?.code).toBe('CLICK_FAILED');
    });
  });

  describe('Verification: focused element change', () => {
    it('detects focused element changed → SUCCESS', async () => {
      mockObserveDesktop
        .mockResolvedValueOnce(makeObservation({
          focusedElement: { elementIndex: 1, controlType: 'Button', name: 'Save' },
        }))
        .mockResolvedValueOnce(makeObservation({
          focusedElement: { elementIndex: 2, controlType: 'Button', name: 'Cancel' },
        }));

      const result = await desktopClickTool.execute({ elementIndex: 1 });
      expect(result.data.verification.status).toBe('SUCCESS');
      expect(result.data.verification.focusedChanged).toBe(true);
      expect(result.data.verification.reason).toContain('focused element changed');
    });

    it('detects focused element name changed → SUCCESS', async () => {
      mockObserveDesktop
        .mockResolvedValueOnce(makeObservation({
          focusedElement: { elementIndex: 1, controlType: 'Edit', name: 'Search' },
        }))
        .mockResolvedValueOnce(makeObservation({
          focusedElement: { elementIndex: 1, controlType: 'Edit', name: 'Search results' },
        }));

      const result = await desktopClickTool.execute({ elementIndex: 1 });
      expect(result.data.verification.status).toBe('SUCCESS');
      expect(result.data.verification.focusedChanged).toBe(true);
    });
  });

  describe('Verification: target element state change', () => {
    it('detects target value changed → SUCCESS', async () => {
      mockObserveDesktop
        .mockResolvedValueOnce(makeObservation({
          accessibilityTree: makeNode({
            elementIndex: 1,
            name: 'CheckBox',
            value: 'false',
            states: ['focusable'],
            actions: ['Toggle'],
            children: [],
          }),
        }))
        .mockResolvedValueOnce(makeObservation({
          accessibilityTree: makeNode({
            elementIndex: 1,
            name: 'CheckBox',
            value: 'true',
            states: ['focusable', 'toggleable'],
            actions: ['Toggle'],
            children: [],
          }),
        }));

      mockClickDesktop.mockResolvedValue({
        success: true,
        data: {
          method: 'uia_toggle',
          elementIndex: 1,
          x: null,
          y: null,
          beforeActiveWindow: 'VS Code',
          afterActiveWindow: 'VS Code',
          changed: false,
        },
      });

      const result = await desktopClickTool.execute({ elementIndex: 1 });
      expect(result.data.verification.status).toBe('SUCCESS');
      expect(result.data.verification.targetChanged).toBe(true);
      expect(result.data.verification.beforeTarget?.value).toBe('false');
      expect(result.data.verification.afterTarget?.value).toBe('true');
    });

    it('detects target states changed → SUCCESS', async () => {
      mockObserveDesktop
        .mockResolvedValueOnce(makeObservation({
          accessibilityTree: makeNode({
            elementIndex: 1,
            name: 'Button',
            value: null,
            states: ['focusable'],
            actions: ['Invoke'],
            children: [],
          }),
        }))
        .mockResolvedValueOnce(makeObservation({
          accessibilityTree: makeNode({
            elementIndex: 1,
            name: 'Button',
            value: null,
            states: ['focusable', 'pressed'],
            actions: ['Invoke'],
            children: [],
          }),
        }));

      const result = await desktopClickTool.execute({ elementIndex: 1 });
      expect(result.data.verification.status).toBe('SUCCESS');
      expect(result.data.verification.targetChanged).toBe(true);
    });

    it('detects target disappeared → SUCCESS', async () => {
      mockObserveDesktop
        .mockResolvedValueOnce(makeObservation({
          accessibilityTree: makeNode({
            elementIndex: 1,
            name: 'Dropdown',
            children: [
              makeNode({ elementIndex: 2, name: 'Option A' }),
              makeNode({ elementIndex: 3, name: 'Option B' }),
            ],
          }),
        }))
        .mockResolvedValueOnce(makeObservation({
          accessibilityTree: makeNode({
            elementIndex: 1,
            name: 'Dropdown',
            children: [],
          }),
        }));

      const result = await desktopClickTool.execute({ elementIndex: 2 });
      expect(result.data.verification.status).toBe('SUCCESS');
      expect(result.data.verification.targetChanged).toBe(true);
    });
  });

  describe('Verification: active window change', () => {
    it('detects active window changed → SUCCESS', async () => {
      mockObserveDesktop
        .mockResolvedValueOnce(makeObservation({
          activeWindow: makeActiveWindow({ hwnd: 111, title: 'Notepad' }),
        }))
        .mockResolvedValueOnce(makeObservation({
          activeWindow: makeActiveWindow({ hwnd: 222, title: 'Calculator' }),
        }));

      const result = await desktopClickTool.execute({ x: 500, y: 300 });
      expect(result.data.verification.status).toBe('SUCCESS');
      expect(result.data.verification.windowChanged).toBe(true);
      expect(result.data.verification.reason).toContain('active window changed');
    });
  });

  describe('Verification: window list change', () => {
    it('detects new window appeared → SUCCESS', async () => {
      mockObserveDesktop
        .mockResolvedValueOnce(makeObservation({
          windowList: [makeActiveWindow(), makeWindow({ title: 'Chrome' })],
        }))
        .mockResolvedValueOnce(makeObservation({
          windowList: [makeActiveWindow(), makeWindow({ title: 'Chrome' }), makeWindow({ hwnd: 88888, title: 'New Dialog' })],
        }));

      const result = await desktopClickTool.execute({ x: 500, y: 300 });
      expect(result.data.verification.status).toBe('SUCCESS');
      expect(result.data.verification.treeChanged).toBe(true);
    });

    it('detects window disappeared → SUCCESS', async () => {
      mockObserveDesktop
        .mockResolvedValueOnce(makeObservation({
          windowList: [makeActiveWindow(), makeWindow({ title: 'Dialog' })],
        }))
        .mockResolvedValueOnce(makeObservation({
          windowList: [makeActiveWindow()],
        }));

      const result = await desktopClickTool.execute({ x: 500, y: 300 });
      expect(result.data.verification.status).toBe('SUCCESS');
      expect(result.data.verification.treeChanged).toBe(true);
    });
  });

  describe('Verification: no observable change → UNCERTAIN', () => {
    it('returns UNCERTAIN when nothing changed (elementIndex)', async () => {
      const result = await desktopClickTool.execute({ elementIndex: 1 });
      expect(result.data.verification.status).toBe('UNCERTAIN');
      expect(result.data.verification.focusedChanged).toBe(false);
      expect(result.data.verification.targetChanged).toBe(false);
      expect(result.data.verification.windowChanged).toBe(false);
      expect(result.data.verification.treeChanged).toBe(false);
      expect(result.data.changed).toBe(false);
    });

    it('returns UNCERTAIN with coordinate click when nothing changed', async () => {
      mockClickDesktop.mockResolvedValue({
        success: true,
        data: {
          method: 'coordinate',
          elementIndex: null,
          x: 683,
          y: 384,
          beforeActiveWindow: 'VS Code',
          afterActiveWindow: 'VS Code',
          changed: false,
        },
      });

      const result = await desktopClickTool.execute({ x: 683, y: 384 });
      expect(result.data.verification.status).toBe('UNCERTAIN');
      expect(result.data.verification.reason).toContain('coordinate click');
    });

    it('UNCERTAIN reason mentions element may have activated without visible change', async () => {
      const result = await desktopClickTool.execute({ elementIndex: 1 });
      expect(result.data.verification.reason).toContain('without visible state change');
    });
  });

  describe('Verification: failed click → FAILED', () => {
    it('returns FAILED status when clickDesktop fails', async () => {
      mockClickDesktop.mockResolvedValue({
        success: false,
        error: 'Element not found',
      });

      const result = await desktopClickTool.execute({ elementIndex: 999 });
      expect(result.data.verification.status).toBe('FAILED');
      expect(result.data.verification.reason).toContain('Element not found');
    });

    it('returns FAILED status when execute throws', async () => {
      mockClickDesktop.mockRejectedValue(new Error('Process crashed'));

      const result = await desktopClickTool.execute({ elementIndex: 1 });
      expect(result.data.verification.status).toBe('FAILED');
      expect(result.data.verification.reason).toContain('Process crashed');
    });

    it('returns FAILED for invalid input', async () => {
      const result = await desktopClickTool.execute({});
      expect(result.data.verification.status).toBe('FAILED');
    });
  });

  describe('Verification: elementIndex not found in tree', () => {
    it('returns UNCERTAIN when target element not in pre-click tree', async () => {
      mockObserveDesktop
        .mockResolvedValueOnce(makeObservation({
          accessibilityTree: makeNode({ elementIndex: 1, children: [] }),
        }))
        .mockResolvedValueOnce(makeObservation({
          accessibilityTree: makeNode({ elementIndex: 1, children: [] }),
        }));

      const result = await desktopClickTool.execute({ elementIndex: 50 });
      expect(result.data.verification.status).toBe('UNCERTAIN');
      expect(result.data.verification.beforeTarget).toBeNull();
    });
  });

  describe('Verification: multiple simultaneous changes', () => {
    it('detects focused + window changed → SUCCESS with both reasons', async () => {
      mockObserveDesktop
        .mockResolvedValueOnce(makeObservation({
          activeWindow: makeActiveWindow({ title: 'App A' }),
          focusedElement: { elementIndex: 1, controlType: 'Button', name: 'OK' },
        }))
        .mockResolvedValueOnce(makeObservation({
          activeWindow: makeActiveWindow({ title: 'App B' }),
          focusedElement: { elementIndex: 5, controlType: 'Edit', name: 'Input' },
        }));

      const result = await desktopClickTool.execute({ x: 100, y: 100 });
      expect(result.data.verification.status).toBe('SUCCESS');
      expect(result.data.verification.focusedChanged).toBe(true);
      expect(result.data.verification.windowChanged).toBe(true);
      expect(result.data.verification.reason).toContain('focused element changed');
      expect(result.data.verification.reason).toContain('active window changed');
    });
  });

  describe('No arbitrary command execution', () => {
    it('input schema has no command or shell properties', () => {
      const props = Object.keys(desktopClickTool.inputSchema.properties);
      expect(props).not.toContain('command');
      expect(props).not.toContain('shell');
      expect(props).not.toContain('exec');
      expect(props).not.toContain('path');
      expect(props).not.toContain('executable');
    });

    it('only accepts elementIndex, x, y', () => {
      const props = Object.keys(desktopClickTool.inputSchema.properties);
      expect(props).toEqual(expect.arrayContaining(['elementIndex', 'x', 'y']));
      expect(props.length).toBe(3);
    });
  });

  describe('Permission', () => {
    it('has EXECUTE permission (auto-execute for local actions)', () => {
      expect(desktopClickTool.permission).toBe('EXECUTE');
    });

    it('is not READ permission', () => {
      expect(desktopClickTool.permission).not.toBe('READ');
    });
  });
});
