import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { GroqProvider } from '../providers/GroqProvider';
import { GeminiProvider } from '../providers/GeminiProvider';

describe('GroqProvider Model Configuration', () => {
  const originalEnv = { ...process.env };

  afterEach(() => {
    process.env = { ...originalEnv };
  });

  it('uses llama-3.2-90b-vision-preview as default model', () => {
    const provider = new GroqProvider({ apiKey: 'test-key' });
    expect(provider['model']).toBe('llama-3.2-90b-vision-preview');
  });

  it('respects GROQ_MODEL env var', () => {
    process.env.GROQ_MODEL = 'custom-model';
    const provider = new GroqProvider({ apiKey: 'test-key' });
    expect(provider['model']).toBe('custom-model');
  });

  it('constructor config overrides env var', () => {
    process.env.GROQ_MODEL = 'env-model';
    const provider = new GroqProvider({ apiKey: 'test-key', model: 'override-model' });
    expect(provider['model']).toBe('override-model');
  });

  it('is available when API key is set', () => {
    const provider = new GroqProvider({ apiKey: 'test-key' });
    expect(provider.isAvailable).toBe(true);
  });

  it('is not available when API key is empty', () => {
    const provider = new GroqProvider({ apiKey: '' });
    expect(provider.isAvailable).toBe(false);
  });
});

describe('GeminiProvider Model Configuration', () => {
  const originalEnv = { ...process.env };

  afterEach(() => {
    process.env = { ...originalEnv };
  });

  it('uses gemini-2.5-flash as default model', () => {
    const provider = new GeminiProvider({ apiKey: 'test-key' });
    expect(provider['model']).toBe('gemini-2.5-flash');
  });

  it('respects GEMINI_MODEL env var', () => {
    process.env.GEMINI_MODEL = 'custom-gemini-model';
    const provider = new GeminiProvider({ apiKey: 'test-key' });
    expect(provider['model']).toBe('custom-gemini-model');
  });

  it('constructor config overrides env var', () => {
    process.env.GEMINI_MODEL = 'env-model';
    const provider = new GeminiProvider({ apiKey: 'test-key', model: 'override-model' });
    expect(provider['model']).toBe('override-model');
  });

  it('is available when API key is set', () => {
    const provider = new GeminiProvider({ apiKey: 'test-key' });
    expect(provider.isAvailable).toBe(true);
  });

  it('is not available when API key is empty', () => {
    const provider = new GeminiProvider({ apiKey: '' });
    expect(provider.isAvailable).toBe(false);
  });
});
