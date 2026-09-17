import { describe, it, expect, vi, beforeEach } from 'vitest';
import { EventBus } from '@/lib/core/events';
import { VerificationManager } from '../VerificationManager';
import { VerificationCheck, VerificationContext, VerificationResult } from '../types';
import { SessionId, TurnId, ToolCallId } from '@/lib/core/types';

function createMockCheck(
  name: string,
  result: VerificationResult = { success: true, verified: true }
): VerificationCheck {
  return {
    name,
    description: `Mock check: ${name}`,
    check: vi.fn().mockResolvedValue(result),
  };
}

describe('VerificationManager', () => {
  let bus: EventBus;

  beforeEach(() => {
    bus = new EventBus();
  });

  it('passes when no checks are applicable', async () => {
    const manager = new VerificationManager(bus, { checks: [] });

    const result = await manager.verify(
      's1' as SessionId,
      't1' as TurnId,
      'c1' as ToolCallId,
      'browser.open',
      { url: 'https://example.com' },
      { url: 'https://example.com', title: 'Example' }
    );

    expect(result.success).toBe(true);
    expect(result.verified).toBe(true);
  });

  it('passes when all checks pass', async () => {
    const check = createMockCheck('browser.verify');
    const manager = new VerificationManager(bus, { checks: [check] });

    const result = await manager.verify(
      's1' as SessionId,
      't1' as TurnId,
      'c1' as ToolCallId,
      'browser.open',
      { url: 'https://example.com' },
      { url: 'https://example.com', title: 'Example' }
    );

    expect(result.success).toBe(true);
    expect(result.verified).toBe(true);
    expect(check.check).toHaveBeenCalledOnce();
  });

  it('fails when any check fails', async () => {
    const check = createMockCheck('browser.verify', {
      success: false,
      verified: false,
      reason: 'Page did not load',
    });
    const manager = new VerificationManager(bus, { checks: [check] });

    const result = await manager.verify(
      's1' as SessionId,
      't1' as TurnId,
      'c1' as ToolCallId,
      'browser.open',
      { url: 'https://example.com' },
      { url: '', title: '' }
    );

    expect(result.success).toBe(false);
    expect(result.verified).toBe(false);
    expect(result.reason).toBe('Page did not load');
  });

  it('publishes verification.started event', async () => {
    const handler = vi.fn();
    bus.subscribe('verification.started', handler);

    const manager = new VerificationManager(bus, { checks: [] });

    await manager.verify(
      's1' as SessionId,
      't1' as TurnId,
      'c1' as ToolCallId,
      'browser.open',
      { url: 'https://example.com' },
      { url: 'https://example.com', title: 'Example' }
    );

    expect(handler).toHaveBeenCalledOnce();
    expect(handler).toHaveBeenCalledWith(
      expect.objectContaining({ callId: 'c1', sessionId: 's1', turnId: 't1' })
    );
  });

  it('publishes verification.completed event on success', async () => {
    const handler = vi.fn();
    bus.subscribe('verification.completed', handler);

    const manager = new VerificationManager(bus, { checks: [] });

    await manager.verify(
      's1' as SessionId,
      't1' as TurnId,
      'c1' as ToolCallId,
      'browser.open',
      { url: 'https://example.com' },
      { url: 'https://example.com', title: 'Example' }
    );

    expect(handler).toHaveBeenCalledOnce();
    expect(handler).toHaveBeenCalledWith(
      expect.objectContaining({ success: true })
    );
  });

  it('publishes verification.failed event on failure', async () => {
    const handler = vi.fn();
    bus.subscribe('verification.failed', handler);

    const check = createMockCheck('browser.verify', {
      success: false,
      verified: false,
      reason: 'Verification failed',
    });
    const manager = new VerificationManager(bus, { checks: [check] });

    await manager.verify(
      's1' as SessionId,
      't1' as TurnId,
      'c1' as ToolCallId,
      'browser.open',
      { url: 'https://example.com' },
      { url: '', title: '' }
    );

    expect(handler).toHaveBeenCalledOnce();
    expect(handler).toHaveBeenCalledWith(
      expect.objectContaining({ reason: 'Verification failed' })
    );
  });

  it('handles check timeout', async () => {
    const check: VerificationCheck = {
      name: 'slow.check',
      description: 'Slow check',
      check: () => new Promise((resolve) => setTimeout(() => resolve({ success: true, verified: true }), 10000)),
    };

    const manager = new VerificationManager(bus, { checks: [check], timeoutMs: 50 });

    const result = await manager.verify(
      's1' as SessionId,
      't1' as TurnId,
      'c1' as ToolCallId,
      'browser.open',
      { url: 'https://example.com' },
      { url: 'https://example.com', title: 'Example' }
    );

    expect(result.success).toBe(false);
    expect(result.reason).toContain('timed out');
  });

  it('handles check error', async () => {
    const check: VerificationCheck = {
      name: 'error.check',
      description: 'Error check',
      check: () => Promise.reject(new Error('Check crashed')),
    };

    const manager = new VerificationManager(bus, { checks: [check] });

    const result = await manager.verify(
      's1' as SessionId,
      't1' as TurnId,
      'c1' as ToolCallId,
      'browser.open',
      { url: 'https://example.com' },
      { url: 'https://example.com', title: 'Example' }
    );

    expect(result.success).toBe(false);
    expect(result.reason).toContain('Check crashed');
  });

  it('runs multiple checks in sequence', async () => {
    const check1 = createMockCheck('browser.verify');
    const check2 = createMockCheck('browser.verify');
    const manager = new VerificationManager(bus, { checks: [check1, check2] });

    await manager.verify(
      's1' as SessionId,
      't1' as TurnId,
      'c1' as ToolCallId,
      'browser.open',
      { url: 'https://example.com' },
      { url: 'https://example.com', title: 'Example' }
    );

    expect(check1.check).toHaveBeenCalledOnce();
    expect(check2.check).toHaveBeenCalledOnce();
  });
});
