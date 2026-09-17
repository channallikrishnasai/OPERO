import { BrainProvider, BrainMessage, BrainToolDef, BrainResponse, BrainToolCall } from '../types';
import { SessionId, TurnId, ToolCallId } from '@/lib/core/types';

interface GroqConfig {
  apiKey: string;
  model?: string;
}

export class GroqProvider implements BrainProvider {
  readonly name = 'groq';
  private apiKey: string;
  private model: string;

  constructor(config: GroqConfig) {
    this.apiKey = config.apiKey;
    this.model = config.model ?? process.env.GROQ_MODEL ?? 'llama-3.2-90b-vision-preview';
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
      throw new Error('Groq API key not configured');
    }

    const startTime = performance.now();

    const body: Record<string, unknown> = {
      model: this.model,
      messages: params.messages.map((m) => {
        const mapped: Record<string, unknown> = {
          role: m.role,
          content: m.content,
        };
        if (m.toolCallId) mapped.tool_call_id = m.toolCallId;
        if (m.toolName) mapped.name = m.toolName;
        // Include tool_calls for assistant messages (required for multi-turn tool calling)
        if (m.role === 'assistant' && m.toolCalls && m.toolCalls.length > 0) {
          mapped.tool_calls = m.toolCalls.map((tc) => ({
            id: tc.id,
            type: 'function',
            function: {
              name: tc.name,
              arguments: JSON.stringify(tc.arguments),
            },
          }));
          // Content must be null when tool_calls are present
          mapped.content = m.content ?? null;
        }
        return mapped;
      }),
      temperature: params.temperature ?? 0.3,
      max_tokens: params.maxTokens ?? 4096,
    };

    if (params.tools.length > 0) {
      body.tools = params.tools.map((t) => ({
        type: 'function',
        function: {
          name: t.name,
          description: t.description,
          parameters: t.parameters,
        },
      }));
    }

    const response = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${this.apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    });

    if (!response.ok) {
      const error = await response.text();
      throw new Error(`Groq API error: ${response.status} - ${error}`);
    }

    const data = await response.json();
    const choice = data.choices?.[0];

    const toolCalls: BrainToolCall[] = [];
    if (choice?.message?.tool_calls) {
      for (const tc of choice.message.tool_calls) {
        toolCalls.push({
          id: tc.id as ToolCallId,
          name: tc.function.name,
          arguments: JSON.parse(tc.function.arguments || '{}'),
        });
      }
    }

    return {
      content: choice?.message?.content ?? null,
      toolCalls,
      provider: this,
      latencyMs: performance.now() - startTime,
      usage: data.usage
        ? {
            promptTokens: data.usage.prompt_tokens,
            completionTokens: data.usage.completion_tokens,
            totalTokens: data.usage.total_tokens,
          }
        : undefined,
    };
  }
}
