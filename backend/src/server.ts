import 'dotenv/config';
import { PrismaClient } from '@prisma/client';
import { config } from './config';
import { logger } from './modules/logger';
import { BinanceClient } from './modules/binance/client';
import { WebSocketManager } from './modules/websocket/manager';
import { resetTradingData } from './modules/db/resetTradingData';
import { createApp } from './app';
import { scheduleRecurringJobs, closeQueues } from './modules/jobs/queues';
import { startWorkers, stopWorkers } from './modules/jobs/workers';
import { DailyResistanceShortEngine } from './modules/drs/engine';
import type { KlineUpdate, OrderUpdate, PriceUpdate, Ticker24h } from './types';

const log = logger.child({ context: 'Server' });

async function bootstrap(): Promise<void> {
  log.info(`Starting Daily Resistance SHORT in ${config.trading.mode} mode...`);

  const db = new PrismaClient({ log: config.node.env === 'development' ? ['warn', 'error'] : ['error'] });
  await db.$connect();
  log.info('Database connected');

  if (config.trading.resetDbOnStart) {
    if (config.trading.mode === 'LIVE') {
      log.warn(
        'RESET_DB_ON_START=true in LIVE — clearing local DB only (Binance positions/orders are NOT cancelled)',
      );
    }
    await resetTradingData(db);
  }

  await db.configuration.upsert({
    where: { id: 'singleton' },
    update: {
      maxTraders: config.trading.maxTraders,
      leverage: config.trading.leverage,
      mode: config.trading.mode,
      marginMode: config.trading.marginMode,
      initialCapital: config.trading.initialCapital,
      positionSize: config.trading.positionSize,
      traderLifetimeHours: config.trading.traderLifetimeHours,
      feeRate: config.trading.feeRate,
      makerFeeRate: config.trading.makerFeeRate,
      takerFeeRate: config.trading.takerFeeRate,
      slippage: config.trading.slippage,
      refreshInterval: config.trading.refreshInterval,
      retryLimit: config.trading.retryLimit,
    },
    create: {
      id: 'singleton',
      maxTraders: config.trading.maxTraders,
      leverage: config.trading.leverage,
      mode: config.trading.mode,
      marginMode: config.trading.marginMode,
      initialCapital: config.trading.initialCapital,
      positionSize: config.trading.positionSize,
      traderLifetimeHours: config.trading.traderLifetimeHours,
      feeRate: config.trading.feeRate,
      makerFeeRate: config.trading.makerFeeRate,
      takerFeeRate: config.trading.takerFeeRate,
      slippage: config.trading.slippage,
      refreshInterval: config.trading.refreshInterval,
      retryLimit: config.trading.retryLimit,
    },
  });

  const binanceClient = new BinanceClient();
  await binanceClient.initialize();

  const wsManager = new WebSocketManager();

  const drsEngine = new DailyResistanceShortEngine(db, binanceClient, wsManager);
  wsManager.on('priceUpdate', (update: PriceUpdate) => {
    drsEngine.onMarkPrice(update.symbol, update.price);
  });
  wsManager.on('orderUpdate', (update: OrderUpdate) => {
    void drsEngine.onOrderUpdate(update);
  });
  wsManager.on('ticker24h', (tickers: Ticker24h[]) => {
    void drsEngine.onTicker24h(tickers);
  });
  wsManager.on('kline', (k: KlineUpdate) => {
    drsEngine.onKline(k);
  });

  const server = createApp(db, binanceClient, wsManager, drsEngine);

  await scheduleRecurringJobs();
  startWorkers();

  await drsEngine.start();

  server.listen(config.node.port, () => {
    log.info(`Server listening on port ${config.node.port}`);
  });

  const shutdown = async (signal: string): Promise<void> => {
    log.info(`Received ${signal} — shutting down gracefully...`);

    server.close(async () => {
      try {
        await drsEngine.stop();
        await stopWorkers();
        await closeQueues();
        await db.$disconnect();
        log.info('Shutdown complete');
        process.exit(0);
      } catch (err) {
        log.error('Error during shutdown', { error: String(err) });
        process.exit(1);
      }
    });

    setTimeout(() => {
      log.error('Forced shutdown after timeout');
      process.exit(1);
    }, 30000);
  };

  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('SIGINT', () => void shutdown('SIGINT'));

  process.on('unhandledRejection', (reason) => {
    log.error('Unhandled promise rejection', { reason: String(reason) });
  });

  process.on('uncaughtException', (err) => {
    if (err.message?.includes('closed before the connection was established')) {
      log.warn('Suppressed WS early-close exception', { error: err.message });
      return;
    }
    log.error('Uncaught exception', { error: err.message, stack: err.stack });
    process.exit(1);
  });
}

bootstrap().catch((err: Error) => {
  logger.error('Fatal startup error', { error: err.message, stack: err.stack });
  process.exit(1);
});
