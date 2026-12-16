import Decimal from 'decimal.js';
import type { SymbolInfo } from '../../types';
import { countDecimals } from '../utils/precision';

export type DrsOrderErrorClass =
  | 'INVALID_PARAMETERS'
  | 'PRECISION_FILTER'
  | 'INSUFFICIENT_MARGIN'
  | 'POSITION_MODE'
  | 'ACCOUNT_PERMISSION'
  | 'RATE_LIMIT'
  | 'TIMESTAMP_SIGNATURE'
  | 'NETWORK'
  | 'EXCHANGE'
  | 'UNKNOWN';

export function classifyBinanceError(code: number | undefined, message: string): DrsOrderErrorClass {
  const m = message.toLowerCase();
  if (code === -1013 || code === -1111 || code === -4164 || m.includes('precision') || m.includes('lot size') || m.includes('notional')) {
    return 'PRECISION_FILTER';
  }
  if (code === -2019 || code === -2018 || m.includes('margin') || m.includes('insufficient')) {
    return 'INSUFFICIENT_MARGIN';
  }
  if (code === -4061 || code === -4059 || m.includes('position side') || m.includes('hedge')) {
    return 'POSITION_MODE';
  }
  if (code === -2015 || code === -2014 || m.includes('api-key') || m.includes('permission')) {
    return 'ACCOUNT_PERMISSION';
  }
  if (code === -1003 || code === -1015 || m.includes('rate')) return 'RATE_LIMIT';
  if (code === -1021 || code === -1022 || m.includes('timestamp') || m.includes('signature')) {
    return 'TIMESTAMP_SIGNATURE';
  }
  if (m.includes('network') || m.includes('timeout') || m.includes('econn')) return 'NETWORK';
  if (code != null && code < 0) return 'EXCHANGE';
  return 'UNKNOWN';
}

export function isRetryableErrorClass(c: DrsOrderErrorClass): boolean {
  return c === 'RATE_LIMIT' || c === 'NETWORK' || c === 'TIMESTAMP_SIGNATURE';
}

export interface PreTradeCheck {
  ok: boolean;
  reasons: string[];
}

export function preTradeValidate(params: {
  symbol: SymbolInfo;
  side: 'BUY' | 'SELL';
  type: string;
  price: string;
  quantity: string;
  availableBalance?: string;
  estimatedMargin?: string;
}): PreTradeCheck {
  const reasons: string[] = [];
  if (params.symbol.status !== 'TRADING') reasons.push(`symbol status ${params.symbol.status}`);
  const price = new Decimal(params.price);
  const qty = new Decimal(params.quantity);
  const tick = new Decimal(params.symbol.tickSize);
  const step = new Decimal(params.symbol.stepSize);
  if (!price.isFinite() || price.lte(0)) reasons.push('invalid price');
  if (!qty.isFinite() || qty.lte(0)) reasons.push('invalid quantity');
  if (tick.gt(0) && !price.div(tick).toDecimalPlaces(0).mul(tick).eq(price)) {
    const aligned = price.div(tick).toDecimalPlaces(0).mul(tick);
    if (!aligned.eq(price)) {
      const rem = price.mod(tick);
      if (!rem.isZero()) reasons.push(`price ${params.price} not aligned to tickSize ${params.symbol.tickSize}`);
    }
  }
  if (step.gt(0)) {
    const rem = qty.mod(step);
    if (!rem.isZero()) reasons.push(`qty ${params.quantity} not aligned to stepSize ${params.symbol.stepSize}`);
  }
  if (qty.lt(params.symbol.minQty)) reasons.push(`qty below minQty ${params.symbol.minQty}`);
  const notional = price.mul(qty);
  if (notional.lt(params.symbol.minNotional)) {
    reasons.push(`notional ${notional.toFixed()} below minNotional ${params.symbol.minNotional}`);
  }
  if (params.availableBalance != null && params.estimatedMargin != null) {
    if (new Decimal(params.availableBalance).lt(params.estimatedMargin)) {
      reasons.push('insufficient available balance for margin');
    }
  }
  void countDecimals;
  return { ok: reasons.length === 0, reasons };
}
