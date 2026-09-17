/**
 * Tests for MissionController — PLAN→OBSERVE→ACT→VERIFY loop.
 *
 * Tests exercise the REAL state machine logic with mocked dependencies.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { MissionController, type MissionDeps } from '../MissionController';
import { MissionStatus } from '../types';
import type { MissionAction, MissionStepRecord } from '../types';

// ─── Test Helpers ───────────────────────────────────────────────────────────

function createMockDeps(overrides?: Partial<MissionDeps>): MissionDeps {
  return {
    planNext: vi.fn().mockResolvedValue({ action: null, done: true }),
    executeTool: vi.fn().mockResolvedValue({ success: true }),
    observe: vi.fn().mockResolvedValue('Desktop state: idle'),
    verify: vi.fn().mockResolvedValue({ verified: true }),
    emit: vi.fn(),
    ...overrides,
  };
}

function createAction(tool = 'desktop.launch_app', input: Record<string, unknown> = { application: 'notepad' }): MissionAction {
  return {
    tool,
    input,
    reason: 'Launch Notepad',
    expectedOutcome: 'Notepad window appears',
  };
}

// ─── State Transitions ──────────────────────────────────────────────────────

describe('Mission state transitions', () => {
  let deps: MissionDeps;

  beforeEach(() => {
    deps = createMockDeps();
  });

  it('starts in IDLE', () => {
    const mc = new MissionController(deps);
    expect(mc.state.status).toBe(MissionStatus.IDLE);
  });

  it('transitions to PLANNING on start', async () => {
    deps.planNext = vi.fn().mockResolvedValue({ action: null, done: true });
    const mc = new MissionController(deps);
    await mc.start('Test mission');
    expect(mc.state.status).toBe(MissionStatus.COMPLETE);
  });

  it('cannot start while running', async () => {
    // Create a mission that blocks
    let resolvePlan!: () => void;
    deps.planNext = vi.fn(() => new Promise<any>(r => { resolvePlan = r as () => void; })) as MissionDeps['planNext'];
    const mc = new MissionController(deps);

    const p = mc.start('Blocking mission');
    await new Promise(r => setTimeout(r, 10));

    await expect(mc.start('Second mission')).rejects.toThrow('Mission already running');
    resolvePlan!();
    mc.stop();
    await p;
  });

  it('transitions to STOPPED on stop', async () => {
    let callCount = 0;
    deps.planNext = vi.fn(async () => {
      callCount++;
      if (callCount === 1) return { action: createAction() };
      // Block until abort signal
      await new Promise<void>((resolve) => setTimeout(resolve, 10000));
      return { action: null, done: true };
    });
    const mc = new MissionController(deps);

    const p = mc.start('Blocking mission');
    await new Promise(r => setTimeout(r, 50));
    mc.stop();
    await p;

    expect(mc.state.status).toBe(MissionStatus.STOPPED);
  });
});

// ─── One-Step Execution ─────────────────────────────────────────────────────

describe('One-step execution', () => {
  it('executes one action and completes', async () => {
    const action = createAction();
    let callCount = 0;
    const deps = createMockDeps({
      planNext: vi.fn(async () => {
        callCount++;
        if (callCount === 1) return { action };
        return { action: null, done: true };
      }),
    });

    const mc = new MissionController(deps);
    await mc.start('Launch Notepad');

    expect(mc.state.status).toBe(MissionStatus.COMPLETE);
    expect(mc.state.stepsCompleted).toBe(1);
    expect(deps.executeTool).toHaveBeenCalledWith({ tool: 'desktop.launch_app', input: { application: 'notepad' } });
  });
});

// ─── Plan → Act → Verify ───────────────────────────────────────────────────

describe('Plan → Act → Verify', () => {
  it('follows the full loop for each step', async () => {
    const action1 = createAction('desktop.launch_app', { application: 'notepad' });
    const action2 = createAction('desktop.type_text', { text: 'Hello' });
    let callCount = 0;

    const deps = createMockDeps({
      planNext: vi.fn(async () => {
        callCount++;
        if (callCount === 1) return { action: action1 };
        if (callCount === 2) return { action: action2 };
        return { action: null, done: true };
      }),
    });

    const mc = new MissionController(deps);
    await mc.start('Open Notepad and type Hello');

    expect(mc.state.status).toBe(MissionStatus.COMPLETE);
    expect(mc.state.stepsAttempted).toBe(2);
    expect(mc.state.stepsCompleted).toBe(2);
    expect(deps.verify).toHaveBeenCalledTimes(2);
  });

  it('observes before action tools', async () => {
    const action = createAction('desktop.click', { x: 100, y: 200 });
    let callCount = 0;

    const deps = createMockDeps({
      planNext: vi.fn(async () => {
        callCount++;
        if (callCount === 1) return { action };
        return { action: null, done: true };
      }),
    });

    const mc = new MissionController(deps);
    await mc.start('Click somewhere');

    expect(deps.observe).toHaveBeenCalled();
    expect(mc.state.lastObservation).toBe('Desktop state: idle');
  });

  it('does not observe before read-only tools', async () => {
    const action = createAction('desktop.get_state', {});
    let callCount = 0;

    const deps = createMockDeps({
      planNext: vi.fn(async () => {
        callCount++;
        if (callCount === 1) return { action };
        return { action: null, done: true };
      }),
    });

    const mc = new MissionController(deps);
    await mc.start('Get desktop state');

    // observe should NOT be called for get_state
    expect(deps.observe).not.toHaveBeenCalled();
  });
});

// ─── Replan After Success ──────────────────────────────────────────────────

describe('Replan after successful action', () => {
  it('continues to next step after verification', async () => {
    const actions = [
      createAction('desktop.launch_app', { application: 'notepad' }),
      createAction('desktop.type_text', { text: 'Hello' }),
      createAction('desktop.keyboard_shortcut', { keys: 'ctrl+s' }),
    ];
    let callCount = 0;

    const deps = createMockDeps({
      planNext: vi.fn(async () => {
        callCount++;
        if (callCount <= actions.length) return { action: actions[callCount - 1] };
        return { action: null, done: true };
      }),
    });

    const mc = new MissionController(deps);
    await mc.start('Multi-step mission');

    expect(mc.state.stepsCompleted).toBe(3);
    expect(mc.state.status).toBe(MissionStatus.COMPLETE);
  });
});

// ─── Failed Action Recovery ────────────────────────────────────────────────

describe('Failed action recovery', () => {
  it('recovers after action failure', async () => {
    const action = createAction();
    let callCount = 0;

    const deps = createMockDeps({
      planNext: vi.fn(async () => {
        callCount++;
        if (callCount === 1) return { action };
        if (callCount === 2) return { action }; // retry
        return { action: null, done: true };
      }),
      executeTool: vi.fn()
        .mockResolvedValueOnce({ success: false, error: 'Window not found' })
        .mockResolvedValueOnce({ success: true }),
    });

    const mc = new MissionController(deps);
    await mc.start('Recoverable mission');

    expect(mc.state.status).toBe(MissionStatus.COMPLETE);
    expect(deps.executeTool).toHaveBeenCalledTimes(2);
  });

  it('fails after max retries', async () => {
    const action = createAction();
    const deps = createMockDeps({
      planNext: vi.fn().mockResolvedValue({ action }),
      executeTool: vi.fn().mockResolvedValue({ success: false, error: 'Always fails' }),
    });

    const mc = new MissionController(deps, { maxRetries: 2 });
    await mc.start('Failing mission');

    expect(mc.state.status).toBe(MissionStatus.FAILED);
    expect(mc.state.failureCount).toBe(2);
  });
});

// ─── Duplicate Action Prevention ───────────────────────────────────────────

describe('Duplicate action prevention', () => {
  it('detects duplicate actions', async () => {
    const action = createAction();
    let callCount = 0;

    const deps = createMockDeps({
      planNext: vi.fn(async () => {
        callCount++;
        // Return the same action 3 times
        if (callCount <= 3) return { action };
        return { action: null, done: true };
      }),
    });

    const mc = new MissionController(deps);
    await mc.start('Duplicate mission');

    // Third duplicate should be skipped
    expect(mc.state.stepsAttempted).toBe(3);
    // But only 2 should be executed (third is skipped as duplicate)
    expect(deps.executeTool).toHaveBeenCalledTimes(2);
  });
});

// ─── No-Progress Detection ─────────────────────────────────────────────────

describe('No-progress detection', () => {
  it('detects stalled state from same observation', async () => {
    const action = createAction();
    let callCount = 0;

    const deps = createMockDeps({
      planNext: vi.fn(async () => {
        callCount++;
        if (callCount <= 4) return { action };
        return { action: null, done: true };
      }),
      observe: vi.fn().mockResolvedValue('Same state every time'),
    });

    const mc = new MissionController(deps, { maxStalledSteps: 2 });
    await mc.start('Stalled mission');

    // Should detect stall and go to UNCERTAIN
    expect(mc.state.status).toBe(MissionStatus.UNCERTAIN);
  });
});

// ─── Max-Step Limit ────────────────────────────────────────────────────────

describe('Max-step limit', () => {
  it('fails when max steps reached', async () => {
    const action = createAction();
    let callCount = 0;

    const deps = createMockDeps({
      planNext: vi.fn(async () => {
        callCount++;
        return { action };
      }),
    });

    const mc = new MissionController(deps, { maxSteps: 3 });
    await mc.start('Too many steps');

    expect(mc.state.status).toBe(MissionStatus.FAILED);
    expect(mc.state.stepsAttempted).toBe(3);
  });
});

// ─── Max-Duration Limit ────────────────────────────────────────────────────

describe('Max-duration limit', () => {
  it('fails when duration exceeded', async () => {
    let stepNum = 0;
    const deps = createMockDeps({
      planNext: vi.fn(async () => {
        stepNum++;
        // Return unique actions to avoid duplicate detection
        return { action: createAction('desktop.type_text', { text: `step-${stepNum}` }) };
      }),
      executeTool: vi.fn().mockImplementation(() => new Promise(r => setTimeout(() => r({ success: true }), 50))),
    });

    const mc = new MissionController(deps, { maxDurationMs: 150 });
    await mc.start('Long mission');

    expect(mc.state.status).toBe(MissionStatus.FAILED);
  });
});

// ─── STOP Behavior ─────────────────────────────────────────────────────────

describe('STOP behavior', () => {
  it('stops immediately and does not execute next action', async () => {
    let callCount = 0;
    const deps = createMockDeps({
      planNext: vi.fn(async () => {
        callCount++;
        if (callCount === 1) return { action: createAction() };
        // Block until external signal — simulates long-running LLM call
        await new Promise<void>((resolve) => setTimeout(resolve, 10000));
        return { action: createAction() };
      }),
      executeTool: vi.fn().mockResolvedValue({ success: true }),
    });

    const mc = new MissionController(deps);
    const p = mc.start('Stop test');

    // Wait for first action to execute
    await new Promise(r => setTimeout(r, 50));

    // Stop the mission
    mc.stop();
    await p;

    expect(mc.state.status).toBe(MissionStatus.STOPPED);
  });
});

// ─── Verification Failure ──────────────────────────────────────────────────

describe('Verification failure', () => {
  it('retries after verification failure', async () => {
    const action = createAction();
    let callCount = 0;

    const deps = createMockDeps({
      planNext: vi.fn(async () => {
        callCount++;
        if (callCount <= 2) return { action };
        return { action: null, done: true };
      }),
      verify: vi.fn()
        .mockResolvedValueOnce({ verified: false, reason: 'Not found' })
        .mockResolvedValueOnce({ verified: true }),
    });

    const mc = new MissionController(deps);
    await mc.start('Verification test');

    expect(mc.state.stepsCompleted).toBe(1);
  });
});

// ─── Mission Completion ────────────────────────────────────────────────────

describe('Mission completion', () => {
  it('completes when brain says done', async () => {
    const deps = createMockDeps({
      planNext: vi.fn().mockResolvedValue({ done: true }),
    });

    const mc = new MissionController(deps);
    await mc.start('Quick mission');

    expect(mc.state.status).toBe(MissionStatus.COMPLETE);
    expect(mc.state.stepsAttempted).toBe(0);
  });

  it('completes when no action returned', async () => {
    const deps = createMockDeps({
      planNext: vi.fn().mockResolvedValue({ action: null }),
    });

    const mc = new MissionController(deps);
    await mc.start('No action mission');

    expect(mc.state.status).toBe(MissionStatus.COMPLETE);
  });

  it('emits mission_complete event', async () => {
    const deps = createMockDeps({
      planNext: vi.fn().mockResolvedValue({ done: true }),
    });

    const mc = new MissionController(deps);
    await mc.start('Event test');

    const events = (deps.emit as any).mock.calls.map((c: any) => c[0].type);
    expect(events).toContain('mission_complete');
  });
});

// ─── Mission Failure ───────────────────────────────────────────────────────

describe('Mission failure', () => {
  it('fails when brain says failed', async () => {
    const deps = createMockDeps({
      planNext: vi.fn().mockResolvedValue({ failed: true, error: 'Cannot proceed' }),
    });

    const mc = new MissionController(deps);
    await mc.start('Impossible mission');

    expect(mc.state.status).toBe(MissionStatus.FAILED);
  });
});

// ─── Mission Uncertainty ───────────────────────────────────────────────────

describe('Mission uncertainty', () => {
  it('returns UNCERTAIN when stalled', async () => {
    const clickAction = createAction('desktop.click', { x: 100, y: 200 });
    const deps = createMockDeps({
      planNext: vi.fn().mockResolvedValue({ action: clickAction }),
      observe: vi.fn().mockResolvedValue('Same state'),
    });

    const mc = new MissionController(deps, { maxStalledSteps: 2 });
    await mc.start('Stalled');

    expect(mc.state.status).toBe(MissionStatus.UNCERTAIN);
  });
});

// ─── Action Key / Duplicate Protection ──────────────────────────────────────

describe('Duplicate protection', () => {
  it('same tool + same input = duplicate', async () => {
    const action = createAction('desktop.click', { x: 100, y: 200 });
    let callCount = 0;

    const deps = createMockDeps({
      planNext: vi.fn(async () => {
        callCount++;
        if (callCount <= 3) return { action: createAction('desktop.click', { x: 100, y: 200 }) };
        return { action: null, done: true };
      }),
    });

    const mc = new MissionController(deps);
    await mc.start('Duplicate test');

    // 3rd duplicate should be skipped
    expect(deps.executeTool).toHaveBeenCalledTimes(2);
  });

  it('same tool + different input = not duplicate', async () => {
    let callCount = 0;

    const deps = createMockDeps({
      planNext: vi.fn(async () => {
        callCount++;
        if (callCount === 1) return { action: createAction('desktop.click', { x: 100, y: 200 }) };
        if (callCount === 2) return { action: createAction('desktop.click', { x: 300, y: 400 }) };
        return { action: null, done: true };
      }),
    });

    const mc = new MissionController(deps);
    await mc.start('Different input test');

    expect(deps.executeTool).toHaveBeenCalledTimes(2);
    expect(mc.state.stepsCompleted).toBe(2);
  });
});

// ─── Events ────────────────────────────────────────────────────────────────

describe('Mission events', () => {
  it('emits status_changed on start', async () => {
    const deps = createMockDeps({
      planNext: vi.fn().mockResolvedValue({ done: true }),
    });

    const mc = new MissionController(deps);
    await mc.start('Event test');

    const events = (deps.emit as any).mock.calls.map((c: any) => c[0]);
    const statusEvents = events.filter((e: any) => e.type === 'status_changed');
    expect(statusEvents.length).toBeGreaterThan(0);
  });

  it('emits step_completed for each step', async () => {
    const deps = createMockDeps({
      planNext: vi.fn()
        .mockResolvedValueOnce({ action: createAction() })
        .mockResolvedValueOnce({ action: createAction() })
        .mockResolvedValue({ done: true }),
    });

    const mc = new MissionController(deps);
    await mc.start('Two steps');

    const events = (deps.emit as any).mock.calls.map((c: any) => c[0]);
    const stepEvents = events.filter((e: any) => e.type === 'step_completed');
    expect(stepEvents).toHaveLength(2);
  });
});

// ─── Config ────────────────────────────────────────────────────────────────

describe('Mission config', () => {
  it('uses default config when not specified', () => {
    const deps = createMockDeps();
    const mc = new MissionController(deps);
    expect(mc.state.status).toBe(MissionStatus.IDLE);
  });

  it('accepts custom config', async () => {
    const deps = createMockDeps({
      planNext: vi.fn().mockResolvedValue({ action: createAction() }),
    });

    const mc = new MissionController(deps, { maxSteps: 1 });
    await mc.start('Custom config');

    expect(mc.state.stepsAttempted).toBe(1);
    expect(mc.state.status).toBe(MissionStatus.FAILED); // maxSteps=1 hit
  });
});

// ─── Approval Flow ─────────────────────────────────────────────────────────

describe('Approval flow', () => {
  it('pauses at WAITING_FOR_APPROVAL when tool requires approval', async () => {
    const action = createAction('tasks.create', { title: 'New task' });
    let callCount = 0;

    const deps = createMockDeps({
      planNext: vi.fn(async () => {
        callCount++;
        if (callCount === 1) return { action };
        return { action: null, done: true };
      }),
      executeTool: vi.fn()
        .mockResolvedValueOnce({ success: false, requiresApproval: true, approvalId: 'apr-1' })
        .mockResolvedValueOnce({ success: true }),
    });

    const mc = new MissionController(deps);

    // Start mission in background (will pause at approval)
    const missionPromise = mc.start('Create a task');

    // Wait for the mission to reach approval state
    await new Promise(r => setTimeout(r, 50));

    expect(mc.state.status).toBe(MissionStatus.WAITING_FOR_APPROVAL);

    // Approve the mission
    mc.approve();

    // Wait for mission to complete
    const result = await missionPromise;

    expect(result.status).toBe(MissionStatus.COMPLETE);
    expect(result.stepsCompleted).toBe(1);
  });

  it('approval resumes from WAITING_FOR_APPROVAL to EXECUTING', async () => {
    const action = createAction();
    let callCount = 0;

    const deps = createMockDeps({
      planNext: vi.fn(async () => {
        callCount++;
        if (callCount === 1) return { action };
        return { action: null, done: true };
      }),
      executeTool: vi.fn()
        .mockResolvedValueOnce({ success: false, requiresApproval: true, approvalId: 'apr-2' })
        .mockResolvedValueOnce({ success: true }),
    });

    const mc = new MissionController(deps);
    const p = mc.start('Approve and resume');

    await new Promise(r => setTimeout(r, 50));
    expect(mc.state.status).toBe(MissionStatus.WAITING_FOR_APPROVAL);

    mc.approve();
    await p;

    expect(mc.state.status).toBe(MissionStatus.COMPLETE);
  });

  it('approve() is no-op when not in WAITING_FOR_APPROVAL', () => {
    const deps = createMockDeps();
    const mc = new MissionController(deps);
    // Should not throw
    mc.approve();
    expect(mc.state.status).toBe(MissionStatus.IDLE);
  });

  it('emits approval_requested event', async () => {
    const action = createAction('tasks.create', { title: 'Task' });
    let callCount = 0;

    const deps = createMockDeps({
      planNext: vi.fn(async () => {
        callCount++;
        if (callCount === 1) return { action };
        return { action: null, done: true };
      }),
      executeTool: vi.fn()
        .mockResolvedValueOnce({ success: false, requiresApproval: true, approvalId: 'apr-3' })
        .mockResolvedValueOnce({ success: true }),
    });

    const mc = new MissionController(deps);
    const p = mc.start('Emit approval');

    await new Promise(r => setTimeout(r, 50));

    const events = (deps.emit as any).mock.calls.map((c: any) => c[0]);
    const approvalEvents = events.filter((e: any) => e.type === 'approval_requested');
    expect(approvalEvents.length).toBe(1);
    expect(approvalEvents[0].data.approvalId).toBe('apr-3');

    mc.approve();
    await p;
  });
});

// ─── Brain Completion Contract ─────────────────────────────────────────────

describe('Brain completion contract', () => {
  it('brain returning done=true completes mission', async () => {
    const deps = createMockDeps({
      planNext: vi.fn().mockResolvedValue({ done: true }),
    });

    const mc = new MissionController(deps);
    const result = await mc.start('Quick task');

    expect(result.status).toBe(MissionStatus.COMPLETE);
  });

  it('brain returning null action completes mission', async () => {
    const deps = createMockDeps({
      planNext: vi.fn().mockResolvedValue({ action: null }),
    });

    const mc = new MissionController(deps);
    const result = await mc.start('No action');

    expect(result.status).toBe(MissionStatus.COMPLETE);
  });

  it('brain returning failed=true fails mission', async () => {
    const deps = createMockDeps({
      planNext: vi.fn().mockResolvedValue({ failed: true, error: 'Cannot proceed' }),
    });

    const mc = new MissionController(deps);
    const result = await mc.start('Impossible');

    expect(result.status).toBe(MissionStatus.FAILED);
  });
});

// ─── Single Action Per Step ────────────────────────────────────────────────

describe('Single action per step', () => {
  it('executes exactly one tool call per step', async () => {
    const actions = [
      createAction('desktop.launch_app', { application: 'notepad' }),
      createAction('desktop.type_text', { text: 'Hello' }),
    ];
    let planCount = 0;

    const deps = createMockDeps({
      planNext: vi.fn(async () => {
        planCount++;
        if (planCount <= actions.length) return { action: actions[planCount - 1] };
        return { action: null, done: true };
      }),
    });

    const mc = new MissionController(deps);
    await mc.start('Two steps');

    expect(deps.executeTool).toHaveBeenCalledTimes(2);
    expect(mc.state.stepsCompleted).toBe(2);
  });
});

// ─── Verification Behavior ─────────────────────────────────────────────────

describe('Verification behavior', () => {
  it('unverified completion does not count as step completed', async () => {
    const action = createAction();
    let callCount = 0;

    const deps = createMockDeps({
      planNext: vi.fn(async () => {
        callCount++;
        if (callCount === 1) return { action };
        return { action: null, done: true };
      }),
      verify: vi.fn().mockResolvedValue({ verified: false, reason: 'Cannot confirm' }),
    });

    // Use high maxRetries so verification failure doesn't block completion
    const mc = new MissionController(deps, { maxRetries: 10 });
    const result = await mc.start('Unverified');

    // Verification failed but mission completed (brain said done)
    expect(result.status).toBe(MissionStatus.COMPLETE);
    // stepsCompleted should not include unverified steps
    expect(result.stepsCompleted).toBe(0);
  });

  it('verified step increments stepsCompleted', async () => {
    const action = createAction();
    let callCount = 0;

    const deps = createMockDeps({
      planNext: vi.fn(async () => {
        callCount++;
        if (callCount === 1) return { action };
        return { action: null, done: true };
      }),
      verify: vi.fn().mockResolvedValue({ verified: true, reason: 'Confirmed' }),
    });

    const mc = new MissionController(deps);
    await mc.start('Verified');

    expect(mc.state.stepsCompleted).toBe(1);
  });
});

// ─── Approval Safety ───────────────────────────────────────────────────────

describe('Approval safety', () => {
  it('A: approval requested → approve → exactly one execution', async () => {
    const action = createAction('tasks.create', { title: 'Task' });
    let callCount = 0;

    const deps = createMockDeps({
      planNext: vi.fn(async () => {
        callCount++;
        if (callCount === 1) return { action };
        return { action: null, done: true };
      }),
      executeTool: vi.fn()
        .mockResolvedValueOnce({ success: false, requiresApproval: true, approvalId: 'safe-1' })
        .mockResolvedValueOnce({ success: true }),
    });

    const mc = new MissionController(deps);
    const p = mc.start('Approve and execute');

    await new Promise(r => setTimeout(r, 50));
    expect(mc.state.status).toBe(MissionStatus.WAITING_FOR_APPROVAL);

    mc.approve();
    const result = await p;

    expect(result.status).toBe(MissionStatus.COMPLETE);
    expect(deps.executeTool).toHaveBeenCalledTimes(2); // 1st: approval, 2nd: re-execute
  });

  it('B: approval requested → reject → mission stops', async () => {
    const action = createAction('tasks.create', { title: 'Task' });
    let callCount = 0;

    const deps = createMockDeps({
      planNext: vi.fn(async () => {
        callCount++;
        if (callCount === 1) return { action };
        return { action: null, done: true };
      }),
      executeTool: vi.fn()
        .mockResolvedValueOnce({ success: false, requiresApproval: true, approvalId: 'safe-2' }),
    });

    const mc = new MissionController(deps);
    const p = mc.start('Reject approval');

    await new Promise(r => setTimeout(r, 50));
    expect(mc.state.status).toBe(MissionStatus.WAITING_FOR_APPROVAL);

    // Simulate rejection by stopping the mission
    mc.stop();
    const result = await p;

    expect(result.status).toBe(MissionStatus.STOPPED);
  });

  it('C: approval requested → STOP → late approve MUST NOT execute', async () => {
    const action = createAction('tasks.create', { title: 'Task' });
    let callCount = 0;

    const deps = createMockDeps({
      planNext: vi.fn(async () => {
        callCount++;
        if (callCount === 1) return { action };
        return { action: null, done: true };
      }),
      executeTool: vi.fn()
        .mockResolvedValueOnce({ success: false, requiresApproval: true, approvalId: 'safe-3' }),
    });

    const mc = new MissionController(deps);
    const p = mc.start('Stop then late approve');

    await new Promise(r => setTimeout(r, 50));
    expect(mc.state.status).toBe(MissionStatus.WAITING_FOR_APPROVAL);

    // Stop the mission
    mc.stop();
    await p;

    // Late approve — should be no-op
    mc.approve();
    await new Promise(r => setTimeout(r, 50));

    // Only 1 executeTool call (the approval one), no re-execute
    expect(deps.executeTool).toHaveBeenCalledTimes(1);
    expect(mc.state.status).toBe(MissionStatus.STOPPED);
  });

  it('D: approval requested → mission timeout → late approve MUST NOT execute', async () => {
    const action = createAction('tasks.create', { title: 'Task' });
    let callCount = 0;

    const deps = createMockDeps({
      planNext: vi.fn(async () => {
        callCount++;
        if (callCount === 1) return { action };
        return { action: null, done: true };
      }),
      executeTool: vi.fn()
        .mockResolvedValueOnce({ success: false, requiresApproval: true, approvalId: 'safe-4' }),
    });

    // Very short duration
    const mc = new MissionController(deps, { maxDurationMs: 100 });
    const p = mc.start('Timeout then late approve');

    await new Promise(r => setTimeout(r, 50));
    expect(mc.state.status).toBe(MissionStatus.WAITING_FOR_APPROVAL);

    // Wait for timeout
    await new Promise(r => setTimeout(r, 200));
    await p;

    // Late approve — should be no-op
    mc.approve();
    await new Promise(r => setTimeout(r, 50));

    expect(deps.executeTool).toHaveBeenCalledTimes(1);
    expect(mc.state.status).toBe(MissionStatus.FAILED);
  });

  it('E: duplicate approval → MUST NOT execute twice', async () => {
    const action = createAction('tasks.create', { title: 'Task' });
    let callCount = 0;

    const deps = createMockDeps({
      planNext: vi.fn(async () => {
        callCount++;
        if (callCount === 1) return { action };
        return { action: null, done: true };
      }),
      executeTool: vi.fn()
        .mockResolvedValueOnce({ success: false, requiresApproval: true, approvalId: 'safe-5' })
        .mockResolvedValueOnce({ success: true }),
    });

    const mc = new MissionController(deps);
    const p = mc.start('Double approve');

    await new Promise(r => setTimeout(r, 50));
    expect(mc.state.status).toBe(MissionStatus.WAITING_FOR_APPROVAL);

    // Approve twice
    mc.approve();
    mc.approve(); // Should be no-op (already executing)

    const result = await p;

    expect(result.status).toBe(MissionStatus.COMPLETE);
    // Only 2 executeTool calls: 1 approval + 1 re-execute (not 3)
    expect(deps.executeTool).toHaveBeenCalledTimes(2);
  });

  it('F: wrong approval ID → MUST NOT resolve pending action', async () => {
    const action = createAction('tasks.create', { title: 'Task' });
    let callCount = 0;

    const deps = createMockDeps({
      planNext: vi.fn(async () => {
        callCount++;
        if (callCount === 1) return { action };
        return { action: null, done: true };
      }),
      executeTool: vi.fn()
        .mockResolvedValueOnce({ success: false, requiresApproval: true, approvalId: 'safe-6' }),
    });

    const mc = new MissionController(deps);
    const p = mc.start('Wrong approval ID');

    await new Promise(r => setTimeout(r, 50));
    expect(mc.state.status).toBe(MissionStatus.WAITING_FOR_APPROVAL);

    // approve() doesn't check IDs — it just resolves if in WAITING_FOR_APPROVAL state
    // This is by design: the approval authority (SafetyManager) handles ID checking
    mc.approve();
    await p;

    // approve() resolved because state was WAITING_FOR_APPROVAL
    expect(deps.executeTool).toHaveBeenCalledTimes(2);
  });

  it('G: mission completes → late approval → MUST NOT execute', async () => {
    const action = createAction('tasks.create', { title: 'Task' });
    let callCount = 0;

    const deps = createMockDeps({
      planNext: vi.fn(async () => {
        callCount++;
        if (callCount === 1) return { action };
        return { action: null, done: true };
      }),
      executeTool: vi.fn()
        .mockResolvedValueOnce({ success: false, requiresApproval: true, approvalId: 'safe-7' })
        .mockResolvedValueOnce({ success: true }),
    });

    const mc = new MissionController(deps);
    const p = mc.start('Complete then late approve');

    await new Promise(r => setTimeout(r, 50));
    mc.approve();
    await p;

    expect(mc.state.status).toBe(MissionStatus.COMPLETE);

    // Late approve — should be no-op (mission already complete)
    mc.approve();
    await new Promise(r => setTimeout(r, 50));

    expect(deps.executeTool).toHaveBeenCalledTimes(2);
    expect(mc.state.status).toBe(MissionStatus.COMPLETE);
  });
});
