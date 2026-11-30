import type { NextFunction, Request, RequestHandler, Response } from 'express';

/** Wrap async route handlers so rejections hit the centralized error handler. */
export function asyncHandler(handler: (req: Request, res: Response, next: NextFunction) => Promise<unknown>): RequestHandler {
  return (req, res, next) => {
    handler(req, res, next).catch(next);
  };
}
