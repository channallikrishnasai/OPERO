import { BrainProvider, BrainMessage, BrainToolDef, BrainResponse, BrainManagerConfig } from './types';
import { SessionId, TurnId } from '@/lib/core/types';
import { EventBus } from '@/lib/core/events';
import { timingLogger } from '@/lib/core/timing';

export class BrainManager {
  private providers: BrainProvider[];
  private fallbackOrder: string[];

  constructor(
    private eventBus: EventBus,
    config: BrainManagerConfig
  ) {
    this.providers = config.providers.filter((p) => p.isAvailable);
    this.fallbackOrder = config.fallbackOrder ?? ['groq', 'gemini'];
  }

  get availableProviders(): BrainProvider[] {
    return this.providers;
  }

  async chat(params: {
    messages: BrainMessage[];
    tools: BrainToolDef[];
    temperature?: number;
    maxTokens?: number;
    sessionId?: SessionId;
    turnId?: TurnId;
    preferredProvider?: string;
  }): Promise<BrainResponse> {
    const orderedProviders = this.getOrderedProviders(params.preferredProvider);
    let lastError: Error | null = null;

    for (const provider of orderedProviders) {
      try {
        const startTime = performance.now();

        const response = await provider.chat(params);

        timingLogger.log({
          event: 'brain.chat',
          timestamp: performance.now(),
          sessionId: params.sessionId,
          turnId: params.turnId,
          duration: response.latencyMs,
          metadata: {
            provider: provider.name,
            latencyMs: response.latencyMs,
            hasContent: !!response.content,
            toolCallCount: response.toolCalls.length,
          },
        });

        this.eventBus.publish('brain.response', {
          sessionId: params.sessionId ?? ('unknown' as SessionId),
          turnId: params.turnId ?? ('unknown' as TurnId),
          provider: provider.name,
          hasContent: !!response.content,
          toolCallCount: response.toolCalls.length,
          latencyMs: response.latencyMs,
          timestamp: Date.now(),
        });

        return response;
      } catch (error) {
        lastError = error instanceof Error ? error : new Error(String(error));
        console.warn(`[BrainManager] Provider ${provider.name} failed:`, lastError.message);
      }
    }

    throw new Error(
      `All brain providers failed. Last error: ${lastError?.message ?? 'No providers available'}`
    );
  }

  private getOrderedProviders(preferred?: string): BrainProvider[] {
    const available = new Map(this.providers.map((p) => [p.name, p]));

    const ordered: BrainProvider[] = [];

    if (preferred && available.has(preferred)) {
      ordered.push(available.get(preferred)!);
      available.delete(preferred);
    }

    for (const name of this.fallbackOrder) {
      if (available.has(name)) {
        ordered.push(available.get(name)!);
        available.delete(name);
      }
    }

    for (const provider of available.values()) {
      ordered.push(provider);
    }

    return ordered;
  }
}
