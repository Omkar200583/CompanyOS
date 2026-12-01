import { createApp } from './app.js';
import { startRenewalAndSlaScheduler } from './services/scheduler.service.js';

import {
  env,
  assertProductionSecret,
} from './config/env.js';

import {
  connectDatabase,
  closeDatabase,
} from './config/database.js';

import { connectDemoDatabase, closeDemoDatabase } from './config/demo-database.js';

import { logger } from './utils/logger.js';

async function main(): Promise<void> {
  try {
    assertProductionSecret();

    await connectDatabase();

    await connectDemoDatabase();

    const app = createApp();

    const server = app.listen(env.PORT, () => {
      logger.info(
        `CompanyOS backend listening on port ${env.PORT} (${env.NODE_ENV})`
      );
    });

    if (process.env.NODE_ENV !== 'test' && process.env.DISABLE_SCHEDULER !== 'true') {
      const intervalMs = Number(process.env.SCHEDULER_INTERVAL_MS || 15 * 60 * 1000);
      startRenewalAndSlaScheduler(intervalMs);
    }

    const shutdown = async (signal: string) => {
      logger.info({ signal }, 'Shutting down CompanyOS backend');
      server.close(async () => {
        await Promise.all([closeDatabase(), closeDemoDatabase()]);
        process.exit(0);
      });
    };

    process.on('SIGINT', () => void shutdown('SIGINT'));
    process.on('SIGTERM', () => void shutdown('SIGTERM'));
  } catch (err) {
    logger.error({ err }, 'Fatal error during CompanyOS backend startup');
    process.exit(1);
  }
}

void main();
