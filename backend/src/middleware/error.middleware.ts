import type { NextFunction, Request, Response } from 'express';
import { ZodError } from 'zod';
import mongoose from 'mongoose';
import multer from 'multer';
import { env } from '../config/env.js';
import { logger } from '../utils/logger.js';
import { isAppError } from '../utils/errors.js';

export function notFoundHandler(req: Request, res: Response): void {
  res.status(404).json({
    error: { code: 'NOT_FOUND', message: `Route ${req.method} ${req.originalUrl} not found` },
  });
}

/** Centralized error handler; never leaks internals in production. */
export function errorHandler(err: unknown, _req: Request, res: Response, next: NextFunction): void {
  if (res.headersSent) {
    next(err);
    return;
  }

  if (err instanceof ZodError) {
    res.status(400).json({
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Request validation failed',
        details: err.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
      },
    });
    return;
  }

  if (isAppError(err)) {
    res.status(err.statusCode).json({
      error: { code: err.code, message: err.message, ...(err.details !== undefined ? { details: err.details } : {}) },
    });
    return;
  }

  if (err instanceof mongoose.Error.ValidationError) {
    res.status(400).json({
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Database validation failed',
        details: Object.values(err.errors as Record<string, mongoose.Error.ValidatorError | mongoose.Error.CastError>).map((e) => ({
          path: e.path,
          message: e.message,
        })),
      },
    });
    return;
  }

  // Malformed ObjectIds and similar casting problems.
  if (err instanceof mongoose.Error.CastError) {
    res.status(400).json({
      error: { code: 'VALIDATION_ERROR', message: `Invalid value for ${err.path}` },
    });
    return;
  }

  if (typeof err === 'object' && err !== null && (err as { code?: number }).code === 11000) {
    res.status(409).json({ error: { code: 'CONFLICT', message: 'Duplicate resource' } });
    return;
  }

  // Multer-specific errors: client mistakes must be 4xx, not a 500.
  if (err instanceof multer.MulterError) {
    if (err.code === 'LIMIT_FILE_SIZE') {
      res.status(413).json({ error: { code: 'PAYLOAD_TOO_LARGE', message: 'File exceeds the 10MB limit' } });
      return;
    }
    res.status(400).json({
      error: { code: 'REQUEST_ERROR', message: `Upload rejected: ${err.code}` },
    });
    return;
  }

  // HTTP-layer errors from body-parser (malformed JSON, oversized bodies) carry a statusCode.
  const httpStatus = (err as { statusCode?: number } | null)?.statusCode;
  if (typeof httpStatus === 'number' && httpStatus >= 400 && httpStatus < 600 && typeof (err as { type?: string }).type === 'string') {
    const type = (err as { type: string }).type;
    const message = type === 'entity.too.large' ? 'Request body too large' : 'Malformed request body';
    res.status(httpStatus).json({ error: { code: type === 'entity.too.large' ? 'PAYLOAD_TOO_LARGE' : 'REQUEST_ERROR', message } });
    return;
  }

  logger.error({ error: err }, 'Unhandled error');
  const message = env.NODE_ENV === 'production' ? 'Internal server error' : String((err as Error)?.message ?? err);
  res.status(500).json({ error: { code: 'INTERNAL_ERROR', message } });
}
