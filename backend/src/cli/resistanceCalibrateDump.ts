/**
 * Isolated dump of frozen resistance detection for calibration.
 * Does not change detect.ts or trading execution.
 *
 * Usage: npx ts-node --transpile-only src/cli/resistanceCalibrateDump.ts --symbol SKYAIUSDT
 */
import 'dotenv/config';
import fs from 'fs';
import path from 'path';
import Decimal from 'decimal.js';
import { BinanceClient } from '../modules/binance/client';
import { ResistanceDetectionService } from '../modules/resistance/service';
import { DEFAULT_RESISTANCE_PARAMS } from '../modules/resistance/detect';
import type { Candle } from '../modules/trend/trendCalc';
import type { DetectedResistanceLevel } from '../modules/resistance/types';

function arg(name: string, fallback?: string): string | undefined {
  const idx = process.argv.indexOf(`--${name}`);
  if (idx >= 0 && process.argv[idx + 1] != null) return process.argv[idx + 1];
  return fallback;
}

function iso(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

function findSwingHighs(candles: Candle[], left: number, right: number) {
  const out: Array<{ index: number; openTime: number; high: string; close: string }> = [];
  const l = Math.max(1, left);
  const r = Math.max(1, right);
  for (let i = l; i < candles.length - r; i++) {
    const h = new Decimal(candles[i].high);
    let isHigh = true;
    for (let k = 1; k <= l; k++) {
      if (h.lt(candles[i - k].high)) {
        isHigh = false;
        break;
      }
    }
    if (!isHigh) continue;
    for (let k = 1; k <= r; k++) {
      if (h.lte(candles[i + k].high)) {
        isHigh = false;
        break;
      }
    }
    if (isHigh) {
      out.push({
        index: i,
        openTime: candles[i].openTime,
        high: candles[i].high,
        close: candles[i].close,
      });
    }
  }
  return out;
}

function summarizeLevel(
  level: DetectedResistanceLevel,
  completed: Candle[],
  swings: Array<{ index: number; openTime: number; high: string; close: string }>,
) {
  const lo = new Decimal(level.zoneLower);
  const hi = new Decimal(level.zoneUpper);
  const memberSwings = swings.filter((s) => {
    const p = new Decimal(s.high);
    return p.gte(lo) && p.lte(hi);
  });
  return {
    id: level.id,
    fingerprint: level.fingerprint,
    status: level.status,
    representativePrice: level.representativePrice,
    zoneLower: level.zoneLower,
    zoneUpper: level.zoneUpper,
    score: level.score,
    scoreBreakdown: level.scoreBreakdown,
    touchCount: level.touchCount,
    independentTouches: level.independentTouches,
    distanceAbs: level.distanceAbs,
    distancePct: level.distancePct,
    firstDetectedAt: iso(level.firstDetectedAt),
    lastTouchAt: iso(level.lastTouchAt),
    swingHighs: memberSwings.map((s) => ({
      date: iso(s.openTime),
      high: s.high,
      close: s.close,
    })),
    touches: level.touches.map((t) => ({
      date: iso(t.openTime),
      high: t.price,
      close: t.close,
      wickRatioAtr: t.wickRatio,
      next5BarDropPct: t.nextDropPct,
    })),
  };
}

async function main(): Promise<void> {
  const symbol = (arg('symbol') ?? arg('s'))?.toUpperCase();
  if (symbol == null || symbol.length < 4) {
    console.error('Usage: npx ts-node --transpile-only src/cli/resistanceCalibrateDump.ts --symbol SKYAIUSDT');
    process.exit(1);
  }

  const lookbackDays = Number(arg('lookback', String(DEFAULT_RESISTANCE_PARAMS.lookbackDays)));
  const minScore = Number(arg('minScore', String(DEFAULT_RESISTANCE_PARAMS.minScore)));

  const binance = new BinanceClient();
  await binance.initialize();
  const service = new ResistanceDetectionService({ binance });
  const [candles, markPrice, result] = await Promise.all([
    service.loadDailyCandles(symbol, lookbackDays),
    binance.getMarkPrice(symbol).catch(() => null),
    service.detect({ symbol, lookbackDays, minScore, timeframe: '1d' }),
  ]);

  const completed = candles
    .filter((c) => c.isClosed !== false)
    .sort((a, b) => a.openTime - b.openTime);
  const swings = findSwingHighs(
    completed,
    DEFAULT_RESISTANCE_PARAMS.swingLeft,
    DEFAULT_RESISTANCE_PARAMS.swingRight,
  );
  const first = completed[0];
  const last = completed[completed.length - 1];
  const forming = candles.find((c) => c.isClosed === false);

  const payload = {
    sessionKind: 'initial_detection',
    symbol,
    algorithmVersion: result.algorithmVersion,
    detectedAt: new Date(result.detectedAt).toISOString(),
    markPrice,
    lastCompletedClose: last?.close ?? null,
    currentPriceUsedByEngine: result.currentPrice,
    data: {
      interval: '1d',
      lookbackDaysRequested: lookbackDays,
      candleCountFetched: candles.length,
      completedCandleCount: completed.length,
      firstCompletedOpen: first ? iso(first.openTime) : null,
      lastCompletedOpen: last ? iso(last.openTime) : null,
      lastCompletedCloseTime: last ? new Date(last.closeTime).toISOString() : null,
      formingDaily: forming
        ? { openTime: iso(forming.openTime), high: forming.high, close: forming.close }
        : null,
      rangeLow: completed.reduce((m, c) => Math.min(m, Number(c.low)), Number(first?.low ?? 0)),
      rangeHigh: completed.reduce((m, c) => Math.max(m, Number(c.high)), Number(first?.high ?? 0)),
      swingHighCount: swings.length,
    },
    params: DEFAULT_RESISTANCE_PARAMS,
    counts: {
      validCritical: result.valid.length,
      broken: result.broken.length,
      invalidated: result.invalidated.length,
      excluded: result.excluded.length,
      belowThreshold: result.belowThreshold.length,
      all: result.all.length,
    },
    valid: result.valid.map((l) => summarizeLevel(l, completed, swings)),
    broken: result.broken.map((l) => summarizeLevel(l, completed, swings)),
    invalidated: result.invalidated.map((l) => summarizeLevel(l, completed, swings)),
    retest: result.all
      .filter((l) => l.status === 'RETEST')
      .map((l) => summarizeLevel(l, completed, swings)),
    belowThreshold: result.belowThreshold.map((l) => summarizeLevel(l, completed, swings)),
    excluded: result.excluded.map((l) => summarizeLevel(l, completed, swings)),
    swingHighs: swings.map((s) => ({ date: iso(s.openTime), high: s.high, close: s.close })),
  };

  const outDir = path.resolve(__dirname, '../../calibration/sessions');
  fs.mkdirSync(outDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const outPath = path.join(outDir, `${symbol}-${stamp}-v1.json`);
  fs.writeFileSync(outPath, JSON.stringify(payload, null, 2), 'utf8');
  console.log(JSON.stringify({ outPath, ...payload.counts, markPrice, currentPrice: result.currentPrice }, null, 2));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
