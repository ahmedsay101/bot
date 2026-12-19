import { Worker } from 'bullmq';
import { redisConnection } from './queues';
import { createContextLogger } from '../logger';
import type { StatisticsService } from '../statistics/StatisticsService';

const log = createContextLogger('Workers');

let statisticsWorker: Worker | null = null;
let healthCheckWorker: Worker | null = null;

export function startWorkers(statisticsService?: StatisticsService): void {
  if (statisticsService != null) {
    statisticsWorker = new Worker(
      'statistics',
      async (_job) => {
        await statisticsService.refreshStatistics();
      },
      { connection: redisConnection, concurrency: 1 },
    );
  }

  healthCheckWorker = new Worker(
    'health-check',
    async (_job) => {
      log.debug('Health check: Daily Resistance SHORT');
    },
    { connection: redisConnection, concurrency: 1 },
  );

  for (const worker of [statisticsWorker, healthCheckWorker]) {
    if (worker == null) continue;
    worker.on('failed', (job, err) => {
      log.error(`Job failed: ${job?.name ?? 'unknown'}`, { error: err.message });
    });
    worker.on('error', (err) => {
      log.error('Worker error', { error: err.message });
    });
  }

  log.info('BullMQ workers started');
}

export async function stopWorkers(): Promise<void> {
  await statisticsWorker?.close();
  await healthCheckWorker?.close();
  log.info('Workers stopped');
}
