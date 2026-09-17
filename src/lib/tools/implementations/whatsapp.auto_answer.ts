import { ToolDefinition, ToolPermission, ToolResult } from '../types';
import { logToolExecution } from '../logger';
import { ActionStatus } from '@prisma/client';
import { observeDesktop, keyboardShortcutDesktop, typeTextDesktop, windowManageDesktop } from '@/lib/desktop/runtime';

interface WhatsappAutoAnswerInput {
  action: 'enable' | 'disable' | 'status';
  greeting?: string;
}

interface WhatsappAutoAnswerOutput {
  action: string;
  enabled: boolean;
  greeting?: string;
  message: string;
}

// Global state for auto-answer monitoring
let autoAnswerEnabled = false;
let autoAnswerGreeting = 'Hello, this is Krishnas personal assistant. I am currently unavailable. Please leave a message and I will get back to you. Thank you!';
let monitorInterval: ReturnType<typeof setInterval> | null = null;

const WHATSAPP_KEYWORDS = ['whatsapp', 'whats'];
const INCOMING_CALL_KEYWORDS = ['incoming', 'call', 'answer', 'decline', 'video call'];

async function checkForIncomingCall(): Promise<boolean> {
  try {
    const obs = await observeDesktop();
    const active = obs.activeWindow;
    if (!active) return false;

    const title = (active.title || '').toLowerCase();
    const proc = (active.processName || '').toLowerCase();

    // Check if WhatsApp is the active window
    const isWhatsApp = WHATSAPP_KEYWORDS.some(kw => title.includes(kw) || proc.includes(kw));
    if (!isWhatsApp) return false;

    // Check if there's an incoming call indicator
    // WhatsApp Desktop shows "Incoming voice call" or "Incoming video call" in the window
    const hasCallIndicator = INCOMING_CALL_KEYWORDS.some(kw => title.includes(kw));
    return hasCallIndicator;
  } catch {
    return false;
  }
}

async function answerCall(): Promise<boolean> {
  try {
    // Try keyboard shortcut to answer (Ctrl+Enter or Enter)
    await keyboardShortcutDesktop('enter');
    return true;
  } catch {
    return false;
  }
}

async function sendGreeting(greeting: string): Promise<boolean> {
  try {
    // Wait for call to connect
    await new Promise(r => setTimeout(r, 2000));

    // Find the chat input and type the greeting
    const obs = await observeDesktop();
    if (!obs.accessibilityTree) return false;

    // Find an editable text field (the chat input)
    const findEditable = (node: unknown): number | null => {
      const n = node as { controlType?: string; actions?: string[]; elementIndex?: number; children?: unknown[] };
      if (!n) return null;
      if (n.controlType === 'Edit' || n.controlType === 'TextBox' || (n.actions && n.actions.includes('Value'))) {
        return n.elementIndex ?? null;
      }
      if (n.children) {
        for (const child of n.children) {
          const found = findEditable(child);
          if (found !== null) return found;
        }
      }
      return null;
    };

    const elementIndex = findEditable(obs.accessibilityTree);
    if (elementIndex !== null) {
      await typeTextDesktop({ elementIndex, text: greeting });
      await keyboardShortcutDesktop('enter');
      return true;
    }

    // Fallback: use clipboard paste
    const { clipboardWriteDesktop } = await import('@/lib/desktop/runtime');
    await clipboardWriteDesktop(greeting);
    await keyboardShortcutDesktop('ctrl+v');
    await new Promise(r => setTimeout(r, 300));
    await keyboardShortcutDesktop('enter');
    return true;
  } catch {
    return false;
  }
}

function startMonitoring(greeting: string): void {
  if (monitorInterval) {
    clearInterval(monitorInterval);
  }

  autoAnswerEnabled = true;
  autoAnswerGreeting = greeting;

  monitorInterval = setInterval(async () => {
    if (!autoAnswerEnabled) {
      stopMonitoring();
      return;
    }

    try {
      const hasCall = await checkForIncomingCall();
      if (hasCall) {
        console.log('[OPERO] WhatsApp incoming call detected, answering...');
        const answered = await answerCall();
        if (answered) {
          console.log('[OPERO] Call answered, sending greeting...');
          await sendGreeting(autoAnswerGreeting);
          console.log('[OPERO] Greeting sent.');
        }
      }
    } catch (err) {
      console.log('[OPERO] WhatsApp monitor error:', err);
    }
  }, 3000); // Check every 3 seconds
}

function stopMonitoring(): void {
  autoAnswerEnabled = false;
  if (monitorInterval) {
    clearInterval(monitorInterval);
    monitorInterval = null;
  }
}

async function execute(input: WhatsappAutoAnswerInput): Promise<ToolResult<WhatsappAutoAnswerOutput>> {
  try {
    switch (input.action) {
      case 'enable': {
        const greeting = input.greeting || autoAnswerGreeting;
        startMonitoring(greeting);

        await logToolExecution({
          toolName: 'whatsapp.auto_answer',
          entityType: 'WhatsApp',
          status: ActionStatus.COMPLETED,
          details: { action: 'enable', greeting },
        });

        return {
          success: true,
          data: {
            action: 'enable',
            enabled: true,
            greeting,
            message: `WhatsApp auto-answer enabled. I will answer incoming calls with: "${greeting}"`,
          },
        };
      }

      case 'disable': {
        stopMonitoring();

        await logToolExecution({
          toolName: 'whatsapp.auto_answer',
          entityType: 'WhatsApp',
          status: ActionStatus.COMPLETED,
          details: { action: 'disable' },
        });

        return {
          success: true,
          data: {
            action: 'disable',
            enabled: false,
            message: 'WhatsApp auto-answer disabled.',
          },
        };
      }

      case 'status': {
        return {
          success: true,
          data: {
            action: 'status',
            enabled: autoAnswerEnabled,
            greeting: autoAnswerGreeting,
            message: autoAnswerEnabled
              ? `Auto-answer is ACTIVE. Greeting: "${autoAnswerGreeting}"`
              : 'Auto-answer is disabled.',
          },
        };
      }

      default: {
        return {
          success: false,
          data: {
            action: input.action ?? '',
            enabled: autoAnswerEnabled,
            message: `Unknown action: ${input.action}`,
          },
          error: { code: 'INVALID_ACTION', message: `Unknown action: ${input.action}. Use 'enable', 'disable', or 'status'.` },
        };
      }
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';

    await logToolExecution({
      toolName: 'whatsapp.auto_answer',
      entityType: 'WhatsApp',
      status: ActionStatus.FAILED,
      details: { error: message },
    });

    return {
      success: false,
      data: {
        action: input.action ?? '',
        enabled: autoAnswerEnabled,
        message,
      },
      error: { code: 'WHATSAPP_FAILED', message },
    };
  }
}

export const whatsappAutoAnswerTool: ToolDefinition<WhatsappAutoAnswerInput, WhatsappAutoAnswerOutput> = {
  name: 'whatsapp.auto_answer',
  description:
    'Manage WhatsApp Desktop auto-answer. When enabled, monitors for incoming calls and answers them with a greeting message. Actions: enable (start monitoring), disable (stop), status (check current state). Requires WhatsApp Desktop to be installed.',
  permission: ToolPermission.EXECUTE,
  inputSchema: {
    type: 'object',
    properties: {
      action: {
        type: 'string',
        enum: ['enable', 'disable', 'status'],
        description: 'Action to perform: enable (start auto-answer), disable (stop), status (check)',
      },
      greeting: {
        type: 'string',
        description: 'Custom greeting message for auto-answer (default: standard assistant greeting)',
      },
    },
    required: ['action'],
  },
  execute,
};
