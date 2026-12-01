import { createHash } from 'node:crypto';

export interface CalculatorTrace<TOut = Record<string, unknown>> {
  calculatorId: string;
  version: string;
  domain: string;
  inputs: Record<string, unknown>;
  outputs: TOut;
  warnings: string[];
  auditHash: string;
  durationMs: number;
}

export function round2(n: number): number {
  return Math.round((Number(n || 0) + Number.EPSILON) * 100) / 100;
}

export function computeCanonicalHash(payload: unknown): string {
  const sortKeys = (val: unknown): unknown => {
    if (Array.isArray(val)) return val.map(sortKeys);
    if (val && typeof val === 'object') {
      return Object.keys(val as Record<string, unknown>)
        .sort()
        .reduce<Record<string, unknown>>((acc, k) => {
          acc[k] = sortKeys((val as Record<string, unknown>)[k]);
          return acc;
        }, {});
    }
    return val;
  };
  return createHash('sha256').update(JSON.stringify(sortKeys(payload))).digest('hex');
}
