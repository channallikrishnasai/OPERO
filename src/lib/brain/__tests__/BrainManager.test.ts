import { describe, it, expect, vi, beforeEach } from 'vitest';
import { EventBus } from '@/lib/core/events';
import { BrainManager } from '../BrainManager';
import { BrainProvider, BrainMessage, BrainToolDef, BrainResponse } from '../types';

function createMockProvider(name: string, available = true): BrainProvider {
  return {
    name,
    isAvailable: available,
    chat: vi.fn().mockResolvedValue({
      content: `Response from ${name}`,
      toolCalls: [],
      provider: { name, isAvailable: true, chat: vi.fn() } as BrainProvider,
      latencyMs: 50,
      usage: { promptTokens: 100, completionTokens: 50, totalTokens: 150 },
    } as BrainResponse),
  };
}

describe('BrainManager', () => {
  let bus: EventBus;

  beforeEach(() => {
    bus = new EventBus();
  });

  it('uses first available provider', async () => {
    const groq = createMockProvider('groq');
    const gemini = createMockProvider('gemini');

    const manager = new BrainManager(bus, {
      providers: [groq, gemini],
      fallbackOrder: ['groq', 'gemini'],
    });

    const result = await manager.chat({
      messages: [{ role: 'user', content: 'hello' }],
      tools: [],
    });

    expect(result.content).toBe('Response from groq');
    expect(groq.chat).toHaveBeenCalledOnce();
    expect(gemini.chat).not.toHaveBeenCalled();
  });

  it('falls back to second provider when first fails', async () => {
    const groq = createMockProvider('groq');
    (groq.chat as ReturnType<typeof vi.fn>).mockRejectedValue(new Error('API error'));

    const gemini = createMockProvider('gemini');

    const manager = new BrainManager(bus, {
      providers: [groq, gemini],
      fallbackOrder: ['groq', 'gemini'],
    });

    const result = await manager.chat({
      messages: [{ role: 'user', content: 'hello' }],
      tools: [],
    });

    expect(result.content).toBe('Response from gemini');
    expect(groq.chat).toHaveBeenCalledOnce();
    expect(gemini.chat).toHaveBeenCalledOnce();
  });

  it('throws when all providers fail', async () => {
    const groq = createMockProvider('groq');
    (groq.chat as ReturnType<typeof vi.fn>).mockRejectedValue(new Error('API error'));

    const gemini = createMockProvider('gemini');
    (gemini.chat as ReturnType<typeof vi.fn>).mockRejectedValue(new Error('API error'));

    const manager = new BrainManager(bus, {
      providers: [groq, gemini],
      fallbackOrder: ['groq', 'gemini'],
    });

    await expect(
      manager.chat({
        messages: [{ role: 'user', content: 'hello' }],
        tools: [],
      })
    ).rejects.toThrow('All brain providers failed');
  });

  it('respects preferred provider', async () => {
    const groq = createMockProvider('groq');
    const gemini = createMockProvider('gemini');

    const manager = new BrainManager(bus, {
      providers: [groq, gemini],
      fallbackOrder: ['groq', 'gemini'],
    });

    const result = await manager.chat({
      messages: [{ role: 'user', content: 'hello' }],
      tools: [],
      preferredProvider: 'gemini',
    });

    expect(result.content).toBe('Response from gemini');
    expect(gemini.chat).toHaveBeenCalledOnce();
    expect(groq.chat).not.toHaveBeenCalled();
  });

  it('skips unavailable providers', async () => {
    const groq = createMockProvider('groq', false);
    const gemini = createMockProvider('gemini');

    const manager = new BrainManager(bus, {
      providers: [groq, gemini],
      fallbackOrder: ['groq', 'gemini'],
    });

    const result = await manager.chat({
      messages: [{ role: 'user', content: 'hello' }],
      tools: [],
    });

    expect(result.content).toBe('Response from gemini');
  });

  it('publishes brain.response event', async () => {
    const handler = vi.fn();
    bus.subscribe('brain.response', handler);

    const groq = createMockProvider('groq');
    const manager = new BrainManager(bus, {
      providers: [groq],
      fallbackOrder: ['groq'],
    });

    await manager.chat({
      messages: [{ role: 'user', content: 'hello' }],
      tools: [],
    });

    expect(handler).toHaveBeenCalledOnce();
    expect(handler).toHaveBeenCalledWith(
      expect.objectContaining({
        provider: 'groq',
        hasContent: true,
        toolCallCount: 0,
      })
    );
  });

  it('returns available providers', () => {
    const groq = createMockProvider('groq');
    const gemini = createMockProvider('gemini', false);

    const manager = new BrainManager(bus, {
      providers: [groq, gemini],
      fallbackOrder: ['groq', 'gemini'],
    });

    expect(manager.availableProviders).toHaveLength(1);
    expect(manager.availableProviders[0].name).toBe('groq');
  });
});
