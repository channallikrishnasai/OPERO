import { describe, it, expect, vi, beforeEach } from 'vitest';

const mockGetWindowList = vi.fn();
const mockWindowManageDesktop = vi.fn();

vi.mock('@/lib/desktop/runtime', () => ({
  getWindowList: (...args: unknown[]) => mockGetWindowList(...args),
  windowManageDesktop: (...args: unknown[]) => mockWindowManageDesktop(...args),
  resetCompanion: vi.fn(),
}));

vi.mock('@/lib/prisma', () => ({
  prisma: { actionLog: { create: vi.fn().mockResolvedValue({}) } },
}));

import { focusLaunchedWindow } from '@/lib/computer/launcher';
import type { WindowInfo } from '@/lib/desktop/protocol';

function makeWindow(overrides?: Partial<WindowInfo>): WindowInfo {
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

function makeWindowListResult(windows: WindowInfo[] = [], activeHwnd?: number | null) {
  return {
    success: true,
    data: {
      windows,
      activeHwnd: activeHwnd !== undefined ? activeHwnd : (windows[0]?.hwnd ?? null),
      tree: null,
      screenshot: null,
    },
  };
}

describe('focusLaunchedWindow', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('finds and focuses a matching window', async () => {
    mockGetWindowList.mockResolvedValue(
      makeWindowListResult([makeWindow({ title: 'Untitled - Notepad', processName: 'notepad.exe', hwnd: 111 })]),
    );
    mockWindowManageDesktop.mockResolvedValue({ success: true, data: { action: 'focus', success: true } });

    const result = await focusLaunchedWindow('notepad.exe');

    expect(result.focused).toBe(true);
    expect(result.hwnd).toBe(111);
    expect(result.windowTitle).toBe('Untitled - Notepad');
    expect(mockWindowManageDesktop).toHaveBeenCalledWith({ action: 'focus', hwnd: 111 });
  });

  it('retries when window not found on first attempt', async () => {
    const notepadWindow = makeWindow({ title: 'Untitled - Notepad', processName: 'notepad.exe', hwnd: 222 });
    mockGetWindowList
      .mockResolvedValueOnce(makeWindowListResult([]))
      .mockResolvedValueOnce(makeWindowListResult([notepadWindow]))
      .mockResolvedValueOnce(makeWindowListResult([notepadWindow], 222));
    mockWindowManageDesktop.mockResolvedValue({ success: true, data: { action: 'focus', success: true } });

    const result = await focusLaunchedWindow('notepad.exe', 3, 10);

    expect(result.focused).toBe(true);
    expect(result.hwnd).toBe(222);
    expect(mockGetWindowList).toHaveBeenCalledTimes(3);
  });

  it('returns focused=false when window never appears', async () => {
    mockGetWindowList.mockResolvedValue(makeWindowListResult([]));

    const result = await focusLaunchedWindow('notepad.exe', 2, 10);

    expect(result.focused).toBe(false);
    expect(mockWindowManageDesktop).not.toHaveBeenCalled();
  });

  it('returns focused=false when focus call fails', async () => {
    mockGetWindowList.mockResolvedValue(
      makeWindowListResult([makeWindow({ title: 'Untitled - Notepad', processName: 'notepad.exe', hwnd: 333 })]),
    );
    mockWindowManageDesktop.mockResolvedValue({ success: false, error: 'Failed' });

    const result = await focusLaunchedWindow('notepad.exe', 2, 10);

    expect(result.focused).toBe(false);
  });

  it('verifies focus by checking active window after focus call', async () => {
    const notepadWindow = makeWindow({ title: 'Untitled - Notepad', processName: 'notepad.exe', hwnd: 444 });

    mockGetWindowList
      .mockResolvedValueOnce(makeWindowListResult([notepadWindow]))
      .mockResolvedValueOnce(makeWindowListResult([notepadWindow], 555))
      .mockResolvedValueOnce(makeWindowListResult([notepadWindow]))
      .mockResolvedValueOnce(makeWindowListResult([notepadWindow], 444));

    mockWindowManageDesktop.mockResolvedValue({ success: true, data: { action: 'focus', success: true } });

    const result = await focusLaunchedWindow('notepad.exe', 3, 10);

    expect(result.focused).toBe(true);
    expect(mockWindowManageDesktop).toHaveBeenCalledTimes(2);
  });

  it('returns focused=false for unknown executable key', async () => {
    const result = await focusLaunchedWindow('unknown.exe');

    expect(result.focused).toBe(false);
    expect(mockGetWindowList).not.toHaveBeenCalled();
  });

  it('matches VS Code windows by multiple keywords', async () => {
    mockGetWindowList.mockResolvedValue(
      makeWindowListResult([makeWindow({ title: 'Welcome - Visual Studio Code', processName: 'Code.exe', hwnd: 666 })]),
    );
    mockWindowManageDesktop.mockResolvedValue({ success: true, data: { action: 'focus', success: true } });

    const result = await focusLaunchedWindow('Code.exe');

    expect(result.focused).toBe(true);
    expect(result.hwnd).toBe(666);
  });

  it('matches Chrome windows', async () => {
    mockGetWindowList.mockResolvedValue(
      makeWindowListResult([makeWindow({ title: 'Google Chrome', processName: 'chrome.exe', hwnd: 777 })]),
    );
    mockWindowManageDesktop.mockResolvedValue({ success: true, data: { action: 'focus', success: true } });

    const result = await focusLaunchedWindow('chrome.exe');

    expect(result.focused).toBe(true);
    expect(result.hwnd).toBe(777);
  });

  it('handles observation errors gracefully', async () => {
    mockGetWindowList.mockRejectedValue(new Error('Companion crashed'));

    const result = await focusLaunchedWindow('notepad.exe', 2, 10);

    expect(result.focused).toBe(false);
  });

  it('respects maxRetries limit', async () => {
    mockGetWindowList.mockResolvedValue(makeWindowListResult([]));

    const result = await focusLaunchedWindow('notepad.exe', 3, 10);

    expect(result.focused).toBe(false);
    expect(mockGetWindowList).toHaveBeenCalledTimes(3);
  });
});

describe('launch + focus integration', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('STOP during launch focus does not crash', async () => {
    let callCount = 0;
    mockGetWindowList.mockImplementation(async () => {
      callCount++;
      if (callCount <= 2) {
        return makeWindowListResult([makeWindow({ title: 'Untitled - Notepad', processName: 'notepad.exe', hwnd: 888 })]);
      }
      throw new Error('Aborted');
    });
    mockWindowManageDesktop.mockResolvedValue({ success: true, data: { action: 'focus', success: true } });

    const result = await focusLaunchedWindow('notepad.exe', 5, 10);

    expect(result.focused).toBe(true);
  });
});
