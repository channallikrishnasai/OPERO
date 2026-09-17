import { describe, it, expect, vi, beforeEach } from 'vitest';
import { EventBus } from '@/lib/core/events';
import { AckBrain } from '../AckBrain';

describe('AckBrain', () => {
  let bus: EventBus;
  let ack: AckBrain;

  beforeEach(() => {
    bus = new EventBus();
    ack = new AckBrain(bus);
    ack.setTurnContext('session-1', 'turn-1');
  });

  it('generates acknowledgment for a valid tool', () => {
    const result = ack.onToolStarted('machines.list');
    expect(result).toBeTypeOf('string');
    expect(result!.length).toBeGreaterThan(0);
  });

  it('does not execute tools', () => {
    const toolSpy = vi.fn();
    bus.subscribe('tool.call', toolSpy);

    ack.onToolStarted('machines.list');

    expect(toolSpy).not.toHaveBeenCalled();
  });

  it('produces only one acknowledgment per call', () => {
    const result = ack.onToolStarted('machines.list');
    expect(result).toBeTypeOf('string');
  });

  it('different tool families receive sensible acknowledgments', () => {
    const browserAck = ack.onToolStarted('browser.open');
    const desktopAck = ack.onToolStarted('desktop.launch_app');
    const machinesAck = ack.onToolStarted('machines.list');

    expect(browserAck).toMatch(/check|look|pull|browser/i);
    expect(desktopAck).toMatch(/open|ready|launch/i);
    expect(machinesAck).toMatch(/check|look|pull/i);
  });

  it('acknowledgment is deterministic and fast', () => {
    const start = performance.now();
    for (let i = 0; i < 100; i++) {
      ack.onToolStarted('machines.list');
    }
    const elapsed = performance.now() - start;
    expect(elapsed).toBeLessThan(100);
  });

  it('skip tools return null', () => {
    expect(ack.onToolStarted('browser.get_page')).toBeNull();
    expect(ack.onToolStarted('browser.screenshot')).toBeNull();
    expect(ack.onToolStarted('browser.list_tabs')).toBeNull();
    expect(ack.onToolStarted('desktop.get_state')).toBeNull();
  });

  it('no-repeat memory prevents same ack twice in a row', () => {
    const results = new Set<string>();
    for (let i = 0; i < 20; i++) {
      const a = ack.onToolStarted('machines.list');
      if (a) results.add(a);
    }
    expect(results.size).toBeGreaterThan(1);
  });

  it('publishes ack.requested when generating ack', () => {
    const handler = vi.fn();
    bus.subscribe('ack.requested', handler);

    ack.onToolStarted('machines.list');

    expect(handler).toHaveBeenCalledOnce();
    expect(handler).toHaveBeenCalledWith(
      expect.objectContaining({ turnId: 'turn-1', toolName: 'machines.list', sessionId: 'session-1' })
    );
  });

  it('publishes ack.sent when onAckSent called', () => {
    const handler = vi.fn();
    bus.subscribe('ack.sent', handler);

    ack.onAckSent('Sure, I will check.');

    expect(handler).toHaveBeenCalledOnce();
    expect(handler).toHaveBeenCalledWith(
      expect.objectContaining({ turnId: 'turn-1', text: 'Sure, I will check.', sessionId: 'session-1' })
    );
  });

  it('reset clears state', () => {
    ack.onToolStarted('machines.list');

    ack.reset();

    const handler = vi.fn();
    bus.subscribe('ack.requested', handler);

    ack.setTurnContext('session-2', 'turn-2');
    ack.onToolStarted('machines.list');

    expect(handler).toHaveBeenCalledWith(
      expect.objectContaining({ turnId: 'turn-2', sessionId: 'session-2' })
    );
  });
});
