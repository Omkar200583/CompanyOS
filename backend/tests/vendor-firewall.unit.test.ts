import { describe, it, expect, vi } from 'vitest';
import type { Request, Response } from 'express';

// Pure unit test: no MongoDB needed.
vi.mock('../src/config/env.js', () => ({
  jwtSecret: 'unit-test-secret',
  env: { JWT_EXPIRES_IN: '1h' },
}));

import { signToken } from '../src/utils/jwt.js';
import { vendorFirewall } from '../src/middleware/vendor-firewall.middleware.js';

function run(path: string, role?: string) {
  const headers: Record<string, string> = {};
  if (role) headers.authorization = `Bearer ${signToken({ sub: 'u1', companyId: 'f1', role })}`;
  const req = { path, header: (n: string) => headers[n.toLowerCase()] } as unknown as Request;
  const next = vi.fn();
  vendorFirewall(req, {} as Response, next);
  return next.mock.calls[0]?.[0] as (Error & { statusCode?: number }) | undefined;
}

describe('vendorFirewall', () => {
  it.each(['/vendor/assignments', '/vendor/payments', '/auth/me', '/notifications', '/firm-ops/overview'])(
    'lets a vendor reach %s',
    (p) => expect(run(p, 'VENDOR')).toBeUndefined(),
  );
  it.each(['/approvals', '/invoices', '/finance/overview', '/agents/executions', '/reports/monthly',
    '/recruitment/pipeline', '/departments/TAX/cases', '/firm-ops/work-items', '/vendors-x', '/clients'])(
    'blocks a vendor from %s',
    (p) => expect(run(p, 'VENDOR')).toBeTruthy(),
  );
  it('does not affect staff or customers', () => {
    for (const r of ['admin', 'manager', 'accountant', 'EXPERT_REVIEWER', 'CLIENT_ADMIN', 'CLIENT_USER']) {
      expect(run('/approvals', r)).toBeUndefined();
    }
  });
  it('passes anonymous and garbage tokens through to normal 401 handling', () => {
    expect(run('/approvals')).toBeUndefined();
    const req = { path: '/approvals', header: () => 'Bearer not-a-jwt' } as unknown as Request;
    const next = vi.fn();
    vendorFirewall(req, {} as Response, next);
    expect(next).toHaveBeenCalledWith();
  });
});
