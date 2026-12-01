import express, { type Express } from 'express';
import helmet from 'helmet';
import cors from 'cors';
import rateLimit from 'express-rate-limit';

import { env } from './config/env.js';
import { logger } from './utils/logger.js';

import {
  errorHandler,
  notFoundHandler,
} from './middleware/error.middleware.js';

import { buildApiV1Router } from './routes/index.js';

const apiLimiter = rateLimit({
  windowMs: 60 * 1000,
  // One dashboard load makes about 25 requests. Development gets more headroom
  // (reloads, several portals on one machine); sign-in routes keep their own
  // stricter limiters.
  limit: env.NODE_ENV === 'production' ? 600 : 3000,
  standardHeaders: 'draft-7',
  legacyHeaders: false,

  message: {
    error: {
      code: 'RATE_LIMITED',
      message: 'Too many requests, slow down',
    },
  },

  skip: (req) =>
    req.path === '/health' ||
    req.path === '/api/v1/health' ||
    req.path === '/api/health',
});

export function createApp(): Express {
  const app = express();

  app.disable('x-powered-by');

  app.set('trust proxy', 1);

  app.use(helmet());

  app.use(
    cors({
      origin:
        env.NODE_ENV === 'production'
          ? [env.FRONTEND_URL]
          : true,

      credentials: true,
    })
  );

  // Capture the raw body for HMAC verification (Razorpay webhook signatures).
  app.use(
    express.json({
      limit: '2mb',
      verify: (req, _res, buf) => {
        (req as Express.Request & { rawBody?: Buffer }).rawBody = Buffer.from(buf);
      },
    }),
  );

  app.use(apiLimiter);

  // Request logging.
  app.use((req, res, next) => {
    if (
      req.path === '/health' ||
      req.path === '/api/v1/health' ||
      req.path === '/api/health'
    ) {
      return next();
    }

    const started = Date.now();

    res.on('finish', () => {
      logger.info(
        {
          method: req.method,
          path: req.originalUrl,
          status: res.statusCode,
          ms: Date.now() - started,
        },
        'http'
      );
    });

    next();
  });

  // Backend health.
  app.get('/health', (_req, res) => {
    res.status(200).json({
      ok: true,
      service: 'companyos-backend',
      uptimeSeconds: Math.round(process.uptime()),
      environment: env.NODE_ENV,
    });
  });

  // Mount API routes on both /api/v1 (canonical) and /api (alias for firm domain routes).
  const apiRouter = buildApiV1Router();

  app.use('/api/v1', apiRouter);
  app.use('/api', apiRouter);

  // 404 handler.
  app.use(notFoundHandler);

  // Global error handler.
  app.use(errorHandler);

  return app;
}
