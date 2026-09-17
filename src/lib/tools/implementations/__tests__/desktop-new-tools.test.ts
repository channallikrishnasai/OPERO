import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('@/lib/desktop/runtime', () => ({
  keyboardShortcutDesktop: vi.fn(),
  clipboardReadDesktop: vi.fn(),
  clipboardWriteDesktop: vi.fn(),
  scrollDesktop: vi.fn(),
  rightClickDesktop: vi.fn(),
  doubleClickDesktop: vi.fn(),
  windowManageDesktop: vi.fn(),
}));

vi.mock('@/lib/tools/logger', () => ({
  logToolExecution: vi.fn(),
}));

import {
  keyboardShortcutDesktop,
  clipboardReadDesktop,
  clipboardWriteDesktop,
  scrollDesktop,
  rightClickDesktop,
  doubleClickDesktop,
  windowManageDesktop,
} from '@/lib/desktop/runtime';

import { desktopKeyboardShortcutTool } from '../desktop.keyboard_shortcut';
import { desktopClipboardReadTool } from '../desktop.clipboard_read';
import { desktopClipboardWriteTool } from '../desktop.clipboard_write';
import { desktopScrollTool } from '../desktop.scroll';
import { desktopRightClickTool } from '../desktop.right_click';
import { desktopDoubleClickTool } from '../desktop.double_click';
import { desktopWindowManageTool } from '../desktop.window_manage';

const keyboardExecute = desktopKeyboardShortcutTool.execute as Function;
const clipboardReadExecute = desktopClipboardReadTool.execute as Function;
const clipboardWriteExecute = desktopClipboardWriteTool.execute as Function;
const scrollExecute = desktopScrollTool.execute as Function;
const rightClickExecute = desktopRightClickTool.execute as Function;
const doubleClickExecute = desktopDoubleClickTool.execute as Function;
const windowManageExecute = desktopWindowManageTool.execute as Function;

beforeEach(() => {
  vi.clearAllMocks();
});

describe('desktop.keyboard_shortcut', () => {
  it('should reject empty keys', async () => {
    const result = await keyboardExecute({ keys: '' });
    expect(result.success).toBe(false);
    expect(result.error.code).toBe('INVALID_INPUT');
  });

  it('should reject keys > 100 chars', async () => {
    const result = await keyboardExecute({ keys: 'a'.repeat(101) });
    expect(result.success).toBe(false);
    expect(result.error.code).toBe('INVALID_INPUT');
  });

  it('should reject invalid format (empty parts)', async () => {
    const result = await keyboardExecute({ keys: 'ctrl+' });
    expect(result.success).toBe(false);
    expect(result.error.code).toBe('INVALID_INPUT');
  });

  it('should send valid combo "ctrl+c" successfully', async () => {
    vi.mocked(keyboardShortcutDesktop).mockResolvedValue({
      success: true,
      data: { keys: 'ctrl+c', method: 'sendinput' },
    });

    const result = await keyboardExecute({ keys: 'ctrl+c' });
    expect(result.success).toBe(true);
    expect(result.data.keys).toBe('ctrl+c');
    expect(keyboardShortcutDesktop).toHaveBeenCalledWith('ctrl+c');
  });

  it('should return error when companion fails', async () => {
    vi.mocked(keyboardShortcutDesktop).mockResolvedValue({
      success: false,
      error: 'Companion error',
    });

    const result = await keyboardExecute({ keys: 'ctrl+c' });
    expect(result.success).toBe(false);
    expect(result.error.code).toBe('KEYBOARD_FAILED');
  });
});

describe('desktop.clipboard_read', () => {
  it('should read clipboard text successfully', async () => {
    vi.mocked(clipboardReadDesktop).mockResolvedValue({
      success: true,
      data: { text: 'hello clipboard' },
    });

    const result = await clipboardReadExecute({});
    expect(result.success).toBe(true);
    expect(result.data.text).toBe('hello clipboard');
    expect(clipboardReadDesktop).toHaveBeenCalled();
  });

  it('should return error when companion fails', async () => {
    vi.mocked(clipboardReadDesktop).mockResolvedValue({
      success: false,
      error: 'No clipboard access',
    });

    const result = await clipboardReadExecute({});
    expect(result.success).toBe(false);
    expect(result.error.code).toBe('CLIPBOARD_FAILED');
  });
});

