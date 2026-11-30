// backend/src/modules/policies/policies.routes.ts
import { Router } from 'express';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { requireAuth, requireCompany, type AuthedRequest } from '../../middleware/auth.middleware.js';
import { requireRole } from '../../middleware/role.middleware.js';
import { validate } from '../../middleware/validate.middleware.js';
import { createPolicySchema, updatePolicySchema } from '../../validators/report.validators.js';
import { PolicyModel, type IPolicy } from '../../models/policy.model.js';
import { CompanyModel } from '../../models/company.model.js';
import { writeAudit } from '../../models/audit-log.model.js';
import { NotFoundError, BadRequestError } from '../../utils/errors.js';

export const policiesRouter = Router();

policiesRouter.get('/policies', requireAuth, requireCompany, asyncHandler(async (req, res) => {
  const user = (req as AuthedRequest).user;
  const policies = await PolicyModel.find({ companyId: user.companyId }).sort({ active: -1, version: -1 });
  res.json({ ok: true, count: policies.length, policies });
}));

policiesRouter.post('/policies', requireAuth, requireCompany, requireRole('admin'), validate(createPolicySchema), asyncHandler(async (req, res) => {
  const user = (req as AuthedRequest).user;

  if (req.body.rules.approvalThresholdRupees !== undefined) {
    await CompanyModel.updateOne(
      { _id: user.companyId },
      { $set: { 'settings.approvalThresholdRupees': req.body.rules.approvalThresholdRupees } },
    );
  }

  const latest = await PolicyModel.findOne({ companyId: user.companyId }).sort({ version: -1 });
  await PolicyModel.updateMany({ companyId: user.companyId, active: true }, { $set: { active: false } });
  const policy = await PolicyModel.create({
    companyId: user.companyId,
    name: req.body.name,
    version: (latest?.version ?? 0) + 1,
    active: true,
    rules: {
      approvalThresholdRupees: req.body.rules.approvalThresholdRupees,
      monthlyBudgetRupees: req.body.rules.monthlyBudgetRupees ?? null,
      requiredFields: req.body.rules.requiredFields ?? ['invoiceNumber', 'vendorName', 'invoiceDate', 'grandTotal'],
      duplicateWindowDays: req.body.rules.duplicateWindowDays ?? 365,
      maxInvoiceAgeDays: req.body.rules.maxInvoiceAgeDays ?? 180,
      blockedVendors: req.body.rules.blockedVendors ?? [],
      currency: req.body.rules.currency ?? 'INR',
    },
    createdBy: String(user._id),
  });
  await writeAudit({
    companyId: user.companyId!,
    actor: { userId: String(user._id), email: user.email, role: user.role },
    action: 'policy.created',
    resourceType: 'policy',
    resourceId: String(policy._id),
    metadata: { version: policy.version, name: policy.name },
    ip: req.ip ?? null,
  });
  res.status(201).json({ ok: true, policy });
}));

policiesRouter.patch('/policies/:id', requireAuth, requireCompany, requireRole('admin'), validate(updatePolicySchema), asyncHandler(async (req, res) => {
  const user = (req as AuthedRequest).user;
  const policy = await PolicyModel.findOne({ _id: req.params.id, companyId: user.companyId });
  if (!policy) throw new NotFoundError('Policy not found for this company');

  if (req.body.name !== undefined) policy.name = req.body.name;
  if (req.body.active !== undefined) {
    if (req.body.active) {
      await PolicyModel.updateMany({ companyId: user.companyId, _id: { $ne: policy._id }, active: true }, { $set: { active: false } });
    }
    policy.active = req.body.active;
  }
  if (req.body.rules !== undefined) {
    policy.rules = { ...policy.rules, ...req.body.rules };
    policy.version += 1;
    if (policy.rules.approvalThresholdRupees !== undefined) {
      await CompanyModel.updateOne(
        { _id: user.companyId },
        { $set: { 'settings.approvalThresholdRupees': policy.rules.approvalThresholdRupees } },
      );
    }
  }
  await policy.save();
  await writeAudit({
    companyId: user.companyId!,
    actor: { userId: String(user._id), email: user.email, role: user.role },
    action: 'policy.updated',
    resourceType: 'policy',
    resourceId: String(policy._id),
    metadata: { ...req.body },
    ip: req.ip ?? null,
  });
  res.json({ ok: true, policy });
}));

policiesRouter.delete('/policies/:id', requireAuth, requireCompany, requireRole('admin'), asyncHandler(async (req, res) => {
  const user = (req as AuthedRequest).user;
  const policy = await PolicyModel.findOne({ _id: req.params.id, companyId: user.companyId }) as IPolicy | null;
  if (!policy) throw new NotFoundError('Policy not found for this company');
  if (policy.active) {
    throw new BadRequestError('Deactivate the policy before deleting it (at least one active policy is required)');
  }
  await policy.deleteOne();
  await writeAudit({
    companyId: user.companyId!,
    actor: { userId: String(user._id), email: user.email, role: user.role },
    action: 'policy.deleted',
    resourceType: 'policy',
    resourceId: String(policy._id),
    ip: req.ip ?? null,
  });
  res.json({ ok: true, deleted: true });
}));
