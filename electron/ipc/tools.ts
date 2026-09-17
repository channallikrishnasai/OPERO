import { ipcMain } from 'electron';
import { executeTool } from '../../src/lib/tools/executor';
import type { ToolExecuteInput } from '../../src/lib/tools/executor';
import type { ToolsExecuteResponse } from './types';

export function registerToolsIpc(): void {
  console.log('[OPERO IPC] Registering tools:execute handler (DIRECT execution)');

  ipcMain.handle(
    'tools:execute',
    async (_event, request: ToolExecuteInput): Promise<ToolsExecuteResponse> => {
      const callId = request.callId || `ipc-${Date.now()}`;
      console.log(`[OPERO IPC][direct][${callId}] received: tool=${request.tool}`);

      try {
        console.log(`[OPERO IPC][direct][${callId}] execution start`);
        const result = await executeTool({
          tool: request.tool,
          input: request.input,
          callId,
        });
        console.log(`[OPERO IPC][direct][${callId}] execution done: success=${result.success}`);

        return {
          success: result.success,
          data: result.data,
          requiresApproval: result.requiresApproval,
          approvalId: result.approvalId,
          error: result.error,
        };
      } catch (error) {
        console.error(`[OPERO IPC][direct][${callId}] ERROR:`, error);
        return {
          success: false,
          error: {
            code: 'INTERNAL_ERROR',
            message: error instanceof Error ? error.message : 'Unknown error',
          },
        };
      }
    }
  );

  console.log('[OPERO IPC] tools:execute handler registered (DIRECT)');
}
