import { execSync } from 'child_process';
import { existsSync } from 'fs';
import { resolveApplication } from './registry';
import type { ApplicationEntry } from './registry';
import { getWindowList, windowManageDesktop } from '@/lib/desktop/runtime';

export interface LaunchResult {
  success: boolean;
  application: string;
  launched: boolean;
  focused: boolean;
  windowTitle?: string;
  hwnd?: number;
  message: string;
}

const WINDOW_KEYWORDS: Record<string, string[]> = {
  notepad: ['notepad'],
  vscode: ['visual studio code', 'vscode', 'code'],
  chrome: ['chrome'],
  explorer: ['file explorer', 'explorer'],
};

const EXECUTABLE_TO_KEY: Record<string, string> = {
  'notepad.exe': 'notepad',
  'code.exe': 'vscode',
  'chrome.exe': 'chrome',
  'explorer.exe': 'explorer',
};

function getAppKey(executable: string): string | null {
  const lower = executable.toLowerCase();
  const direct = EXECUTABLE_TO_KEY[lower];
  if (direct) return direct;
  for (const key of Object.keys(WINDOW_KEYWORDS)) {
    if (lower.includes(key)) return key;
  }
  return null;
}

function findWindowForApp(
  appKey: string,
  windowList: { processName: string; title: string; hwnd: number }[],
): { title: string; hwnd: number } | null {
  const keywords = WINDOW_KEYWORDS[appKey];
  if (!keywords) return null;
  for (const w of windowList) {
    const title = (w.title || '').toLowerCase();
    const proc = (w.processName || '').toLowerCase();
    if (keywords.some((kw) => title.includes(kw) || proc.includes(kw))) {
      return { title: w.title, hwnd: w.hwnd };
    }
  }
  return null;
}

function resolvePath(template: string): string {
  return template.replace(/\$\{(\w+(?:\(\w+\))?)\}/g, (_, envVar) => {
    return process.env[envVar] ?? '';
  });
}

function findExecutable(entry: ApplicationEntry): string | null {
  for (const template of entry.searchPaths) {
    const resolved = resolvePath(template);
    if (resolved && existsSync(resolved)) {
      return resolved;
    }
  }
  return null;
}

function verifyLaunch(executableName: string, delayMs = 2000): boolean {
  try {
    const output = execSync(
      `tasklist /FI "IMAGENAME eq ${executableName}" /NH`,
      { encoding: 'utf-8', timeout: 5000, windowsHide: true }
    );
    if (output.includes(executableName)) {
      return true;
    }

    const start = Date.now();
    while (Date.now() - start < delayMs) {
      const retry = execSync(
        `tasklist /FI "IMAGENAME eq ${executableName}" /NH`,
        { encoding: 'utf-8', timeout: 5000, windowsHide: true }
      );
      if (retry.includes(executableName)) {
        return true;
      }
    }
    return false;
  } catch {
    return false;
  }
}

/**
 * After launching an app, find its window and bring it to foreground.
 * Uses bounded retry: observe → find window → focus → verify.
 * Returns focus result with window identity.
 */
