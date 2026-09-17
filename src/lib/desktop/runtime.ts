import { spawn, type ChildProcess } from 'child_process';
import { existsSync } from 'fs';
import { join } from 'path';
import type { CompanionRequest, CompanionResponse, DesktopObservation, ClickResult, TypeTextResult, KeyboardShortcutResult, ClipboardResult, ScrollResult, RightClickResult, DoubleClickResult, WindowManageResult, WindowInfo, WindowListResult } from './protocol';
import { DEFAULT_MAX_TREE_NODES, DEFAULT_MAX_TREE_DEPTH, DEFAULT_SCREENSHOT_MAX_WIDTH, DEFAULT_SCREENSHOT_MAX_HEIGHT } from './protocol';

const COMPANION_TIMEOUT_MS = 15000;

let companionProcess: ChildProcess | null = null;
let responseResolve: ((value: CompanionResponse) => void) | null = null;
let responseBuffer = '';

function getCompanionPath(): string {
  const companionDir = join(process.cwd(), 'companion');
  const scriptPath = join(companionDir, 'desktop_companion.py');
  if (existsSync(scriptPath)) {
    return scriptPath;
  }
  return scriptPath;
}

function ensureCompanion(): ChildProcess {
  if (companionProcess && !companionProcess.killed) {
    return companionProcess;
  }

  const scriptPath = getCompanionPath();
  console.log(`[OPERO TIMING] companion spawning: path=${scriptPath}`);
  const _spawnStart = performance.now();
  companionProcess = spawn(/* turbopackIgnore: true */ 'python', [scriptPath], {
    stdio: ['pipe', 'pipe', 'pipe'],
    windowsHide: true,
  });

  companionProcess.on('spawn', () => {
    console.log(`[OPERO TIMING] companion spawned: +${(performance.now() - _spawnStart).toFixed(0)}ms`);
  });

  responseBuffer = '';

  companionProcess.stdout!.on('data', (data: Buffer) => {
    responseBuffer += data.toString('utf-8');
    const lines = responseBuffer.split('\n');
    responseBuffer = lines.pop() ?? '';

    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      try {
        const parsed: CompanionResponse = JSON.parse(trimmed);
        if (responseResolve) {
          responseResolve(parsed);
          responseResolve = null;
        }
      } catch {
        // Ignore malformed lines
      }
    }
  });

  companionProcess.on('error', () => {
    if (responseResolve) {
      responseResolve({ success: false, error: 'Companion process error' });
      responseResolve = null;
    }
  });

  companionProcess.on('exit', () => {
    companionProcess = null;
    if (responseResolve) {
      responseResolve({ success: false, error: 'Companion process exited' });
      responseResolve = null;
    }
  });

  return companionProcess;
}

async function sendCompanionRequest(request: CompanionRequest): Promise<CompanionResponse> {
  const proc = ensureCompanion();
  const _reqStart = performance.now();
  const _cmd = request.command;
  console.log(`[OPERO TIMING] companion request start: cmd=${_cmd} elapsed=+${(performance.now() - _reqStart).toFixed(0)}ms`);

  return new Promise<CompanionResponse>((resolve) => {
    const timer = setTimeout(() => {
      responseResolve = null;
      console.log(`[OPERO TIMING] companion request TIMEOUT: cmd=${_cmd} elapsed=+${(performance.now() - _reqStart).toFixed(0)}ms`);
      resolve({ success: false, error: 'Companion request timed out' });
    }, COMPANION_TIMEOUT_MS);

    responseResolve = (value: CompanionResponse) => {
      clearTimeout(timer);
      console.log(`[OPERO TIMING] companion request done: cmd=${_cmd} elapsed=+${(performance.now() - _reqStart).toFixed(0)}ms success=${value.success}`);
      resolve(value);
    };

    try {
      proc.stdin!.write(JSON.stringify(request) + '\n');
    } catch {
      clearTimeout(timer);
      responseResolve = null;
      console.log(`[OPERO TIMING] companion request WRITE ERROR: cmd=${_cmd} elapsed=+${(performance.now() - _reqStart).toFixed(0)}ms`);
      resolve({ success: false, error: 'Failed to write to companion' });
    }
  });
}

export async function getDesktopState(options?: {
  maxTreeNodes?: number;
  maxTreeDepth?: number;
  screenshotMaxWidth?: number;
  screenshotMaxHeight?: number;
  screenshotOnly?: boolean;
}): Promise<CompanionResponse> {
  const request: CompanionRequest = {
    command: 'get_state',
    maxTreeNodes: options?.maxTreeNodes ?? DEFAULT_MAX_TREE_NODES,
    maxTreeDepth: options?.maxTreeDepth ?? DEFAULT_MAX_TREE_DEPTH,
    screenshotMaxWidth: options?.screenshotMaxWidth ?? DEFAULT_SCREENSHOT_MAX_WIDTH,
    screenshotMaxHeight: options?.screenshotMaxHeight ?? DEFAULT_SCREENSHOT_MAX_HEIGHT,
    screenshotOnly: options?.screenshotOnly,
  };

  return sendCompanionRequest(request);
}

/**
 * Fast window list — no UIA tree, no screenshot (~100ms).
 * Use this when you only need to find/focus windows, not observe the full desktop.
 */
export async function getWindowList(): Promise<{
  success: boolean;
  data?: WindowListResult;
  error?: string;
}> {
  const response = await sendCompanionRequest({ command: 'window_list' });
  return {
    success: response.success,
    data: response.data as WindowListResult | undefined,
    error: response.error,
  };
}

