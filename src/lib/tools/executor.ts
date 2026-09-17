import { getTool, getToolNames } from './registry';
import { registerAllTools } from './implementations';
import { checkPermission, needsApproval } from '@/lib/permissions';
import { createApproval } from '@/lib/approvals/service';

let registered = false;

function ensureRegistered(): void {
  if (!registered) {
    registerAllTools();
    registered = true;
  }
}

export interface ToolExecuteInput {
  tool: string;
  input: Record<string, unknown>;
  callId?: string;
}

export interface ToolExecuteOutput {
  success: boolean;
  data?: unknown;
  requiresApproval?: boolean;
  approvalId?: string;
  error?: {
    code: string;
    message: string;
  };
}

export async function executeTool(request: ToolExecuteInput): Promise<ToolExecuteOutput> {
  ensureRegistered();
  const callId = request.callId || `exec-${Date.now()}`;

  if (!request.tool || typeof request.tool !== 'string') {
    return {
      success: false,
      error: { code: 'MISSING_TOOL', message: 'The "tool" field is required.' },
    };
  }

  if (!request.input || typeof request.input !== 'object') {
    return {
      success: false,
      error: { code: 'MISSING_INPUT', message: 'The "input" field is required.' },
    };
  }

  const toolDef = getTool(request.tool);

  if (!toolDef) {
    return {
      success: false,
      error: {
        code: 'TOOL_NOT_FOUND',
        message: `Tool "${request.tool}" is not registered. Available tools: ${getToolNames().join(', ')}`,
      },
    };
  }

  const permissionCheck = checkPermission(toolDef.permission);

  if (!permissionCheck.allowed && !permissionCheck.requiresApproval) {
    return {
      success: false,
      error: {
        code: 'PERMISSION_DENIED',
        message: `Tool "${request.tool}" requires ${toolDef.permission} permission.`,
      },
    };
  }

  if (needsApproval(toolDef.permission)) {
    const approval = await createApproval({
      toolName: request.tool,
      toolInput: request.input,
      description: `Execute ${request.tool} with provided input`,
      riskLevel: 'Requires approval',
      callId,
    });

    return {
      success: false,
      requiresApproval: true,
      approvalId: approval.id,
    };
  }

  const result = await toolDef.execute(request.input as Record<string, unknown>);

  return {
    success: result.success,
    data: result.data,
    error: result.error,
  };
}
