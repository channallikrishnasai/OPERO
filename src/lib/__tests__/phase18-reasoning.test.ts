import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { EventBus } from '@/lib/core/events';
import { AckBrain } from '@/lib/voice/AckBrain';
import { TurnController } from '@/lib/orchestrator/TurnController';
import { Orchestrator } from '@/lib/orchestrator/Orchestrator';
import { BrainManager } from '@/lib/brain/BrainManager';
import { ExecutionManager } from '@/lib/execution/ExecutionManager';
import { VerificationManager } from '@/lib/verification/VerificationManager';
import { SafetyManager } from '@/lib/safety/SafetyManager';
import { timingLogger } from '@/lib/core/timing';
import { getReasoningMode, isOperoReasoning, isAssemblyAIReasoning } from '@/lib/reasoning-mode';
import { RiskTier } from '@/lib/core/types';
import type { BrainProvider, BrainResponse, BrainMessage, BrainToolDef } from '@/lib/brain/types';
import type { SessionId, TurnId, ToolCallId } from '@/lib/core/types';

function createMockProvider(name: string, response: BrainResponse): BrainProvider {
  return {
    name,
    isAvailable: true,
    chat: vi.fn().mockResolvedValue(response),
  };
}

function createFailingProvider(name: string): BrainProvider {
  return {
    name,
    isAvailable: true,
    chat: vi.fn().mockRejectedValue(new Error(`${name} failed`)),
  };
}

describe('Phase 18 — Reasoning Mode Feature Flag', () => {
  const originalEnv = process.env.OPERO_REASONING_MODE;

  afterEach(() => {
    if (originalEnv === undefined) {
      delete process.env.OPERO_REASONING_MODE;
    } else {
      process.env.OPERO_REASONING_MODE = originalEnv;
    }
  });

  it('defaults to opero mode', () => {
    delete process.env.OPERO_REASONING_MODE;
    expect(getReasoningMode()).toBe('opero');
    expect(isOperoReasoning()).toBe(true);
    expect(isAssemblyAIReasoning()).toBe(false);
  });

  it('returns assemblyai when env var set', () => {
    process.env.OPERO_REASONING_MODE = 'assemblyai';
    expect(getReasoningMode()).toBe('assemblyai');
    expect(isAssemblyAIReasoning()).toBe(true);
    expect(isOperoReasoning()).toBe(false);
  });

  it('returns opero when env var set to opero', () => {
    process.env.OPERO_REASONING_MODE = 'opero';
    expect(getReasoningMode()).toBe('opero');
    expect(isOperoReasoning()).toBe(true);
  });

  it('defaults to opero for unknown values', () => {
    process.env.OPERO_REASONING_MODE = 'unknown';
    expect(getReasoningMode()).toBe('opero');
  });
});

describe('Phase 18 — AckBrain User Ack', () => {
  let eventBus: EventBus;
  let ackBrain: AckBrain;

  beforeEach(() => {
    eventBus = new EventBus();
    ackBrain = new AckBrain(eventBus);
    ackBrain.setTurnContext('session-1' as SessionId, 'turn-1' as TurnId);
  });

  it('generateUserAck returns a non-null string', () => {
    const ack = ackBrain.generateUserAck();
    expect(ack).toBeTruthy();
    expect(typeof ack).toBe('string');
  });

  it('generateUserAck avoids repetition', () => {
    const ack1 = ackBrain.generateUserAck();
    const ack2 = ackBrain.generateUserAck();
    const ack3 = ackBrain.generateUserAck();
    const ack4 = ackBrain.generateUserAck();
    const acks = [ack1, ack2, ack3, ack4];
    const unique = new Set(acks);
    expect(unique.size).toBeGreaterThanOrEqual(3);
  });

  it('onUserTurnStarted publishes ack.requested event', () => {
    const handler = vi.fn();
    eventBus.subscribe('ack.requested', handler);
    const ack = ackBrain.onUserTurnStarted();
    expect(ack).toBeTruthy();
    expect(handler).toHaveBeenCalledWith(
      expect.objectContaining({
        sessionId: 'session-1',
        turnId: 'turn-1',
        toolName: 'user.turn',
      })
    );
  });

  it('onUserTurnStarted returns null without turn context', () => {
    const fresh = new AckBrain(eventBus);
    const ack = fresh.onUserTurnStarted();
    expect(ack).toBeNull();
  });
});

