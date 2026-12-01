import type { Request, Response } from 'express';
import { extractTenantScope } from '../../middleware/tenant.middleware.js';
import { getFinanceOverview, createFinanceEntry } from './finance.service.js';
import { writeAudit } from '../../models/audit-log.model.js';
import type { AuthedRequest } from '../../middleware/auth.middleware.js';
import { BadRequestError } from '../../utils/errors.js';

export async function overviewHandler(req: Request, res: Response) {
  const scope = extractTenantScope(req);
  const data = await getFinanceOverview(scope);
  res.json({ ok: true, ...data });
}

export async function createEntryHandler(req: Request, res: Response) {
  const scope = extractTenantScope(req);
  const user = (req as AuthedRequest).user;
  if (!req.body?.title) throw new BadRequestError('title is required');
  const entry = await createFinanceEntry(scope, req.body);
  await writeAudit({
    companyId: scope.firmId,
    actor: { userId: scope.userId, email: user.email, role: user.role },
    action: 'finance.entry_created',
    resourceType: 'finance_record',
    resourceId: String(entry._id),
  });
  res.status(201).json({ ok: true, entry });
}
