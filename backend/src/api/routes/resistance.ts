import { Router } from 'express';
import { ResistanceDetectionService } from '../../modules/resistance/service';
import { actionableResistanceLevels } from '../../modules/resistance/detect';
import type { DailyResistanceShortEngine } from '../../modules/drs/engine';

export function createResistanceRouter(
  detector: ResistanceDetectionService,
  engine: DailyResistanceShortEngine,
): Router {
  const router = Router();

  router.get('/gainers', async (_req, res) => {
    const snap = await engine.getSnapshot();
    res.json({ success: true, data: snap.topGainers });
  });

  router.get('/snapshot', async (_req, res) => {
    const snap = await engine.getSnapshot();
    res.json({ success: true, data: snap });
  });

  router.get('/klines/:symbol', async (req, res) => {
    const symbol = String(req.params.symbol ?? '').toUpperCase();
    if (!/^[A-Z0-9]{4,20}$/.test(symbol)) {
      res.status(400).json({ success: false, error: 'Invalid symbol' });
      return;
    }
    const limit = Math.min(500, Math.max(30, Number(req.query.limit ?? 180) || 180));
    const candles = await detector.loadDailyCandles(symbol, limit);
    res.json({ success: true, data: { symbol, interval: '1d', candles } });
  });

  router.get('/:symbol', async (req, res) => {
    const symbol = String(req.params.symbol ?? '').toUpperCase();
    if (!/^[A-Z0-9]{4,20}$/.test(symbol)) {
      res.status(400).json({ success: false, error: 'Invalid symbol' });
      return;
    }
    const timeframe = typeof req.query.timeframe === 'string' ? req.query.timeframe : '1d';
    const lookbackDays = req.query.lookback != null ? Number(req.query.lookback) : undefined;
    const minScore = req.query.minScore != null ? Number(req.query.minScore) : undefined;
    const result = await detector.detect({ symbol, timeframe, lookbackDays, minScore });
    res.json({
      success: true,
      data: {
        ...result,
        actionable: actionableResistanceLevels(result),
      },
    });
  });

  return router;
}
