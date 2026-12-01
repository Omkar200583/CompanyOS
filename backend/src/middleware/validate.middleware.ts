import type { NextFunction, Request, Response } from 'express';
import type { ZodTypeAny, z } from 'zod';

/**
 * Zod validation middleware. Validates body / query / params against the
 * given schema and replaces them with the parsed (coerced) values.
 */
export function validate<S extends ZodTypeAny>(schema: S, source: 'body' | 'query' | 'params' = 'body') {
  return (req: Request, _res: Response, next: NextFunction): void => {
    try {
      const parsed = schema.parse(req[source]);
      Object.assign(req[source] as Record<string, unknown>, parsed);
      next();
    } catch (error) {
      next(error); // ZodError -> 400 via error middleware
    }
  };
}

export type ValidateSchema<S extends ZodTypeAny> = z.infer<S>;
