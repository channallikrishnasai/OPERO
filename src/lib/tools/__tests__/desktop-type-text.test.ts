import { describe, it, expect, vi, beforeEach } from 'vitest';

const mockTypeTextDesktop = vi.fn();
const mockObserveDesktop = vi.fn();

vi.mock('@/lib/desktop/runtime', () => ({
  typeTextDesktop: (...args: unknown[]) => mockTypeTextDesktop(...args),
  observeDesktop: (...args: unknown[]) => mockObserveDesktop(...args),
  resetCompanion: vi.fn(),
}));

vi.mock('@/lib/prisma', () => ({
  prisma: { actionLog: { create: vi.fn().mockResolvedValue({}) } },
}));

import { desktopTypeTextTool } from '../implementations/desktop.type_text';
import type { DesktopObservation, WindowInfo, AccessibilityNode } from '@/lib/desktop/protocol';

function makeActiveWindow(overrides?: Partial<WindowInfo>): WindowInfo {
  return {
    hwnd: 12345,
    title: 'Untitled - Notepad',
    processName: 'notepad.exe',
    pid: 6789,
    bounds: { x: 100, y: 50, width: 800, height: 600 },
    isActive: true,
    isVisible: true,
    ...overrides,
  };
}

function makeEditNode(overrides?: Partial<AccessibilityNode>): AccessibilityNode {
  return {
    elementIndex: 5,
    controlType: 'Edit',
    name: 'Text Editor',
    value: '',
    states: ['focusable'],
    bounds: { x: 10, y: 50, width: 780, height: 540 },
    actions: ['Value'],
    children: [],
    ...overrides,
  };
}

function makePasswordNode(overrides?: Partial<AccessibilityNode>): AccessibilityNode {
  return {
    elementIndex: 10,
    controlType: 'Edit',
    name: 'Password',
    value: '',
    states: ['focusable', 'password'],
    bounds: { x: 100, y: 200, width: 200, height: 30 },
    actions: ['Value'],
    children: [],
    ...overrides,
  };
}

function makeButtonNode(overrides?: Partial<AccessibilityNode>): AccessibilityNode {
  return {
    elementIndex: 8,
    controlType: 'Button',
    name: 'OK',
    value: null,
    states: ['focusable'],
    bounds: { x: 100, y: 400, width: 80, height: 30 },
    actions: ['Invoke'],
    children: [],
    ...overrides,
  };
}

function makeObservation(tree?: AccessibilityNode, overrides?: Partial<DesktopObservation>): DesktopObservation {
  return {
    activeWindow: makeActiveWindow(),
    windowList: [makeActiveWindow()],
    accessibilityTree: tree ?? makeEditNode(),
    focusedElement: { elementIndex: 5, controlType: 'Edit', name: 'Text Editor' },
    screenshot: 'base64data',
    screenshotWidth: 800,
    screenshotHeight: 600,
    timestamp: Date.now(),
    ...overrides,
  };
}

