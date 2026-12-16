import { Router } from 'express';
import type { DailyResistanceShortEngine } from '../../modules/drs/engine';

export function createDrsRouter(engine: DailyResistanceShortEngine): Router {
  const router = Router();

  router.get('/snapshot', async (_req, res) => {
    const snap = await engine.getSnapshot();
    res.json({ success: true, data: snap });
  });

  router.post('/scan', async (_req, res) => {
    await engine.scan();
    const snap = await engine.getSnapshot();
    res.json({ success: true, data: snap });
  });

  return router;
}