describe('desktop.clipboard_write', () => {
  it('should reject non-string text', async () => {
    const result = await clipboardWriteExecute({ text: 123 });
    expect(result.success).toBe(false);
    expect(result.error.code).toBe('INVALID_INPUT');
  });

  it('should reject text > 10000 chars', async () => {
    const result = await clipboardWriteExecute({ text: 'a'.repeat(10001) });
    expect(result.success).toBe(false);
    expect(result.error.code).toBe('INVALID_INPUT');
  });

  it('should write text successfully', async () => {
    vi.mocked(clipboardWriteDesktop).mockResolvedValue({
      success: true,
      data: { text: 'test text' },
    });

    const result = await clipboardWriteExecute({ text: 'test text' });
    expect(result.success).toBe(true);
    expect(result.data.text).toBe('test text');
    expect(clipboardWriteDesktop).toHaveBeenCalledWith('test text');
  });

  it('should return error when companion fails', async () => {
    vi.mocked(clipboardWriteDesktop).mockResolvedValue({
      success: false,
      error: 'Write failed',
    });

    const result = await clipboardWriteExecute({ text: 'test' });
    expect(result.success).toBe(false);
    expect(result.error.code).toBe('CLIPBOARD_FAILED');
  });
});

describe('desktop.scroll', () => {
  it('should reject non-integer clicks', async () => {
    const result = await scrollExecute({ clicks: 1.5 });
    expect(result.success).toBe(false);
    expect(result.error.code).toBe('INVALID_INPUT');
  });

  it('should reject clicks outside -20..20', async () => {
    const result = await scrollExecute({ clicks: 21 });
    expect(result.success).toBe(false);
    expect(result.error.code).toBe('INVALID_INPUT');
  });

  it('should reject partial coords (x without y)', async () => {
    const result = await scrollExecute({ clicks: 3, x: 100 });
    expect(result.success).toBe(false);
    expect(result.error.code).toBe('INVALID_INPUT');
  });

  it('should scroll up successfully', async () => {
    vi.mocked(scrollDesktop).mockResolvedValue({
      success: true,
      data: { clicks: 3, x: null, y: null, method: 'sendinput' },
    });

    const result = await scrollExecute({ clicks: 3 });
    expect(result.success).toBe(true);
    expect(result.data.clicks).toBe(3);
    expect(scrollDesktop).toHaveBeenCalledWith({ clicks: 3, x: undefined, y: undefined });
  });

  it('should scroll down with coords successfully', async () => {
    vi.mocked(scrollDesktop).mockResolvedValue({
      success: true,
      data: { clicks: -5, x: 500, y: 300, method: 'sendinput' },
    });

    const result = await scrollExecute({ clicks: -5, x: 500, y: 300 });
    expect(result.success).toBe(true);
    expect(result.data.clicks).toBe(-5);
    expect(scrollDesktop).toHaveBeenCalledWith({ clicks: -5, x: 500, y: 300 });
  });

  it('should return error when companion fails', async () => {
    vi.mocked(scrollDesktop).mockResolvedValue({
      success: false,
      error: 'Scroll failed',
    });

    const result = await scrollExecute({ clicks: 3 });
    expect(result.success).toBe(false);
    expect(result.error.code).toBe('SCROLL_FAILED');
  });
});

describe('desktop.right_click', () => {
  it('should reject partial coords', async () => {
    const result = await rightClickExecute({ x: 100 });
    expect(result.success).toBe(false);
    expect(result.error.code).toBe('INVALID_INPUT');
  });

  it('should reject out of bounds coords', async () => {
    const result = await rightClickExecute({ x: 10001, y: 0 });
    expect(result.success).toBe(false);
    expect(result.error.code).toBe('INVALID_INPUT');
  });

  it('should right click at coordinates successfully', async () => {
    vi.mocked(rightClickDesktop).mockResolvedValue({
      success: true,
      data: { x: 500, y: 300, method: 'sendinput' },
    });

    const result = await rightClickExecute({ x: 500, y: 300 });
    expect(result.success).toBe(true);
    expect(result.data.x).toBe(500);
    expect(rightClickDesktop).toHaveBeenCalledWith({ x: 500, y: 300 });
  });

  it('should right click at current position successfully', async () => {
    vi.mocked(rightClickDesktop).mockResolvedValue({
      success: true,
      data: { x: null, y: null, method: 'sendinput' },
    });

    const result = await rightClickExecute({});
    expect(result.success).toBe(true);
    expect(rightClickDesktop).toHaveBeenCalledWith({ x: undefined, y: undefined });
  });

  it('should return error when companion fails', async () => {
    vi.mocked(rightClickDesktop).mockResolvedValue({
      success: false,
      error: 'Click failed',
    });

    const result = await rightClickExecute({ x: 100, y: 200 });
    expect(result.success).toBe(false);
    expect(result.error.code).toBe('RIGHTCLICK_FAILED');
  });
});

