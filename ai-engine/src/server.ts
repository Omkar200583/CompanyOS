import { createApp } from './app.js';
import { env, assertProductionSecret } from './config/env.js';
import { logger } from './utils/logger.js';
import { connectDatabase, closeDatabase } from './services/database.service.js';
import { shutdownWorkflowService } from './services/workflow.service.js';
import { shutdownOcr } from './services/ocr.service.js';
import { WorkflowExecutionModel } from './models/workflow-execution.model.js';

/**
 * AI Engine server entrypoint (port 8000).
 * - validates configuration (refuses to start in production without secrets),
 * - connects MongoDB,
 * - recovers stale executions from a previous crash,
 * - starts the HTTP server with graceful shutdown.
 */
async function main(): Promise<void> {
  assertProductionSecret();
  await connectDatabase();

  // Crash recovery: executions stuck in queued/running from a previous
  // process are marked failed so they can be re-submitted safely.
  try {
    const recovered = await WorkflowExecutionModel.updateMany(
      { status: { $in: ['queued', 'running'] } },
      {
        $set: {
          status: 'failed',
          error: { message: 'AI Engine restarted while execution was in progress; re-submit the job', at: new Date().toISOString() },
          completedAt: new Date(),
        },
      },
    );
    if (recovered.modifiedCount > 0) {
      logger.warn({ count: recovered.modifiedCount }, 'Recovered stale workflow executions after restart');
    }
  } catch (error) {
    logger.warn({ error }, 'Stale execution recovery skipped');
  }

  const app = createApp();
  const server = app.listen(env.PORT, () => {
    logger.info({ port: env.PORT, env: env.NODE_ENV }, `CompanyOS AI Engine listening on port ${env.PORT}`);
  });

  const shutdown = async (signal: string): Promise<void> => {
    logger.info({ signal }, 'Received shutdown signal; closing gracefully');
    server.close(async () => {
      try {
        await shutdownOcr();
        await shutdownWorkflowService();
        await closeDatabase();
        process.exit(0);
      } catch (error) {
        logger.error({ error }, 'Error during shutdown');
        process.exit(1);
      }
    });
    // Force-exit if graceful close hangs.
    setTimeout(() => process.exit(1), 10_000).unref();
  };

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

main().catch((error) => {
  logger.fatal({ error }, 'AI Engine failed to start');
  process.exit(1);
});