describe('Desktop Type Text Tool', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockObserveDesktop.mockResolvedValue(makeObservation());
    mockTypeTextDesktop.mockResolvedValue({
      success: true,
      data: {
        method: 'uia_value',
        elementIndex: 5,
        textLength: 11,
        beforeValue: '',
        afterValue: 'hello world',
      },
    });
  });

  describe('Tool definition', () => {
    it('has correct name', () => {
      expect(desktopTypeTextTool.name).toBe('desktop.type_text');
    });

    it('has EXECUTE permission', () => {
      expect(desktopTypeTextTool.permission).toBe('EXECUTE');
    });

    it('requires elementIndex and text', () => {
      expect(desktopTypeTextTool.inputSchema.required).toContain('elementIndex');
      expect(desktopTypeTextTool.inputSchema.required).toContain('text');
    });

    it('has elementIndex property', () => {
      expect(desktopTypeTextTool.inputSchema.properties.elementIndex).toBeDefined();
    });

    it('has text property', () => {
      expect(desktopTypeTextTool.inputSchema.properties.text).toBeDefined();
    });

    it('has description mentioning type', () => {
      expect(desktopTypeTextTool.description.toLowerCase()).toContain('type');
    });

    it('has description mentioning approval', () => {
      expect(desktopTypeTextTool.description.toLowerCase()).toContain('approval');
    });

    it('has description mentioning password', () => {
      expect(desktopTypeTextTool.description.toLowerCase()).toContain('password');
    });
  });

  describe('Input validation', () => {
    it('rejects missing elementIndex', async () => {
      const result = await desktopTypeTextTool.execute({ text: 'hello' } as never);
      expect(result.success).toBe(false);
      expect(result.error?.code).toBe('INVALID_INPUT');
    });

    it('rejects elementIndex of 0', async () => {
      const result = await desktopTypeTextTool.execute({ elementIndex: 0, text: 'hello' });
      expect(result.success).toBe(false);
      expect(result.error?.code).toBe('INVALID_INPUT');
    });

    it('rejects negative elementIndex', async () => {
      const result = await desktopTypeTextTool.execute({ elementIndex: -5, text: 'hello' });
      expect(result.success).toBe(false);
      expect(result.error?.code).toBe('INVALID_INPUT');
    });

    it('rejects elementIndex > 10000', async () => {
      const result = await desktopTypeTextTool.execute({ elementIndex: 99999, text: 'hello' });
      expect(result.success).toBe(false);
      expect(result.error?.code).toBe('INVALID_INPUT');
    });

    it('rejects missing text', async () => {
      const result = await desktopTypeTextTool.execute({ elementIndex: 5 } as never);
      expect(result.success).toBe(false);
      expect(result.error?.code).toBe('INVALID_INPUT');
    });

    it('rejects empty text', async () => {
      const result = await desktopTypeTextTool.execute({ elementIndex: 5, text: '' });
      expect(result.success).toBe(false);
      expect(result.error?.code).toBe('INVALID_INPUT');
      expect(result.error?.message).toContain('empty');
    });

    it('rejects text exceeding 4000 characters', async () => {
      const result = await desktopTypeTextTool.execute({ elementIndex: 5, text: 'x'.repeat(4001) });
      expect(result.success).toBe(false);
      expect(result.error?.code).toBe('INVALID_INPUT');
      expect(result.error?.message).toContain('4000');
    });

    it('rejects non-string text', async () => {
      const result = await desktopTypeTextTool.execute({ elementIndex: 5, text: 123 as never });
      expect(result.success).toBe(false);
      expect(result.error?.code).toBe('INVALID_INPUT');
    });
  });

  describe('Target validation', () => {
    it('rejects target not found in tree', async () => {
      mockObserveDesktop.mockResolvedValue(makeObservation(makeEditNode({ elementIndex: 1 })));
      const result = await desktopTypeTextTool.execute({ elementIndex: 99, text: 'hello' });
      expect(result.success).toBe(false);
      expect(result.error?.code).toBe('TARGET_NOT_FOUND');
    });

    it('rejects password field by states', async () => {
      mockObserveDesktop.mockResolvedValue(makeObservation(makePasswordNode()));
      const result = await desktopTypeTextTool.execute({ elementIndex: 10, text: 'secret' });
      expect(result.success).toBe(false);
      expect(result.error?.code).toBe('PASSWORD_BLOCKED');
      expect(result.error?.message).toContain('password');
    });

    it('rejects password field by name', async () => {
      mockObserveDesktop.mockResolvedValue(makeObservation(
        makeEditNode({ elementIndex: 10, name: 'Enter your passwd' }),
      ));
      const result = await desktopTypeTextTool.execute({ elementIndex: 10, text: 'secret' });
      expect(result.success).toBe(false);
      expect(result.error?.code).toBe('PASSWORD_BLOCKED');
    });

    it('rejects non-editable target (Button)', async () => {
      mockObserveDesktop.mockResolvedValue(makeObservation(makeButtonNode()));
      const result = await desktopTypeTextTool.execute({ elementIndex: 8, text: 'hello' });
      expect(result.success).toBe(false);
      expect(result.error?.code).toBe('NOT_EDITABLE');
      expect(result.error?.message).toContain('Button');
    });

    it('accepts Edit control type', async () => {
      const result = await desktopTypeTextTool.execute({ elementIndex: 5, text: 'hello' });
      expect(result.success).toBe(true);
    });

    it('accepts target with Value action', async () => {
      mockObserveDesktop.mockResolvedValue(makeObservation(
        makeButtonNode({ elementIndex: 8, actions: ['Invoke', 'Value'] }),
      ));
      const result = await desktopTypeTextTool.execute({ elementIndex: 8, text: 'hello' });
      expect(result.success).toBe(true);
    });
  });

  describe('Successful typing', () => {
    it('calls typeTextDesktop with elementIndex and text', async () => {
      await desktopTypeTextTool.execute({ elementIndex: 5, text: 'hello world' });
      expect(mockTypeTextDesktop).toHaveBeenCalledWith({ elementIndex: 5, text: 'hello world' });
    });

    it('returns success with type result', async () => {
      const result = await desktopTypeTextTool.execute({ elementIndex: 5, text: 'hello world' });
      expect(result.success).toBe(true);
      expect(result.data.method).toBe('uia_value');
      expect(result.data.elementIndex).toBe(5);
      expect(result.data.textLength).toBe(11);
    });

    it('preserves literal text (no modification)', async () => {
      const text = 'Hello World 123 !@#$%^&*()';
      await desktopTypeTextTool.execute({ elementIndex: 5, text });
      expect(mockTypeTextDesktop).toHaveBeenCalledWith({ elementIndex: 5, text });
    });
  });

  describe('Verification: SUCCESS', () => {
    it('detects text appeared in field value', async () => {
      mockTypeTextDesktop.mockResolvedValue({
        success: true,
        data: {
          method: 'uia_value',
          elementIndex: 5,
          textLength: 5,
          beforeValue: '',
          afterValue: 'hello',
        },
      });

      mockObserveDesktop
        .mockResolvedValueOnce(makeObservation(makeEditNode({ value: '' })))
        .mockResolvedValueOnce(makeObservation(makeEditNode({ value: 'hello' })));

      const result = await desktopTypeTextTool.execute({ elementIndex: 5, text: 'hello' });
      expect(result.data.verification.status).toBe('SUCCESS');
      expect(result.data.verification.textAppeared).toBe(true);
      expect(result.data.verification.valueChanged).toBe(true);
    });

    it('detects text appended to existing value', async () => {
      mockTypeTextDesktop.mockResolvedValue({
        success: true,
        data: {
          method: 'uia_value',
          elementIndex: 5,
          textLength: 5,
          beforeValue: 'old ',
          afterValue: 'old hello',
        },
      });

      mockObserveDesktop
        .mockResolvedValueOnce(makeObservation(makeEditNode({ value: 'old ' })))
        .mockResolvedValueOnce(makeObservation(makeEditNode({ value: 'old hello' })));

      const result = await desktopTypeTextTool.execute({ elementIndex: 5, text: 'hello' });
      expect(result.data.verification.status).toBe('SUCCESS');
      expect(result.data.verification.textAppeared).toBe(true);
    });
  });

  describe('Verification: UNCERTAIN', () => {
    it('returns UNCERTAIN when value changed but text not detected', async () => {
      mockTypeTextDesktop.mockResolvedValue({
        success: true,
        data: {
          method: 'clipboard_paste',
          elementIndex: 5,
          textLength: 5,
          beforeValue: '',
          afterValue: 'something_else',
        },
      });

      mockObserveDesktop
        .mockResolvedValueOnce(makeObservation(makeEditNode({ value: '' })))
        .mockResolvedValueOnce(makeObservation(makeEditNode({ value: 'something_else' })));

      const result = await desktopTypeTextTool.execute({ elementIndex: 5, text: 'hello' });
      expect(result.data.verification.status).toBe('UNCERTAIN');
      expect(result.data.verification.valueChanged).toBe(true);
      expect(result.data.verification.textAppeared).toBe(false);
    });

    it('returns UNCERTAIN when value unchanged', async () => {
      mockTypeTextDesktop.mockResolvedValue({
        success: true,
        data: {
          method: 'uia_value',
          elementIndex: 5,
          textLength: 5,
          beforeValue: '',
          afterValue: '',
        },
      });

      mockObserveDesktop
        .mockResolvedValueOnce(makeObservation(makeEditNode({ value: '' })))
        .mockResolvedValueOnce(makeObservation(makeEditNode({ value: '' })));

      const result = await desktopTypeTextTool.execute({ elementIndex: 5, text: 'hello' });
      expect(result.data.verification.status).toBe('UNCERTAIN');
    });
  });

  describe('Verification: FAILED', () => {
    it('returns FAILED when typeTextDesktop fails', async () => {
      mockTypeTextDesktop.mockResolvedValue({
        success: false,
        error: 'UIA ValuePattern not available',
      });

      const result = await desktopTypeTextTool.execute({ elementIndex: 5, text: 'hello' });
      expect(result.data.verification.status).toBe('FAILED');
      expect(result.data.verification.reason).toContain('UIA ValuePattern not available');
    });

    it('returns FAILED when typeTextDesktop throws', async () => {
      mockTypeTextDesktop.mockRejectedValue(new Error('Companion crashed'));

      const result = await desktopTypeTextTool.execute({ elementIndex: 5, text: 'hello' });
      expect(result.data.verification.status).toBe('FAILED');
      expect(result.data.verification.reason).toContain('Companion crashed');
    });

    it('returns FAILED for invalid input', async () => {
      const result = await desktopTypeTextTool.execute({ elementIndex: 0, text: '' });
      expect(result.data.verification.status).toBe('FAILED');
    });
  });

  describe('Clipboard fallback path', () => {
    it('uses clipboard_paste when ValuePattern unavailable', async () => {
      mockTypeTextDesktop.mockResolvedValue({
        success: true,
        data: {
          method: 'clipboard_paste',
          elementIndex: 5,
          textLength: 5,
          beforeValue: null,
          afterValue: null,
        },
      });

      mockObserveDesktop
        .mockResolvedValueOnce(makeObservation(makeEditNode({ value: null })))
        .mockResolvedValueOnce(makeObservation(makeEditNode({ value: 'hello' })));

      const result = await desktopTypeTextTool.execute({ elementIndex: 5, text: 'hello' });
      expect(result.success).toBe(true);
      expect(result.data.method).toBe('clipboard_paste');
    });

    it('returns UNCERTAIN when clipboard_paste and UIA tree also returns null value', async () => {
      mockTypeTextDesktop.mockResolvedValue({
        success: true,
        data: {
          method: 'clipboard_paste',
          elementIndex: 5,
          textLength: 5,
          beforeValue: null,
          afterValue: null,
        },
      });

      mockObserveDesktop
        .mockResolvedValueOnce(makeObservation(makeEditNode({ value: null })))
        .mockResolvedValueOnce(makeObservation(makeEditNode({ value: null })));

      const result = await desktopTypeTextTool.execute({ elementIndex: 5, text: 'hello' });
      expect(result.success).toBe(true);
      expect(result.data.verification.status).toBe('UNCERTAIN');
      expect(result.data.verification.textAppeared).toBe(false);
    });
  });

  describe('No arbitrary command execution', () => {
    it('input schema has no command or shell properties', () => {
      const props = Object.keys(desktopTypeTextTool.inputSchema.properties);
      expect(props).not.toContain('command');
      expect(props).not.toContain('shell');
      expect(props).not.toContain('exec');
      expect(props).not.toContain('path');
    });

    it('only accepts elementIndex and text', () => {
      const props = Object.keys(desktopTypeTextTool.inputSchema.properties);
      expect(props).toEqual(expect.arrayContaining(['elementIndex', 'text']));
      expect(props.length).toBe(2);
    });
  });

  describe('Permission', () => {
    it('has EXECUTE permission (auto-execute for local actions)', () => {
      expect(desktopTypeTextTool.permission).toBe('EXECUTE');
    });

    it('is not READ permission', () => {
      expect(desktopTypeTextTool.permission).not.toBe('READ');
    });
  });

  describe('Text limits', () => {
    it('accepts text at exactly 4000 characters', async () => {
      const result = await desktopTypeTextTool.execute({ elementIndex: 5, text: 'x'.repeat(4000) });
      expect(result.success).toBe(true);
    });

    it('rejects text at 4001 characters', async () => {
      const result = await desktopTypeTextTool.execute({ elementIndex: 5, text: 'x'.repeat(4001) });
      expect(result.success).toBe(false);
      expect(result.error?.code).toBe('INVALID_INPUT');
    });
  });
});
