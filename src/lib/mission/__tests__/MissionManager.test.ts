import { describe, it, expect, vi, beforeEach } from 'vitest';
import { EventBus } from '@/lib/core/events';
import { MissionManager } from '../MissionManager';
import { MissionDefinition } from '../types';
import { SessionId, MissionState } from '@/lib/core/types';

function createTestMission(): MissionDefinition {
  return {
    name: 'test.mission',
    description: 'A test mission',
    steps: [
      {
        name: 'Step 1',
        action: vi.fn().mockResolvedValue({ data: 'step1' }),
      },
      {
        name: 'Step 2',
        action: vi.fn().mockResolvedValue({ data: 'step2' }),
      },
    ],
  };
}

describe('MissionManager', () => {
  let bus: EventBus;
  let manager: MissionManager;

  beforeEach(() => {
    bus = new EventBus();
    manager = new MissionManager(bus);
  });

  it('registers mission definition', () => {
    const definition = createTestMission();
    manager.registerMission(definition);

    expect(manager.getMission('nonexistent')).toBeUndefined();
  });

  it('starts and completes mission', async () => {
    const definition = createTestMission();
    manager.registerMission(definition);

    const mission = await manager.startMission('s1' as SessionId, 'test.mission');

    expect(mission.state).toBe(MissionState.COMPLETED);
    expect(mission.steps).toHaveLength(2);
    expect(mission.steps[0].status).toBe('completed');
    expect(mission.steps[1].status).toBe('completed');
  });

  it('publishes mission.created event', async () => {
    const handler = vi.fn();
    bus.subscribe('mission.created', handler);

    const definition = createTestMission();
    manager.registerMission(definition);

    await manager.startMission('s1' as SessionId, 'test.mission');

    expect(handler).toHaveBeenCalledOnce();
    expect(handler).toHaveBeenCalledWith(
      expect.objectContaining({ description: 'A test mission' })
    );
  });

  it('publishes mission.started event', async () => {
    const handler = vi.fn();
    bus.subscribe('mission.started', handler);

    const definition = createTestMission();
    manager.registerMission(definition);

    await manager.startMission('s1' as SessionId, 'test.mission');

    expect(handler).toHaveBeenCalledOnce();
  });

  it('publishes mission.completed event', async () => {
    const handler = vi.fn();
    bus.subscribe('mission.completed', handler);

    const definition = createTestMission();
    manager.registerMission(definition);

    await manager.startMission('s1' as SessionId, 'test.mission');

    expect(handler).toHaveBeenCalledOnce();
  });

  it('publishes mission.progress events', async () => {
    const handler = vi.fn();
    bus.subscribe('mission.progress', handler);

    const definition = createTestMission();
    manager.registerMission(definition);

    await manager.startMission('s1' as SessionId, 'test.mission');

    expect(handler).toHaveBeenCalledTimes(4);
  });

  it('handles step failure', async () => {
    const definition: MissionDefinition = {
      name: 'failing.mission',
      description: 'A failing mission',
      steps: [
        {
          name: 'Success Step',
          action: vi.fn().mockResolvedValue({ data: 'ok' }),
        },
        {
          name: 'Failing Step',
          action: vi.fn().mockRejectedValue(new Error('Step failed')),
        },
      ],
    };
    manager.registerMission(definition);

    const mission = await manager.startMission('s1' as SessionId, 'failing.mission');

    expect(mission.state).toBe(MissionState.FAILED);
    expect(mission.error).toBe('Step failed');
    expect(mission.steps[0].status).toBe('completed');
    expect(mission.steps[1].status).toBe('failed');
  });

  it('publishes mission.failed event on failure', async () => {
    const handler = vi.fn();
    bus.subscribe('mission.failed', handler);

    const definition: MissionDefinition = {
      name: 'failing.mission',
      description: 'A failing mission',
      steps: [
        {
          name: 'Failing Step',
          action: vi.fn().mockRejectedValue(new Error('Step failed')),
        },
      ],
    };
    manager.registerMission(definition);

    await manager.startMission('s1' as SessionId, 'failing.mission');

    expect(handler).toHaveBeenCalledOnce();
    expect(handler).toHaveBeenCalledWith(
      expect.objectContaining({ error: 'Step failed' })
    );
  });

  it('cancels mission', async () => {
    let resolveStep: (value: unknown) => void;
    const stepPromise = new Promise((resolve) => {
      resolveStep = resolve;
    });

    const definition: MissionDefinition = {
      name: 'slow.mission',
      description: 'A slow mission',
      steps: [
        {
          name: 'Slow Step',
          action: () => stepPromise,
        },
        {
          name: 'Never reached',
          action: vi.fn(),
        },
      ],
    };
    manager.registerMission(definition);

    const missionPromise = manager.startMission('s1' as SessionId, 'slow.mission');

    await new Promise((r) => setTimeout(r, 10));

    const active = manager.getActiveMissions('s1' as SessionId);
    expect(active).toHaveLength(1);

    const cancelled = manager.cancelMission(active[0].id);
    expect(cancelled).toBe(true);

    resolveStep!({ data: 'ok' });
    await missionPromise;

    expect(active[0].state).toBe(MissionState.FAILED);
    expect(active[0].error).toBe('Mission cancelled');
  });

  it('gets active missions', async () => {
    const definition = createTestMission();
    manager.registerMission(definition);

    await manager.startMission('s1' as SessionId, 'test.mission');

    const active = manager.getActiveMissions('s1' as SessionId);
    expect(active).toHaveLength(0);
  });

  it('clears completed missions', async () => {
    const definition = createTestMission();
    manager.registerMission(definition);

    await manager.startMission('s1' as SessionId, 'test.mission');

    manager.clearCompleted();

    const active = manager.getActiveMissions();
    expect(active).toHaveLength(0);
  });

  it('throws for unregistered mission', async () => {
    await expect(
      manager.startMission('s1' as SessionId, 'nonexistent.mission')
    ).rejects.toThrow('Mission "nonexistent.mission" not registered');
  });

  it('passes context to step actions', async () => {
    const action1 = vi.fn().mockResolvedValue({ data: 'step1' });
    const action2 = vi.fn().mockResolvedValue({ data: 'step2' });

    const definition: MissionDefinition = {
      name: 'context.mission',
      description: 'Mission with context',
      steps: [
        { name: 'Step 1', action: action1 },
        { name: 'Step 2', action: action2 },
      ],
    };
    manager.registerMission(definition);

    await manager.startMission('s1' as SessionId, 'context.mission');

    expect(action1).toHaveBeenCalledWith(
      expect.objectContaining({ sessionId: 's1', missionId: expect.any(String), stepId: 'step-0' })
    );

    expect(action2).toHaveBeenCalledWith(
      expect.objectContaining({
        sessionId: 's1',
        missionId: expect.any(String),
        stepId: 'step-1',
        previousResults: expect.any(Map),
      })
    );
  });
});
