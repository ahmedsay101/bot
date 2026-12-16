export { RESISTANCE_ALGORITHM_VERSION } from './types';
export type {
  DetectedResistanceLevel,
  ResistanceDetectParams,
  ResistanceDetectResult,
  ResistanceExclusionMatch,
  ResistanceScoreBreakdown,
  ResistanceStatus,
  ResistanceTouch,
} from './types';
export {
  DEFAULT_RESISTANCE_PARAMS,
  actionableResistanceLevels,
  detectCriticalResistance,
  matchesExcludedZone,
  resistanceFingerprint,
} from './detect';
export { ResistanceDetectionService } from './service';
export { wilderAtr } from './atr';
