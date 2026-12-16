import { drsOrderMode, parseDualSidePosition } from '../../src/modules/drs/positionMode';
import { parseFuturesTickerArray, rankUsdtGainers } from '../../src/modules/drs/ranking';

describe('drsOrderMode', () => {
  it('uses SHORT without reduceOnly in hedge mode', () => {
    expect(drsOrderMode(true, 'ENTRY')).toEqual({ positionSide: 'SHORT', reduceOnly: false });
    expect(drsOrderMode(true, 'TP')).toEqual({ positionSide: 'SHORT', reduceOnly: false });
    expect(drsOrderMode(true, 'SL')).toEqual({ positionSide: 'SHORT', reduceOnly: false });
  });

  it('uses BOTH and reduceOnly only on closing orders in one-way mode', () => {
    expect(drsOrderMode(false, 'ENTRY')).toEqual({ positionSide: 'BOTH', reduceOnly: false });
    expect(drsOrderMode(false, 'TP')).toEqual({ positionSide: 'BOTH', reduceOnly: true });
    expect(drsOrderMode(false, 'SL')).toEqual({ positionSide: 'BOTH', reduceOnly: true });
  });
});

describe('parseDualSidePosition', () => {
  it('accepts boolean and string dualSidePosition', () => {
    expect(parseDualSidePosition(true)).toBe(true);
    expect(parseDualSidePosition('true')).toBe(true);
    expect(parseDualSidePosition(false)).toBe(false);
    expect(parseDualSidePosition('false')).toBe(false);
  });
});

describe('live ticker ranking helpers', () => {
  it('parses !ticker@arr payloads and ranks USDT perpetuals', () => {
    const parsed = parseFuturesTickerArray([
      { s: 'BTCUSDT', P: '2.1', c: '100', v: '1', q: '1', o: '98', h: '101', l: '97', n: 10 },
      { s: 'ETHUPUSDT', P: '50', c: '10', v: '1', q: '1', o: '1', h: '10', l: '1', n: 1 },
      { s: 'AAAUSDT', P: '8.4', c: '5', v: '1', q: '1', o: '4', h: '5', l: '4', n: 3 },
    ]);
    const ranked = rankUsdtGainers(parsed);
    expect(ranked.map((t) => t.symbol)).toEqual(['AAAUSDT', 'BTCUSDT']);
    expect(ranked.some((t) => t.symbol.includes('UP'))).toBe(false);
  });

  it('unwraps combined-stream { data: [...] } ticker arrays', () => {
    const parsed = parseFuturesTickerArray({
      stream: '!ticker@arr',
      data: [{ s: 'SOLUSDT', P: '1.2', c: '20', v: '1', q: '1', o: '19', h: '21', l: '18', n: 2 }],
    });
    expect(parsed).toHaveLength(1);
    expect(parsed[0].symbol).toBe('SOLUSDT');
    expect(parsed[0].lastPrice).toBe('20');
  });
});
