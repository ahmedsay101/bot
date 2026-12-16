import Decimal from 'decimal.js';
import type { Ticker24h } from '../../types';

const LEVERAGED_USDT = /(UP|DOWN|BEAR|BULL)USDT$|[2-5][LS]USDT$/;

export function rankUsdtGainers(tickers: Ticker24h[]): Ticker24h[] {
  return tickers
    .filter((t) => t.symbol.endsWith('USDT') && !LEVERAGED_USDT.test(t.symbol))
    .sort((a, b) => parseFloat(b.priceChangePercent) - parseFloat(a.priceChangePercent));
}

/** Binance USDⓈ-M `!ticker@arr` (raw array or combined-stream wrapper). */
export function parseFuturesTickerArray(data: unknown): Ticker24h[] {
  const rows = Array.isArray(data)
    ? data
    : data != null && typeof data === 'object' && Array.isArray((data as { data?: unknown }).data)
      ? (data as { data: unknown[] }).data
      : [];
  const tickers: Ticker24h[] = [];
  for (const raw of rows) {
    if (raw == null || typeof raw !== 'object') continue;
    const t = raw as Record<string, unknown>;
    const symbol = String(t.s ?? t.symbol ?? '');
    if (!symbol.endsWith('USDT')) continue;
    tickers.push({
      symbol,
      priceChangePercent: String(t.P ?? t.priceChangePercent ?? '0'),
      lastPrice: String(t.c ?? t.lastPrice ?? '0'),
      volume: String(t.v ?? t.volume ?? '0'),
      quoteVolume: String(t.q ?? t.quoteVolume ?? '0'),
      openPrice: String(t.o ?? t.openPrice ?? '0'),
      highPrice: String(t.h ?? t.highPrice ?? '0'),
      lowPrice: String(t.l ?? t.lowPrice ?? '0'),
      count: Number(t.n ?? t.count ?? 0),
    });
  }
  return tickers;
}

export interface RankablePotential {
  id: string;
  symbol: string;
  gainerRank: number;
  entryPrice: string;
  currentPrice: string;
  distancePct: string;
}

/**
 * Primary: nearest resistance by absolute % distance.
 * Secondary: better (lower) top-gainer rank.
 * Tertiary: stable id.
 */
export function rankPotentialPositions<T extends RankablePotential>(items: T[]): T[] {
  return [...items].sort((a, b) => {
    const da = new Decimal(a.distancePct).abs();
    const db = new Decimal(b.distancePct).abs();
    const dCmp = da.cmp(db);
    if (dCmp !== 0) return dCmp;
    if (a.gainerRank !== b.gainerRank) return a.gainerRank - b.gainerRank;
    return a.id.localeCompare(b.id);
  });
}

export function percentDistance(entryPrice: string, currentPrice: string): string {
  const cur = new Decimal(currentPrice);
  if (cur.eq(0)) return '0';
  return new Decimal(entryPrice).minus(cur).div(cur).mul(100).toFixed(8);
}
