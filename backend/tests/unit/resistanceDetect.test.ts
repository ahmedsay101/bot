import Decimal from 'decimal.js';
import type { Candle } from '../../src/modules/trend/trendCalc';
import {
  detectCriticalResistance,
  matchesExcludedZone,
  resistanceFingerprint,
  actionableResistanceLevels,
} from '../../src/modules/resistance/detect';
import { wilderAtr } from '../../src/modules/resistance/atr';

const DAY = 86_400_000;
const START = Date.UTC(2024, 0, 1);

function candle(
  i: number,
  o: number,
  h: number,
  l: number,
  c: number,
  closed = true,
): Candle {
  return {
    openTime: START + i * DAY,
    closeTime: START + (i + 1) * DAY - 1,
    open: String(o),
    high: String(h),
    low: String(l),
    close: String(c),
    volume: '1000',
    isClosed: closed,
  };
}

/** Quiet daily series around `base` with small noise. */
function baseSeries(n: number, base = 100): Candle[] {
  const out: Candle[] = [];
  for (let i = 0; i < n; i++) {
    const wobble = ((i % 5) - 2) * 0.15;
    out.push(candle(i, base + wobble, base + wobble + 0.4, base + wobble - 0.4, base + wobble * 0.1));
  }
  return out;
}

function plantSwingHigh(series: Candle[], index: number, high: number): void {
  const c = series[index];
  series[index] = {
    ...c,
    high: String(high),
    open: String(high - 2),
    close: String(high - 3),
    low: String(high - 5),
  };
  for (let k = 1; k <= 3; k++) {
    if (series[index - k]) {
      series[index - k] = { ...series[index - k], high: String(high - 4 - k) };
    }
    if (series[index + k]) {
      series[index + k] = { ...series[index + k], high: String(high - 4 - k) };
    }
  }
}

describe('wilderAtr', () => {
  it('returns null until the period is filled then stays positive', () => {
    const s = baseSeries(30);
    const atr = wilderAtr(s, 14);
    expect(atr[12]).toBeNull();
    expect(atr[13]).not.toBeNull();
    expect(atr[20]!.gt(0)).toBe(true);
  });
});

