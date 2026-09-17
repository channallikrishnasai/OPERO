import { describe, it, expect, vi, beforeEach } from 'vitest';

const mockLaunchApplication = vi.fn();
const mockGetWindowList = vi.fn();
const mockWindowManageDesktop = vi.fn();

vi.mock('@/lib/computer/launcher', () => ({
  launchApplication: (...args: unknown[]) => mockLaunchApplication(...args),
  focusLaunchedWindow: vi.fn().mockResolvedValue({ focused: true, windowTitle: 'Untitled - Notepad', hwnd: 12345 }),
}));

vi.mock('@/lib/desktop/runtime', () => ({
  getWindowList: (...args: unknown[]) => mockGetWindowList(...args),
  windowManageDesktop: (...args: unknown[]) => mockWindowManageDesktop(...args),
  resetCompanion: vi.fn(),
}));

vi.mock('@/lib/prisma', () => ({
  prisma: { actionLog: { create: vi.fn().mockResolvedValue({}) } },
}));

import { desktopLaunchAppTool } from '../implementations/desktop.launch_app';
import { resolveApplication } from '@/lib/computer/registry';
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

function makeWindowListResult(windows: WindowInfo[] = []) {
  return {
    success: true,
    data: {
      windows,
      activeHwnd: windows[0]?.hwnd ?? null,
      tree: null,
      screenshot: null,
    },
  };
}

