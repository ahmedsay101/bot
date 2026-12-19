import 'express-async-errors';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';
import rateLimit from 'express-rate-limit';
import { createServer } from 'http';
import { WebSocketServer } from 'ws';
import type { PrismaClient } from '@prisma/client';
import { createSystemRouter } from './api/routes/system';
import { createResistanceRouter } from './api/routes/resistance';
import { createDrsRouter } from './api/routes/drs';
import { errorHandler, notFoundHandler } from './api/middleware/error';
import type { BinanceClient } from './modules/binance/client';
import type { WebSocketManager } from './modules/websocket/manager';
import type { DailyResistanceShortEngine } from './modules/drs/engine';
import { ResistanceDetectionService } from './modules/resistance/service';
import { createContextLogger } from './modules/logger';

const log = createContextLogger('App');

export function createApp(
  db: PrismaClient,
  binanceClient: BinanceClient,
  wsManager: WebSocketManager,
  drsEngine: DailyResistanceShortEngine,
): ReturnType<typeof createServer> {
  const app = express();

  app.set('trust proxy', true);

  app.use(helmet());
  app.use(cors({ origin: process.env.CORS_ORIGIN ?? 'http://localhost:3000', credentials: true }));
  app.use(rateLimit({ windowMs: 60 * 1000, max: 300, standardHeaders: true, legacyHeaders: false }));

  app.use(express.json({ limit: '1mb' }));
  app.use(express.urlencoded({ extended: true }));
  app.use(morgan('combined', { stream: { write: (msg) => log.http(msg.trim()) } }));

  const detector = new ResistanceDetectionService({ binance: binanceClient, db });
  app.use('/api/system', createSystemRouter(db, binanceClient, wsManager));
  app.use('/api/resistance', createResistanceRouter(detector, drsEngine));
  app.use('/api/drs', createDrsRouter(drsEngine));

  app.use(notFoundHandler);
  app.use(errorHandler);

  const server = createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws' });

  wss.on('connection', (ws) => {
    log.debug('Dashboard WebSocket connected');

    const pushDrs = (event: unknown): void => {
      if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(event));
    };
    drsEngine.on('drsEvent', pushDrs);

    void drsEngine.getSnapshot().then((snap) => {
      pushDrs(snap);
    }).catch((err: unknown) => {
      log.warn('Failed to push DRS snapshot on WS connect', { error: String(err) });
    });

    ws.on('close', () => {
      drsEngine.off('drsEvent', pushDrs);
      log.debug('Dashboard WebSocket disconnected');
    });

    ws.on('error', (err) => log.error('Dashboard WS error', { error: err.message }));
  });

  return server;
}
