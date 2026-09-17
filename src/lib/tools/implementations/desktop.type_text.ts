import { ToolDefinition, ToolPermission, ToolResult } from '../types';
import { logToolExecution } from '../logger';
import { ActionStatus } from '@prisma/client';
import { typeTextDesktop, observeDesktop } from '@/lib/desktop/runtime';
import type { TypeTextVerification, AccessibilityNode } from '@/lib/desktop/protocol';
import { MAX_TYPE_TEXT_LENGTH } from '@/lib/desktop/protocol';

interface DesktopTypeTextInput {
  elementIndex: number;
  text: string;
}

interface DesktopTypeTextOutput {
  method?: 'uia_value' | 'clipboard_paste';
  elementIndex: number;
  textLength: number;
  verification: TypeTextVerification;
  verificationNote?: string;
}

const EDITABLE_CONTROL_TYPES = new Set([
  'Edit', 'TextBox', 'Document', 'RichEdit', 'ComboBox',
]);

const PASSWORD_INDICATORS = [
  'password', 'passwd', 'pwd', 'secret', 'pin',
];

function isPasswordTarget(node: AccessibilityNode | null): boolean {
  if (!node) return false;
  const name = (node.name || '').toLowerCase();
  const states = node.states.map((s) => s.toLowerCase());
  if (states.includes('password')) return true;
  for (const indicator of PASSWORD_INDICATORS) {
    if (name.includes(indicator)) return true;
  }
  return false;
}

function isEditableTarget(node: AccessibilityNode | null): boolean {
  if (!node) return false;
  if (EDITABLE_CONTROL_TYPES.has(node.controlType)) return true;
  if (node.actions.includes('Value')) return true;
  if (node.actions.includes('ValuePatternIdentifiers')) return true;
  return false;
}

function findElementByIndex(tree: AccessibilityNode | null, targetIndex: number): AccessibilityNode | null {
  if (!tree) return null;
  if (tree.elementIndex === targetIndex) return tree;
  for (const child of tree.children) {
    const found = findElementByIndex(child, targetIndex);
    if (found) return found;
  }
  return null;
}

function validateInput(input: DesktopTypeTextInput): string | null {
  if (typeof input.elementIndex !== 'number' || input.elementIndex <= 0) {
    return 'elementIndex must be a positive integer';
  }
  if (input.elementIndex > 10000) {
    return 'elementIndex out of reasonable range (1-10000)';
  }
  if (typeof input.text !== 'string') {
    return 'text must be a string';
  }
  if (input.text.length === 0) {
    return 'text must not be empty';
  }
  if (input.text.length > MAX_TYPE_TEXT_LENGTH) {
    return `text exceeds maximum length (${MAX_TYPE_TEXT_LENGTH} characters)`;
  }
  return null;
}

function computeVerification(
  beforeValue: string | null,
  afterValue: string | null,
  requestedText: string,
): TypeTextVerification {
  const valueChanged = beforeValue !== afterValue;

  // Check if the requested text appears in the after value
  let textAppeared = false;
  if (afterValue !== null) {
    textAppeared = afterValue.includes(requestedText) || afterValue === requestedText;
  }

  let status: 'SUCCESS' | 'UNCERTAIN' | 'FAILED';
  let reason: string;

  if (textAppeared) {
    status = 'SUCCESS';
    reason = `Typed text appears in field value`;
  } else if (valueChanged) {
    status = 'UNCERTAIN';
    reason = `Field value changed but typed text not clearly detected (before: "${beforeValue?.substring(0, 50) ?? 'null'}", after: "${afterValue?.substring(0, 50) ?? 'null'}")`;
  } else {
    status = 'UNCERTAIN';
    reason = 'Typing executed but field value could not be reliably observed';
  }

  return {
    status,
    reason,
    beforeValue,
    afterValue,
    valueChanged,
    textAppeared,
  };
}

