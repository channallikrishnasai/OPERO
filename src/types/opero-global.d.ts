interface OperoRuntime {
  version: () => Promise<string>;
  platform: () => Promise<string>;
}

interface ToolsExecuteRequest {
  tool: string;
  input: Record<string, unknown>;
  callId?: string;
}

interface ToolsExecuteResponse {
  success: boolean;
  data?: unknown;
  requiresApproval?: boolean;
  approvalId?: string;
  action?: string;
  description?: string;
  riskLevel?: string;
  error?: {
    code: string;
    message: string;
  };
}

interface OperoTools {
  execute: (request: ToolsExecuteRequest) => Promise<ToolsExecuteResponse>;
}

interface Opero {
  runtime: OperoRuntime;
  tools: OperoTools;
}

declare global {
  interface Window {
    opero?: Opero;
  }
}

export {};
