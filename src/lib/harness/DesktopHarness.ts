import { EventBus } from '@/lib/core/events';
import { SessionId, TurnId, ToolCallId } from '@/lib/core/types';
import { timingLogger } from '@/lib/core/timing';
import { executeTool } from '@/lib/tools/executor';

export interface DesktopWindow {
  title: string;
  processName: string;
  pid: number;
}

export interface DesktopElement {
  elementIndex: number;
  controlType: string;
  name: string;
  automationId: string;
  isEnabled: boolean;
}

export interface DesktopState {
  activeWindow: DesktopWindow | null;
  elements: DesktopElement[];
  screenshot: string | null;
}

export class DesktopHarness {
  private state: DesktopState = {
    activeWindow: null,
    elements: [],
    screenshot: null,
  };

  constructor(private eventBus: EventBus) {}

  getState(): DesktopState {
    return { ...this.state };
  }

  async getStateFresh(sessionId: SessionId, turnId: TurnId): Promise<DesktopState> {
    const callId = `desktop-getstate-${Date.now()}` as ToolCallId;

    this.eventBus.publish('tool.call', {
      sessionId,
      turnId,
      callId,
      toolName: 'desktop.get_state',
      input: {},
      timestamp: Date.now(),
    });

    const result = await executeTool({ tool: 'desktop.get_state', input: {} });

    if (result.success && result.data) {
      const data = result.data as {
        activeWindow: DesktopWindow;
        elements: DesktopElement[];
        screenshot: string;
      };
      this.state = {
        activeWindow: data.activeWindow,
        elements: data.elements,
        screenshot: data.screenshot,
      };
    }

    return this.state;
  }

  async click(
    sessionId: SessionId,
    turnId: TurnId,
    params: { elementIndex?: number; x?: number; y?: number }
  ): Promise<{ success: boolean; changed?: boolean; error?: string }> {
    const callId = `desktop-click-${Date.now()}` as ToolCallId;

    this.eventBus.publish('tool.call', {
      sessionId,
      turnId,
      callId,
      toolName: 'desktop.click',
      input: params,
      timestamp: Date.now(),
    });

    const result = await executeTool({ tool: 'desktop.click', input: params });

    return {
      success: result.success,
      changed: result.data ? (result.data as { changed?: boolean }).changed : undefined,
      error: result.error?.message,
    };
  }

  async typeText(
    sessionId: SessionId,
    turnId: TurnId,
    elementIndex: number,
    text: string
  ): Promise<{ success: boolean; appeared?: boolean; error?: string }> {
    const callId = `desktop-typetext-${Date.now()}` as ToolCallId;

    this.eventBus.publish('tool.call', {
      sessionId,
      turnId,
      callId,
      toolName: 'desktop.type_text',
      input: { elementIndex, text },
      timestamp: Date.now(),
    });

    const result = await executeTool({ tool: 'desktop.type_text', input: { elementIndex, text } });

    return {
      success: result.success,
      appeared: result.data ? (result.data as { appeared?: boolean }).appeared : undefined,
      error: result.error?.message,
    };
  }

  async launchApp(
    sessionId: SessionId,
    turnId: TurnId,
    application: string
  ): Promise<{ success: boolean; launched?: boolean; error?: string }> {
    const callId = `desktop-launchapp-${Date.now()}` as ToolCallId;

    this.eventBus.publish('tool.call', {
      sessionId,
      turnId,
      callId,
      toolName: 'desktop.launch_app',
      input: { application },
      timestamp: Date.now(),
    });

    const result = await executeTool({ tool: 'desktop.launch_app', input: { application } });

    return {
      success: result.success,
      launched: result.data ? (result.data as { launched?: boolean }).launched : undefined,
      error: result.error?.message,
    };
  }

  async keyboardShortcut(
    sessionId: SessionId,
    turnId: TurnId,
    keys: string
  ): Promise<{ success: boolean; error?: string }> {
    const callId = `desktop-kbd-${Date.now()}` as ToolCallId;

    this.eventBus.publish('tool.call', {
      sessionId,
      turnId,
      callId,
      toolName: 'desktop.keyboard_shortcut',
      input: { keys },
      timestamp: Date.now(),
    });

    const result = await executeTool({ tool: 'desktop.keyboard_shortcut', input: { keys } });

    return { success: result.success, error: result.error?.message };
  }

