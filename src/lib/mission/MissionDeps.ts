/**
 * MissionDeps production adapter — wires MissionController to real APIs.
 *
 * planNext  → POST /api/brain (BrainManager)
 * executeTool → POST /api/brain/execute (ExecutionManager + SafetyManager)
 * observe   → POST /api/brain/execute with desktop.get_state
 * verify    → lightweight outcome check based on tool result
 * emit      → caller-provided event handler
 */

import type { MissionDeps } from './MissionController';
import type { MissionAction, MissionStepRecord, MissionEvent } from './types';

export interface MissionDepsConfig {
  sessionId?: string;
  turnId?: string;
  emit: (event: MissionEvent) => void;
}

export function createProductionMissionDeps(config: MissionDepsConfig): MissionDeps {
  const { sessionId, turnId, emit } = config;
  const conversationHistory: Array<{ role: string; content: string | null; tool_calls?: unknown[]; tool_call_id?: string; name?: string }> = [];

  return {
    async planNext({ objective, history, lastObservation }) {
      // Build conversation history for brain
      const brainHistory = conversationHistory.slice(-20);

      const firstStep = history.length === 0;
      const transcript = firstStep
        ? objective
        : `Previous step completed successfully. The objective is: "${objective}". What is the next step?`;

      const response = await fetch('/api/brain', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ transcript, history: brainHistory, sessionId, turnId }),
      });

      const result = await response.json();

      if (!result.success) {
        return { action: null, failed: true, error: result.error || 'Brain reasoning failed' };
      }

      // Brain returned text only — proposes completion
      if (!result.toolCalls || result.toolCalls.length === 0) {
        return { action: null, done: true };
      }

      // Transform first tool call to MissionAction
      const tc = result.toolCalls[0];
      return {
        action: {
          tool: tc.name,
          input: tc.arguments,
          reason: `Execute ${tc.name}`,
          expectedOutcome: `${tc.name} completed successfully`,
        },
      };
    },

    async executeTool({ tool, input }) {
      const callId = `mc-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

      const response = await fetch('/api/brain/execute', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tool, input, callId, sessionId, turnId }),
      });

      const result = await response.json();

      // Store action + result in conversation history for brain context
      conversationHistory.push({
        role: 'assistant',
        content: null,
        tool_calls: [{ id: callId, type: 'function', function: { name: tool, arguments: JSON.stringify(input) } }],
      });
      conversationHistory.push({
        role: 'tool',
        tool_call_id: callId,
        content: JSON.stringify(result),
      });

      // Handle approval required
      if (result.requiresApproval) {
        return { success: false, data: result, requiresApproval: true, approvalId: result.approvalId };
      }

      return {
        success: result.success ?? false,
        data: result.data,
        error: result.error?.message,
      };
    },

    async observe() {
      try {
        const response = await fetch('/api/brain/execute', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ tool: 'desktop.get_state', input: {}, callId: `obs-${Date.now()}` }),
        });
        const result = await response.json();
        if (result.success && result.data) {
          const data = result.data as { activeWindow?: { title: string }; windowList?: Array<{ title: string }>; error?: string };
          if (data.error) return `Desktop observation error: ${data.error}`;
          const windowTitle = data.activeWindow?.title ?? 'unknown';
          const windowCount = data.windowList?.length ?? 0;
          return `Desktop: active="${windowTitle}", windows=${windowCount}`;
        }
        return 'Desktop: observation unavailable';
      } catch {
        return 'Desktop: observation failed';
      }
    },

    async verify({ tool, input, result, expectedOutcome }) {
      // Lightweight verification based on tool type and result
      const data = result as Record<string, unknown> | undefined;

      if (tool === 'desktop.launch_app') {
        const success = data?.success === true || data?.launched === true;
        return { verified: success, reason: success ? 'Launch confirmed' : 'Launch not confirmed' };
      }

      if (tool === 'desktop.type_text') {
        const verification = data?.verification as { status?: string; textAppeared?: boolean; reason?: string } | undefined;
        if (verification?.status === 'SUCCESS' || verification?.textAppeared) {
          return { verified: true, reason: 'Typed text appeared in field' };
        }
        return { verified: false, reason: verification?.reason ?? 'Text not confirmed' };
      }

      if (tool === 'desktop.click' || tool === 'desktop.double_click' || tool === 'desktop.right_click') {
        // Click success is transport-level; verification needs observation
        return { verified: true, reason: 'Click executed' };
      }

      if (tool === 'desktop.keyboard_shortcut') {
        return { verified: true, reason: 'Shortcut sent' };
      }

      if (tool === 'desktop.clipboard_read') {
        const text = data?.text as string | undefined;
        return { verified: text !== undefined, reason: text !== undefined ? `Clipboard: "${text?.slice(0, 50)}"` : 'Clipboard read failed' };
      }

      // Default: trust transport success
      const success = data?.success !== false;
      return { verified: success, reason: success ? 'Tool reported success' : 'Tool reported failure' };
    },

    emit,
  };
}
