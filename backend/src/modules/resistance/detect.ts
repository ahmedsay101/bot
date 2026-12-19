import crypto from 'crypto';
import Decimal from 'decimal.js';
import type { Candle } from '../trend/trendCalc';
import { atrAt, wilderAtr } from './atr';
import {
  RESISTANCE_ALGORITHM_VERSION,
  type DetectedResistanceLevel,
  type ResistanceDetectParams,
  type ResistanceDetectResult,
  type ResistanceExclusionMatch,
  type ResistanceScoreBreakdown,
  type ResistanceStatus,
  type ResistanceTouch,
} from './types';

export const DEFAULT_RESISTANCE_PARAMS = {
  timeframe: '1d',
  lookbackDays: 365,
  swingLeft: 3,
  swingRight: 3,
  atrPeriod: 14,
  atrTolerance: 0.25,
  clusterAtrMult: 1,
  clusterPctFloor: 0.06,
  clusterPctCap: 0.1,
  minTouches: 2,
  minScore: 75,
  maxLevels: 10,
  invalidationAtrMult: 0.25,
  minTouchSeparationBars: 5,
  recencyHalfLifeDays: 90,
} as const;

function completedCandles(candles: Candle[]): Candle[] {
  const sorted = [...candles].sort((a, b) => a.openTime - b.openTime);
  const unique: Candle[] = [];
  const seen = new Set<number>();
  for (const c of sorted) {
    if (seen.has(c.openTime)) continue;
    seen.add(c.openTime);
    unique.push(c);
  }
  return unique.filter((c) => c.isClosed !== false);
}

interface SwingHigh {
  index: number;
  candle: Candle;
  price: Decimal;
}

function findSwingHighs(candles: Candle[], left: number, right: number): SwingHigh[] {
  const out: SwingHigh[] = [];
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
    if (isHigh) out.push({ index: i, candle: candles[i], price: h });
  }
  return out;
}

interface Cluster {
  members: SwingHigh[];
}

function clusterTolerance(
  price: Decimal,
  localAtr: Decimal,
  atrMult: number,
  pctFloor: number,
  pctCap: number,
): Decimal {
  const atrPart = localAtr.mul(atrMult);
  const floor = price.mul(pctFloor);
  const cap = price.mul(pctCap);
  return Decimal.min(cap, Decimal.max(atrPart, floor));
}

function clusterSwings(
  swings: SwingHigh[],
  atr: Array<Decimal | null>,
  atrMult: number,
  pctFloor: number,
  pctCap: number,
): Cluster[] {
  const sorted = [...swings].sort((a, b) => b.price.cmp(a.price));
  const clusters: Cluster[] = [];
  for (const s of sorted) {
    const localAtr = atrAt(atr, s.index);
    const candTol = clusterTolerance(s.price, localAtr, atrMult, pctFloor, pctCap);
    let assigned: Cluster | null = null;
    for (const c of clusters) {
      const mean = c.members
        .reduce((acc, m) => acc.plus(m.price), new Decimal(0))
        .div(c.members.length);
      const clusterAtr = c.members.reduce(
        (m, mem) => Decimal.max(m, atrAt(atr, mem.index)),
        new Decimal(0),
      );
      const clusterTol = clusterTolerance(mean, clusterAtr, atrMult, pctFloor, pctCap);
      if (s.price.minus(mean).abs().lte(Decimal.max(candTol, clusterTol))) {
        assigned = c;
        break;
      }
    }
    if (assigned != null) assigned.members.push(s);
    else clusters.push({ members: [s] });
  }
  return clusters;
}

function median(values: Decimal[]): Decimal {
  const s = [...values].sort((a, b) => a.cmp(b));
  const mid = Math.floor(s.length / 2);
  if (s.length % 2 === 1) return s[mid];
  return s[mid - 1].plus(s[mid]).div(2);
}

function zoneIou(
  aLo: Decimal,
  aHi: Decimal,
  bLo: Decimal,
  bHi: Decimal,
): Decimal {
  const interLo = Decimal.max(aLo, bLo);
  const interHi = Decimal.min(aHi, bHi);
  if (interHi.lte(interLo)) return new Decimal(0);
  const inter = interHi.minus(interLo);
  const union = Decimal.max(aHi, bHi).minus(Decimal.min(aLo, bLo));
  if (union.lte(0)) return new Decimal(1);
  return inter.div(union);
}

export function resistanceFingerprint(
  symbol: string,
  timeframe: string,
  representative: Decimal,
  atr: Decimal,
): string {
  const step = Decimal.max(atr.mul('0.5'), representative.mul('0.004'), new Decimal('0.00000001'));
  const bucket = representative.div(step).toDecimalPlaces(0, Decimal.ROUND_HALF_UP);
  return `${symbol.toUpperCase()}|${timeframe}|b${bucket.toFixed(0)}`;
}