describe('detectCriticalResistance', () => {
  it('returns no levels when history is too short', () => {
    const r = detectCriticalResistance(baseSeries(10), { symbol: 'TESTUSDT' });
    expect(r.valid).toHaveLength(0);
    expect(r.completedCandleCount).toBe(10);
  });

  it('ignores the unfinished daily candle as a confirmed observation', () => {
    const s = baseSeries(80);
    plantSwingHigh(s, 40, 140);
    plantSwingHigh(s, 60, 141);
    s[79] = { ...s[79], isClosed: false, high: '200' };
    const r = detectCriticalResistance(s, { symbol: 'TESTUSDT', minScore: 0, minTouches: 1 });
    expect(r.all.every((l) => Number(l.zoneUpper) < 190)).toBe(true);
  });

  it('clusters nearby swing highs into one resistance zone', () => {
    const s = baseSeries(120, 100);
    plantSwingHigh(s, 40, 130);
    plantSwingHigh(s, 70, 131);
    plantSwingHigh(s, 100, 129.5);
    const r = detectCriticalResistance(s, {
      symbol: 'AAAUSDT',
      minScore: 0,
      minTouches: 2,
      atrTolerance: 1,
      currentPrice: '100',
    });
    const around130 = r.all.filter((l) => Number(l.representativePrice) > 125 && Number(l.representativePrice) < 135);
    expect(around130.length).toBeGreaterThanOrEqual(1);
    expect(around130.length).toBeLessThanOrEqual(2);
    expect(around130[0].touchCount).toBeGreaterThanOrEqual(2);
  });

  it('does not treat a weak isolated spike as critical at minScore 75', () => {
    const s = baseSeries(80, 100);
    plantSwingHigh(s, 50, 105);
    const r = detectCriticalResistance(s, { symbol: 'WEAKUSDT', minScore: 75, minTouches: 2, currentPrice: '100' });
    expect(r.valid).toHaveLength(0);
    expect(r.valid.every((l) => l.score >= 75)).toBe(true);
    expect(r.belowThreshold.every((l) => l.score < 75)).toBe(true);
    expect(actionableResistanceLevels(r)).toHaveLength(0);
  });

  it('scores a repeatedly rejected high well above a single touch', () => {
    const strong = baseSeries(160, 100);
    plantSwingHigh(strong, 40, 150);
    plantSwingHigh(strong, 80, 151);
    plantSwingHigh(strong, 120, 149);
    const weak = baseSeries(160, 100);
    plantSwingHigh(weak, 80, 150);
    const a = detectCriticalResistance(strong, { symbol: 'STRUSDT', minScore: 0, minTouches: 1, currentPrice: '100' });
    const b = detectCriticalResistance(weak, { symbol: 'WUSDT', minScore: 0, minTouches: 1, currentPrice: '100' });
    const topA = a.all.sort((x, y) => y.score - x.score)[0];
    const topB = b.all.sort((x, y) => y.score - x.score)[0];
    expect(topA.score).toBeGreaterThan(topB.score);
  });

  it('marks a level BROKEN after a decisive daily close above the zone', () => {
    const s = baseSeries(100, 100);
    plantSwingHigh(s, 30, 120);
    plantSwingHigh(s, 50, 121);
    for (let i = 70; i < 100; i++) {
      s[i] = candle(i, 130, 135, 128, 132);
    }
    const r = detectCriticalResistance(s, { symbol: 'BRKUSDT', minScore: 0, minTouches: 2, currentPrice: '132' });
    const lvl = r.all.find((l) => Number(l.representativePrice) > 115);
    expect(lvl).toBeTruthy();
    expect(['BROKEN', 'INVALIDATED']).toContain(lvl!.status);
    expect(r.valid.find((l) => l.id === lvl!.id)).toBeUndefined();
  });

  it('never returns excluded zones as valid/actionable', () => {
    const s = baseSeries(120, 100);
    plantSwingHigh(s, 40, 140);
    plantSwingHigh(s, 80, 141);
    const first = detectCriticalResistance(s, { symbol: 'EXCUSDT', minScore: 0, minTouches: 2, currentPrice: '100' });
    const lvl = first.all.find((l) => Number(l.representativePrice) > 130) ?? first.all[0];
    expect(lvl).toBeTruthy();
    const again = detectCriticalResistance(
      s,
      { symbol: 'EXCUSDT', minScore: 0, minTouches: 2, currentPrice: '100' },
      [{ fingerprint: lvl.fingerprint, zoneLower: lvl.zoneLower, zoneUpper: lvl.zoneUpper, symbol: 'EXCUSDT' }],
    );
    expect(again.valid.find((l) => l.id === lvl.id)).toBeUndefined();
    expect(again.excluded.length).toBeGreaterThan(0);
    expect(actionableResistanceLevels(again).some((l) => l.id === lvl.id)).toBe(false);
  });

  it('maps a rediscovered zone with slightly different bounds to the same exclusion', () => {
    const match = matchesExcludedZone(
      'ETHUSDT',
      new Decimal('2000'),
      new Decimal('2050'),
      'ETHUSDT|1d|b1',
      [{ fingerprint: 'other', zoneLower: '1995', zoneUpper: '2048', symbol: 'ETHUSDT' }],
    );
    expect(match).not.toBeNull();
  });

  it('actionable entries must sit strictly above the current price', () => {
    const s = baseSeries(120, 100);
    plantSwingHigh(s, 40, 140);
    plantSwingHigh(s, 80, 141);
    const below = detectCriticalResistance(s, { symbol: 'AAAUSDT', minScore: 0, minTouches: 2, currentPrice: '200' });
    expect(actionableResistanceLevels(below)).toHaveLength(0);
    const above = detectCriticalResistance(s, { symbol: 'AAAUSDT', minScore: 0, minTouches: 2, currentPrice: '100' });
    for (const l of actionableResistanceLevels(above)) {
      expect(Number(l.representativePrice)).toBeGreaterThan(100);
    }
  });

  it('fingerprint is stable for the same representative/ATR bucket', () => {
    const a = resistanceFingerprint('ethusdt', '1d', new Decimal(2000), new Decimal(40));
    const b = resistanceFingerprint('ETHUSDT', '1d', new Decimal(2002), new Decimal(40));
    expect(a).toBe(b);
  });

  it('clusters swing highs a few percent apart into one overhead zone', () => {
    const s = baseSeries(160, 100);
    plantSwingHigh(s, 50, 130);
    plantSwingHigh(s, 90, 136);
    const r = detectCriticalResistance(s, { symbol: 'ZONEUSDT', minScore: 0, currentPrice: '100' });
    const zones = r.all.filter((l) => Number(l.representativePrice) > 125 && Number(l.representativePrice) < 140);
    expect(zones.length).toBe(1);
    expect(Number(zones[0].zoneLower)).toBeLessThanOrEqual(130);
    expect(Number(zones[0].zoneUpper)).toBeGreaterThanOrEqual(136);
  });

  it('restores a previously broken shelf as VALID once price is back below it', () => {
    const s = baseSeries(160, 100);
    plantSwingHigh(s, 40, 130);
    plantSwingHigh(s, 70, 132);
    for (let i = 90; i < 110; i++) {
      s[i] = candle(i, 150, 155, 148, 152);
    }
    for (let i = 110; i < 160; i++) {
      s[i] = candle(i, 100, 102, 98, 100);
    }
    const r = detectCriticalResistance(s, { symbol: 'RECYCLEUSDT', minScore: 0, currentPrice: '100' });
    const lvl = r.all.find((l) => Number(l.representativePrice) > 125 && Number(l.representativePrice) < 140);
    expect(lvl).toBeTruthy();
    expect(lvl!.status).toBe('VALID');
    expect(r.valid.some((l) => l.id === lvl!.id)).toBe(true);
  });

  it('does not treat a single isolated swing high as critical', () => {
    const s = baseSeries(100, 100);
    plantSwingHigh(s, 50, 140);
    const r = detectCriticalResistance(s, { symbol: 'ONEUSDT', minScore: 75, currentPrice: '100' });
    expect(r.valid).toHaveLength(0);
  });
});
