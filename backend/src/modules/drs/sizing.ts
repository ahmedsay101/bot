import Decimal from 'decimal.js';
import type { SymbolInfo } from '../../types';
import { countDecimals } from '../utils/precision';

export type PositionSizingBase = 'EQUITY' | 'BALANCE';

export interface DrsSizingInput {
  capitalBase: string;
  maxActivePositions: number;
  leverage: number;
  entryPrice: string;
  symbol: SymbolInfo;
  takeProfitPercent: string;
  stopLossPercent: string;
}

export interface DrsSizingResult {
  capitalBase: string;
  capitalPerPosition: string;
  leverage: number;
  /** Margin allocated to this slot. */
  estimatedMargin: string;
  /** Notional = margin × leverage. Leverage is applied once. */
  plannedNotional: string;
  rawQuantity: string;
  quantity: string;
  entryPrice: string;
  normalizedEntryPrice: string;
  takeProfitPrice: string;
  stopLossPrice: string;
  rejected: boolean;
  rejectReason: string | null;
}

function tickDecimals(tickSize: string, pricePrecision: number): number {
  return Math.max(pricePrecision, countDecimals(tickSize));
}

/** SHORT LIMIT SELL: never round the entry below the intended resistance. */
export function normalizeSellPrice(price: string | Decimal, info: SymbolInfo): string {
  const p = new Decimal(price);
  const tick = new Decimal(info.tickSize);
  if (!p.isFinite() || p.lte(0) || tick.lte(0)) {
    throw new Error(`Invalid sell price ${String(price)} tick ${info.tickSize}`);
  }
  const ticks = p.div(tick);
  const rounded = ticks.toDecimalPlaces(0, Decimal.ROUND_CEIL).mul(tick);
  const out = rounded.toFixed(tickDecimals(info.tickSize, info.pricePrecision));
  if (new Decimal(out).lte(0)) throw new Error(`Sell price rounded to zero for ${info.symbol}`);
  return out;
}

export function normalizeBuyProtectPrice(price: string | Decimal, info: SymbolInfo): string {
  const p = new Decimal(price);
  const tick = new Decimal(info.tickSize);
  const ticks = p.div(tick);
  const rounded = ticks.toDecimalPlaces(0, Decimal.ROUND_FLOOR).mul(tick);
  return Decimal.max(rounded, tick).toFixed(tickDecimals(info.tickSize, info.pricePrecision));
}

export function normalizeQtyDown(qty: Decimal, info: SymbolInfo): Decimal {
  const step = new Decimal(info.stepSize);
  if (step.lte(0)) return qty;
  return qty.div(step).toDecimalPlaces(0, Decimal.ROUND_DOWN).mul(step);
}

export function calcShortTp(avgEntry: string | Decimal, takeProfitPercent: string | Decimal): Decimal {
  return new Decimal(avgEntry).mul(new Decimal(1).minus(new Decimal(takeProfitPercent).div(100)));
}

export function calcShortSl(avgEntry: string | Decimal, stopLossPercent: string | Decimal): Decimal {
  return new Decimal(avgEntry).mul(new Decimal(1).plus(new Decimal(stopLossPercent).div(100)));
}

/**
 * CAPITAL_PER_POSITION = CAPITAL_BASE / MAX_ACTIVE_POSITIONS  (this is margin)
 * POSITION_NOTIONAL    = CAPITAL_PER_POSITION * LEVERAGE
 * RAW_QUANTITY         = NOTIONAL / ENTRY_PRICE
 *
 * Leverage is applied once. Potential opportunities do not reserve capital.
 */
export function sizeShortLimit(input: DrsSizingInput): DrsSizingResult {
  const maxPos = Math.max(1, Math.floor(input.maxActivePositions));
  const lev = Math.max(1, input.leverage);
  const capitalBase = new Decimal(input.capitalBase);
  const capitalPer = capitalBase.div(maxPos);
  const entry = normalizeSellPrice(input.entryPrice, input.symbol);
  const notional = capitalPer.mul(lev);
  const rawQty = notional.div(entry);
  const qty = normalizeQtyDown(rawQty, input.symbol);
  const actualNotional = qty.mul(entry);
  const minQty = new Decimal(input.symbol.minQty);
  const minNotional = new Decimal(input.symbol.minNotional);

  let rejected = false;
  let rejectReason: string | null = null;
  if (qty.lte(0) || qty.lt(minQty)) {
    rejected = true;
    rejectReason = `quantity ${qty.toFixed()} below minQty ${input.symbol.minQty}`;
  } else if (actualNotional.lt(minNotional)) {
    rejected = true;
    rejectReason = `notional ${actualNotional.toFixed()} below minNotional ${input.symbol.minNotional}`;
  } else if (actualNotional.gt(notional.plus('0.00000001'))) {
    rejected = true;
    rejectReason = 'normalized notional exceeds allocation';
  }

  const tp = normalizeBuyProtectPrice(calcShortTp(entry, input.takeProfitPercent), input.symbol);
  const sl = normalizeSellPrice(calcShortSl(entry, input.stopLossPercent), input.symbol);

  return {
    capitalBase: capitalBase.toFixed(8),
    capitalPerPosition: capitalPer.toFixed(8),
    leverage: lev,
    estimatedMargin: capitalPer.toFixed(8),
    plannedNotional: notional.toFixed(8),
    rawQuantity: rawQty.toFixed(8),
    quantity: qty.toFixed(input.symbol.quantityPrecision),
    entryPrice: input.entryPrice,
    normalizedEntryPrice: entry,
    takeProfitPrice: tp,
    stopLossPrice: sl,
    rejected,
    rejectReason,
  };
}
