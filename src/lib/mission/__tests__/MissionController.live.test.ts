/**
 * MissionController live integration tests — realistic multi-step mission flows.
 *
 * These tests exercise the full PLAN→OBSERVE→ACT→VERIFY loop with
 * realistic mock wiring that simulates real tool behavior.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { MissionController, type MissionDeps } from '../MissionController';
import { MissionStatus } from '../types';
import type { MissionAction, MissionStepRecord } from '../types';

// ─── Realistic Mock Wiring ──────────────────────────────────────────────────

function createLiveDeps(overrides?: Partial<MissionDeps>): MissionDeps {
  return {
    planNext: vi.fn().mockResolvedValue({ action: null, done: true }),
    executeTool: vi.fn().mockResolvedValue({ success: true }),
    observe: vi.fn().mockResolvedValue('Desktop: idle'),
    verify: vi.fn().mockResolvedValue({ verified: true }),
    emit: vi.fn(),
    ...overrides,
  };
}

// ─── Mission A: Launch Notepad ──────────────────────────────────────────────

describe('Mission A — Launch Notepad', () => {
  it('launches Notepad and completes', async () => {
    let step = 0;
    const deps = createLiveDeps({
      planNext: vi.fn(async () => {
        step++;
        if (step === 1) return {
          action: {
            tool: 'desktop.launch_app',
            input: { application: 'notepad' },
            reason: 'Launch Notepad to start the mission',
            expectedOutcome: 'Notepad window appears on screen',
          },
        };
        return { action: null, done: true };
      }),
      executeTool: vi.fn(async ({ tool }) => {
        if (tool === 'desktop.launch_app') {
          return { success: true, data: { launched: true, verified: true } };
        }
        return { success: false, error: `Unknown tool: ${tool}` };
      }),
      observe: vi.fn(async () => 'Desktop: Notepad window open'),
      verify: vi.fn(async ({ tool, expectedOutcome }) => {
        if (tool === 'desktop.launch_app') {
          return { verified: true, reason: 'Notepad window confirmed' };
        }
        return { verified: true };
      }),
    });

    const mc = new MissionController(deps);
    const result = await mc.start('Launch Notepad');

    expect(result.status).toBe(MissionStatus.COMPLETE);
    expect(result.stepsCompleted).toBe(1);
    expect(result.stepsAttempted).toBe(1);
    expect(deps.executeTool).toHaveBeenCalledTimes(1);
    expect(deps.verify).toHaveBeenCalledTimes(1);
  });
});

// ─── Mission B: Launch Notepad + Type Text ──────────────────────────────────

describe('Mission B — Launch Notepad + Type Hello', () => {
  it('launches Notepad then types text', async () => {
    let step = 0;
    const deps = createLiveDeps({
      planNext: vi.fn(async () => {
        step++;
        if (step === 1) return {
          action: {
            tool: 'desktop.launch_app',
            input: { application: 'notepad' },
            reason: 'Open Notepad',
            expectedOutcome: 'Notepad window appears',
          },
        };
        if (step === 2) return {
          action: {
            tool: 'desktop.type_text',
            input: { elementIndex: 5, text: 'Hello OPERO' },
            reason: 'Type greeting into Notepad',
            expectedOutcome: 'Text appears in Notepad',
          },
        };
        return { action: null, done: true };
      }),
      executeTool: vi.fn(async ({ tool, input }) => {
        if (tool === 'desktop.launch_app') {
          return { success: true, data: { launched: true, verified: true } };
        }
        if (tool === 'desktop.type_text') {
          return { success: true, data: { textLength: (input as any).text.length } };
        }
        return { success: false, error: `Unknown tool: ${tool}` };
      }),
      observe: vi.fn(async () => 'Desktop: Notepad with text'),
      verify: vi.fn(async () => ({ verified: true })),
    });

    const mc = new MissionController(deps);
    const result = await mc.start('Launch Notepad and type Hello OPERO');

    expect(result.status).toBe(MissionStatus.COMPLETE);
    expect(result.stepsCompleted).toBe(2);
    expect(result.stepsAttempted).toBe(2);
    expect(deps.executeTool).toHaveBeenCalledTimes(2);
    expect(deps.verify).toHaveBeenCalledTimes(2);
  });
});

// ─── Mission C: Multi-Step with Verification Failure ────────────────────────

describe('Mission C — Recovery after verification failure', () => {
  it('retries when verification fails then succeeds', async () => {
    let step = 0;
    let verifyCount = 0;

    const deps = createLiveDeps({
      planNext: vi.fn(async () => {
        step++;
        if (step <= 2) return {
          action: {
            tool: 'desktop.click',
            input: { x: 100, y: 200 },
            reason: 'Click target button',
            expectedOutcome: 'Button is clicked',
          },
        };
        return { action: null, done: true };
      }),
      executeTool: vi.fn(async () => ({ success: true })),
      observe: vi.fn(async () => 'Desktop: button visible'),
      verify: vi.fn(async () => {
        verifyCount++;
        if (verifyCount === 1) {
          return { verified: false, reason: 'Button not clicked — still in original state' };
        }
        return { verified: true, reason: 'Button click confirmed' };
      }),
    });

    const mc = new MissionController(deps);
    const result = await mc.start('Click a button');

    expect(result.status).toBe(MissionStatus.COMPLETE);
    expect(result.stepsCompleted).toBe(1);
    // First attempt fails verification, second succeeds
    expect(deps.executeTool).toHaveBeenCalledTimes(2);
    expect(deps.verify).toHaveBeenCalledTimes(2);
  });
});

// ─── Mission D: Action Failure + Recovery ───────────────────────────────────

describe('Mission D — Recovery after action failure', () => {
  it('recovers when tool execution fails', async () => {
    let step = 0;

    const deps = createLiveDeps({
      planNext: vi.fn(async () => {
        step++;
        if (step === 1) return {
          action: {
            tool: 'desktop.launch_app',
            input: { application: 'notepad' },
            reason: 'Launch Notepad',
            expectedOutcome: 'Notepad appears',
          },
        };
        if (step === 2) return {
          action: {
            tool: 'desktop.type_text',
            input: { elementIndex: 3, text: 'Recovery text' },
            reason: 'Type into recovered state',
            expectedOutcome: 'Text appears',
          },
        };
        return { action: null, done: true };
      }),
      executeTool: vi.fn(async ({ tool }) => {
        if (tool === 'desktop.launch_app') {
          return { success: false, error: 'Window not found' };
        }
        if (tool === 'desktop.type_text') {
          return { success: true, data: { textLength: 14 } };
        }
        return { success: true };
      }),
      observe: vi.fn(async () => 'Desktop: error state, retrying'),
      verify: vi.fn(async () => ({ verified: true })),
    });

    const mc = new MissionController(deps);
    const result = await mc.start('Launch and type with failure');

    // First action fails, brain replans with type_text
    expect(result.status).toBe(MissionStatus.COMPLETE);
    expect(result.stepsAttempted).toBe(2);
    // failureCount resets to 0 after successful verification
    expect(result.failureCount).toBe(0);
  });
});

// ─── Mission E: Duplicate Action Detection ──────────────────────────────────

describe('Mission E — Duplicate action prevention in loop', () => {
  it('skips repeated identical actions', async () => {
    let step = 0;
    const deps = createLiveDeps({
      planNext: vi.fn(async () => {
        step++;
        // Return the same action 4 times (brain is stuck)
        if (step <= 4) return {
          action: {
            tool: 'desktop.click',
            input: { x: 100, y: 200 },
            reason: 'Click same spot',
            expectedOutcome: 'Nothing changes',
          },
        };
        return { action: null, done: true };
      }),
      observe: vi.fn(async () => 'Desktop: same state'),
    });

    const mc = new MissionController(deps, { maxStalledSteps: 2 });
    const result = await mc.start('Stuck clicking same spot');

    // Should detect stall from duplicate actions
    expect(result.status).toBe(MissionStatus.UNCERTAIN);
    // 3 steps attempted (4th planNext returns null → mission complete before stall check)
    expect(result.stepsAttempted).toBe(3);
    // Only 2 executions (3rd is skipped as duplicate)
    expect(deps.executeTool).toHaveBeenCalledTimes(2);
  });
});

// ─── Mission F: STOP During Multi-Step ──────────────────────────────────────

describe('Mission F — STOP during multi-step mission', () => {
  it('stops cleanly mid-mission', async () => {
    let step = 0;
    const deps = createLiveDeps({
      planNext: vi.fn(async () => {
        step++;
        if (step <= 3) return {
          action: {
            tool: 'desktop.type_text',
            input: { elementIndex: step, text: `step-${step}` },
            reason: `Type step ${step}`,
            expectedOutcome: `Text ${step} appears`,
          },
        };
        // Block on 4th call
        await new Promise<void>((r) => setTimeout(r, 10000));
        return { action: null, done: true };
      }),
      executeTool: vi.fn(async () => ({ success: true })),
      observe: vi.fn(async () => 'Desktop: typing'),
      verify: vi.fn(async () => ({ verified: true })),
    });

    const mc = new MissionController(deps);
    const p = mc.start('Multi-step with stop');

    // Let first 3 steps execute
    await new Promise((r) => setTimeout(r, 100));

    // Stop mid-mission
    mc.stop();
    const result = await p;

    expect(result.status).toBe(MissionStatus.STOPPED);
    expect(result.stepsCompleted).toBe(3);
  });
});

// ─── Mission G: Max Steps Limit ─────────────────────────────────────────────

describe('Mission G — Max steps limit enforced', () => {
  it('fails when max steps exceeded', async () => {
    let step = 0;
    const deps = createLiveDeps({
      planNext: vi.fn(async () => {
        step++;
        return {
          action: {
            tool: 'desktop.type_text',
            input: { elementIndex: step, text: `item-${step}` },
            reason: `Type item ${step}`,
            expectedOutcome: `Item ${step} typed`,
          },
        };
      }),
      observe: vi.fn(async () => `Desktop: step ${step}`),
    });

    const mc = new MissionController(deps, { maxSteps: 5 });
    const result = await mc.start('Too many steps');

    expect(result.status).toBe(MissionStatus.FAILED);
    expect(result.stepsAttempted).toBe(5);
  });
});

// ─── Mission H: Duration Limit ──────────────────────────────────────────────

describe('Mission H — Duration limit enforced', () => {
  it('fails when duration exceeded', async () => {
    let step = 0;
    const deps = createLiveDeps({
      planNext: vi.fn(async () => {
        step++;
        return {
          action: {
            tool: 'desktop.type_text',
            input: { elementIndex: step, text: `slow-${step}` },
            reason: `Slow step ${step}`,
            expectedOutcome: `Step ${step} done`,
          },
        };
      }),
      executeTool: vi.fn().mockImplementation(() =>
        new Promise((r) => setTimeout(() => r({ success: true }), 50))
      ),
      observe: vi.fn(async () => `Desktop: slow step ${step}`),
    });

    const mc = new MissionController(deps, { maxDurationMs: 150 });
    const result = await mc.start('Slow mission');

    expect(result.status).toBe(MissionStatus.FAILED);
  });
});

// ─── Mission I: Brain Says Mission Impossible ────────────────────────────────

describe('Mission I — Brain reports failure', () => {
  it('fails when brain says cannot proceed', async () => {
    const deps = createLiveDeps({
      planNext: vi.fn().mockResolvedValue({
        failed: true,
        error: 'No valid actions available for this objective',
      }),
    });

    const mc = new MissionController(deps);
    const result = await mc.start('Impossible mission');

    expect(result.status).toBe(MissionStatus.FAILED);
    expect(result.stepsAttempted).toBe(0);
  });
});

// ─── Mission J: Immediate Completion ────────────────────────────────────────

describe('Mission J — Brain completes immediately', () => {
  it('completes when brain says done on first call', async () => {
    const deps = createLiveDeps({
      planNext: vi.fn().mockResolvedValue({ done: true }),
    });

    const mc = new MissionController(deps);
    const result = await mc.start('Already done');

    expect(result.status).toBe(MissionStatus.COMPLETE);
    expect(result.stepsAttempted).toBe(0);
  });
});

// ─── Events ─────────────────────────────────────────────────────────────────

describe('Mission events — comprehensive', () => {
  it('emits all expected event types for a 2-step mission', async () => {
    let step = 0;
    const deps = createLiveDeps({
      planNext: vi.fn(async () => {
        step++;
        if (step <= 2) return {
          action: {
            tool: 'desktop.type_text',
            input: { elementIndex: step, text: `text-${step}` },
            reason: `Step ${step}`,
            expectedOutcome: `Text ${step} done`,
          },
        };
        return { action: null, done: true };
      }),
      observe: vi.fn(async () => 'Desktop: updated'),
    });

    const mc = new MissionController(deps);
    await mc.start('Two-step event test');

    const events = (deps.emit as any).mock.calls.map((c: any) => c[0]);
    const eventTypes = events.map((e: any) => e.type);

    // Should have: status_changed (PLANNING), action_planned (x2), observation (x2),
    // step_completed (x2), observation, status_changed, mission_complete
    expect(eventTypes).toContain('status_changed');
    expect(eventTypes).toContain('action_planned');
    expect(eventTypes).toContain('step_completed');
    expect(eventTypes).toContain('mission_complete');
    expect(eventTypes.filter((t: string) => t === 'step_completed')).toHaveLength(2);
  });
});

// ─── State Consistency ──────────────────────────────────────────────────────

describe('State consistency after completion', () => {
  it('all counters are consistent after a 3-step mission', async () => {
    let step = 0;
    let observeCount = 0;
    const deps = createLiveDeps({
      planNext: vi.fn(async () => {
        step++;
        if (step <= 3) return {
          action: {
            tool: 'desktop.type_text',
            input: { elementIndex: step, text: `step-${step}` },
            reason: `Step ${step}`,
            expectedOutcome: `Step ${step} done`,
          },
        };
        return { action: null, done: true };
      }),
      observe: vi.fn(async () => `Desktop: observation ${++observeCount}`),
    });

    const mc = new MissionController(deps);
    const result = await mc.start('Three-step consistency');

    expect(result.status).toBe(MissionStatus.COMPLETE);
    expect(result.stepsCompleted).toBe(3);
    expect(result.stepsAttempted).toBe(3);
    expect(result.failureCount).toBe(0);
    expect(result.stalledCount).toBe(0);
    expect(result.steps).toHaveLength(3);
    expect(result.steps.every((s) => s.completedAt !== undefined)).toBe(true);
  });
});
