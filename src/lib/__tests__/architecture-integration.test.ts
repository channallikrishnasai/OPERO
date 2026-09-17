import { describe, it, expect, vi, beforeEach } from 'vitest';
import { EventBus } from '@/lib/core/events';
import { Orchestrator } from '@/lib/orchestrator/Orchestrator';
import { BrainManager } from '@/lib/brain/BrainManager';
import { ExecutionManager } from '@/lib/execution/ExecutionManager';
import { VerificationManager } from '@/lib/verification/VerificationManager';
import { MissionManager } from '@/lib/mission/MissionManager';
import { BrowserHarness } from '@/lib/harness/BrowserHarness';
import { DesktopHarness } from '@/lib/harness/DesktopHarness';
import { SessionId, TurnId, ToolCallId } from '@/lib/core/types';
import { BrainProvider, BrainResponse } from '@/lib/brain/types';

vi.mock('@/lib/tools/executor', () => ({
  executeTool: vi.fn().mockResolvedValue({
    success: true,
    data: { url: 'https://example.com', title: 'Example' },
  }),
}));

function createMockProvider(): BrainProvider {
  return {
    name: 'mock',
    isAvailable: true,
    chat: vi.fn().mockResolvedValue({
      content: 'Mock response',
      toolCalls: [],
      provider: { name: 'mock', isAvailable: true, chat: vi.fn() } as BrainProvider,
      latencyMs: 50,
    } as BrainResponse),
  };
}

describe('Architecture Integration', () => {
  let bus: EventBus;

  beforeEach(() => {
    bus = new EventBus();
  });

  it('Orchestrator initializes with all components', () => {
    const orch = new Orchestrator(bus);

    expect(orch).toBeDefined();
    expect(orch.turnController).toBeDefined();
    expect(orch.safetyManager).toBeDefined();
    expect(orch.ackBrain).toBeDefined();
  });

  it('BrainManager works with providers', async () => {
    const provider = createMockProvider();
    const manager = new BrainManager(bus, {
      providers: [provider],
      fallbackOrder: ['mock'],
    });

    const result = await manager.chat({
      messages: [{ role: 'user', content: 'hello' }],
      tools: [],
    });

    expect(result.content).toBe('Mock response');
    expect(result.provider.name).toBe('mock');
  });

  it('ExecutionManager executes tools', async () => {
    const mockExecutor = vi.fn().mockResolvedValue({ data: 'result' });
    const manager = new ExecutionManager(bus, mockExecutor);

    const result = await manager.execute({
      sessionId: 's1' as SessionId,
      turnId: 't1' as TurnId,
      callId: 'c1' as ToolCallId,
      toolName: 'test.tool',
      input: { key: 'value' },
    });

    expect(result.success).toBe(true);
    expect(result.data).toEqual({ data: 'result' });
    expect(mockExecutor).toHaveBeenCalledWith('test.tool', { key: 'value' });
  });

  it('VerificationManager runs checks', async () => {
    const check = {
      name: 'test.check',
      description: 'Test check',
      check: vi.fn().mockResolvedValue({ success: true, verified: true }),
    };

    const manager = new VerificationManager(bus, { checks: [check] });

    const result = await manager.verify(
      's1' as SessionId,
      't1' as TurnId,
      'c1' as ToolCallId,
      'test.tool',
      {},
      { data: 'result' }
    );

    expect(result.success).toBe(true);
    expect(result.verified).toBe(true);
    expect(check.check).toHaveBeenCalledOnce();
  });

  it('MissionManager executes missions', async () => {
    const manager = new MissionManager(bus);

    manager.registerMission({
      name: 'test.mission',
      description: 'Test mission',
      steps: [
        {
          name: 'Step 1',
          action: vi.fn().mockResolvedValue({ step: 1 }),
        },
        {
          name: 'Step 2',
          action: vi.fn().mockResolvedValue({ step: 2 }),
        },
      ],
    });

    const mission = await manager.startMission('s1' as SessionId, 'test.mission');

    expect(mission.state).toBe('COMPLETED');
    expect(mission.steps).toHaveLength(2);
    expect(mission.steps[0].status).toBe('completed');
    expect(mission.steps[1].status).toBe('completed');
  });

  it('BrowserHarness wraps tool calls', async () => {
    const harness = new BrowserHarness(bus);

    const handler = vi.fn();
    bus.subscribe('tool.call', handler);

    const result = await harness.open('s1' as SessionId, 't1' as TurnId, 'https://example.com');

    expect(result.success).toBe(true);
    expect(handler).toHaveBeenCalledOnce();
    expect(handler).toHaveBeenCalledWith(
      expect.objectContaining({ toolName: 'browser.open' })
    );
  });

  it('DesktopHarness wraps tool calls', async () => {
    const harness = new DesktopHarness(bus);

    const handler = vi.fn();
    bus.subscribe('tool.call', handler);

    const result = await harness.click('s1' as SessionId, 't1' as TurnId, { elementIndex: 1 });

    expect(result.success).toBe(true);
    expect(handler).toHaveBeenCalledOnce();
    expect(handler).toHaveBeenCalledWith(
      expect.objectContaining({ toolName: 'desktop.click' })
    );
  });

  it('EventBus delivers events across components', async () => {
    const toolHandler = vi.fn();
    const brainHandler = vi.fn();

    bus.subscribe('tool.call', toolHandler);
    bus.subscribe('brain.response', brainHandler);

    const orch = new Orchestrator(bus);

    bus.publish('tool.call', {
      sessionId: 's1',
      turnId: 't1',
      callId: 'c1',
      toolName: 'test',
      input: {},
      timestamp: Date.now(),
    });

    bus.publish('brain.response', {
      sessionId: 's1',
      turnId: 't1',
      provider: 'mock',
      hasContent: true,
      toolCallCount: 0,
      latencyMs: 50,
      timestamp: Date.now(),
    });

    expect(toolHandler).toHaveBeenCalledOnce();
    expect(brainHandler).toHaveBeenCalledOnce();
  });

  it('Orchestrator handles tool calls through Router', async () => {
    const orch = new Orchestrator(bus);
    orch.startSession();

    const result = await orch.handleToolCall(
      't1' as TurnId,
      'c1' as ToolCallId,
      'machines.list',
      {}
    );

    expect(result).toBeDefined();
    expect(result.allowed).toBe(true);
    expect(result.requiresApproval).toBe(false);
  });

  it('Orchestrator blocks dangerous tools', async () => {
    const orch = new Orchestrator(bus);
    orch.startSession();

    const result = await orch.handleToolCall(
      't1' as TurnId,
      'c1' as ToolCallId,
      'system.shutdown',
      {}
    );

    expect(result).toBeDefined();
    expect(result.allowed).toBe(false);
  });
});
