import type { Candle } from '../trend/trendCalc';

export const RESISTANCE_ALGORITHM_VERSION = 'drs-resistance-v2';

export type ResistanceStatus =
  | 'VALID'
  | 'BROKEN'
  | 'INVALIDATED'
  | 'RETEST'
  | 'EXCLUDED';

export interface ResistanceDetectParams {
  symbol: string;
  timeframe?: string;
  lookbackDays?: number;
  swingLeft?: number;
  swingRight?: number;
  atrPeriod?: number;
  atrTolerance?: number;
  clusterAtrMult?: number;
  clusterPctFloor?: number;
  clusterPctCap?: number;
  minTouches?: number;
  minScore?: number;
  maxLevels?: number;
  invalidationAtrMult?: number;
  minTouchSeparationBars?: number;
  recencyHalfLifeDays?: number;
  currentPrice?: string;
  now?: number;
}

export interface ResistanceExclusionMatch {
  fingerprint: string;
  zoneLower: string;
  zoneUpper: string;
  symbol: string;
}

export interface ResistanceTouch {
  openTime: number;
  closeTime: number;
  price: string;
  close: string;
  wickRatio: string;
  nextDropPct: string;
}

export interface ResistanceScoreBreakdown {
  touches: number;
  independence: number;
  rejection: number;
  recency: number;
  significance: number;
  intact: number;
  overhead: number;
  total: number;
}

export interface DetectedResistanceLevel {
  id: string;
  fingerprint: string;
  symbol: string;
  timeframe: string;
  zoneLower: string;
  zoneUpper: string;
  representativePrice: string;
  score: number;
  scoreBreakdown: ResistanceScoreBreakdown;
  touchCount: number;
  independentTouches: number;
  touches: ResistanceTouch[];
  firstDetectedAt: number;
  lastTouchAt: number;
  status: ResistanceStatus;
  permanentlyExcluded: boolean;
  currentPrice: string;
  distanceAbs: string;
  distancePct: string;
  detectedAt: number;
  algorithmVersion: string;
}

export interface ResistanceDetectResult {
  symbol: string;
  timeframe: string;
  lookbackDays: number;
  currentPrice: string;
  algorithmVersion: string;
  detectedAt: number;
  candleCount: number;
  completedCandleCount: number;
  valid: DetectedResistanceLevel[];
  broken: DetectedResistanceLevel[];
  invalidated: DetectedResistanceLevel[];
  excluded: DetectedResistanceLevel[];
  /** Informational only — never used for entries. */
  belowThreshold: DetectedResistanceLevel[];
  all: DetectedResistanceLevel[];
}

export interface CompletedCandle extends Candle {
  index: number;
}

export { type Candle };