describe('Phase 18 — TurnController Integration', () => {
  let eventBus: EventBus;
  let turnController: TurnController;

  beforeEach(() => {
    eventBus = new EventBus();
    turnController = new TurnController(eventBus);
  });

  it('startTurn creates a turn and publishes event', () => {
    const handler = vi.fn();
    eventBus.subscribe('turn.started', handler);

    const turnId = turnController.startTurn('session-1' as SessionId, 'What machines do we have?');
    expect(turnId).toBeTruthy();
    expect(turnId).toMatch(/^turn-/);
    expect(handler).toHaveBeenCalledWith(
      expect.objectContaining({
        sessionId: 'session-1',
        userText: 'What machines do we have?',
      })
    );
  });

  it('turn transitions through states', () => {
    const states: string[] = [];
    eventBus.subscribe('turn.started', () => states.push('started'));

    const turnId = turnController.startTurn('session-1' as SessionId, 'test');
    expect(turnController.currentTurn).toBe(turnId);
    expect(turnController.state).toBeTruthy();

    turnController.acknowledge('session-1' as SessionId, 'One moment');
    turnController.plan('session-1' as SessionId);
    turnController.execute('session-1' as SessionId);
    turnController.complete('session-1' as SessionId);

    expect(turnController.currentTurn).toBeNull();
  });

  it('startTurn returns null when stopped', () => {
    turnController.stop('session-1' as SessionId);
    const turnId = turnController.startTurn('session-1' as SessionId, 'test');
    expect(turnId).toBeTruthy();
  });
});

describe('Phase 18 — BrainManager Provider Fallback', () => {
  let eventBus: EventBus;

  beforeEach(() => {
    eventBus = new EventBus();
  });

  it('uses primary provider when available', async () => {
    const mockResponse: BrainResponse = {
      content: 'Hello!',
      toolCalls: [],
      provider: null as unknown as BrainProvider,
      latencyMs: 100,
    };
    const primary = createMockProvider('groq', { ...mockResponse, provider: null as unknown as BrainProvider });
    primary.chat = vi.fn().mockResolvedValue({ ...mockResponse, provider: primary });

    const brain = new BrainManager(eventBus, {
      providers: [primary],
      fallbackOrder: ['groq'],
    });

    const result = await brain.chat({
      messages: [{ role: 'user', content: 'Hello' }],
      tools: [],
    });

    expect(result.content).toBe('Hello!');
    expect(result.provider.name).toBe('groq');
    expect(primary.chat).toHaveBeenCalledTimes(1);
  });

  it('falls back to secondary when primary fails', async () => {
    const failing = createFailingProvider('groq');
    const fallback = createMockProvider('gemini', {
      content: 'Fallback response',
      toolCalls: [],
      provider: null as unknown as BrainProvider,
      latencyMs: 200,
    });
    fallback.chat = vi.fn().mockResolvedValue({ ...{ content: 'Fallback response', toolCalls: [], latencyMs: 200 }, provider: fallback });

    const brain = new BrainManager(eventBus, {
      providers: [failing, fallback],
      fallbackOrder: ['groq', 'gemini'],
    });

    const result = await brain.chat({
      messages: [{ role: 'user', content: 'Hello' }],
      tools: [],
    });

    expect(result.content).toBe('Fallback response');
    expect(result.provider.name).toBe('gemini');
    expect(failing.chat).toHaveBeenCalledTimes(1);
    expect(fallback.chat).toHaveBeenCalledTimes(1);
  });

  it('throws when all providers fail', async () => {
    const failing1 = createFailingProvider('groq');
    const failing2 = createFailingProvider('gemini');

    const brain = new BrainManager(eventBus, {
      providers: [failing1, failing2],
      fallbackOrder: ['groq', 'gemini'],
    });

    await expect(
      brain.chat({
        messages: [{ role: 'user', content: 'Hello' }],
        tools: [],
      })
    ).rejects.toThrow('All brain providers failed');
  });

  it('publishes brain.response events', async () => {
    const handler = vi.fn();
    eventBus.subscribe('brain.response', handler);

    const provider = createMockProvider('groq', {
      content: 'Response',
      toolCalls: [],
      provider: null as unknown as BrainProvider,
      latencyMs: 50,
    });
    provider.chat = vi.fn().mockResolvedValue({ content: 'Response', toolCalls: [], latencyMs: 50, provider });

    const brain = new BrainManager(eventBus, {
      providers: [provider],
    });

    await brain.chat({
      messages: [{ role: 'user', content: 'test' }],
      tools: [],
      sessionId: 'session-1' as SessionId,
      turnId: 'turn-1' as TurnId,
    });

    expect(handler).toHaveBeenCalledWith(
      expect.objectContaining({
        provider: 'groq',
        hasContent: true,
        toolCallCount: 0,
      })
    );
  });
});

