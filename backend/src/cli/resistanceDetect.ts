/**
 * CLI: npm run resistance:detect -- --symbol ETHUSDT
 *
 * Fetches real Binance USDⓈ-M daily klines and runs the independent
 * resistance engine. Does not start the trading engine.
 */
import 'dotenv/config';
import { BinanceClient } from '../modules/binance/client';
import { ResistanceDetectionService } from '../modules/resistance/service';
import { PrismaClient } from '@prisma/client';

function arg(name: string, fallback?: string): string | undefined {
  const idx = process.argv.indexOf(`--${name}`);
  if (idx >= 0 && process.argv[idx + 1] != null) return process.argv[idx + 1];
  return fallback;
}

async function main(): Promise<void> {
  const symbol = (arg('symbol') ?? arg('s'))?.toUpperCase();
  if (symbol == null || symbol.length < 4) {
    console.error('Usage: npm run resistance:detect -- --symbol ETHUSDT [--lookback 365] [--minScore 75]');
    process.exit(1);
  }
  const lookbackDays = Number(arg('lookback', '365'));
  const minScore = Number(arg('minScore', '75'));

  const binance = new BinanceClient();
  await binance.initialize();
  let db: PrismaClient | undefined;
  try {
    db = new PrismaClient();
    await db.$connect();
  } catch {
    db = undefined;
    console.warn('Database unavailable — running without exclusion registry.');
  }

  const service = new ResistanceDetectionService({ binance, db });
  const result = await service.detect({ symbol, lookbackDays, minScore, timeframe: '1d' });

  console.log(JSON.stringify({
    symbol: result.symbol,
    timeframe: result.timeframe,
    currentPrice: result.currentPrice,
    completedCandles: result.completedCandleCount,
    algorithmVersion: result.algorithmVersion,
    validCritical: result.valid.length,
    broken: result.broken.length,
    invalidated: result.invalidated.length,
    excluded: result.excluded.length,
    belowThreshold: result.belowThreshold.length,
  }, null, 2));

  if (result.valid.length === 0) {
    console.log('\nNo critical resistance levels met the quality threshold.');
  } else {
    console.log('\nValid critical resistance:');
    for (const l of result.valid) {
      console.log(
        `  ${l.representativePrice}  zone[${l.zoneLower}–${l.zoneUpper}]  score=${l.score}  touches=${l.independentTouches}  dist=${l.distancePct}%`,
      );
    }
  }
  if (result.belowThreshold.length > 0) {
    console.log('\nBelow score threshold (display only, not actionable):');
    for (const l of result.belowThreshold) {
      console.log(`  ${l.representativePrice}  score=${l.score}  status=${l.status}`);
    }
  }
  if (result.excluded.length > 0) {
    console.log('\nPermanently excluded (not actionable):');
    for (const l of result.excluded) {
      console.log(`  ${l.representativePrice}  fingerprint=${l.fingerprint}`);
    }
  }

  if (db != null) await db.$disconnect();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
