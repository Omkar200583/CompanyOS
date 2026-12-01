import { Router } from 'express';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { requireAuth, requireCompany, type AuthedRequest } from '../../middleware/auth.middleware.js';
import { requireRole } from '../../middleware/role.middleware.js';
import { validate } from '../../middleware/validate.middleware.js';
import { createCompanySchema, updateCompanySchema } from '../../validators/company.validators.js';
import { CompanyModel } from '../../models/company.model.js';
import { assignUniqueFirmSlug } from '../../services/firm-resolution.service.js';
import { writeAudit } from '../../models/audit-log.model.js';
import { BadRequestError } from '../../utils/errors.js';

export const companiesRouter = Router();

/** POST /api/v1/companies — create a company; the creator becomes its admin. */
companiesRouter.post('/companies', requireAuth, validate(createCompanySchema), asyncHandler(async (req, res) => {
  const user = (req as AuthedRequest).user;
  if (user.companyId) {
    throw new BadRequestError('You already belong to a company');
  }
  const company = await CompanyModel.create({
    name: req.body.name,
    slug: await assignUniqueFirmSlug(req.body.name),
    gstin: req.body.gstin ?? null,
    address: req.body.address ?? null,
    currency: req.body.currency ?? 'INR',
    createdBy: String(user._id),
    settings: {
      approvalThresholdRupees: req.body.settings?.approvalThresholdRupees ?? 50000,
      monthlyBudgetRupees: req.body.settings?.monthlyBudgetRupees ?? null,
    },
  });
  user.companyId = String(company._id);
  user.role = 'admin';
  await user.save();
  await writeAudit({
    companyId: String(company._id),
    actor: { userId: String(user._id), email: user.email, role: user.role },
    action: 'company.created',
    resourceType: 'company',
    resourceId: String(company._id),
  });
  res.status(201).json({ ok: true, company });
}));

/** GET /api/v1/companies/current */
companiesRouter.get('/companies/current', requireAuth, requireCompany, asyncHandler(async (req, res) => {
  const user = (req as AuthedRequest).user;
  const company = await CompanyModel.findById(user.companyId);
  res.json({ ok: true, company });
}));

/** PATCH /api/v1/companies/current (admin) */
companiesRouter.patch('/companies/current', requireAuth, requireCompany, requireRole('admin'), validate(updateCompanySchema), asyncHandler(async (req, res) => {
  const user = (req as AuthedRequest).user;
  const company = await CompanyModel.findById(user.companyId);
  if (!company) {
    res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Company not found' } });
    return;
  }
  if (req.body.name !== undefined) company.name = req.body.name;
  if (req.body.gstin !== undefined) company.gstin = req.body.gstin;
  if (req.body.address !== undefined) company.address = req.body.address;
  if (req.body.currency !== undefined) company.currency = req.body.currency;
  if (req.body.settings !== undefined) {
    company.settings = { ...company.settings, ...req.body.settings };
  }
  await company.save();
  await writeAudit({
    companyId: user.companyId!,
    actor: { userId: String(user._id), email: user.email, role: user.role },
    action: 'company.updated',
    resourceType: 'company',
    resourceId: String(company._id),
    metadata: { ...req.body },
  });
  res.json({ ok: true, company });
}));