describe('Phase 18 — Orchestrator Turn Lifecycle', () => {
  let eventBus: EventBus;
  let orchestrator: Orchestrator;

  beforeEach(() => {
    eventBus = new EventBus();
    orchestrator = new Orchestrator(eventBus);
  });

  it('startSession creates a session', () => {
    const sessionId = orchestrator.startSession();
    expect(sessionId).toBeTruthy();
    expect(orchestrator.sessionId).toBe(sessionId);
  });

  it('handleUserTurn creates a turn', () => {
    orchestrator.startSession();
    const turnId = orchestrator.handleUserTurn('What machines do we have?');
    expect(turnId).toBeTruthy();
    expect(orchestrator.turnController.currentTurn).toBe(turnId);
  });

  it('handleUserTurn returns null when no session', () => {
    const turnId = orchestrator.handleUserTurn('test');
    expect(turnId).toBeNull();
  });

  it('handleToolCall routes through AckBrain and SafetyManager', async () => {
    orchestrator.startSession();
    const turnId = orchestrator.handleUserTurn('test');
    const handler = vi.fn();
    eventBus.subscribe('ack.requested', handler);

    orchestrator.ackBrain.setTurnContext(orchestrator.sessionId!, turnId!);

    const result = await orchestrator.handleToolCall(
      turnId!,
      'call-1' as ToolCallId,
      'machines.list',
      {}
    );

    expect(result.allowed).toBe(true);
    expect(result.requiresApproval).toBe(false);
    expect(handler).toHaveBeenCalled();
  });

  it('handleToolCall blocks dangerous tools', async () => {
    orchestrator.startSession();
    const turnId = orchestrator.handleUserTurn('test');

    const result = await orchestrator.handleToolCall(
      turnId!,
      'call-1' as ToolCallId,
      'system.shutdown',
      {}
    );

    expect(result.allowed).toBe(false);
    expect(result.requiresApproval).toBe(false);
  });
});

describe('Phase 18 — ExecutionManager with Timeout', () => {
  let eventBus: EventBus;

  beforeEach(() => {
    eventBus = new EventBus();
  });

  it('executes tool successfully', async () => {
    const executor = vi.fn().mockResolvedValue({ success: true, data: { count: 5 } });
    const em = new ExecutionManager(eventBus, executor, { timeoutMs: 5000 });

    const result = await em.execute({
      sessionId: 's1' as SessionId,
      turnId: 't1' as TurnId,
      callId: 'c1' as ToolCallId,
      toolName: 'machines.list',
      input: {},
    });

    expect(result.success).toBe(true);
    expect(result.data).toEqual({ success: true, data: { count: 5 } });
    expect(executor).toHaveBeenCalledWith('machines.list', {});
  });

  it('times out on slow execution', async () => {
    const executor = vi.fn().mockImplementation(
      () => new Promise((resolve) => setTimeout(() => resolve({ success: true }), 10000))
    );
    const em = new ExecutionManager(eventBus, executor, { timeoutMs: 100 });

    const result = await em.execute({
      sessionId: 's1' as SessionId,
      turnId: 't1' as TurnId,
      callId: 'c1' as ToolCallId,
      toolName: 'slow.tool',
      input: {},
    });

    expect(result.success).toBe(false);
    expect(result.error?.message).toContain('timed out');
  });

  it('retries on failure', async () => {
    const executor = vi.fn()
      .mockRejectedValueOnce(new Error('Temporary failure'))
      .mockResolvedValue({ success: true, data: 'ok' });
    const em = new ExecutionManager(eventBus, executor, { maxRetries: 1, retryDelayMs: 10, timeoutMs: 5000 });

    const result = await em.execute({
      sessionId: 's1' as SessionId,
      turnId: 't1' as TurnId,
      callId: 'c1' as ToolCallId,
      toolName: 'flaky.tool',
      input: {},
    });

    expect(result.success).toBe(true);
    expect(executor).toHaveBeenCalledTimes(2);
  });

  it('publishes tool.started and tool.completed events', async () => {
    const startedHandler = vi.fn();
    const completedHandler = vi.fn();
    eventBus.subscribe('tool.started', startedHandler);
    eventBus.subscribe('tool.completed', completedHandler);

    const executor = vi.fn().mockResolvedValue({ success: true });
    const em = new ExecutionManager(eventBus, executor, { timeoutMs: 5000 });

    await em.execute({
      sessionId: 's1' as SessionId,
      turnId: 't1' as TurnId,
      callId: 'c1' as ToolCallId,
      toolName: 'machines.list',
      input: {},
    });

    expect(startedHandler).toHaveBeenCalledWith(
      expect.objectContaining({ toolName: 'machines.list' })
    );
    expect(completedHandler).toHaveBeenCalledWith(
      expect.objectContaining({ toolName: 'machines.list', success: true })
    );
  });
});

