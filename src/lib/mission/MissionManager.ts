import { EventBus } from '@/lib/core/events';
import { SessionId, MissionState } from '@/lib/core/types';
import { timingLogger } from '@/lib/core/timing';
import { Mission, MissionDefinition, MissionStep, MissionContext } from './types';

export class MissionManager {
  private missions = new Map<string, Mission>();
  private definitions = new Map<string, MissionDefinition>();
  private cancelledMissions = new Set<string>();

  constructor(private eventBus: EventBus) {}

  registerMission(definition: MissionDefinition): void {
    this.definitions.set(definition.name, definition);
  }

  getMission(missionId: string): Mission | undefined {
    return this.missions.get(missionId);
  }

  getActiveMissions(sessionId?: SessionId): Mission[] {
    return Array.from(this.missions.values()).filter(
      (m) =>
        m.state !== MissionState.COMPLETED &&
        m.state !== MissionState.FAILED &&
        (!sessionId || m.sessionId === sessionId)
    );
  }

  async startMission(
    sessionId: SessionId,
    missionName: string,
    input?: Record<string, unknown>
  ): Promise<Mission> {
    const definition = this.definitions.get(missionName);
    if (!definition) {
      throw new Error(`Mission "${missionName}" not registered`);
    }

    const missionId = `mission-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

    const steps: MissionStep[] = definition.steps.map((step, index) => ({
      id: `step-${index}`,
      name: step.name,
      status: 'pending' as const,
    }));

    const mission: Mission = {
      id: missionId,
      sessionId,
      name: definition.name,
      description: definition.description,
      state: MissionState.CREATED,
      steps,
      currentStepIndex: 0,
      createdAt: Date.now(),
    };

    this.missions.set(missionId, mission);

    this.eventBus.publish('mission.created', {
      sessionId,
      missionId,
      description: definition.description,
      timestamp: Date.now(),
    });

    timingLogger.log({
      event: 'mission.created',
      timestamp: performance.now(),
      sessionId,
      metadata: { missionId, name: definition.name },
    });

    await this.executeMission(mission, definition, input);

    return mission;
  }

  private async executeMission(
    mission: Mission,
    definition: MissionDefinition,
    input?: Record<string, unknown>
  ): Promise<void> {
    mission.state = MissionState.RUNNING;
    mission.startedAt = Date.now();

    this.eventBus.publish('mission.started', {
      sessionId: mission.sessionId,
      missionId: mission.id,
      timestamp: Date.now(),
    });

    const previousResults = new Map<string, unknown>();

    for (let i = 0; i < definition.steps.length; i++) {
      if (this.cancelledMissions.has(mission.id)) {
        this.cancelledMissions.delete(mission.id);
        return;
      }

      const stepDef = definition.steps[i];
      const step = mission.steps[i];

      mission.currentStepIndex = i;

      if (stepDef.skip && stepDef.skip({ sessionId: mission.sessionId, missionId: mission.id, stepId: step.id, previousResults })) {
        step.status = 'skipped';
        continue;
      }

      step.status = 'in_progress';
      step.startedAt = Date.now();

      this.eventBus.publish('mission.progress', {
        sessionId: mission.sessionId,
        missionId: mission.id,
        progress: `Starting step: ${step.name}`,
        timestamp: Date.now(),
      });

      try {
        const context: MissionContext = {
          sessionId: mission.sessionId,
          missionId: mission.id,
          stepId: step.id,
          previousResults,
        };

        const result = await stepDef.action(context);

        if (this.cancelledMissions.has(mission.id)) {
          this.cancelledMissions.delete(mission.id);
          return;
        }

        step.status = 'completed';
        step.result = result;
        step.completedAt = Date.now();
        previousResults.set(step.id, result);

        this.eventBus.publish('mission.progress', {
          sessionId: mission.sessionId,
          missionId: mission.id,
          progress: `Completed step: ${step.name}`,
          timestamp: Date.now(),
        });
      } catch (error) {
        step.status = 'failed';
        step.error = error instanceof Error ? error.message : String(error);
        step.completedAt = Date.now();

        mission.state = MissionState.FAILED;
        mission.error = step.error;
        mission.completedAt = Date.now();

        this.eventBus.publish('mission.failed', {
          sessionId: mission.sessionId,
          missionId: mission.id,
          error: step.error,
          timestamp: Date.now(),
        });

        timingLogger.log({
          event: 'mission.failed',
          timestamp: performance.now(),
          sessionId: mission.sessionId,
          metadata: { missionId: mission.id, failedStep: step.name, error: step.error },
        });

        return;
      }
    }

    if (this.cancelledMissions.has(mission.id)) {
      this.cancelledMissions.delete(mission.id);
      return;
    }

    mission.state = MissionState.COMPLETED;
    mission.completedAt = Date.now();
    mission.result = previousResults;

    this.eventBus.publish('mission.completed', {
      sessionId: mission.sessionId,
      missionId: mission.id,
      timestamp: Date.now(),
    });

    timingLogger.log({
      event: 'mission.completed',
      timestamp: performance.now(),
      sessionId: mission.sessionId,
      metadata: {
        missionId: mission.id,
        duration: mission.completedAt - (mission.startedAt ?? mission.createdAt),
        stepsCompleted: mission.steps.filter((s) => s.status === 'completed').length,
      },
    });
  }

  cancelMission(missionId: string): boolean {
    const mission = this.missions.get(missionId);
    if (!mission) return false;

    if (mission.state === MissionState.COMPLETED || mission.state === MissionState.FAILED) {
      return false;
    }

    this.cancelledMissions.add(missionId);

    mission.state = MissionState.FAILED;
    mission.error = 'Mission cancelled';
    mission.completedAt = Date.now();

    this.eventBus.publish('mission.failed', {
      sessionId: mission.sessionId,
      missionId,
      error: 'Mission cancelled',
      timestamp: Date.now(),
    });

    return true;
  }

  clearCompleted(): void {
    for (const [id, mission] of this.missions) {
      if (mission.state === MissionState.COMPLETED || mission.state === MissionState.FAILED) {
        this.missions.delete(id);
      }
    }
  }
}
