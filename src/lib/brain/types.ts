import { SessionId, TurnId, ToolCallId } from '@/lib/core/types';

export interface BrainMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string | null;
  toolCallId?: ToolCallId;
  toolName?: string;
  toolCalls?: BrainToolCall[];
}

export interface BrainToolCall {
  id: ToolCallId;
  name: string;
  arguments: Record<string, unknown>;
}

export interface BrainResponse {
  content: string | null;
  toolCalls: BrainToolCall[];
  provider: BrainProvider;
  latencyMs: number;
  usage?: {
    promptTokens: number;
    completionTokens: number;
    totalTokens: number;
  };
}

export interface BrainProvider {
  readonly name: string;
  readonly isAvailable: boolean;

  chat(params: {
    messages: BrainMessage[];
    tools: BrainToolDef[];
    temperature?: number;
    maxTokens?: number;
    sessionId?: SessionId;
    turnId?: TurnId;
  }): Promise<BrainResponse>;
}

export interface BrainToolDef {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
}

export interface BrainManagerConfig {
  providers: BrainProvider[];
  fallbackOrder?: string[];
}