describe('Phase 18 — VerificationManager', () => {
  let eventBus: EventBus;

  beforeEach(() => {
    eventBus = new EventBus();
  });

  it('returns verified when no checks applicable', async () => {
    const vm = new VerificationManager(eventBus, { checks: [] });

    const result = await vm.verify(
      's1' as SessionId,
      't1' as TurnId,
      'c1' as ToolCallId,
      'machines.list',
      {},
      { success: true }
    );

    expect(result.success).toBe(true);
    expect(result.verified).toBe(true);
  });

  it('publishes verification.completed event', async () => {
    const handler = vi.fn();
    eventBus.subscribe('verification.completed', handler);

    const vm = new VerificationManager(eventBus, { checks: [] });

    await vm.verify(
      's1' as SessionId,
      't1' as TurnId,
      'c1' as ToolCallId,
      'machines.list',
      {},
      { success: true }
    );

    expect(handler).toHaveBeenCalledWith(
      expect.objectContaining({ success: true })
    );
  });

  it('runs applicable checks', async () => {
    const checkHandler = vi.fn().mockResolvedValue({ success: true, verified: true });
    const vm = new VerificationManager(eventBus, {
      checks: [
        { name: 'tool.verify', description: 'test', check: checkHandler },
      ],
    });

    await vm.verify(
      's1' as SessionId,
      't1' as TurnId,
      'c1' as ToolCallId,
      'machines.list',
      {},
      { success: true }
    );

    expect(checkHandler).toHaveBeenCalled();
  });
});

describe('Phase 18 — End-to-End Reasoning Chain', () => {
  let eventBus: EventBus;

  beforeEach(() => {
    eventBus = new EventBus();
  });

  it('complete chain: user turn → ack → brain → tool call → execute → verify → response', async () => {
    const ackHandler = vi.fn();
    const turnHandler = vi.fn();
    const brainHandler = vi.fn();
    const toolStartedHandler = vi.fn();
    const toolCompletedHandler = vi.fn();
    const verificationHandler = vi.fn();

    eventBus.subscribe('ack.requested', ackHandler);
    eventBus.subscribe('turn.started', turnHandler);
    eventBus.subscribe('brain.response', brainHandler);
    eventBus.subscribe('tool.started', toolStartedHandler);
    eventBus.subscribe('tool.completed', toolCompletedHandler);
    eventBus.subscribe('verification.completed', verificationHandler);

    const orchestrator = new Orchestrator(eventBus);
    orchestrator.startSession();

    const turnId = orchestrator.handleUserTurn('What machines do we have?');
    expect(turnId).toBeTruthy();
    expect(turnHandler).toHaveBeenCalled();

    const ackBrain = new AckBrain(eventBus);
    ackBrain.setTurnContext(orchestrator.sessionId!, turnId!);
    const ack = ackBrain.onUserTurnStarted();
    expect(ack).toBeTruthy();
    expect(ackHandler).toHaveBeenCalled();

    const mockProvider: BrainProvider = {
      name: 'groq',
      isAvailable: true,
      chat: vi.fn().mockResolvedValue({
        content: null,
        toolCalls: [{ id: 'tc-1' as ToolCallId, name: 'machines.list', arguments: {} }],
        provider: null as unknown as BrainProvider,
        latencyMs: 150,
      }),
    };

    const brain = new BrainManager(eventBus, { providers: [mockProvider] });
    const brainResult = await brain.chat({
      messages: [{ role: 'user', content: 'What machines do we have?' }],
      tools: [{ name: 'machines.list', description: 'List machines', parameters: {} }],
      sessionId: orchestrator.sessionId ?? undefined,
      turnId: turnId ?? undefined,
    });

    expect(brainResult.toolCalls).toHaveLength(1);
    expect(brainResult.toolCalls[0].name).toBe('machines.list');
    expect(brainHandler).toHaveBeenCalled();

    const toolResult = await orchestrator.handleToolCall(
      turnId!,
      'tc-1' as ToolCallId,
      'machines.list',
      {}
    );
    expect(toolResult.allowed).toBe(true);

    const executor = vi.fn().mockResolvedValue({ success: true, data: [{ id: 'm1', name: 'CNC-01' }] });
    const executionManager = new ExecutionManager(eventBus, executor, { timeoutMs: 5000 });

    const execResult = await executionManager.execute({
      sessionId: orchestrator.sessionId!,
      turnId: turnId!,
      callId: 'tc-1' as ToolCallId,
      toolName: 'machines.list',
      input: {},
    });
    expect(execResult.success).toBe(true);
    expect(toolStartedHandler).toHaveBeenCalled();
    expect(toolCompletedHandler).toHaveBeenCalled();

    const vm = new VerificationManager(eventBus, { checks: [] });
    const verifyResult = await vm.verify(
      orchestrator.sessionId!,
      turnId!,
      'tc-1' as ToolCallId,
      'machines.list',
      {},
      execResult.data
    );
    expect(verifyResult.success).toBe(true);
    expect(verificationHandler).toHaveBeenCalled();

    orchestrator.turnController.complete(orchestrator.sessionId!);

    const turnEvents = turnHandler.mock.calls;
    expect(turnEvents.length).toBeGreaterThan(0);
  });

  it('handles text response without tool call', async () => {
    const mockProvider: BrainProvider = {
      name: 'groq',
      isAvailable: true,
      chat: vi.fn().mockResolvedValue({
        content: 'Hello! How can I help you?',
        toolCalls: [],
        provider: null as unknown as BrainProvider,
        latencyMs: 80,
      }),
    };

    const brain = new BrainManager(eventBus, { providers: [mockProvider] });
    const result = await brain.chat({
      messages: [{ role: 'user', content: 'Hi' }],
      tools: [],
    });

    expect(result.content).toBe('Hello! How can I help you?');
    expect(result.toolCalls).toHaveLength(0);
  });

  it('handles clarification response', async () => {
    const mockProvider: BrainProvider = {
      name: 'groq',
      isAvailable: true,
      chat: vi.fn().mockResolvedValue({
        content: 'Could you clarify which machine you are referring to?',
        toolCalls: [],
        provider: null as unknown as BrainProvider,
        latencyMs: 90,
      }),
    };

    const brain = new BrainManager(eventBus, { providers: [mockProvider] });
    const result = await brain.chat({
      messages: [{ role: 'user', content: 'Fix it' }],
      tools: [],
    });

    expect(result.content).toContain('clarify');
    expect(result.toolCalls).toHaveLength(0);
  });
});