export function matchesExcludedZone(
  symbol: string,
  zoneLower: Decimal,
  zoneUpper: Decimal,
  fingerprint: string,
  exclusions: ResistanceExclusionMatch[],
): ResistanceExclusionMatch | null {
  for (const ex of exclusions) {
    if (ex.symbol.toUpperCase() !== symbol.toUpperCase()) continue;
    if (ex.fingerprint === fingerprint) return ex;
    const iou = zoneIou(
      zoneLower,
      zoneUpper,
      new Decimal(ex.zoneLower),
      new Decimal(ex.zoneUpper),
    );
    if (iou.gte('0.45')) return ex;
  }
  return null;
}

function collectTouches(
  candles: Candle[],
  zoneLower: Decimal,
  zoneUpper: Decimal,
  atr: Array<Decimal | null>,
  atrTolerance: number,
  minSep: number,
  memberIndexes: Set<number>,
): { all: ResistanceTouch[]; independent: number } {
  const pad = (i: number) => atrAt(atr, i).mul(atrTolerance);
  const hits: Array<{ i: number; touch: ResistanceTouch }> = [];
  for (let i = 0; i < candles.length; i++) {
    const high = new Decimal(candles[i].high);
    const lo = zoneLower.minus(pad(i));
    const hi = zoneUpper.plus(pad(i));
    const inZone = high.gte(lo) && high.lte(hi);
    if (!inZone) continue;
    const close = new Decimal(candles[i].close);
    const isMember = memberIndexes.has(i);
    const rejected = close.lt(zoneLower);
    // Ignore candles that merely tag the zone without a swing-high or a close-back-below rejection.
    if (!isMember && !rejected) continue;
    const localAtr = Decimal.max(atrAt(atr, i), new Decimal('0.00000001'));
    const wick = Decimal.min(high.minus(close).div(localAtr), new Decimal(8));
    let minLow = new Decimal(candles[i].low);
    const end = Math.min(candles.length - 1, i + 5);
    for (let j = i; j <= end; j++) minLow = Decimal.min(minLow, new Decimal(candles[j].low));
    const drop = high.eq(0) ? new Decimal(0) : high.minus(minLow).div(high);
    hits.push({
      i,
      touch: {
        openTime: candles[i].openTime,
        closeTime: candles[i].closeTime,
        price: high.toFixed(),
        close: close.toFixed(),
        wickRatio: wick.toFixed(6),
        nextDropPct: drop.toFixed(6),
      },
    });
  }

  let independent = 0;
  let lastIndep = -9999;
  for (const h of hits) {
    if (h.i - lastIndep >= minSep) {
      let pulledBack = lastIndep < 0;
      if (!pulledBack) {
        for (let j = lastIndep + 1; j < h.i; j++) {
          const c = new Decimal(candles[j].close);
          if (c.lt(zoneLower.minus(atrAt(atr, j).mul('0.5')))) {
            pulledBack = true;
            break;
          }
        }
      }
      if (pulledBack) {
        independent += 1;
        lastIndep = h.i;
      }
    }
  }
  if (hits.length > 0 && independent === 0) independent = 1;
  return { all: hits.map((h) => h.touch), independent };
}

function classifyStatus(
  candles: Candle[],
  zoneUpper: Decimal,
  atr: Array<Decimal | null>,
  invalidationAtrMult: number,
): ResistanceStatus {
  let consecutiveBreaks = 0;
  let everBroken = false;
  let laterBelow = false;
  for (let i = 0; i < candles.length; i++) {
    const close = new Decimal(candles[i].close);
    const thresh = zoneUpper.plus(atrAt(atr, i).mul(invalidationAtrMult));
    if (close.gt(thresh)) {
      everBroken = true;
      consecutiveBreaks += 1;
      laterBelow = false;
    } else {
      consecutiveBreaks = 0;
      if (everBroken && close.lt(zoneUpper)) laterBelow = true;
    }
  }
  if (consecutiveBreaks >= 2) return 'INVALIDATED';
  // Failed breakout: price has returned below the shelf, so it is resistance again.
  if (everBroken && laterBelow) return 'VALID';
  if (everBroken) return 'BROKEN';
  return 'VALID';
}