describe('desktop.double_click', () => {
  it('should reject partial coords', async () => {
    const result = await doubleClickExecute({ y: 100 });
    expect(result.success).toBe(false);
    expect(result.error.code).toBe('INVALID_INPUT');
  });

  it('should double click at coordinates successfully', async () => {
    vi.mocked(doubleClickDesktop).mockResolvedValue({
      success: true,
      data: { x: 500, y: 300, method: 'sendinput' },
    });

    const result = await doubleClickExecute({ x: 500, y: 300 });
    expect(result.success).toBe(true);
    expect(result.data.x).toBe(500);
    expect(doubleClickDesktop).toHaveBeenCalledWith({ x: 500, y: 300 });
  });

  it('should return error when companion fails', async () => {
    vi.mocked(doubleClickDesktop).mockResolvedValue({
      success: false,
      error: 'Double click failed',
    });

    const result = await doubleClickExecute({ x: 100, y: 200 });
    expect(result.success).toBe(false);
    expect(result.error.code).toBe('DOUBLECLICK_FAILED');
  });
});

describe('desktop.window_manage', () => {
  it('should reject invalid action', async () => {
    const result = await windowManageExecute({ action: 'invalid', hwnd: 123 });
    expect(result.success).toBe(false);
    expect(result.error.code).toBe('INVALID_INPUT');
  });

  it('should reject missing hwnd and title', async () => {
    const result = await windowManageExecute({ action: 'minimize' });
    expect(result.success).toBe(false);
    expect(result.error.code).toBe('INVALID_INPUT');
  });

  it('should reject move without x,y', async () => {
    const result = await windowManageExecute({ action: 'move', hwnd: 123 });
    expect(result.success).toBe(false);
    expect(result.error.code).toBe('INVALID_INPUT');
  });

  it('should reject resize without width,height', async () => {
    const result = await windowManageExecute({ action: 'resize', hwnd: 123 });
    expect(result.success).toBe(false);
    expect(result.error.code).toBe('INVALID_INPUT');
  });

  it('should reject resize < 100', async () => {
    const result = await windowManageExecute({ action: 'resize', hwnd: 123, width: 50, height: 50 });
    expect(result.success).toBe(false);
    expect(result.error.code).toBe('INVALID_INPUT');
  });

  it('should minimize window by title successfully', async () => {
    vi.mocked(windowManageDesktop).mockResolvedValue({
      success: true,
      data: { action: 'minimize', title: 'Notepad', success: true },
    });

    const result = await windowManageExecute({ action: 'minimize', title: 'Notepad' });
    expect(result.success).toBe(true);
    expect(result.data.action).toBe('minimize');
    expect(windowManageDesktop).toHaveBeenCalledWith({
      action: 'minimize',
      hwnd: undefined,
      title: 'Notepad',
      x: undefined,
      y: undefined,
      width: undefined,
      height: undefined,
    });
  });

  it('should close window by hwnd successfully', async () => {
    vi.mocked(windowManageDesktop).mockResolvedValue({
      success: true,
      data: { action: 'close', hwnd: 12345, success: true },
    });

    const result = await windowManageExecute({ action: 'close', hwnd: 12345 });
    expect(result.success).toBe(true);
    expect(result.data.action).toBe('close');
    expect(windowManageDesktop).toHaveBeenCalledWith({
      action: 'close',
      hwnd: 12345,
      title: undefined,
      x: undefined,
      y: undefined,
      width: undefined,
      height: undefined,
    });
  });

  it('should move window successfully', async () => {
    vi.mocked(windowManageDesktop).mockResolvedValue({
      success: true,
      data: { action: 'move', success: true },
    });

    const result = await windowManageExecute({ action: 'move', hwnd: 123, x: 100, y: 200 });
    expect(result.success).toBe(true);
    expect(result.data.action).toBe('move');
    expect(windowManageDesktop).toHaveBeenCalledWith({
      action: 'move',
      hwnd: 123,
      title: undefined,
      x: 100,
      y: 200,
      width: undefined,
      height: undefined,
    });
  });

  it('should resize window successfully', async () => {
    vi.mocked(windowManageDesktop).mockResolvedValue({
      success: true,
      data: { action: 'resize', success: true },
    });

    const result = await windowManageExecute({ action: 'resize', hwnd: 123, width: 800, height: 600 });
    expect(result.success).toBe(true);
    expect(result.data.action).toBe('resize');
    expect(windowManageDesktop).toHaveBeenCalledWith({
      action: 'resize',
      hwnd: 123,
      title: undefined,
      x: undefined,
      y: undefined,
      width: 800,
      height: 600,
    });
  });

  it('should return error when companion fails', async () => {
    vi.mocked(windowManageDesktop).mockResolvedValue({
      success: false,
      error: 'Window not found',
    });

    const result = await windowManageExecute({ action: 'minimize', title: 'Ghost Window' });
    expect(result.success).toBe(false);
    expect(result.error.code).toBe('WINDOW_FAILED');
  });
});