async function execute(input: DesktopTypeTextInput): Promise<ToolResult<DesktopTypeTextOutput>> {
  const validationError = validateInput(input);
  if (validationError) {
    await logToolExecution({
      toolName: 'desktop.type_text',
      entityType: 'Desktop',
      status: ActionStatus.FAILED,
      details: { error: validationError },
    });

    return {
      success: false,
      data: {
        elementIndex: input.elementIndex ?? 0,
        textLength: input.text?.length ?? 0,
        verification: { status: 'FAILED', reason: validationError, beforeValue: null, afterValue: null, valueChanged: false, textAppeared: false },
      },
      error: { code: 'INVALID_INPUT', message: validationError },
    };
  }

  try {
    // Pre-click observation: verify target exists and is editable
    const beforeObservation = await observeDesktop();
    const targetNode = findElementByIndex(beforeObservation.accessibilityTree, input.elementIndex);

    if (!targetNode) {
      const msg = `Element ${input.elementIndex} not found in accessibility tree`;
      await logToolExecution({
        toolName: 'desktop.type_text',
        entityType: 'Desktop',
        status: ActionStatus.FAILED,
        details: { error: msg },
      });
      return {
        success: false,
        data: {
          elementIndex: input.elementIndex,
          textLength: input.text.length,
          verification: { status: 'FAILED', reason: msg, beforeValue: null, afterValue: null, valueChanged: false, textAppeared: false },
        },
        error: { code: 'TARGET_NOT_FOUND', message: msg },
      };
    }

    // Password/security check
    if (isPasswordTarget(targetNode)) {
      const msg = 'Target appears to be a password field — typing blocked for security';
      await logToolExecution({
        toolName: 'desktop.type_text',
        entityType: 'Desktop',
        status: ActionStatus.FAILED,
        details: { error: msg, targetName: targetNode.name },
      });
      return {
        success: false,
        data: {
          elementIndex: input.elementIndex,
          textLength: input.text.length,
          verification: { status: 'FAILED', reason: msg, beforeValue: null, afterValue: null, valueChanged: false, textAppeared: false },
        },
        error: { code: 'PASSWORD_BLOCKED', message: msg },
      };
    }

    // Editable check
    if (!isEditableTarget(targetNode)) {
      const msg = `Element ${input.elementIndex} (${targetNode.controlType}: "${targetNode.name}") does not appear to be an editable text field`;
      await logToolExecution({
        toolName: 'desktop.type_text',
        entityType: 'Desktop',
        status: ActionStatus.FAILED,
        details: { error: msg, controlType: targetNode.controlType, name: targetNode.name },
      });
      return {
        success: false,
        data: {
          elementIndex: input.elementIndex,
          textLength: input.text.length,
          verification: { status: 'FAILED', reason: msg, beforeValue: targetNode.value, afterValue: null, valueChanged: false, textAppeared: false },
        },
        error: { code: 'NOT_EDITABLE', message: msg },
      };
    }

    const beforeValue = targetNode.value;

    // Execute typing
    const typeResult = await typeTextDesktop({
      elementIndex: input.elementIndex,
      text: input.text,
    });

    if (!typeResult.success || !typeResult.data) {
      await logToolExecution({
        toolName: 'desktop.type_text',
        entityType: 'Desktop',
        status: ActionStatus.FAILED,
        details: { error: typeResult.error ?? 'Type failed' },
      });
      return {
        success: false,
        data: {
          elementIndex: input.elementIndex,
          textLength: input.text.length,
          verification: { status: 'FAILED', reason: typeResult.error ?? 'Type failed', beforeValue, afterValue: null, valueChanged: false, textAppeared: false },
        },
        error: { code: 'TYPE_FAILED', message: typeResult.error ?? 'Type failed' },
      };
    }

    // Post-type observation
    const afterObservation = await observeDesktop();
    const afterTarget = findElementByIndex(afterObservation.accessibilityTree, input.elementIndex);
    const afterValue = afterTarget?.value ?? typeResult.data.afterValue;

    const verification = computeVerification(beforeValue, afterValue, input.text);

    const output: DesktopTypeTextOutput = {
      method: typeResult.data.method,
      elementIndex: input.elementIndex,
      textLength: input.text.length,
      verification,
      verificationNote: typeResult.data.verificationNote,
    };

    await logToolExecution({
      toolName: 'desktop.type_text',
      entityType: 'Desktop',
      status: verification.status === 'FAILED' ? ActionStatus.FAILED : ActionStatus.COMPLETED,
      details: {
        method: typeResult.data.method,
        elementIndex: input.elementIndex,
        textLength: input.text.length,
        verification: verification.status,
        reason: verification.reason,
      },
    });

    return { success: true, data: output };
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';

    await logToolExecution({
      toolName: 'desktop.type_text',
      entityType: 'Desktop',
      status: ActionStatus.FAILED,
      details: { error: message },
    });

    return {
      success: false,
      data: {
        elementIndex: input.elementIndex,
        textLength: input.text.length,
        verification: { status: 'FAILED', reason: message, beforeValue: null, afterValue: null, valueChanged: false, textAppeared: false },
      },
      error: { code: 'TYPE_FAILED', message },
    };
  }
}

export const desktopTypeTextTool: ToolDefinition<DesktopTypeTextInput, DesktopTypeTextOutput> = {
  name: 'desktop.type_text',
  description:
    'Type text into a desktop text field. Provide elementIndex from a desktop.get_state observation and the text to type. Requires user approval. Verifies the text appeared in the target field. Rejects password fields and non-editable targets.',
  permission: ToolPermission.EXECUTE,
  inputSchema: {
    type: 'object',
    properties: {
      elementIndex: {
        type: 'number',
        description: 'The elementIndex from a desktop.get_state accessibility tree observation (must be an editable text field)',
      },
      text: {
        type: 'string',
        description: 'The literal text to type into the field (max 4000 characters)',
      },
    },
    required: ['elementIndex', 'text'],
  },
  execute,
};