function scoreLevel(opts: {
  independent: number;
  touchCount: number;
  touches: ResistanceTouch[];
  lastTouchAt: number;
  now: number;
  recencyHalfLifeDays: number;
  zoneMid: Decimal;
  rangeLow: Decimal;
  rangeHigh: Decimal;
  currentPrice: Decimal;
  status: ResistanceStatus;
}): ResistanceScoreBreakdown {
  const t = opts.independent;
  let touches = 0;
  if (t >= 5) touches = 28;
  else if (t === 4) touches = 26;
  else if (t === 3) touches = 20;
  else if (t === 2) touches = 16;
  else touches = 4;

  const independence = Math.min(12, Math.max(0, (opts.independent - 1) * 4));

  let avgWick = new Decimal(0);
  let avgDrop = new Decimal(0);
  if (opts.touches.length > 0) {
    avgWick = opts.touches
      .reduce((a, x) => a.plus(x.wickRatio), new Decimal(0))
      .div(opts.touches.length);
    avgDrop = opts.touches
      .reduce((a, x) => a.plus(x.nextDropPct), new Decimal(0))
      .div(opts.touches.length);
  }
  const rejection = Math.min(
    20,
    Math.max(0, avgWick.mul(6).plus(avgDrop.mul(80)).toNumber()),
  );

  const daysSince = Math.max(0, (opts.now - opts.lastTouchAt) / 86_400_000);
  const recency = 15 * Math.exp(-daysSince / Math.max(1, opts.recencyHalfLifeDays));

  const eps = new Decimal('0.00000001');
  const logLow = Decimal.max(opts.rangeLow, eps).ln();
  const logHigh = Decimal.max(opts.rangeHigh, eps).ln();
  const logMid = Decimal.max(opts.zoneMid, eps).ln();
  const logSpan = logHigh.minus(logLow);
  let significance = 0;
  if (logSpan.gt(0)) {
    const pct = logMid.minus(logLow).div(logSpan).toNumber();
    significance = Math.min(15, Math.max(0, pct) * 15);
  }

  let intact = 0;
  if (opts.status === 'VALID') intact = 10;
  else if (opts.status === 'RETEST') intact = 5;

  let overhead = 0;
  if (opts.status === 'VALID' && opts.currentPrice.gt(0) && opts.zoneMid.gt(opts.currentPrice)) {
    const ratio = opts.zoneMid.div(opts.currentPrice).toNumber();
    // Ignore shelves glued to the current tape; require a distinct overhead structure.
    if (ratio > 1.08 && ratio <= 3) overhead = 18;
    else if (ratio > 3 && ratio <= 5) overhead = 10;
  }

  const total = Math.round(
    Math.min(
      100,
      Math.max(0, touches + independence + rejection + recency + significance + intact + overhead),
    ),
  );
  return {
    touches: Math.round(touches),
    independence: Math.round(independence),
    rejection: Math.round(rejection),
    recency: Math.round(recency),
    significance: Math.round(significance),
    intact,
    overhead,
    total,
  };
}

function levelId(fingerprint: string, zoneLower: string, zoneUpper: string): string {
  return crypto
    .createHash('sha1')
    .update(`${fingerprint}|${zoneLower}|${zoneUpper}`)
    .digest('hex')
    .slice(0, 16);
}

/**
 * Pure daily critical-resistance detector.
 * Score is a relative quality assessment (0–100), not a probability of rejection.
 */
