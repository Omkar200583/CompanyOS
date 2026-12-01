import pino from 'pino';
import { env } from '../config/env.js';

/**
 * Pino logger shared across the AI Engine.
 * Pretty printing only in local development for human readability.
 */
export const logger = pino({
  level: env.LOG_LEVEL,
  base: { service: 'companyos-ai-engine' },
  timestamp: pino.stdTimeFunctions.isoTime,
  transport:
    env.NODE_ENV === 'development' && process.stdout.isTTY
      ? { target: 'pino-pretty', options: { colorize: true, translateTime: 'HH:MM:ss' } }
      : undefined,
  redact: {
    paths: ['apiKey', '*.apiKey', 'req.headers["x-service-secret"]', 'req.headers.authorization'],
    censor: '[REDACTED]',
  },
});

/** Child logger bound to an execution so logs can be correlated per workflow run. */
export function executionLogger(executionId: string, companyId?: string) {
  return logger.child({ executionId, companyId });
}
