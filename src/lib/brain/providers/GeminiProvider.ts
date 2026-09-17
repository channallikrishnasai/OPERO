import { BrainProvider, BrainMessage, BrainToolDef, BrainResponse, BrainToolCall } from '../types';
import { SessionId, TurnId, ToolCallId } from '@/lib/core/types';

interface GeminiConfig {
  apiKey: string;
  model?: string;
}

export class GeminiProvider implements BrainProvider {
  readonly name = 'gemini';
  private apiKey: string;
  private model: string;

  constructor(config: GeminiConfig) {
    this.apiKey = config.apiKey;
    this.model = config.model ?? process.env.GEMINI_MODEL ?? 'gemini-2.5-flash';
  }

  get isAvailable(): boolean {
    return !!this.apiKey;
  }

  async chat(params: {
    messages: BrainMessage[];
    tools: BrainToolDef[];
    temperature?: number;
    maxTokens?: number;
    sessionId?: SessionId;
    turnId?: TurnId;
  }): Promise<BrainResponse> {
    if (!this.isAvailable) {
      throw new Error('Gemini API key not configured');
    }

    const startTime = performance.now();

    const contents = this.convertMessages(params.messages);
    const tools = this.convertTools(params.tools);

    const body: Record<string, unknown> = {
      contents,
      generationConfig: {
        temperature: params.temperature ?? 0.3,
        maxOutputTokens: params.maxTokens ?? 4096,
      },
    };

    if (tools.length > 0) {
      body.tools = tools;
    }

    const url = `https://generativelanguage.googleapis.com/v1beta/models/${this.model}:generateContent?key=${this.apiKey}`;

    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });

    if (!response.ok) {
      const error = await response.text();
      throw new Error(`Gemini API error: ${response.status} - ${error}`);
    }

    const data = await response.json();
    const candidate = data.candidates?.[0];

    const toolCalls: BrainToolCall[] = [];
    let content: string | null = null;

    if (candidate?.content?.parts) {
      for (const part of candidate.content.parts) {
        if (part.functionCall) {
          toolCalls.push({
            id: `gemini-${Date.now()}-${toolCalls.length}` as ToolCallId,
            name: part.functionCall.name,
            arguments: part.functionCall.args || {},
          });
        } else if (part.text) {
          content = (content || '') + part.text;
        }
      }
    }

    return {
      content,
      toolCalls,
      provider: this,
      latencyMs: performance.now() - startTime,
      usage: data.usageMetadata
        ? {
            promptTokens: data.usageMetadata.promptTokenCount ?? 0,
            completionTokens: data.usageMetadata.candidatesTokenCount ?? 0,
            totalTokens: data.usageMetadata.totalTokenCount ?? 0,
          }
        : undefined,
    };
  }

  private convertMessages(messages: BrainMessage[]): Array<{
    role: string;
    parts: Array<{ text: string }>;
  }> {
    const contents: Array<{ role: string; parts: Array<{ text: string }> }> = [];

    for (const msg of messages) {
      if (msg.role === 'system') {
        contents.push({
          role: 'user',
          parts: [{ text: `[System] ${msg.content}` }],
        });
      } else if (msg.role === 'tool') {
        const toolContent = msg.content || '(empty result)';
        const toolName = msg.toolName || 'unknown';
        contents.push({
          role: 'user',
          parts: [{ text: `[Tool Result: ${toolName}] ${toolContent}` }],
        });
      } else if (msg.role === 'assistant') {
        // Assistant messages with tool_calls need special handling
        if (msg.toolCalls && msg.toolCalls.length > 0) {
          // Convert tool calls to text representation
          const toolCallText = msg.toolCalls.map(tc => `[Calling tool: ${tc.name}(${JSON.stringify(tc.arguments)})]`).join('\n');
          const text = msg.content ? `${msg.content}\n${toolCallText}` : toolCallText;
          contents.push({
            role: 'model',
            parts: [{ text }],
          });
        } else {
          contents.push({
            role: 'model',
            parts: [{ text: msg.content || '(no content)' }],
          });
        }
      } else {
        const text = msg.content || '(empty message)';
        contents.push({
          role: 'user',
          parts: [{ text }],
        });
      }
    }

    return contents;
  }

  private convertTools(tools: BrainToolDef[]): Array<{
    functionDeclarations: Array<{
      name: string;
      description: string;
      parameters: Record<string, unknown>;
    }>;
  }> {
    if (tools.length === 0) return [];

    return [
      {
        functionDeclarations: tools.map((t) => ({
          name: t.name,
          description: t.description,
          parameters: t.parameters,
        })),
      },
    ];
  }
}
