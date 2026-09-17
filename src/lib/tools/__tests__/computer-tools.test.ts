import { describe, it, expect, vi, beforeEach } from 'vitest';

const mockExecSync = vi.fn().mockReturnValue('');
const mockSpawn = vi.fn().mockReturnValue({
  unref: vi.fn(),
  on: vi.fn(),
});
const mockExistsSync = vi.fn().mockReturnValue(true);

vi.mock('child_process', () => ({
  execSync: (...args: unknown[]) => mockExecSync(...args),
  spawn: (...args: unknown[]) => mockSpawn(...args),
}));

vi.mock('fs', () => ({
  existsSync: (...args: unknown[]) => mockExistsSync(...args),
}));

import { computerOpenApplicationTool } from '../implementations/computer.open_application';
import { resolveApplication, normalizeApplicationName, ALIAS_MAP } from '@/lib/computer/registry';

describe('Computer Application Launcher', () => {
  beforeEach(() => {
    mockExecSync.mockReturnValue('');
    mockSpawn.mockReturnValue({
      unref: vi.fn(),
      on: vi.fn(),
    });
    mockExistsSync.mockReturnValue(true);
  });

  describe('Tool definition', () => {
    it('has correct name', () => {
      expect(computerOpenApplicationTool.name).toBe('computer.open_application');
    });

    it('has READ permission', () => {
      expect(computerOpenApplicationTool.permission).toBe('READ');
    });

    it('requires application parameter', () => {
      expect(computerOpenApplicationTool.inputSchema.required).toContain('application');
    });

    it('has application property in schema', () => {
      expect(computerOpenApplicationTool.inputSchema.properties.application).toBeDefined();
    });
  });

  describe('Alias normalization', () => {
    it('normalizes to lowercase and trims', () => {
      expect(normalizeApplicationName('  VS Code  ')).toBe('vs code');
      expect(normalizeApplicationName('CHROME')).toBe('chrome');
      expect(normalizeApplicationName(' Notepad ')).toBe('notepad');
    });
  });

  describe('Alias resolution', () => {
    it('resolves "VS Code" to vscode', () => {
      const entry = resolveApplication('VS Code');
      expect(entry).not.toBeNull();
      expect(entry!.executable).toBe('Code.exe');
    });

    it('resolves "Visual Studio Code" to vscode', () => {
      const entry = resolveApplication('Visual Studio Code');
      expect(entry).not.toBeNull();
      expect(entry!.executable).toBe('Code.exe');
    });

    it('resolves "code" to vscode', () => {
      const entry = resolveApplication('code');
      expect(entry).not.toBeNull();
      expect(entry!.executable).toBe('Code.exe');
    });

    it('resolves "Chrome" to chrome', () => {
      const entry = resolveApplication('Chrome');
      expect(entry).not.toBeNull();
      expect(entry!.executable).toBe('chrome.exe');
    });

    it('resolves "Google Chrome" to chrome', () => {
      const entry = resolveApplication('Google Chrome');
      expect(entry).not.toBeNull();
      expect(entry!.executable).toBe('chrome.exe');
    });

    it('resolves "Notepad" directly', () => {
      const entry = resolveApplication('Notepad');
      expect(entry).not.toBeNull();
      expect(entry!.executable).toBe('notepad.exe');
    });

    it('resolves "File Explorer" to explorer', () => {
      const entry = resolveApplication('File Explorer');
      expect(entry).not.toBeNull();
      expect(entry!.executable).toBe('explorer.exe');
    });

    it('resolves "Explorer" to explorer', () => {
      const entry = resolveApplication('Explorer');
      expect(entry).not.toBeNull();
      expect(entry!.executable).toBe('explorer.exe');
    });

    it('resolves "Windows Explorer" to explorer', () => {
      const entry = resolveApplication('Windows Explorer');
      expect(entry).not.toBeNull();
      expect(entry!.executable).toBe('explorer.exe');
    });

    it('is case-insensitive', () => {
      expect(resolveApplication('vs code')!.executable).toBe('Code.exe');
      expect(resolveApplication('VS CODE')!.executable).toBe('Code.exe');
      expect(resolveApplication('chrome')!.executable).toBe('chrome.exe');
    });
  });

  describe('Unsupported applications', () => {
    it('returns null for unknown application', () => {
      expect(resolveApplication('Photoshop')).toBeNull();
      expect(resolveApplication('Spotify')).toBeNull();
      expect(resolveApplication('Unknown App')).toBeNull();
    });

    it('returns null for empty string', () => {
      expect(resolveApplication('')).toBeNull();
    });
  });

  describe('Security: arbitrary input rejection', () => {
    it('rejects executable paths with slashes', () => {
      expect(resolveApplication('C:\\Windows\\evil.exe')).toBeNull();
      expect(resolveApplication('/usr/bin/something')).toBeNull();
    });

    it('rejects command injection attempts', () => {
      expect(resolveApplication('notepad & calc')).toBeNull();
      expect(resolveApplication('chrome; rm -rf /')).toBeNull();
      expect(resolveApplication('code || evil')).toBeNull();
    });

    it('rejects pipe injection', () => {
      expect(resolveApplication('notepad | type password.txt')).toBeNull();
    });

    it('all aliases map to known registry entries', () => {
      for (const key of Object.keys(ALIAS_MAP)) {
        const resolved = resolveApplication(key);
        expect(resolved).not.toBeNull();
      }
    });
  });

  describe('Tool execution', () => {
    it('returns failure for unsupported application', async () => {
      const result = await computerOpenApplicationTool.execute({ application: 'Photoshop' });
      expect(result.success).toBe(false);
      expect(result.data.launched).toBe(false);
      expect(result.data.message).toContain('not supported');
    });

    it('returns failure for empty application', async () => {
      const result = await computerOpenApplicationTool.execute({ application: '' });
      expect(result.success).toBe(false);
      expect(result.data.launched).toBe(false);
    });

    it('returns success structure for supported application', async () => {
      mockExecSync.mockReturnValue('Code.exe                    1234 Console                    1    51,200 K');

      const result = await computerOpenApplicationTool.execute({ application: 'VS Code' });
      expect(result.success).toBe(true);
      expect(result.data.application).toBe('VS Code');
      expect(result.data.launched).toBe(true);
    });

    it('reports when executable not found on system', async () => {
      mockExistsSync.mockReturnValue(false);

      const result = await computerOpenApplicationTool.execute({ application: 'VS Code' });
      expect(result.success).toBe(false);
      expect(result.data.launched).toBe(false);
      expect(result.data.message).toContain('Could not locate');
    });

    it('reports when verification fails', async () => {
      mockExecSync.mockReturnValue('INFO: No tasks are running');

      const result = await computerOpenApplicationTool.execute({ application: 'VS Code' });
      expect(result.data.launched).toBe(false);
      expect(result.data.message).toContain('could not verify');
    });

    it('handles spawn errors gracefully', async () => {
      mockSpawn.mockImplementation(() => {
        throw new Error('Permission denied');
      });

      const result = await computerOpenApplicationTool.execute({ application: 'Notepad' });
      expect(result.success).toBe(false);
      expect(result.data.message).toContain('Failed to launch');
    });
  });
});
