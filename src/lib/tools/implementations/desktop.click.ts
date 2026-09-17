import { ToolDefinition, ToolPermission, ToolResult } from '../types';
import { logToolExecution } from '../logger';
import { ActionStatus } from '@prisma/client';
import { clickDesktop, observeDesktop } from '@/lib/desktop/runtime';
import type { ClickResult, ClickVerification, DesktopObservation, AccessibilityNode } from '@/lib/desktop/protocol';

interface DesktopClickInput {
  elementIndex?: number;
  x?: number;
  y?: number;
}

interface DesktopClickOutput extends ClickResult {
  verification: ClickVerification;
}

function validateInput(input: DesktopClickInput): string | null {
  const hasElement = typeof input.elementIndex === 'number' && input.elementIndex > 0;
  const hasCoords = typeof input.x === 'number' && typeof input.y === 'number';

  if (!hasElement && !hasCoords) {
    return 'Provide elementIndex (positive integer) or x,y screen coordinates';
  }

  if (hasElement && input.elementIndex! > 10000) {
    return 'elementIndex out of reasonable range (1-10000)';
  }

  if (hasCoords) {
    if (input.x! < 0 || input.y! < 0 || input.x! > 10000 || input.y! > 10000) {
      return 'Coordinates out of bounds (0-10000)';
    }
  }

  if (hasElement && hasCoords) {
    return 'Provide either elementIndex or coordinates, not both';
  }

  return null;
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

function getWindowTitles(obs: DesktopObservation): string[] {
  return obs.windowList.map((w) => w.title).sort();
}

function shallowEqual(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

function computeVerification(
  before: DesktopObservation,
  after: DesktopObservation,
  targetIndex: number | undefined,
  method: string,
): ClickVerification {
  const beforeFocused = before.focusedElement;
  const afterFocused = after.focusedElement;

  // 1. Focused element changed
  const focusedChanged =
    (beforeFocused?.elementIndex ?? -1) !== (afterFocused?.elementIndex ?? -2) ||
    (beforeFocused?.controlType ?? '') !== (afterFocused?.controlType ?? '') ||
    (beforeFocused?.name ?? '') !== (afterFocused?.name ?? '');

  // 2. Active window changed
  const windowChanged =
    (before.activeWindow?.title ?? '') !== (after.activeWindow?.title ?? '') ||
    (before.activeWindow?.hwnd ?? 0) !== (after.activeWindow?.hwnd ?? 0);

  // 3. Target element state changed (elementIndex click only)
  let targetChanged = false;
  let beforeTarget: { name: string; value: string | null; states: string[] } | null = null;
  let afterTarget: { name: string; value: string | null; states: string[] } | null = null;

  if (targetIndex !== undefined) {
    const beforeEl = findElementByIndex(before.accessibilityTree, targetIndex);
    const afterEl = findElementByIndex(after.accessibilityTree, targetIndex);

    if (beforeEl) {
      beforeTarget = { name: beforeEl.name, value: beforeEl.value, states: [...beforeEl.states] };
    }
    if (afterEl) {
      afterTarget = { name: afterEl.name, value: afterEl.value, states: [...afterEl.states] };
    }

    if (beforeEl && afterEl) {
      targetChanged =
        beforeEl.value !== afterEl.value ||
        beforeEl.name !== afterEl.name ||
        JSON.stringify(beforeEl.states) !== JSON.stringify(afterEl.states);
    } else if (beforeEl && !afterEl) {
      // Element disappeared after click — meaningful change
      targetChanged = true;
    }
  }

  // 4. Window list changed
  const beforeTitles = getWindowTitles(before);
  const afterTitles = getWindowTitles(after);
  const treeChanged = !shallowEqual(beforeTitles, afterTitles);

  // 5. Determine status
  const anyChange = focusedChanged || windowChanged || targetChanged || treeChanged;

  let status: 'SUCCESS' | 'UNCERTAIN' | 'FAILED';
  let reason: string;

  if (anyChange) {
    status = 'SUCCESS';
    const changes: string[] = [];
    if (focusedChanged) changes.push('focused element changed');
    if (windowChanged) changes.push('active window changed');
    if (targetChanged) changes.push('target element state changed');
    if (treeChanged) changes.push('window list changed');
    reason = `UI changed: ${changes.join(', ')}`;
  } else {
    status = 'UNCERTAIN';
    if (method === 'coordinate') {
      reason = 'No observable UI change detected; coordinate click may have hit empty space or same-state element';
    } else {
      reason = 'No observable UI change detected; element may have been activated without visible state change';
    }
  }

  return {
    status,
    reason,
    focusedChanged,
    targetChanged,
    windowChanged,
    treeChanged,
    beforeFocused,
    afterFocused,
    beforeTarget,
    afterTarget,
  };
}

async function execute(input: DesktopClickInput): Promise<ToolResult<DesktopClickOutput>> {
  const validationError = validateInput(input);
  if (validationError) {
    await logToolExecution({
      toolName: 'desktop.click',
      entityType: 'Desktop',
      status: ActionStatus.FAILED,
      details: { error: validationError },
    });

    return {
      success: false,
      data: {
        method: 'coordinate',
        changed: false,
        verification: { status: 'FAILED', reason: validationError, focusedChanged: false, targetChanged: false, windowChanged: false, treeChanged: false },
      },
      error: { code: 'INVALID_INPUT', message: validationError },
    };
  }

  try {
    const beforeObservation = await observeDesktop();

    const clickResult = await clickDesktop({
      elementIndex: input.elementIndex,
      x: input.x,
      y: input.y,
    });

    if (!clickResult.success || !clickResult.data) {
      await logToolExecution({
        toolName: 'desktop.click',
        entityType: 'Desktop',
        status: ActionStatus.FAILED,
        details: { error: clickResult.error ?? 'Click failed' },
      });

      return {
        success: false,
        data: {
          method: 'coordinate',
          changed: false,
          verification: { status: 'FAILED', reason: clickResult.error ?? 'Click failed', focusedChanged: false, targetChanged: false, windowChanged: false, treeChanged: false },
        },
        error: { code: 'CLICK_FAILED', message: clickResult.error ?? 'Click failed' },
      };
    }

    const afterObservation = await observeDesktop();

    const verification = computeVerification(
      beforeObservation,
      afterObservation,
      input.elementIndex,
      clickResult.data.method,
    );

    const output: DesktopClickOutput = {
      ...clickResult.data,
      changed: verification.status === 'SUCCESS',
      verification,
    };

    await logToolExecution({
      toolName: 'desktop.click',
      entityType: 'Desktop',
      status: verification.status === 'FAILED' ? ActionStatus.FAILED : ActionStatus.COMPLETED,
      details: {
        method: clickResult.data.method,
        elementIndex: input.elementIndex,
        x: input.x,
        y: input.y,
        verification: verification.status,
        reason: verification.reason,
      },
    });

    return { success: true, data: output };
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';

    await logToolExecution({
      toolName: 'desktop.click',
      entityType: 'Desktop',
      status: ActionStatus.FAILED,
      details: { error: message },
    });

    return {
      success: false,
      data: {
        method: 'coordinate',
        changed: false,
        verification: { status: 'FAILED', reason: message, focusedChanged: false, targetChanged: false, windowChanged: false, treeChanged: false },
      },
      error: { code: 'CLICK_FAILED', message },
    };
  }
}

export const desktopClickTool: ToolDefinition<DesktopClickInput, DesktopClickOutput> = {
  name: 'desktop.click',
  description:
    'Click a desktop UI element. Provide elementIndex from a desktop.get_state observation (preferred) or x,y screen coordinates. Requires user approval before execution. Performs a fresh desktop observation before and after clicking, comparing focused element, target state, active window, and window list to determine whether the click produced a meaningful UI change.',
  permission: ToolPermission.EXECUTE,
  inputSchema: {
    type: 'object',
    properties: {
      elementIndex: {
        type: 'number',
        description: 'The elementIndex from a desktop.get_state accessibility tree observation (preferred targeting method)',
      },
      x: {
        type: 'number',
        description: 'X screen coordinate in pixels (fallback when elementIndex is unavailable)',
      },
      y: {
        type: 'number',
        description: 'Y screen coordinate in pixels (fallback when elementIndex is unavailable)',
      },
    },
  },
  execute,
};
