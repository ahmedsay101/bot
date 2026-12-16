import {
  percentDistance,
  rankPotentialPositions,
} from '../../src/modules/drs/ranking';
import { calcShortSl, calcShortTp, sizeShortLimit, normalizeSellPrice } from '../../src/modules/drs/sizing';
import { canReserveSlot, reservedSlotCount } from '../../src/modules/drs/slots';
import type { SymbolInfo } from '../../src/types';

const btc: SymbolInfo = {
  symbol: 'BTCUSDT',
  baseAsset: 'BTC',
  quoteAsset: 'USDT',
  pricePrecision: 1,
  quantityPrecision: 3,
  tickSize: '0.1',
  stepSize: '0.001',
  minQty: '0.001',
  minNotional: '5',
  maxLeverage: 125,
  contractType: 'PERPETUAL',
  status: 'TRADING',
};

describe('potential ranking', () => {
  it('orders by nearest % distance then gainer rank', () => {
    const ranked = rankPotentialPositions([
      { id: 'a', symbol: 'AAAUSDT', gainerRank: 1, entryPrice: '120', currentPrice: '100', distancePct: '20' },
      { id: 'b', symbol: 'BBBUSDT', gainerRank: 2, entryPrice: '110', currentPrice: '100', distancePct: '10' },
      { id: 'c', symbol: 'CCCUSDT', gainerRank: 3, entryPrice: '115', currentPrice: '100', distancePct: '15' },
    ]);
    expect(ranked.map((r) => r.symbol)).toEqual(['BBBUSDT', 'CCCUSDT', 'AAAUSDT']);
  });

  it('breaks equal distance with the better top-gainer rank', () => {
    const ranked = rankPotentialPositions([
      { id: 'z', symbol: 'ZUSDT', gainerRank: 3, entryPrice: '110', currentPrice: '100', distancePct: '10' },
      { id: 'a', symbol: 'AUSDT', gainerRank: 1, entryPrice: '110', currentPrice: '100', distancePct: '10' },
    ]);
    expect(ranked[0].symbol).toBe('AUSDT');
  });

  it('does not truncate to MAX_ACTIVE_POSITIONS', () => {
    const items = Array.from({ length: 12 }, (_, i) => ({
      id: `p${i}`,
      symbol: `S${i}USDT`,
      gainerRank: i + 1,
      entryPrice: String(110 + i),
      currentPrice: '100',
      distancePct: String(10 + i),
    }));
    expect(rankPotentialPositions(items)).toHaveLength(12);
  });
});

describe('SHORT TP/SL and sizing', () => {
  it('TP = entry * (1 - 15/100), SL = entry * (1 + 15/100)', () => {
    expect(calcShortTp('100', '15').toFixed()).toBe('85');
    expect(calcShortSl('100', '15').toFixed()).toBe('115');
  });

  it('uses actual average entry, not the original resistance, when they differ', () => {
    expect(calcShortTp('101.5', '15').toFixed(4)).toBe('86.2750');
  });

  it('LIMIT SELL rounding never lowers the intended resistance price', () => {
    expect(normalizeSellPrice('100.01', { ...btc, tickSize: '0.1', pricePrecision: 1 })).toBe('100.1');
  });

  it('allocates equity / maxActive as margin and multiplies leverage once', () => {
    const s = sizeShortLimit({
      capitalBase: '1000',
      maxActivePositions: 4,
      leverage: 2,
      entryPrice: '100',
      symbol: btc,
      takeProfitPercent: '15',
      stopLossPercent: '15',
    });
    expect(s.capitalPerPosition).toBe('250.00000000');
    expect(s.plannedNotional).toBe('500.00000000');
    expect(s.rejected).toBe(false);
    expect(Number(s.quantity)).toBeCloseTo(5, 0);
  });

  it('rejects when min quantity would exceed allocation', () => {
    const s = sizeShortLimit({
      capitalBase: '1',
      maxActivePositions: 3,
      leverage: 1,
      entryPrice: '100000',
      symbol: { ...btc, minQty: '1', minNotional: '50000', stepSize: '1', quantityPrecision: 0 },
      takeProfitPercent: '15',
      stopLossPercent: '15',
    });
    expect(s.rejected).toBe(true);
  });
});

describe('slot reservation invariant', () => {
  it('pending + partial + open occupy slots; potentials do not', () => {
    expect(reservedSlotCount(['POTENTIAL', 'POTENTIAL', 'PENDING', 'PROTECTED', 'PARTIALLY_FILLED'])).toBe(3);
    expect(canReserveSlot(3, 3)).toBe(false);
    expect(canReserveSlot(2, 3)).toBe(true);
  });

  it('CLOSED and CANCELLED release the slot', () => {
    expect(reservedSlotCount(['CLOSED', 'CANCELLED', 'REJECTED', 'POTENTIAL'])).toBe(0);
  });
});

describe('percentDistance', () => {
  it('is signed percent from current to entry', () => {
    expect(Number(percentDistance('110', '100'))).toBeCloseTo(10, 5);
  });
});
