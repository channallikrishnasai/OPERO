export interface ToolsExecuteRequest {
  tool: string;
  input: Record<string, unknown>;
  callId?: string;
}

export interface ToolsExecuteResponse {
  success: boolean;
  data?: unknown;
  requiresApproval?: boolean;
  approvalId?: string;
  error?: {
    code: string;
    message: string;
  };
}

export interface IpcChannels {
  'tools:execute': [ToolsExecuteRequest, ToolsExecuteResponse];
}