export async function captureScreenshot(options?: {
  maxWidth?: number;
  maxHeight?: number;
}): Promise<{ screenshot: string | null; width: number; height: number; timestamp: number }> {
  const response = await getDesktopState({
    screenshotOnly: true,
    screenshotMaxWidth: options?.maxWidth ?? DEFAULT_SCREENSHOT_MAX_WIDTH,
    screenshotMaxHeight: options?.maxHeight ?? DEFAULT_SCREENSHOT_MAX_HEIGHT,
  });

  if (!response.success || !response.data) {
    return { screenshot: null, width: 0, height: 0, timestamp: Date.now() };
  }

  const data = response.data as DesktopObservation;
  return {
    screenshot: data.screenshot,
    width: data.screenshotWidth,
    height: data.screenshotHeight,
    timestamp: data.timestamp,
  };
}

export async function clickDesktop(options: {
  elementIndex?: number;
  x?: number;
  y?: number;
}): Promise<{ success: boolean; data?: ClickResult; error?: string }> {
  const request: CompanionRequest = {
    command: 'click',
    elementIndex: options.elementIndex,
    x: options.x,
    y: options.y,
  };

  const response = await sendCompanionRequest(request);
  if (!response.success) {
    return { success: false, error: response.error };
  }
  return { success: true, data: response.data as ClickResult };
}

export async function typeTextDesktop(options: {
  elementIndex: number;
  text: string;
}): Promise<{ success: boolean; data?: TypeTextResult; error?: string }> {
  const request: CompanionRequest = {
    command: 'type_text',
    elementIndex: options.elementIndex,
    text: options.text,
  };

  const response = await sendCompanionRequest(request);
  if (!response.success) {
    return { success: false, error: response.error };
  }
  return { success: true, data: response.data as TypeTextResult };
}

export function resetCompanion(): void {
  if (companionProcess && !companionProcess.killed) {
    companionProcess.kill();
  }
  companionProcess = null;
  responseResolve = null;
  responseBuffer = '';
}

export async function observeDesktop(): Promise<DesktopObservation> {
  const response = await getDesktopState();
  if (!response.success || !response.data) {
    return {
      activeWindow: null,
      windowList: [],
      accessibilityTree: null,
      focusedElement: null,
      screenshot: null,
      screenshotWidth: 0,
      screenshotHeight: 0,
      timestamp: Date.now(),
      error: response.error ?? 'Unknown companion error',
    };
  }
  return response.data as DesktopObservation;
}

export async function keyboardShortcutDesktop(keys: string): Promise<{ success: boolean; data?: KeyboardShortcutResult; error?: string }> {
  const request: CompanionRequest = { command: 'keyboard_shortcut', keys };
  const response = await sendCompanionRequest(request);
  if (!response.success) {
    return { success: false, error: response.error };
  }
  return { success: true, data: response.data as KeyboardShortcutResult };
}

export async function clipboardReadDesktop(): Promise<{ success: boolean; data?: ClipboardResult; error?: string }> {
  const request: CompanionRequest = { command: 'clipboard_read' };
  const response = await sendCompanionRequest(request);
  if (!response.success) {
    return { success: false, error: response.error };
  }
  return { success: true, data: response.data as ClipboardResult };
}

export async function clipboardWriteDesktop(text: string): Promise<{ success: boolean; data?: ClipboardResult; error?: string }> {
  const request: CompanionRequest = { command: 'clipboard_write', text };
  const response = await sendCompanionRequest(request);
  if (!response.success) {
    return { success: false, error: response.error };
  }
  return { success: true, data: response.data as ClipboardResult };
}

export async function scrollDesktop(options: { clicks: number; x?: number; y?: number }): Promise<{ success: boolean; data?: ScrollResult; error?: string }> {
  const request: CompanionRequest = { command: 'scroll', clicks: options.clicks, x: options.x, y: options.y };
  const response = await sendCompanionRequest(request);
  if (!response.success) {
    return { success: false, error: response.error };
  }
  return { success: true, data: response.data as ScrollResult };
}

export async function rightClickDesktop(options: { x?: number; y?: number }): Promise<{ success: boolean; data?: RightClickResult; error?: string }> {
  const request: CompanionRequest = { command: 'right_click', x: options.x, y: options.y };
  const response = await sendCompanionRequest(request);
  if (!response.success) {
    return { success: false, error: response.error };
  }
  return { success: true, data: response.data as RightClickResult };
}

export async function doubleClickDesktop(options: { x?: number; y?: number }): Promise<{ success: boolean; data?: DoubleClickResult; error?: string }> {
  const request: CompanionRequest = { command: 'double_click', x: options.x, y: options.y };
  const response = await sendCompanionRequest(request);
  if (!response.success) {
    return { success: false, error: response.error };
  }
  return { success: true, data: response.data as DoubleClickResult };
}

export async function windowManageDesktop(options: {
  action: 'minimize' | 'maximize' | 'restore' | 'close' | 'focus' | 'move' | 'resize';
  hwnd?: number;
  title?: string;
  x?: number;
  y?: number;
  width?: number;
  height?: number;
}): Promise<{ success: boolean; data?: WindowManageResult; error?: string }> {
  const request: CompanionRequest = { command: 'window_manage', ...options };
  const response = await sendCompanionRequest(request);
  if (!response.success) {
    return { success: false, error: response.error };
  }
  return { success: true, data: response.data as WindowManageResult };
}
