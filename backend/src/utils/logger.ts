import pino from 'pino';
import { env } from '../config/env.js';

/** Pino logger shared across the backend. */
export const logger = pino({
  level: env.LOG_LEVEL,
  base: { service: 'companyos-backend' },
  timestamp: pino.stdTimeFunctions.isoTime,
  transport:
    env.NODE_ENV === 'development' && process.stdout.isTTY
      ? { target: 'pino-pretty', options: { colorize: true, translateTime: 'HH:MM:ss' } }
      : undefined,
  redact: {
    paths: [
      'req.headers.authorization',
      'req.headers["x-service-secret"]',
      'password',
      '*.password',
      'passwordHash',
      '*.passwordHash',
    ],
    censor: '[REDACTED]',
  },
});
