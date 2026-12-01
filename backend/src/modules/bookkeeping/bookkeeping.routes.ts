import { Router, type Request, type Response } from 'express';
import { requireAuth, requireCompany, type AuthedRequest } from '../../middleware/auth.middleware.js';
import { extractTenantScope } from '../../middleware/tenant.middleware.js';
import { FinanceRecordModel } from '../finance/finance.model.js';
import { writeAudit } from '../../models/audit-log.model.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { BadRequestError } from '../../utils/errors.js';

export const bookkeepingRouter = Router();

bookkeepingRouter.get(
  '/bookkeeping/ledger',
  requireAuth,
  requireCompany,
  asyncHandler(async (req: Request, res: Response) => {
    const scope = extractTenantScope(req);
    const filter = scope.isClientRole
      ? { firmId: scope.firmId, clientCompanyId: scope.companyId }
      : { firmId: scope.firmId };
    const entries = await FinanceRecordModel.find(filter).sort({ createdAt: -1 }).limit(200).lean();
    const totalDebitPaise = entries.reduce((s, e) => s + (e.debitPaise || 0), 0);
    const totalCreditPaise = entries.reduce((s, e) => s + (e.creditPaise || 0), 0);
    res.json({
      ok: true,
      summary: {
        entryCount: entries.length,
        totalDebitPaise,
        totalCreditPaise,
        balanced: totalDebitPaise === totalCreditPaise,
      },
      entries,
    });
  }),
);

bookkeepingRouter.post(
  '/bookkeeping/journal',
  requireAuth,
  requireCompany,
  asyncHandler(async (req: Request, res: Response) => {
    const scope = extractTenantScope(req);
    const user = (req as AuthedRequest).user;
    const { title, debitAccount, creditAccount, amountPaise } = req.body || {};
    const amt = Math.max(100, Math.round(Number(amountPaise) || 0));
    if (!title) throw new BadRequestError('Journal entry title is required');

    const [debitEntry, creditEntry] = await FinanceRecordModel.create([
      {
        firmId: scope.firmId,
        clientCompanyId: scope.companyId,
        recordType: 'TRANSACTION',
        title: `${title} (Dr)`,
        accountHead: debitAccount || 'Operating Expenses',
        debitPaise: amt,
        creditPaise: 0,
        status: 'VERIFIED',
        verifiedBy: scope.userId,
      },
      {
        firmId: scope.firmId,
        clientCompanyId: scope.companyId,
        recordType: 'TRANSACTION',
        title: `${title} (Cr)`,
        accountHead: creditAccount || 'Operating Bank Account',
        debitPaise: 0,
        creditPaise: amt,
        status: 'VERIFIED',
        verifiedBy: scope.userId,
      },
    ]);

    await writeAudit({
      companyId: scope.firmId,
      actor: { userId: scope.userId, email: user.email, role: user.role },
      action: 'bookkeeping.journal_posted',
      resourceType: 'finance_record',
      resourceId: String(debitEntry._id),
      metadata: { amountPaise: amt, debitAccount, creditAccount },
    });

    res.status(201).json({ ok: true, entries: [debitEntry, creditEntry] });
  }),
);
