/**
 * Mission module — PLAN→OBSERVE→ACT→VERIFY loop for multi-step computer tasks.
 */

export { MissionController } from './MissionController';
export type { MissionDeps } from './MissionController';
export { createProductionMissionDeps } from './MissionDeps';
export type { MissionDepsConfig } from './MissionDeps';
export {
  MissionStatus,
  ALLOWED_TRANSITIONS,
  DEFAULT_MISSION_CONFIG,
} from './types';
export type {
  MissionState,
  MissionAction,
  MissionStepRecord,
  MissionConfig,
  MissionEvent,
} from './types';