  async clipboardRead(
    sessionId: SessionId,
    turnId: TurnId
  ): Promise<{ success: boolean; text?: string; error?: string }> {
    const callId = `desktop-clipread-${Date.now()}` as ToolCallId;

    this.eventBus.publish('tool.call', {
      sessionId,
      turnId,
      callId,
      toolName: 'desktop.clipboard_read',
      input: {},
      timestamp: Date.now(),
    });

    const result = await executeTool({ tool: 'desktop.clipboard_read', input: {} });

    return {
      success: result.success,
      text: result.data ? (result.data as { text?: string }).text : undefined,
      error: result.error?.message,
    };
  }

  async clipboardWrite(
    sessionId: SessionId,
    turnId: TurnId,
    text: string
  ): Promise<{ success: boolean; error?: string }> {
    const callId = `desktop-clipwrite-${Date.now()}` as ToolCallId;

    this.eventBus.publish('tool.call', {
      sessionId,
      turnId,
      callId,
      toolName: 'desktop.clipboard_write',
      input: { text },
      timestamp: Date.now(),
    });

    const result = await executeTool({ tool: 'desktop.clipboard_write', input: { text } });

    return { success: result.success, error: result.error?.message };
  }

  async scroll(
    sessionId: SessionId,
    turnId: TurnId,
    clicks: number,
    x?: number,
    y?: number
  ): Promise<{ success: boolean; error?: string }> {
    const callId = `desktop-scroll-${Date.now()}` as ToolCallId;

    this.eventBus.publish('tool.call', {
      sessionId,
      turnId,
      callId,
      toolName: 'desktop.scroll',
      input: { clicks, x, y },
      timestamp: Date.now(),
    });

    const result = await executeTool({ tool: 'desktop.scroll', input: { clicks, x, y } });

    return { success: result.success, error: result.error?.message };
  }

  async rightClick(
    sessionId: SessionId,
    turnId: TurnId,
    x?: number,
    y?: number
  ): Promise<{ success: boolean; error?: string }> {
    const callId = `desktop-rclick-${Date.now()}` as ToolCallId;

    this.eventBus.publish('tool.call', {
      sessionId,
      turnId,
      callId,
      toolName: 'desktop.right_click',
      input: { x, y },
      timestamp: Date.now(),
    });

    const result = await executeTool({ tool: 'desktop.right_click', input: { x, y } });

    return { success: result.success, error: result.error?.message };
  }

  async doubleClick(
    sessionId: SessionId,
    turnId: TurnId,
    x?: number,
    y?: number
  ): Promise<{ success: boolean; error?: string }> {
    const callId = `desktop-dclick-${Date.now()}` as ToolCallId;

    this.eventBus.publish('tool.call', {
      sessionId,
      turnId,
      callId,
      toolName: 'desktop.double_click',
      input: { x, y },
      timestamp: Date.now(),
    });

    const result = await executeTool({ tool: 'desktop.double_click', input: { x, y } });

    return { success: result.success, error: result.error?.message };
  }

  async windowManage(
    sessionId: SessionId,
    turnId: TurnId,
    params: {
      action: 'minimize' | 'maximize' | 'restore' | 'close' | 'focus' | 'move' | 'resize';
      hwnd?: number;
      title?: string;
      x?: number;
      y?: number;
      width?: number;
      height?: number;
    }
  ): Promise<{ success: boolean; error?: string }> {
    const callId = `desktop-winmgmt-${Date.now()}` as ToolCallId;

    this.eventBus.publish('tool.call', {
      sessionId,
      turnId,
      callId,
      toolName: 'desktop.window_manage',
      input: params,
      timestamp: Date.now(),
    });

    const result = await executeTool({ tool: 'desktop.window_manage', input: params });

    return { success: result.success, error: result.error?.message };
  }

  reset(): void {
    this.state = {
      activeWindow: null,
      elements: [],
      screenshot: null,
    };
  }
}
