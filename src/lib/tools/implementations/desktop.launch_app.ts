import { ToolDefinition, ToolPermission, ToolResult } from '../types';
import { logToolExecution } from '../logger';
import { ActionStatus } from '@prisma/client';
import { launchApplication, focusLaunchedWindow } from '@/lib/computer/launcher';
import { getWindowList, windowManageDesktop } from '@/lib/desktop/runtime';
import { resolveApplication } from '@/lib/computer/registry';

interface DesktopLaunchAppInput {
  application: string;
}

interface DesktopLaunchAppOutput {
  success: boolean;
  application: string;
  launched: boolean;
  verified: boolean;
  focused: boolean;
  message: string;
}

const WINDOW_KEYWORDS: Record<string, string[]> = {
  notepad: ['notepad'],
  vscode: ['visual studio code', 'vscode', 'code'],
  chrome: ['chrome'],
  explorer: ['file explorer', 'explorer'],
  whatsapp: ['whatsapp'],
};

const EXECUTABLE_TO_KEY: Record<string, string> = {
  'notepad.exe': 'notepad',
  'code.exe': 'vscode',
  'chrome.exe': 'chrome',
  'explorer.exe': 'explorer',
  'whatsapp.exe': 'whatsapp',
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

function findWindowInList(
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

function validateInput(input: DesktopLaunchAppInput): string | null {
  if (typeof input.application !== 'string') {
    return 'application must be a string';
  }
  const trimmed = input.application.trim();
  if (trimmed.length === 0) {
    return 'application must not be empty';
  }
  if (trimmed.length > 100) {
    return 'application name too long (max 100 characters)';
  }
  if (/[\\\/\|\&\;\`\$]/.test(trimmed)) {
    return 'application name contains invalid characters';
  }
  return null;
}

async function execute(input: DesktopLaunchAppInput): Promise<ToolResult<DesktopLaunchAppOutput>> {
  const _t0 = performance.now();
  const _app = input.application?.trim?.() || String(input.application || '');
  const _cid = `launch-${_app}-${Date.now()}`;
  console.log(`[OPERO TIMING][${_cid}] desktop.launch_app execute start: 0ms  app=${_app}`);

  const validationError = validateInput(input);
  if (validationError) {
    await logToolExecution({
      toolName: 'desktop.launch_app',
      entityType: 'Desktop',
      status: ActionStatus.FAILED,
      details: { error: validationError },
    });
    return {
      success: false,
      data: {
        success: false,
        application: input.application,
        launched: false,
        verified: false,
        focused: false,
        message: validationError,
      },
      error: { code: 'INVALID_INPUT', message: validationError },
    };
  }

  const trimmed = input.application.trim();
  const entry = resolveApplication(trimmed);

  if (!entry) {
    const msg = `Application "${trimmed}" is not supported. Supported: Notepad, VS Code, Chrome, File Explorer, WhatsApp.`;
    await logToolExecution({
      toolName: 'desktop.launch_app',
      entityType: 'Desktop',
      status: ActionStatus.FAILED,
      details: { error: msg },
    });
    return {
      success: false,
      data: {
        success: false,
        application: trimmed,
        launched: false,
        verified: false,
        focused: false,
        message: msg,
      },
      error: { code: 'APP_NOT_ALLOWED', message: msg },
    };
  }

  console.log(`[OPERO TIMING][${_cid}] resolveApplication: +${(performance.now() - _t0).toFixed(0)}ms  resolved=${entry.executable}`);

  try {
    console.log(`[OPERO TIMING][${_cid}] launchApplication start: +${(performance.now() - _t0).toFixed(0)}ms`);
    const result = await launchApplication(trimmed);
    console.log(`[OPERO TIMING][${_cid}] launchApplication done: +${(performance.now() - _t0).toFixed(0)}ms  success=${result.success} launched=${result.launched}`);

    if (!result.success) {
      await logToolExecution({
        toolName: 'desktop.launch_app',
        entityType: 'Desktop',
        status: ActionStatus.FAILED,
        details: { application: trimmed, message: result.message },
      });
      return {
        success: false,
        data: {
        success: false,
        application: trimmed,
        launched: false,
        verified: false,
        focused: false,
        message: result.message,
      },
      error: { code: 'LAUNCH_FAILED', message: result.message },
      };
    }

    console.log(`[OPERO TIMING][${_cid}] getWindowList start: +${(performance.now() - _t0).toFixed(0)}ms`);
    const listResult = await getWindowList();
    console.log(`[OPERO TIMING][${_cid}] getWindowList done: +${(performance.now() - _t0).toFixed(0)}ms  success=${listResult.success}`);

    const windows = listResult.data?.windows ?? [];
    const appKey = getAppKey(entry.executable);
    const match = appKey ? findWindowInList(appKey, windows) : null;
    const verified = !!match;

    let focused = false;
    if (match) {
      const focusResult = await windowManageDesktop({
        action: 'focus',
        hwnd: match.hwnd,
      });
      focused = focusResult.success;

      if (focused) {
        await new Promise((r) => setTimeout(r, 200));
        const verify = await getWindowList();
        if (verify.success && verify.data) {
          const activeMatch = verify.data.windows.find((w) => w.hwnd === verify.data!.activeHwnd);
          if (activeMatch && appKey) {
            const keywords = WINDOW_KEYWORDS[appKey] || [];
            const titleMatch = keywords.some(
              (kw) =>
                (activeMatch.title || '').toLowerCase().includes(kw) ||
                (activeMatch.processName || '').toLowerCase().includes(kw),
            );
            if (!titleMatch) {
              const retryResult = await windowManageDesktop({ action: 'focus', hwnd: match.hwnd });
              focused = retryResult.success;
            }
          }
        }
      }
    }

    let message: string;

    if (verified && focused) {
      message = `${trimmed} launched, visible, and brought to foreground.`;
    } else if (verified) {
      message = `${trimmed} launched and confirmed visible.`;
    } else if (result.launched) {
      message = `${trimmed} process started but window not yet confirmed. It may still be opening.`;
    } else {
      message = `${trimmed} launch initiated but could not verify it is running.`;
    }

    console.log(`[OPERO TIMING][${_cid}] desktop.launch_app done: +${(performance.now() - _t0).toFixed(0)}ms  verified=${verified} focused=${focused}`);

    await logToolExecution({
      toolName: 'desktop.launch_app',
      entityType: 'Desktop',
      status: ActionStatus.COMPLETED,
      details: {
        application: trimmed,
        launched: result.launched,
        verified,
        focused,
        message,
      },
    });

    return {
      success: true,
      data: {
        success: true,
        application: trimmed,
        launched: result.launched,
        verified,
        focused,
        message,
      },
    };
  } catch (error) {
    const msg = error instanceof Error ? error.message : 'Unknown error';
    console.log(`[OPERO TIMING][${_cid}] desktop.launch_app ERROR: +${(performance.now() - _t0).toFixed(0)}ms  ${msg}`);
    await logToolExecution({
      toolName: 'desktop.launch_app',
      entityType: 'Desktop',
      status: ActionStatus.FAILED,
      details: { error: msg },
    });
    return {
      success: false,
      data: {
        success: false,
        application: trimmed,
        launched: false,
        verified: false,
        focused: false,
        message: msg,
      },
      error: { code: 'LAUNCH_FAILED', message: msg },
    };
  }
}

export const desktopLaunchAppTool: ToolDefinition<DesktopLaunchAppInput, DesktopLaunchAppOutput> = {
  name: 'desktop.launch_app',
  description:
    'Launch an approved Windows desktop application. Supported: Notepad, VS Code, Chrome, File Explorer. Requires user approval. Verifies the application window appeared.',
  permission: ToolPermission.EXECUTE,
  inputSchema: {
    type: 'object',
    properties: {
      application: {
        type: 'string',
        description: 'The application name to launch (e.g., "Notepad", "VS Code", "Chrome", "File Explorer")',
      },
    },
    required: ['application'],
  },
  execute,
};
