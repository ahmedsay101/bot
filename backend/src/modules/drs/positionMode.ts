import type { PositionSide } from '../../types';

export type DrsOrderRole = 'ENTRY' | 'TP' | 'SL';

export interface DrsOrderModeParams {
  positionSide: PositionSide;
  reduceOnly: boolean;
}

/**
 * Hedge Mode: SHORT leg, never reduceOnly (Binance rejects the combo).
 * One-way Mode: positionSide BOTH; reduceOnly only on closing TP/SL buys.
 */
export function drsOrderMode(hedgeMode: boolean, role: DrsOrderRole): DrsOrderModeParams {
  if (hedgeMode) {
    return { positionSide: 'SHORT', reduceOnly: false };
  }
  return {
    positionSide: 'BOTH',
    reduceOnly: role === 'TP' || role === 'SL',
  };
}

export function parseDualSidePosition(value: unknown): boolean {
  return value === true || value === 'true';
}