describe('Desktop Launch App', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockLaunchApplication.mockResolvedValue({
      success: true,
      application: 'notepad',
      launched: true,
      focused: true,
      windowTitle: 'Untitled - Notepad',
      hwnd: 12345,
      message: 'Successfully launched notepad.',
    });
    mockGetWindowList.mockResolvedValue(makeWindowListResult([makeWindow()]));
    mockWindowManageDesktop.mockResolvedValue({ success: true, data: { action: 'focus', success: true } });
  });

  describe('Tool definition', () => {
    it('has correct name', () => {
      expect(desktopLaunchAppTool.name).toBe('desktop.launch_app');
    });

    it('has EXECUTE permission (auto-execute for local actions)', () => {
      expect(desktopLaunchAppTool.permission).toBe('EXECUTE');
    });

    it('requires application parameter', () => {
      expect(desktopLaunchAppTool.inputSchema.required).toContain('application');
    });

    it('has application property in schema', () => {
      expect(desktopLaunchAppTool.inputSchema.properties.application).toBeDefined();
    });

    it('has only application in schema properties', () => {
      const props = Object.keys(desktopLaunchAppTool.inputSchema.properties);
      expect(props).toEqual(['application']);
    });
  });

  describe('Application resolution', () => {
    it('resolves Notepad', () => {
      const entry = resolveApplication('Notepad');
      expect(entry).not.toBeNull();
      expect(entry!.executable).toBe('notepad.exe');
    });

    it('resolves VS Code', () => {
      const entry = resolveApplication('VS Code');
      expect(entry).not.toBeNull();
      expect(entry!.executable).toBe('Code.exe');
    });

    it('resolves Chrome', () => {
      const entry = resolveApplication('Chrome');
      expect(entry).not.toBeNull();
      expect(entry!.executable).toBe('chrome.exe');
    });

    it('resolves File Explorer', () => {
      const entry = resolveApplication('File Explorer');
      expect(entry).not.toBeNull();
      expect(entry!.executable).toBe('explorer.exe');
    });

    it('resolves aliases', () => {
      expect(resolveApplication('Visual Studio Code')!.executable).toBe('Code.exe');
      expect(resolveApplication('Google Chrome')!.executable).toBe('chrome.exe');
      expect(resolveApplication('Windows Explorer')!.executable).toBe('explorer.exe');
      expect(resolveApplication('code')!.executable).toBe('Code.exe');
    });

    it('rejects unknown application', () => {
      expect(resolveApplication('Photoshop')).toBeNull();
      expect(resolveApplication('Spotify')).toBeNull();
    });

    it('rejects arbitrary paths', () => {
      expect(resolveApplication('C:\\Windows\\evil.exe')).toBeNull();
      expect(resolveApplication('/usr/bin/something')).toBeNull();
    });

    it('rejects shell commands', () => {
      expect(resolveApplication('notepad & calc')).toBeNull();
      expect(resolveApplication('chrome; rm -rf /')).toBeNull();
      expect(resolveApplication('notepad | type password.txt')).toBeNull();
    });
  });

  describe('Input validation', () => {
    it('rejects empty application', async () => {
      const result = await desktopLaunchAppTool.execute({ application: '' });
      expect(result.success).toBe(false);
      expect(result.error!.code).toBe('INVALID_INPUT');
    });

    it('rejects non-string application', async () => {
      const result = await desktopLaunchAppTool.execute({ application: 123 as unknown as string });
      expect(result.success).toBe(false);
      expect(result.error!.code).toBe('INVALID_INPUT');
    });

    it('rejects application with invalid characters', async () => {
      const result = await desktopLaunchAppTool.execute({ application: 'notepad\\evil' });
      expect(result.success).toBe(false);
      expect(result.error!.code).toBe('INVALID_INPUT');
    });

    it('rejects application too long', async () => {
      const result = await desktopLaunchAppTool.execute({ application: 'a'.repeat(101) });
      expect(result.success).toBe(false);
      expect(result.error!.code).toBe('INVALID_INPUT');
    });
  });

  describe('Unknown application rejection', () => {
    it('returns APP_NOT_ALLOWED for unknown application', async () => {
      const result = await desktopLaunchAppTool.execute({ application: 'Photoshop' });
      expect(result.success).toBe(false);
      expect(result.error!.code).toBe('APP_NOT_ALLOWED');
      expect(result.data.launched).toBe(false);
      expect(result.data.message).toContain('not supported');
    });
  });

  describe('Launch success', () => {
    it('launches Notepad and verifies window', async () => {
      mockLaunchApplication.mockResolvedValue({
        success: true,
        application: 'Notepad',
        launched: true,
        message: 'Successfully launched Notepad.',
      });
      mockGetWindowList.mockResolvedValue(
        makeWindowListResult([makeWindow({ title: 'Untitled - Notepad', processName: 'notepad.exe' })]),
      );

      const result = await desktopLaunchAppTool.execute({ application: 'Notepad' });
      expect(result.success).toBe(true);
      expect(result.data.launched).toBe(true);
      expect(result.data.verified).toBe(true);
      expect(result.data.message).toContain('brought to foreground');
    });

    it('launches VS Code and verifies window', async () => {
      mockLaunchApplication.mockResolvedValue({
        success: true,
        application: 'VS Code',
        launched: true,
        message: 'Successfully launched VS Code.',
      });
      mockGetWindowList.mockResolvedValue(
        makeWindowListResult([makeWindow({ title: 'Visual Studio Code', processName: 'Code.exe' })]),
      );

      const result = await desktopLaunchAppTool.execute({ application: 'VS Code' });
      expect(result.success).toBe(true);
      expect(result.data.verified).toBe(true);
    });

    it('launches Chrome and verifies window', async () => {
      mockLaunchApplication.mockResolvedValue({
        success: true,
        application: 'Chrome',
        launched: true,
        message: 'Successfully launched Chrome.',
      });
      mockGetWindowList.mockResolvedValue(
        makeWindowListResult([makeWindow({ title: 'Google Chrome', processName: 'chrome.exe' })]),
      );

      const result = await desktopLaunchAppTool.execute({ application: 'Chrome' });
      expect(result.success).toBe(true);
      expect(result.data.verified).toBe(true);
    });

    it('launches File Explorer and verifies window', async () => {
      mockLaunchApplication.mockResolvedValue({
        success: true,
        application: 'File Explorer',
        launched: true,
        message: 'Successfully launched File Explorer.',
      });
      mockGetWindowList.mockResolvedValue(
        makeWindowListResult([makeWindow({ title: 'File Explorer', processName: 'explorer.exe' })]),
      );

      const result = await desktopLaunchAppTool.execute({ application: 'File Explorer' });
      expect(result.success).toBe(true);
      expect(result.data.verified).toBe(true);
    });
  });

  describe('Launch failure', () => {
    it('returns FAILED when launcher reports failure', async () => {
      mockLaunchApplication.mockResolvedValue({
        success: false,
        application: 'VS Code',
        launched: false,
        message: 'Could not locate "Code.exe" on this system.',
      });

      const result = await desktopLaunchAppTool.execute({ application: 'VS Code' });
      expect(result.success).toBe(false);
      expect(result.data.launched).toBe(false);
      expect(result.error!.code).toBe('LAUNCH_FAILED');
    });

    it('returns FAILED when launcher throws', async () => {
      mockLaunchApplication.mockRejectedValue(new Error('Permission denied'));

      const result = await desktopLaunchAppTool.execute({ application: 'Notepad' });
      expect(result.success).toBe(false);
      expect(result.error!.code).toBe('LAUNCH_FAILED');
    });
  });

  describe('Verification', () => {
    it('returns UNCERTAIN when process started but window not found', async () => {
      mockLaunchApplication.mockResolvedValue({
        success: true,
        application: 'Notepad',
        launched: true,
        message: 'Successfully launched Notepad.',
      });
      mockGetWindowList.mockResolvedValue(makeWindowListResult([]));

      const result = await desktopLaunchAppTool.execute({ application: 'Notepad' });
      expect(result.success).toBe(true);
      expect(result.data.launched).toBe(true);
      expect(result.data.verified).toBe(false);
      expect(result.data.message).toContain('window not yet confirmed');
    });

    it('returns UNCERTAIN when launch initiated but not confirmed running', async () => {
      mockLaunchApplication.mockResolvedValue({
        success: true,
        application: 'Notepad',
        launched: false,
        message: 'Process spawn returned but could not verify.',
      });
      mockGetWindowList.mockResolvedValue(makeWindowListResult([]));

      const result = await desktopLaunchAppTool.execute({ application: 'Notepad' });
      expect(result.success).toBe(true);
      expect(result.data.verified).toBe(false);
      expect(result.data.message).toContain('could not verify');
    });
  });

  describe('No shell execution', () => {
    it('does not accept shell metacharacters', async () => {
      const result1 = await desktopLaunchAppTool.execute({ application: 'notepad; calc' });
      expect(result1.success).toBe(false);

      const result2 = await desktopLaunchAppTool.execute({ application: 'notepad | dir' });
      expect(result2.success).toBe(false);

      const result3 = await desktopLaunchAppTool.execute({ application: 'notepad & whoami' });
      expect(result3.success).toBe(false);
    });

    it('does not accept file paths', async () => {
      const result = await desktopLaunchAppTool.execute({ application: 'C:\\Windows\\System32\\notepad.exe' });
      expect(result.success).toBe(false);
    });
  });
});
