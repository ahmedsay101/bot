import Decimal from 'decimal.js';
import type { Candle } from '../trend/trendCalc';

function tr(curr: Candle, prev: Candle | null): Decimal {
  const high = new Decimal(curr.high);
  const low = new Decimal(curr.low);
  const range = high.minus(low);
  if (prev == null) return range;
  const prevClose = new Decimal(prev.close);
  const highPrev = high.minus(prevClose).abs();
  const lowPrev = low.minus(prevClose).abs();
  return Decimal.max(range, highPrev, lowPrev);
}

/** Wilder ATR. Returns ATR at each index (null until period is filled). */
export function wilderAtr(candles: Candle[], period = 14): Array<Decimal | null> {
  const out: Array<Decimal | null> = candles.map(() => null);
  if (candles.length === 0 || period < 1) return out;

  let sum = new Decimal(0);
  for (let i = 0; i < candles.length; i++) {
    const v = tr(candles[i], i === 0 ? null : candles[i - 1]);
    if (i < period) {
      sum = sum.plus(v);
      if (i === period - 1) out[i] = sum.div(period);
      continue;
    }
    const prev = out[i - 1] ?? sum.div(period);
    out[i] = prev.mul(period - 1).plus(v).div(period);
  }
  return out;
}

export function atrAt(values: Array<Decimal | null>, index: number): Decimal {
  for (let i = index; i >= 0; i--) {
    if (values[i] != null && values[i]!.gt(0)) return values[i]!;
  }
  return new Decimal(0);
}
