import { matchesExcludedZone } from '../../src/modules/resistance/detect';
import Decimal from 'decimal.js';

describe('permanent exclusion mapping', () => {
  const excluded = [{
    fingerprint: 'ETHUSDT|1d|b50',
    zoneLower: '1980',
    zoneUpper: '2020',
    symbol: 'ETHUSDT',
  }];

  it('matches the exact fingerprint even after algorithm version changes conceptually', () => {
    const hit = matchesExcludedZone(
      'ETHUSDT',
      new Decimal('1981'),
      new Decimal('2019'),
      'ETHUSDT|1d|b50',
      excluded,
    );
    expect(hit?.fingerprint).toBe('ETHUSDT|1d|b50');
  });

  it('matches a slightly drifted zone via IoU', () => {
    const hit = matchesExcludedZone(
      'ETHUSDT',
      new Decimal('1975'),
      new Decimal('2025'),
      'ETHUSDT|1d|b99',
      excluded,
    );
    expect(hit).not.toBeNull();
  });

  it('does not match a genuinely different resistance', () => {
    const hit = matchesExcludedZone(
      'ETHUSDT',
      new Decimal('3000'),
      new Decimal('3100'),
      'ETHUSDT|1d|b80',
      excluded,
    );
    expect(hit).toBeNull();
  });

  it('is symbol-scoped', () => {
    const hit = matchesExcludedZone(
      'BTCUSDT',
      new Decimal('1980'),
      new Decimal('2020'),
      'ETHUSDT|1d|b50',
      excluded,
    );
    expect(hit).toBeNull();
  });
});
