import { describe, it, expect } from 'vitest';
import type {
  WindowInfo,
  AccessibilityNode,
  DesktopObservation,
  CompanionRequest,
  CompanionResponse,
} from '@/lib/desktop/protocol';
import {
  DEFAULT_MAX_TREE_NODES,
  DEFAULT_MAX_TREE_DEPTH,
  DEFAULT_SCREENSHOT_MAX_WIDTH,
  DEFAULT_SCREENSHOT_MAX_HEIGHT,
  DEFAULT_TEXT_LIMIT,
} from '@/lib/desktop/protocol';

describe('Desktop Protocol Types', () => {
  describe('Default constants', () => {
    it('DEFAULT_MAX_TREE_NODES is positive', () => {
      expect(DEFAULT_MAX_TREE_NODES).toBeGreaterThan(0);
    });

    it('DEFAULT_MAX_TREE_DEPTH is positive', () => {
      expect(DEFAULT_MAX_TREE_DEPTH).toBeGreaterThan(0);
    });

    it('DEFAULT_SCREENSHOT_MAX_WIDTH is positive', () => {
      expect(DEFAULT_SCREENSHOT_MAX_WIDTH).toBeGreaterThan(0);
    });

    it('DEFAULT_SCREENSHOT_MAX_HEIGHT is positive', () => {
      expect(DEFAULT_SCREENSHOT_MAX_HEIGHT).toBeGreaterThan(0);
    });

    it('DEFAULT_TEXT_LIMIT is positive', () => {
      expect(DEFAULT_TEXT_LIMIT).toBeGreaterThan(0);
    });
  });

  describe('WindowInfo shape', () => {
    it('has all required fields', () => {
      const w: WindowInfo = {
        hwnd: 12345,
        title: 'Test Window',
        processName: 'test.exe',
        pid: 100,
        bounds: { x: 0, y: 0, width: 800, height: 600 },
        isActive: true,
        isVisible: true,
      };
      expect(w.hwnd).toBe(12345);
      expect(w.title).toBe('Test Window');
      expect(w.processName).toBe('test.exe');
      expect(w.pid).toBe(100);
      expect(w.bounds).toEqual({ x: 0, y: 0, width: 800, height: 600 });
      expect(w.isActive).toBe(true);
      expect(w.isVisible).toBe(true);
    });
  });

  describe('AccessibilityNode shape', () => {
    it('has all required fields', () => {
      const n: AccessibilityNode = {
        elementIndex: 1,
        controlType: 'Button',
        name: 'OK',
        value: null,
        states: ['focusable'],
        bounds: { x: 10, y: 20, width: 80, height: 30 },
        actions: ['Invoke'],
        children: [],
      };
      expect(n.elementIndex).toBe(1);
      expect(n.controlType).toBe('Button');
      expect(n.name).toBe('OK');
      expect(n.value).toBeNull();
      expect(n.states).toContain('focusable');
      expect(n.bounds).toEqual({ x: 10, y: 20, width: 80, height: 30 });
      expect(n.actions).toContain('Invoke');
      expect(n.children).toEqual([]);
    });

    it('supports nested children', () => {
      const child: AccessibilityNode = {
        elementIndex: 2,
        controlType: 'Text',
        name: 'Label',
        value: null,
        states: [],
        bounds: { x: 0, y: 0, width: 100, height: 20 },
        actions: [],
        children: [],
      };
      const parent: AccessibilityNode = {
        elementIndex: 1,
        controlType: 'Group',
        name: 'Container',
        value: null,
        states: [],
        bounds: { x: 0, y: 0, width: 200, height: 100 },
        actions: [],
        children: [child],
      };
      expect(parent.children).toHaveLength(1);
      expect(parent.children[0].elementIndex).toBe(2);
    });
  });

  describe('DesktopObservation shape', () => {
    it('has all required fields', () => {
      const obs: DesktopObservation = {
        activeWindow: null,
        windowList: [],
        accessibilityTree: null,
        focusedElement: null,
        screenshot: null,
        screenshotWidth: 0,
        screenshotHeight: 0,
        timestamp: Date.now(),
      };
      expect(obs.activeWindow).toBeNull();
      expect(obs.windowList).toEqual([]);
      expect(obs.accessibilityTree).toBeNull();
      expect(obs.screenshot).toBeNull();
      expect(typeof obs.timestamp).toBe('number');
    });

    it('supports optional error field', () => {
      const obs: DesktopObservation = {
        activeWindow: null,
        windowList: [],
        accessibilityTree: null,
        focusedElement: null,
        screenshot: null,
        screenshotWidth: 0,
        screenshotHeight: 0,
        timestamp: Date.now(),
        error: 'Something went wrong',
      };
      expect(obs.error).toBe('Something went wrong');
    });
  });

  describe('CompanionRequest shape', () => {
    it('has command field', () => {
      const req: CompanionRequest = { command: 'get_state' };
      expect(req.command).toBe('get_state');
    });

    it('supports optional parameters', () => {
      const req: CompanionRequest = {
        command: 'get_state',
        maxTreeNodes: 100,
        maxTreeDepth: 5,
        screenshotMaxWidth: 640,
        screenshotMaxHeight: 480,
      };
      expect(req.maxTreeNodes).toBe(100);
      expect(req.maxTreeDepth).toBe(5);
    });
  });

  describe('CompanionResponse shape', () => {
    it('has success and optional data', () => {
      const res: CompanionResponse = { success: true, data: undefined };
      expect(res.success).toBe(true);
    });

    it('has error field', () => {
      const res: CompanionResponse = { success: false, error: 'failed' };
      expect(res.error).toBe('failed');
    });
  });
});