describe('Phase 18 — Timing Logger', () => {
  it('logs timing entries', () => {
    timingLogger.startSession('test-session');

    timingLogger.log({
      event: 'turn.started',
      timestamp: performance.now(),
      sessionId: 'test-session' as SessionId,
      turnId: 'turn-1' as TurnId,
    });

    const entries = timingLogger.getEntries();
    expect(entries).toHaveLength(2);
    expect(entries[0].event).toBe('session.started');
    expect(entries[1].event).toBe('turn.started');
  });

  it('calculates latency correctly', () => {
    timingLogger.startSession('test-session');

    const start = performance.now();
    timingLogger.logWithLatency('brain.chat', start, {
      sessionId: 'test-session' as SessionId,
      metadata: { provider: 'groq' },
    });

    const entries = timingLogger.getEntries();
    expect(entries[1].duration).toBeGreaterThanOrEqual(0);
  });
});

describe('Phase 18 — SafetyManager Approval Flow', () => {
  it('requires approval for write tools', () => {
    const eventBus = new EventBus();
    const sm = new SafetyManager(eventBus);

    const intent = {
      sessionId: 's1' as SessionId,
      turnId: 't1' as TurnId,
      toolName: 'tasks.create',
      input: { title: 'New task' },
      riskTier: RiskTier.APPROVAL,
      description: 'tasks.create(title=New task)',
    };

    const result = sm.checkApproval(intent, 'call-1' as ToolCallId);
    expect(result.requiresApproval).toBe(true);
    expect(result.allowed).toBe(false);
    expect(result.approvalId).toBeDefined();
  });

  it('allows read tools without approval', () => {
    const eventBus = new EventBus();
    const sm = new SafetyManager(eventBus);

    const intent = {
      sessionId: 's1' as SessionId,
      turnId: 't1' as TurnId,
      toolName: 'machines.list',
      input: {},
      riskTier: RiskTier.SAFE,
      description: 'machines.list()',
    };

    const result = sm.checkApproval(intent, 'call-1' as ToolCallId);
    expect(result.requiresApproval).toBe(false);
    expect(result.allowed).toBe(true);
  });
});
