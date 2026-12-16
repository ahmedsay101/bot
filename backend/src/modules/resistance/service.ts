import type { PrismaClient } from '@prisma/client';
import type { BinanceClient } from '../binance/client';
import { createContextLogger } from '../logger';
import type { Candle } from '../trend/trendCalc';
import {
  DEFAULT_RESISTANCE_PARAMS,
  actionableResistanceLevels,
  detectCriticalResistance,
} from './detect';
import type {
  ResistanceDetectParams,
  ResistanceDetectResult,
  ResistanceExclusionMatch,
} from './types';

const log = createContextLogger('ResistanceDetectionService');

/** Structural delegate — avoids PrismaClient generic dropping model getters. */
interface DrsExclusionDelegate {
  findMany(args?: { where?: { symbol?: string } }): Promise<ResistanceExclusionMatch[]>;
}

type PrismaWithDrsExclusion = PrismaClient & { drsExclusion: DrsExclusionDelegate };

export interface ResistanceDetectionServiceDeps {
  binance: BinanceClient;
  db?: PrismaClient;
}

/**
 * Independently callable daily critical-resistance engine.
 * Does not place orders and does not start the trading engine.
 */
export class ResistanceDetectionService {
  constructor(private readonly deps: ResistanceDetectionServiceDeps) {}

  async loadDailyCandles(symbol: string, lookbackDays: number): Promise<Candle[]> {
    const days = Math.max(30, Math.min(1500, Math.floor(lookbackDays)));
    return this.deps.binance.getKlines(symbol.toUpperCase(), '1d', days + 5);
  }

  async loadExclusions(symbol?: string): Promise<ResistanceExclusionMatch[]> {
    if (this.deps.db == null) return [];
    try {
      const rows = await (this.deps.db as PrismaWithDrsExclusion).drsExclusion.findMany({
        where: symbol != null ? { symbol: symbol.toUpperCase() } : undefined,
      });
      return rows.map((r) => ({
        fingerprint: r.fingerprint,
        zoneLower: r.zoneLower,
        zoneUpper: r.zoneUpper,
        symbol: r.symbol,
      }));
    } catch (err) {
      log.warn('Could not load DRS exclusions (table may not exist yet)', { error: String(err) });
      return [];
    }
  }

  async detect(params: ResistanceDetectParams): Promise<ResistanceDetectResult> {
    const symbol = params.symbol.toUpperCase();
    const lookbackDays = params.lookbackDays ?? DEFAULT_RESISTANCE_PARAMS.lookbackDays;
    const timeframe = params.timeframe ?? '1d';
    const [candles, exclusions] = await Promise.all([
      this.loadDailyCandles(symbol, lookbackDays),
      this.loadExclusions(symbol),
    ]);
    const last = candles[candles.length - 1];
    const currentPrice = params.currentPrice ?? last?.close;
    const result = detectCriticalResistance(
      candles,
      { ...params, symbol, timeframe, lookbackDays, currentPrice },
      exclusions,
    );
    log.info('[DRS] RESISTANCE_DETECT', {
      symbol,
      completed: result.completedCandleCount,
      valid: result.valid.length,
      excluded: result.excluded.length,
      broken: result.broken.length,
    });
    return result;
  }

  async detectActionable(params: ResistanceDetectParams) {
    const result = await this.detect(params);
    return { result, actionable: actionableResistanceLevels(result) };
  }
}
