import express, { type Express, type Request, type Response, type NextFunction } from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { env } from './config/env.js';
import { logger } from './utils/logger.js';
import { requireServiceSecret } from './middleware/service-auth.middleware.js';
import { notFoundHandler, errorHandler } from './middleware/error.middleware.js';
import { healthRouter } from './routes/health.routes.js';
import { agentsRouter } from './routes/agents.routes.js';
import { workflowsRouter } from './routes/workflows.routes.js';

/**
 * AI Engine Express app (port 8000).
 * /health is public; every /api/v1 route requires the service secret —
 * the engine is never exposed to public clients.
 */
export function createApp(): Express {
  const app = express();

  app.disable('x-powered-by');
  app.use(helmet());
  app.use(cors({ origin: env.BACKEND_URL, credentials: false }));

  // Invoice payloads are transported as base64 JSON; 25MB body cap.
  app.use(express.json({ limit: '25mb' }));
  app.use(express.urlencoded({ extended: false, limit: '1mb' }));

  // Request logging (pino), skipping health probes.
  app.use((req: Request, res: Response, next: NextFunction) => {
    const start = process.hrtime.bigint();
    res.on('finish', () => {
      if (req.path === '/health') return;
      const durationMs = Number(process.hrtime.bigint() - start) / 1_000_000;
      logger.info(
        {
          method: req.method,
          path: req.originalUrl,
          statusCode: res.statusCode,
          durationMs: Math.round(durationMs),
        },
        'http_request',
      );
    });
    next();
  });

  app.use(healthRouter);

  app.use('/api/v1', requireServiceSecret, workflowsRouter);
  app.use('/api/v1', requireServiceSecret, agentsRouter);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