export function detectCriticalResistance(
  candles: Candle[],
  params: ResistanceDetectParams,
  exclusions: ResistanceExclusionMatch[] = [],
): ResistanceDetectResult {
  const overrides = Object.fromEntries(
    Object.entries(params).filter(([, v]) => v !== undefined),
  ) as ResistanceDetectParams;
  const p = { ...DEFAULT_RESISTANCE_PARAMS, ...overrides };
  const timeframe = p.timeframe ?? DEFAULT_RESISTANCE_PARAMS.timeframe;
  const now = p.now ?? Date.now();
  const completed = completedCandles(candles);
  const currentPrice = new Decimal(
    p.currentPrice
      ?? (candles.length > 0 ? candles[candles.length - 1].close : '0'),
  );

  const empty = (): ResistanceDetectResult => ({
    symbol: p.symbol,
    timeframe,
    lookbackDays: p.lookbackDays,
    currentPrice: currentPrice.toFixed(),
    algorithmVersion: RESISTANCE_ALGORITHM_VERSION,
    detectedAt: now,
    candleCount: candles.length,
    completedCandleCount: completed.length,
    valid: [],
    broken: [],
    invalidated: [],
    excluded: [],
    belowThreshold: [],
    all: [],
  });

  if (completed.length < p.swingLeft + p.swingRight + p.atrPeriod + 2) {
    return empty();
  }

  const atr = wilderAtr(completed, p.atrPeriod);
  const swings = findSwingHighs(completed, p.swingLeft, p.swingRight);
  const clusters = clusterSwings(
    swings,
    atr,
    p.clusterAtrMult,
    p.clusterPctFloor,
    p.clusterPctCap,
  );

  const rangeLow = completed.reduce(
    (m, c) => Decimal.min(m, new Decimal(c.low)),
    new Decimal(completed[0].low),
  );
  const rangeHigh = completed.reduce(
    (m, c) => Decimal.max(m, new Decimal(c.high)),
    new Decimal(completed[0].high),
  );

  const levels: DetectedResistanceLevel[] = [];
  for (const cluster of clusters) {
    const prices = cluster.members.map((m) => m.price);
    const zoneLower = prices.reduce((a, b) => Decimal.min(a, b));
    const zoneUpper = prices.reduce((a, b) => Decimal.max(a, b));
    const representative = median(prices);
    const lastMember = cluster.members.reduce((a, b) => (a.index > b.index ? a : b));
    const localAtr = atrAt(atr, lastMember.index);
    const fingerprint = resistanceFingerprint(p.symbol, timeframe, representative, localAtr);

    const { all: touches, independent } = collectTouches(
      completed,
      zoneLower,
      zoneUpper,
      atr,
      p.atrTolerance,
      p.minTouchSeparationBars,
      new Set(cluster.members.map((m) => m.index)),
    );
    if (touches.length < p.minTouches) continue;

    let status = classifyStatus(completed, zoneUpper, atr, p.invalidationAtrMult);
    const excluded = matchesExcludedZone(p.symbol, zoneLower, zoneUpper, fingerprint, exclusions);
    const permanentlyExcluded = excluded != null;
    if (permanentlyExcluded) status = 'EXCLUDED';

    const lastTouchAt = touches[touches.length - 1]?.openTime ?? lastMember.candle.openTime;
    const firstDetectedAt = touches[0]?.openTime ?? cluster.members[0].candle.openTime;
    const breakdown = scoreLevel({
      independent,
      touchCount: touches.length,
      touches,
      lastTouchAt,
      now,
      recencyHalfLifeDays: p.recencyHalfLifeDays,
      zoneMid: representative,
      rangeLow,
      rangeHigh,
      currentPrice,
      status: permanentlyExcluded ? 'VALID' : status,
    });

    const distanceAbs = representative.minus(currentPrice);
    const distancePct = currentPrice.eq(0)
      ? new Decimal(0)
      : distanceAbs.div(currentPrice).mul(100);

    levels.push({
      id: levelId(fingerprint, zoneLower.toFixed(), zoneUpper.toFixed()),
      fingerprint,
      symbol: p.symbol.toUpperCase(),
      timeframe,
      zoneLower: zoneLower.toFixed(),
      zoneUpper: zoneUpper.toFixed(),
      representativePrice: representative.toFixed(),
      score: breakdown.total,
      scoreBreakdown: breakdown,
      touchCount: touches.length,
      independentTouches: independent,
      touches,
      firstDetectedAt,
      lastTouchAt,
      status,
      permanentlyExcluded,
      currentPrice: currentPrice.toFixed(),
      distanceAbs: distanceAbs.toFixed(),
      distancePct: distancePct.toFixed(6),
      detectedAt: now,
      algorithmVersion: RESISTANCE_ALGORITHM_VERSION,
    });
  }

  levels.sort((a, b) => b.score - a.score || Number(b.representativePrice) - Number(a.representativePrice));

  const critical = levels.filter((l) => l.score >= p.minScore);
  const belowThreshold = levels
    .filter((l) => l.score < p.minScore && !l.permanentlyExcluded)
    .slice(0, 8);
  const cappedValid = critical
    .filter((l) => l.status === 'VALID' && !l.permanentlyExcluded)
    .slice(0, p.maxLevels);

  const validIds = new Set(cappedValid.map((l) => l.id));
  const valid = cappedValid;
  const broken = critical.filter((l) => l.status === 'BROKEN' && !l.permanentlyExcluded);
  const invalidated = critical.filter((l) => l.status === 'INVALIDATED' && !l.permanentlyExcluded);
  const excluded = levels.filter((l) => l.permanentlyExcluded);
  const all = [
    ...valid,
    ...critical.filter((l) => l.status === 'RETEST' && !l.permanentlyExcluded && !validIds.has(l.id)),
    ...broken,
    ...invalidated,
    ...excluded,
  ];

  return {
    symbol: p.symbol.toUpperCase(),
    timeframe,
    lookbackDays: p.lookbackDays,
    currentPrice: currentPrice.toFixed(),
    algorithmVersion: RESISTANCE_ALGORITHM_VERSION,
    detectedAt: now,
    candleCount: candles.length,
    completedCandleCount: completed.length,
    valid,
    broken,
    invalidated,
    excluded,
    belowThreshold,
    all,
  };
}

/** Actionable SHORT entries: valid, above market, not excluded, score >= min. */
export function actionableResistanceLevels(
  result: ResistanceDetectResult,
): DetectedResistanceLevel[] {
  const px = new Decimal(result.currentPrice);
  return result.valid.filter((l) => {
    if (l.permanentlyExcluded) return false;
    if (l.status !== 'VALID') return false;
    return new Decimal(l.representativePrice).gt(px);
  });
}
