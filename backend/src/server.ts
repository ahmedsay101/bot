import 'dotenv/config';
import { PrismaClient } from '@prisma/client';
import { config } from './config';
import { logger } from './modules/logger';
import { BinanceClient } from './modules/binance/client';
import { WebSocketManager } from './modules/websocket/manager';
import { LiveExecutionProvider } from './modules/execution/LiveExecutionProvider';
import { SimulationExecutionProvider } from './modules/execution/SimulationExecutionProvider';
import { TraderManager } from './modules/trader-manager/TraderManager';
import { StatisticsService } from './modules/statistics/StatisticsService';
import { AccountLedger } from './modules/calc/AccountLedger';
import { resetTradingData } from './modules/db/resetTradingData';
import { createApp } from './app';
import { scheduleRecurringJobs, closeQueues } from './modules/jobs/queues';
import { startWorkers, stopWorkers } from './modules/jobs/workers';
import { DailyResistanceShortEngine } from './modules/drs/engine';
import type { KlineUpdate, OrderUpdate, PriceUpdate, Ticker24h } from './types';

const log = logger.child({ context: 'Server' });

async function bootstrap(): Promise<void> {
  log.info(`Starting Futures Trading Bot in ${config.trading.mode} mode...`);

  const db = new PrismaClient({ log: config.node.env === 'development' ? ['warn', 'error'] : ['error'] });
  await db.$connect();
  log.info('Database connected');

  // Fresh start: drop prior traders/orders/PnL so restore cannot resurrect stale state
  if (config.trading.resetDbOnStart) {
    if (config.trading.mode === 'LIVE') {
      log.warn(
        'RESET_DB_ON_START=true in LIVE — clearing local DB only (Binance positions/orders are NOT cancelled)',
      );
    }
    await resetTradingData(db);
  }

  // Keep DB config aligned with runtime env so UI never shows "5 / 3"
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
      traderBehavior: config.trading.traderBehavior,
      gridLevelsPerSide: config.trading.gridLevelsPerSide,
      gridDistancePercent: config.trading.gridDistancePercent,
      traderTakeProfitPercent: config.trading.traderTakeProfitPercent,
      traderMaxLifetimeHours: config.trading.traderMaxLifetimeHours,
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
      traderBehavior: config.trading.traderBehavior,
      gridLevelsPerSide: config.trading.gridLevelsPerSide,
      gridDistancePercent: config.trading.gridDistancePercent,
      traderTakeProfitPercent: config.trading.traderTakeProfitPercent,
      traderMaxLifetimeHours: config.trading.traderMaxLifetimeHours,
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

  const traderConfig = {
    maxTraders: config.trading.maxTraders,
    initialCapital: config.trading.initialCapital,
    positionSize: config.trading.positionSize,
    leverage: config.trading.leverage,
    marginMode: config.trading.marginMode as 'ISOLATED' | 'CROSSED',
    traderLifetimeHours: config.trading.traderLifetimeHours,
    takeProfitPercent: config.trading.takeProfitPercent,
    stopLossPercent: config.trading.stopLossPercent,
    startingSide: config.trading.startingSide,
    capitalSteps: config.trading.capitalSteps,
    switchPositionOnTakeProfit: config.trading.switchPositionOnTakeProfit,
    traderBehavior: config.trading.traderBehavior,
    gridLevelsPerSide: config.trading.gridLevelsPerSide,
    gridDistancePercent: config.trading.gridDistancePercent,
    gridCapitalScalingEnabled: config.trading.gridCapitalScalingEnabled,
    gridBoundaryPercent: config.trading.gridBoundaryPercent,
    gridSpacingPercent: config.trading.gridSpacingPercent,
    gridActivationMultiplier: config.trading.gridActivationMultiplier,
    stopLimitOffsetPercent: config.trading.stopLimitOffsetPercent,
    traderTakeProfitPercent: config.trading.traderTakeProfitPercent,
    traderMaxLifetimeHours: config.trading.traderMaxLifetimeHours,
    trendDetectionEnabled: config.trading.trendDetectionEnabled,
    trendPrimaryTimeframe: config.trading.trendPrimaryTimeframe,
    trendConfirmationTimeframe: config.trading.trendConfirmationTimeframe,
    trendEmaFast: config.trading.trendEmaFast,
    trendEmaSlow: config.trading.trendEmaSlow,
    trendAdxPeriod: config.trading.trendAdxPeriod,
    trendMinAdx: config.trading.trendMinAdx,
    trendStrongAdx: config.trading.trendStrongAdx,
    trendVolumeMultiplier: config.trading.trendVolumeMultiplier,
    trendMinConfirmationScore: config.trading.trendMinConfirmationScore,
    trendStrongMinScore: config.trading.trendStrongMinScore,
    trendRocPeriod: config.trading.trendRocPeriod,
    trendMomentumThreshold: config.trading.trendMomentumThreshold,
    trendAnalysisConcurrency: config.trading.trendAnalysisConcurrency,
    trendResultCacheSeconds: config.trading.trendResultCacheSeconds,
    trendResultMaxAgeSeconds: config.trading.trendResultMaxAgeSeconds,
    trendMinStrongConfidence: config.trading.trendMinStrongConfidence,
    trendMinEfficiency: config.trading.trendMinEfficiency,
    trendMinRoomAtr: config.trading.trendMinRoomAtr,
    trendMaxReversalRisk: config.trading.trendMaxReversalRisk,
    trendMinMtfAgree: config.trading.trendMinMtfAgree,
    trendMinCategoryConfirmed: config.trading.trendMinCategoryConfirmed,
    trendMinCoreConfirmed: config.trading.trendMinCoreConfirmed,
    trendDevelopingStrongEnabled: config.trading.trendDevelopingStrongEnabled,
    trendStrongRegimeEnabled: config.trading.trendStrongRegimeEnabled,
    topGainersLimit: config.trading.topGainersLimit,
    min24hChangePercent: config.trading.min24hChangePercent,
    refreshInterval: config.trading.refreshInterval,
    retryLimit: config.trading.retryLimit,
    feeRate: config.trading.feeRate,
    makerFeeRate: config.trading.makerFeeRate,
    takerFeeRate: config.trading.takerFeeRate,
    slippage: config.trading.slippage,
    mode: config.trading.mode,
  };

  const accountLedger = new AccountLedger(db, binanceClient, config.trading.mode);
  await accountLedger.ensureLoaded();

  let executionProvider: LiveExecutionProvider | SimulationExecutionProvider;
  let simProvider: SimulationExecutionProvider | null = null;

  if (config.trading.mode === 'LIVE') {
    executionProvider = new LiveExecutionProvider(binanceClient);
    log.warn('LIVE TRADING MODE ENABLED — real orders will be placed');
  } else {
    simProvider = new SimulationExecutionProvider(
      () => binanceClient.getExchangeInfo(),
      (symbol) => binanceClient.getMarkPrice(symbol),
    );
    wsManager.on('priceUpdate', (update: PriceUpdate) => {
      simProvider!.onPriceUpdate(update.symbol, update.price);
    });
    executionProvider = simProvider;
    log.info('Simulation mode enabled — real mark prices, simulated execution');
  }

  const statisticsService = new StatisticsService(db, accountLedger, config.trading.mode);

  const traderManager = new TraderManager(
    executionProvider,
    wsManager,
    binanceClient,
    traderConfig,
    db,
    config.trading.mode,
    accountLedger,
  );

  // Simulation fills share the same OrderUpdate path as Live user-data stream
  if (simProvider != null) {
    simProvider.on('orderUpdate', (update: OrderUpdate) => {
      void traderManager.handleOrderUpdate(update);
    });
  }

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
    void drsEngine.onKline(k);
  });
  if (simProvider != null) {
    simProvider.on('orderUpdate', (update: OrderUpdate) => {
      void drsEngine.onOrderUpdate(update);
    });
  }

  const server = createApp(db, traderManager, statisticsService, binanceClient, wsManager, drsEngine);

  await scheduleRecurringJobs();
  startWorkers(statisticsService, traderManager);

  await traderManager.start();
  await drsEngine.start();

  server.listen(config.node.port, () => {
    log.info(`Server listening on port ${config.node.port}`);
  });

  const shutdown = async (signal: string): Promise<void> => {
    log.info(`Received ${signal} — shutting down gracefully...`);

    server.close(async () => {
      try {
        await drsEngine.stop();
        await traderManager.stop();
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
    // Known race from ws.terminate() while CONNECTING — log and keep running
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
