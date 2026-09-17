import { describe, it, expect, vi, beforeEach } from 'vitest';
import { EventBus } from '@/lib/core/events';
import { BrainManager } from '../BrainManager';
import { BrainProvider, BrainResponse } from '../types';

function createMockProvider(
  name: string,
  available: boolean,
  shouldFail = false
): BrainProvider {
  return {
    name,
    isAvailable: available,
    chat: vi.fn().mockImplementation(() => {
      if (shouldFail) {
        return Promise.reject(new Error(`${name} API error`));
      }
      return Promise.resolve({
        content: `Response from ${name}`,
        toolCalls: [],
        provider: { name, isAvailable: true, chat: vi.fn() } as BrainProvider,
        latencyMs: 50,
        usage: { promptTokens: 100, completionTokens: 50, totalTokens: 150 },
      } as BrainResponse);
    }),
  };
}

describe('Provider Fallback Integration', () => {
  let bus: EventBus;

  beforeEach(() => {
    bus = new EventBus();
  });

  it('uses primary provider when available', async () => {
    const groq = createMockProvider('groq', true);
    const gemini = createMockProvider('gemini', true);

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

  it('falls back to secondary when primary fails', async () => {
    const groq = createMockProvider('groq', true, true);
    const gemini = createMockProvider('gemini', true);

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

  it('skips unavailable providers', async () => {
    const groq = createMockProvider('groq', false);
    const gemini = createMockProvider('gemini', true);

    const manager = new BrainManager(bus, {
      providers: [groq, gemini],
      fallbackOrder: ['groq', 'gemini'],
    });

    const result = await manager.chat({
      messages: [{ role: 'user', content: 'hello' }],
      tools: [],
    });

    expect(result.content).toBe('Response from gemini');
    expect(groq.chat).not.toHaveBeenCalled();
    expect(gemini.chat).toHaveBeenCalledOnce();
  });

  it('throws when all providers fail', async () => {
    const groq = createMockProvider('groq', true, true);
    const gemini = createMockProvider('gemini', true, true);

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
    const groq = createMockProvider('groq', true);
    const gemini = createMockProvider('gemini', true);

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

  it('falls back when preferred provider fails', async () => {
    const groq = createMockProvider('groq', true);
    const gemini = createMockProvider('gemini', true, true);

    const manager = new BrainManager(bus, {
      providers: [groq, gemini],
      fallbackOrder: ['groq', 'gemini'],
    });

    const result = await manager.chat({
      messages: [{ role: 'user', content: 'hello' }],
      tools: [],
      preferredProvider: 'gemini',
    });

    expect(result.content).toBe('Response from groq');
    expect(gemini.chat).toHaveBeenCalledOnce();
    expect(groq.chat).toHaveBeenCalledOnce();
  });

  it('publishes brain.response events for each attempt', async () => {
    const handler = vi.fn();
    bus.subscribe('brain.response', handler);

    const groq = createMockProvider('groq', true, true);
    const gemini = createMockProvider('gemini', true);

    const manager = new BrainManager(bus, {
      providers: [groq, gemini],
      fallbackOrder: ['groq', 'gemini'],
    });

    await manager.chat({
      messages: [{ role: 'user', content: 'hello' }],
      tools: [],
    });

    expect(handler).toHaveBeenCalledTimes(1);
    expect(handler).toHaveBeenCalledWith(
      expect.objectContaining({ provider: 'gemini' })
    );
  });

  it('returns available providers list', () => {
    const groq = createMockProvider('groq', true);
    const gemini = createMockProvider('gemini', false);
    const openai = createMockProvider('openai', true);

    const manager = new BrainManager(bus, {
      providers: [groq, gemini, openai],
      fallbackOrder: ['groq', 'gemini', 'openai'],
    });

    expect(manager.availableProviders).toHaveLength(2);
    expect(manager.availableProviders.map((p) => p.name)).toEqual(['groq', 'openai']);
  });
});
