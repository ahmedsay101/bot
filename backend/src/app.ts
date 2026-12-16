import 'express-async-errors';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';
import rateLimit from 'express-rate-limit';
import { createServer } from 'http';
import { WebSocketServer } from 'ws';
import type { PrismaClient } from '@prisma/client';
import { createTradersRouter } from './api/routes/traders';
import { createOrdersRouter } from './api/routes/orders';
import { createPositionsRouter, createTradesRouter } from './api/routes/positions';
import { createStatisticsRouter } from './api/routes/statistics';
import { createSystemRouter } from './api/routes/system';
import { createConfigRouter } from './api/routes/config';
import { createResistanceRouter } from './api/routes/resistance';
import { createDrsRouter } from './api/routes/drs';
import { errorHandler, notFoundHandler } from './api/middleware/error';
import type { TraderManager } from './modules/trader-manager/TraderManager';
import type { StatisticsService } from './modules/statistics/StatisticsService';
import type { BinanceClient } from './modules/binance/client';
import type { WebSocketManager } from './modules/websocket/manager';
import type { DailyResistanceShortEngine } from './modules/drs/engine';
import { ResistanceDetectionService } from './modules/resistance/service';
import { createContextLogger } from './modules/logger';

const log = createContextLogger('App');

export function createApp(
  db: PrismaClient,
  traderManager: TraderManager,
  statisticsService: StatisticsService,
  binanceClient: BinanceClient,
  wsManager: WebSocketManager,
  drsEngine?: DailyResistanceShortEngine,
): ReturnType<typeof createServer> {
  const app = express();

  // Required when running behind a reverse proxy (Nginx)
  app.set('trust proxy', true);

  // Security middlewares
  app.use(helmet());
  app.use(cors({ origin: process.env.CORS_ORIGIN ?? 'http://localhost:3000', credentials: true }));
  app.use(rateLimit({ windowMs: 60 * 1000, max: 300, standardHeaders: true, legacyHeaders: false }));

  // Parsing + logging
  app.use(express.json({ limit: '1mb' }));
  app.use(express.urlencoded({ extended: true }));
  app.use(morgan('combined', { stream: { write: (msg) => log.http(msg.trim()) } }));

  // Routes
  app.use('/api/traders', createTradersRouter(traderManager, db));
  app.use('/api/orders', createOrdersRouter(db));
  app.use('/api/positions', createPositionsRouter(db));
  app.use('/api/trades', createTradesRouter(db));
  app.use('/api/statistics', createStatisticsRouter(statisticsService, traderManager));
  app.use('/api/system', createSystemRouter(db, binanceClient, wsManager));
  app.use('/api/config', createConfigRouter(db, traderManager));
  if (drsEngine != null) {
    const detector = new ResistanceDetectionService({ binance: binanceClient, db });
    app.use('/api/resistance', createResistanceRouter(detector, drsEngine));
    app.use('/api/drs', createDrsRouter(drsEngine));
  }

  // Error handling
  app.use(notFoundHandler);
  app.use(errorHandler);

  // HTTP server + WebSocket dashboard
  const server = createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws' });

  wss.on('connection', (ws) => {
    log.debug('Dashboard WebSocket connected');

    // Push trader updates to connected dashboard clients
    const pushUpdate = (event: unknown): void => {
      if (ws.readyState === ws.OPEN) {
        ws.send(JSON.stringify(event));
      }
    };

    traderManager.on('traderEvent', pushUpdate);
    const pushDrs = (event: unknown): void => {
      if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(event));
    };
    drsEngine?.on('drsEvent', pushDrs);

    // Immediate full state — no waiting for the 1s timer
    try {
      traderManager.broadcastAllSnapshots();
      void traderManager.broadcastSummary(true);
    } catch (err) {
      log.warn('Failed to push snapshot on WS connect', { error: String(err) });
    }

    ws.on('close', () => {
      traderManager.off('traderEvent', pushUpdate);
      drsEngine?.off('drsEvent', pushDrs);
      log.debug('Dashboard WebSocket disconnected');
    });

    ws.on('error', (err) => log.error('Dashboard WS error', { error: err.message }));
  });

  return server;
}
