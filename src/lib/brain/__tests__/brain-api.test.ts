import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const originalFetch = globalThis.fetch;
const originalEnv = { ...process.env };

describe('Brain API Route', () => {
  beforeEach(async () => {
    vi.restoreAllMocks();
    process.env.GROQ_API_KEY = 'test-groq-key';
    process.env.GEMINI_API_KEY = 'test-gemini-key';
    const route = await import('@/app/api/brain/route');
    route.resetBrainManagerForTesting();
  });

  afterEach(() => {
    process.env = { ...originalEnv };
  });

  it('rejects request without transcript', async () => {
    const { POST } = await import('@/app/api/brain/route');
    const req = new Request('http://localhost/api/brain', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    }) as any;

    const response = await POST(req);
    const data = await response.json();

    expect(response.status).toBe(400);
    expect(data.error).toBe('transcript is required');
  });

  it('rejects request with empty transcript', async () => {
    const { POST } = await import('@/app/api/brain/route');
    const req = new Request('http://localhost/api/brain', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ transcript: '' }),
    }) as any;

    const response = await POST(req);
    const data = await response.json();

    expect(response.status).toBe(400);
    expect(data.error).toBe('transcript is required');
  });

  it('calls Groq with correct parameters', async () => {
    const mockResponse = {
      ok: true,
      json: vi.fn().mockResolvedValue({
        choices: [{
          message: {
            content: 'Hello! How can I help?',
            tool_calls: null,
          },
        }],
      }),
    };

    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(mockResponse));

    const { POST } = await import('@/app/api/brain/route');
    const req = new Request('http://localhost/api/brain', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ transcript: 'Hello' }),
    }) as any;

    const response = await POST(req);
    const data = await response.json();

    expect(data.success).toBe(true);
    expect(data.content).toBe('Hello! How can I help?');
    expect(data.provider).toBe('groq');
    expect(data.toolCalls).toEqual([]);

    const fetchCall = (globalThis.fetch as any).mock.calls[0];
    expect(fetchCall[0]).toContain('groq.com');
    expect(fetchCall[1].body).toContain('"Hello"');
  });

  it('parses Groq tool calls correctly', async () => {
    const mockResponse = {
      ok: true,
      json: vi.fn().mockResolvedValue({
        choices: [{
          message: {
            content: null,
            tool_calls: [{
              id: 'call_123',
              function: {
                name: 'machines.list',
                arguments: '{"status":"offline"}',
              },
            }],
          },
        }],
      }),
    };

    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(mockResponse));

    const { POST } = await import('@/app/api/brain/route');
    const req = new Request('http://localhost/api/brain', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ transcript: 'Show me offline machines' }),
    }) as any;

    const response = await POST(req);
    const data = await response.json();

    expect(data.success).toBe(true);
    expect(data.toolCalls).toHaveLength(1);
    expect(data.toolCalls[0].name).toBe('machines.list');
    expect(data.toolCalls[0].arguments).toEqual({ status: 'offline' });
  });

  it('falls back to Gemini when Groq fails', async () => {
    const groqFail = {
      ok: false,
      status: 429,
      text: vi.fn().mockResolvedValue('Rate limited'),
    };

    const geminiSuccess = {
      ok: true,
      json: vi.fn().mockResolvedValue({
        candidates: [{
          content: {
            parts: [{ text: 'Gemini response' }],
          },
        }],
      }),
    };

    vi.stubGlobal('fetch', vi.fn()
      .mockResolvedValueOnce(groqFail)
      .mockResolvedValueOnce(geminiSuccess));

    const { POST } = await import('@/app/api/brain/route');
    const req = new Request('http://localhost/api/brain', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ transcript: 'Hello' }),
    }) as any;

    const response = await POST(req);
    const data = await response.json();

    expect(data.success).toBe(true);
    expect(data.content).toBe('Gemini response');
    expect(data.provider).toBe('gemini');
  });

  it('returns error when all providers fail', async () => {
    const failResponse = {
      ok: false,
      status: 500,
      text: vi.fn().mockResolvedValue('Server error'),
    };

    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(failResponse));

    const { POST } = await import('@/app/api/brain/route');
    const req = new Request('http://localhost/api/brain', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ transcript: 'Hello' }),
    }) as any;

    const response = await POST(req);
    const data = await response.json();

    expect(response.status).toBe(500);
    expect(data.success).toBe(false);
  });

  it('includes conversation history in request', async () => {
    const mockResponse = {
      ok: true,
      json: vi.fn().mockResolvedValue({
        choices: [{ message: { content: 'Response', tool_calls: null } }],
      }),
    };

    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(mockResponse));

    const { POST } = await import('@/app/api/brain/route');
    const history = [
      { role: 'user', content: 'Previous question' },
      { role: 'assistant', content: 'Previous answer' },
    ];
    const req = new Request('http://localhost/api/brain', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ transcript: 'Follow up', history }),
    }) as any;

    await POST(req);

    const fetchBody = JSON.parse((globalThis.fetch as any).mock.calls[0][1].body);
    expect(fetchBody.messages).toHaveLength(4);
    expect(fetchBody.messages[1]).toEqual({ role: 'user', content: 'Previous question' });
    expect(fetchBody.messages[3]).toEqual({ role: 'user', content: 'Follow up' });
  });
});