export async function focusLaunchedWindow(
  executableName: string,
  maxRetries = 5,
  retryDelayMs = 500,
): Promise<{ focused: boolean; windowTitle?: string; hwnd?: number }> {
  const appKey = getAppKey(executableName);
  if (!appKey) return { focused: false };

  for (let attempt = 0; attempt < maxRetries; attempt++) {
    try {
      const listResult = await getWindowList();
      if (!listResult.success || !listResult.data) {
        console.log(`[OPERO] focusLaunchedWindow: getWindowList failed (attempt ${attempt + 1})`);
        if (attempt < maxRetries - 1) await new Promise((r) => setTimeout(r, retryDelayMs));
        continue;
      }
      const { windows, activeHwnd } = listResult.data;
      const match = findWindowForApp(appKey, windows);

      if (match) {
        const focusResult = await windowManageDesktop({
          action: 'focus',
          hwnd: match.hwnd,
        });

        if (focusResult.success) {
          await new Promise((r) => setTimeout(r, 200));
          const verify = await getWindowList();
          if (verify.success && verify.data) {
            const activeMatch = verify.data.windows.find((w) => w.hwnd === verify.data!.activeHwnd);
            if (activeMatch) {
              const activeTitle = (activeMatch.title || '').toLowerCase();
              const activeProc = (activeMatch.processName || '').toLowerCase();
              const keywords = WINDOW_KEYWORDS[appKey] || [];
              if (keywords.some((kw) => activeTitle.includes(kw) || activeProc.includes(kw))) {
                console.log(`[OPERO] focusLaunchedWindow: focused ${executableName} (attempt ${attempt + 1}), title="${match.title}"`);
                return { focused: true, windowTitle: match.title, hwnd: match.hwnd };
              }
            }
          }
          console.log(`[OPERO] focusLaunchedWindow: focus called but active window mismatch (attempt ${attempt + 1})`);
        }
      }
    } catch (err) {
      console.log(`[OPERO] focusLaunchedWindow: error on attempt ${attempt + 1}: ${err}`);
    }

    if (attempt < maxRetries - 1) {
      await new Promise((r) => setTimeout(r, retryDelayMs));
    }
  }

  console.log(`[OPERO] focusLaunchedWindow: failed to focus ${executableName} after ${maxRetries} attempts`);
  return { focused: false };
}

export async function launchApplication(application: string): Promise<LaunchResult> {
  const _t0 = performance.now();
  const _cid = `launch-${application}-${Date.now()}`;

  const entry = resolveApplication(application);

  if (!entry) {
    return {
      success: false,
      application,
      launched: false,
      focused: false,
      message: `Application "${application}" is not supported. Supported applications: VS Code, Chrome, Notepad, File Explorer, WhatsApp.`,
    };
  }

  console.log(`[OPERO TIMING][${_cid}] launcher resolveApplication: +${(performance.now() - _t0).toFixed(0)}ms  exe=${entry.executable}`);

  const executablePath = findExecutable(entry);
  if (!executablePath) {
    console.log(`[OPERO TIMING][${_cid}] launcher findExecutable: NOT FOUND  exe=${entry.executable}`);
    return {
      success: false,
      application,
      launched: false,
      focused: false,
      message: `Could not locate "${entry.executable}" on this system. Please ensure the application is installed.`,
    };
  }

  console.log(`[OPERO TIMING][${_cid}] launcher findExecutable: +${(performance.now() - _t0).toFixed(0)}ms  path=${executablePath}`);

  try {
    const { spawn } = await import('child_process');
    console.log(`[OPERO TIMING][${_cid}] launcher spawn start: +${(performance.now() - _t0).toFixed(0)}ms`);
    const child = spawn(/* turbopackIgnore: true */ executablePath, entry.args, {
      detached: true,
      stdio: 'ignore',
      windowsHide: false,
      shell: false,
    });
    child.unref();
    console.log(`[OPERO TIMING][${_cid}] launcher spawn done: +${(performance.now() - _t0).toFixed(0)}ms`);

    console.log(`[OPERO TIMING][${_cid}] launcher verifyLaunch start: +${(performance.now() - _t0).toFixed(0)}ms`);
    const running = verifyLaunch(entry.executable);
    console.log(`[OPERO TIMING][${_cid}] launcher verifyLaunch done: +${(performance.now() - _t0).toFixed(0)}ms  running=${running}`);

    if (running) {
      // Auto-focus the launched window
      const focusResult = await focusLaunchedWindow(entry.executable);

      return {
        success: true,
        application,
        launched: true,
        focused: focusResult.focused,
        windowTitle: focusResult.windowTitle,
        hwnd: focusResult.hwnd,
        message: focusResult.focused
          ? `Successfully launched ${application} and brought to foreground.`
          : `Successfully launched ${application}.`,
      };
    }

    return {
      success: true,
      application,
      launched: false,
      focused: false,
      message: `Process spawn returned for ${application}, but could not verify it is running. It may still be starting.`,
    };
  } catch (error) {
    const msg = error instanceof Error ? error.message : 'Unknown error';
    console.log(`[OPERO TIMING][${_cid}] launcher ERROR: +${(performance.now() - _t0).toFixed(0)}ms  ${msg}`);
    return {
      success: false,
      application,
      launched: false,
      focused: false,
      message: `Failed to launch ${application}: ${msg}`,
    };
  }
}
