import { describe, it, expect, vi } from 'vitest';
import { EventBus } from '../events';

describe('EventBus', () => {
  it('subscribe receives event', () => {
    const bus = new EventBus();
    const handler = vi.fn();

    bus.subscribe('tool.call', handler);
    bus.publish('tool.call', {
      sessionId: 's1',
      turnId: 't1',
      callId: 'c1',
      toolName: 'machines.list',
      input: {},
      timestamp: 1000,
    });

    expect(handler).toHaveBeenCalledOnce();
    expect(handler).toHaveBeenCalledWith({
      sessionId: 's1',
      turnId: 't1',
      callId: 'c1',
      toolName: 'machines.list',
      input: {},
      timestamp: 1000,
    });
  });

  it('multiple listeners receive same event', () => {
    const bus = new EventBus();
    const h1 = vi.fn();
    const h2 = vi.fn();

    bus.subscribe('tool.call', h1);
    bus.subscribe('tool.call', h2);
    bus.publish('tool.call', {
      sessionId: 's1',
      turnId: 't1',
      callId: 'c1',
      toolName: 'test',
      input: {},
      timestamp: 1,
    });

    expect(h1).toHaveBeenCalledOnce();
    expect(h2).toHaveBeenCalledOnce();
  });

  it('unsubscribe stops delivery', () => {
    const bus = new EventBus();
    const handler = vi.fn();

    const { unsubscribe } = bus.subscribe('tool.call', handler);
    unsubscribe();

    bus.publish('tool.call', {
      sessionId: 's1',
      turnId: 't1',
      callId: 'c1',
      toolName: 'test',
      input: {},
      timestamp: 1,
    });

    expect(handler).not.toHaveBeenCalled();
  });

  it('listener errors do not crash other listeners', () => {
    const bus = new EventBus();
    const badHandler = vi.fn(() => {
      throw new Error('boom');
    });
    const goodHandler = vi.fn();

    bus.subscribe('tool.call', badHandler);
    bus.subscribe('tool.call', goodHandler);

    expect(() => {
      bus.publish('tool.call', {
        sessionId: 's1',
        turnId: 't1',
        callId: 'c1',
        toolName: 'test',
        input: {},
        timestamp: 1,
      });
    }).not.toThrow();

    expect(goodHandler).toHaveBeenCalledOnce();
  });

  it('typed event payloads work correctly', () => {
    const bus = new EventBus();
    const toolHandler = vi.fn();
    const turnHandler = vi.fn();

    bus.subscribe('tool.call', toolHandler);
    bus.subscribe('turn.started', turnHandler);

    bus.publish('tool.call', {
      sessionId: 's1',
      turnId: 't1',
      callId: 'c1',
      toolName: 'machines.list',
      input: {},
      timestamp: 1000,
    });

    bus.publish('turn.started', {
      sessionId: 's1',
      turnId: 't1',
      userText: 'hello',
      timestamp: 2000,
    });

    expect(toolHandler).toHaveBeenCalledWith(
      expect.objectContaining({ toolName: 'machines.list' })
    );
    expect(turnHandler).toHaveBeenCalledWith(
      expect.objectContaining({ userText: 'hello' })
    );
  });

  it('subscriberCount returns correct count', () => {
    const bus = new EventBus();
    expect(bus.subscriberCount('tool.call')).toBe(0);

    const { unsubscribe: u1 } = bus.subscribe('tool.call', vi.fn());
    const { unsubscribe: u2 } = bus.subscribe('tool.call', vi.fn());
    expect(bus.subscriberCount('tool.call')).toBe(2);

    u1();
    expect(bus.subscriberCount('tool.call')).toBe(1);

    u2();
    expect(bus.subscriberCount('tool.call')).toBe(0);
  });

  it('clear removes all listeners', () => {
    const bus = new EventBus();
    const h1 = vi.fn();
    const h2 = vi.fn();

    bus.subscribe('tool.call', h1);
    bus.subscribe('turn.started', h2);
    bus.clear();

    bus.publish('tool.call', {
      sessionId: 's1',
      turnId: 't1',
      callId: 'c1',
      toolName: 'test',
      input: {},
      timestamp: 1,
    });
    bus.publish('turn.started', {
      sessionId: 's1',
      turnId: 't1',
      userText: 'test',
      timestamp: 1,
    });

    expect(h1).not.toHaveBeenCalled();
    expect(h2).not.toHaveBeenCalled();
  });
});
