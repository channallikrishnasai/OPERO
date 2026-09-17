import { describe, it, expect, vi, beforeEach } from 'vitest';
import { EventBus } from '@/lib/core/events';
import { ExecutionManager } from '../ExecutionManager';
import { SessionId, TurnId, ToolCallId } from '@/lib/core/types';

type ToolExecutor = (toolName: string, input: Record<string, unknown>) => Promise<unknown>;

describe('ExecutionManager', () => {
  let bus: EventBus;
  let mockExecutor: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    bus = new EventBus();
    mockExecutor = vi.fn().mockResolvedValue({ success: true, data: 'test' });
  });

  it('executes tool successfully', async () => {
    const manager = new ExecutionManager(bus, mockExecutor as ToolExecutor);

    const result = await manager.execute({
      sessionId: 's1' as SessionId,
      turnId: 't1' as TurnId,
      callId: 'c1' as ToolCallId,
      toolName: 'machines.list',
      input: {},
    });

    expect(result.success).toBe(true);
    expect(result.data).toEqual({ success: true, data: 'test' });
    expect(mockExecutor).toHaveBeenCalledWith('machines.list', {});
  });

  it('publishes tool.started event', async () => {
    const handler = vi.fn();
    bus.subscribe('tool.started', handler);

    const manager = new ExecutionManager(bus, mockExecutor as ToolExecutor);

    await manager.execute({
      sessionId: 's1' as SessionId,
      turnId: 't1' as TurnId,
      callId: 'c1' as ToolCallId,
      toolName: 'machines.list',
      input: {},
    });

    expect(handler).toHaveBeenCalledOnce();
    expect(handler).toHaveBeenCalledWith(
      expect.objectContaining({ toolName: 'machines.list', callId: 'c1' })
    );
  });

  it('publishes tool.completed event on success', async () => {
    const handler = vi.fn();
    bus.subscribe('tool.completed', handler);

    const manager = new ExecutionManager(bus, mockExecutor as ToolExecutor);

    await manager.execute({
      sessionId: 's1' as SessionId,
      turnId: 't1' as TurnId,
      callId: 'c1' as ToolCallId,
      toolName: 'machines.list',
      input: {},
    });

    expect(handler).toHaveBeenCalledOnce();
    expect(handler).toHaveBeenCalledWith(
      expect.objectContaining({ toolName: 'machines.list', success: true })
    );
  });

  it('publishes tool.failed event on error', async () => {
    mockExecutor.mockRejectedValue(new Error('Tool failed'));

    const handler = vi.fn();
    bus.subscribe('tool.failed', handler);

    const manager = new ExecutionManager(bus, mockExecutor as ToolExecutor, {
      maxRetries: 0,
      retryDelayMs: 10,
    });

    await manager.execute({
      sessionId: 's1' as SessionId,
      turnId: 't1' as TurnId,
      callId: 'c1' as ToolCallId,
      toolName: 'machines.list',
      input: {},
    });

    expect(handler).toHaveBeenCalledOnce();
    expect(handler).toHaveBeenCalledWith(
      expect.objectContaining({ toolName: 'machines.list', error: 'Tool failed' })
    );
  });

  it('retries on failure', async () => {
    mockExecutor
      .mockRejectedValueOnce(new Error('Temporary error'))
      .mockResolvedValueOnce({ success: true });

    const manager = new ExecutionManager(bus, mockExecutor as ToolExecutor, { retryDelayMs: 10 });

    const result = await manager.execute({
      sessionId: 's1' as SessionId,
      turnId: 't1' as TurnId,
      callId: 'c1' as ToolCallId,
      toolName: 'machines.list',
      input: {},
    });

    expect(result.success).toBe(true);
    expect(mockExecutor).toHaveBeenCalledTimes(2);
  });

  it('respects max retries', async () => {
    mockExecutor.mockRejectedValue(new Error('Persistent error'));

    const manager = new ExecutionManager(bus, mockExecutor as ToolExecutor, {
      maxRetries: 1,
      retryDelayMs: 10,
    });

    const result = await manager.execute({
      sessionId: 's1' as SessionId,
      turnId: 't1' as TurnId,
      callId: 'c1' as ToolCallId,
      toolName: 'machines.list',
      input: {},
    });

    expect(result.success).toBe(false);
    expect(result.error).toEqual({ code: 'RETRY_EXHAUSTED', message: 'Persistent error' });
    expect(mockExecutor).toHaveBeenCalledTimes(2);
  });

  it('handles timeout', async () => {
    mockExecutor.mockImplementation(() => new Promise((resolve) => setTimeout(resolve, 1000)));

    const manager = new ExecutionManager(bus, mockExecutor as ToolExecutor, { timeoutMs: 50 });

    const result = await manager.execute({
      sessionId: 's1' as SessionId,
      turnId: 't1' as TurnId,
      callId: 'c1' as ToolCallId,
      toolName: 'machines.list',
      input: {},
    });

    expect(result.success).toBe(false);
    expect(result.error?.message).toContain('timed out');
  });

  it('tracks active executions', async () => {
    mockExecutor.mockImplementation(() => new Promise((resolve) => setTimeout(resolve, 100)));

    const manager = new ExecutionManager(bus, mockExecutor as ToolExecutor, { timeoutMs: 5000 });

    expect(manager.activeCount).toBe(0);

    const promise = manager.execute({
      sessionId: 's1' as SessionId,
      turnId: 't1' as TurnId,
      callId: 'c1' as ToolCallId,
      toolName: 'machines.list',
      input: {},
    });

    expect(manager.activeCount).toBe(1);

    await promise;

    expect(manager.activeCount).toBe(0);
  });

  it('can cancel execution', async () => {
    mockExecutor.mockImplementation(() => new Promise((resolve) => setTimeout(resolve, 1000)));

    const manager = new ExecutionManager(bus, mockExecutor as ToolExecutor, { timeoutMs: 5000 });

    const promise = manager.execute({
      sessionId: 's1' as SessionId,
      turnId: 't1' as TurnId,
      callId: 'c1' as ToolCallId,
      toolName: 'machines.list',
      input: {},
    });

    const cancelled = manager.cancel('c1' as ToolCallId);
    expect(cancelled).toBe(true);

    await promise;
  });
});
