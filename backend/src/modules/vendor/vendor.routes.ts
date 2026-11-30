import { Router, type Request, type Response } from 'express';
import bcrypt from 'bcrypt';
import multer from 'multer';
import { randomUUID } from 'node:crypto';
import crypto from 'node:crypto';
import { requireAuth, requireCompany, type AuthedRequest } from '../../middleware/auth.middleware.js';
import { requireRole } from '../../middleware/role.middleware.js';
import { UserModel } from '../../models/user.model.js';
import { VendorModel } from '../../models/vendor.model.js';
import { CompanyModel } from '../../models/company.model.js';
import { FirmWorkItemModel } from '../firm-ops/firm-work-item.model.js';
import { FirmPaymentEventModel } from '../firm-ops/firm-payment-event.model.js';
import { DeliverableReportModel } from '../../models/deliverable-report.model.js';
import { saveUpload } from '../../services/storage.service.js';
import { resolveFirmForSelfRegistration } from '../../services/firm-resolution.service.js';
import { signToken } from '../../utils/jwt.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { BadRequestError, ConflictError, ForbiddenError, NotFoundError } from '../../utils/errors.js';

export const vendorRouter = Router();
/** Every private vendor route: authenticated, tenant-bound, VENDOR role only. */
const vendorOnly = [requireAuth, requireCompany, requireRole('VENDOR')];
const vendorUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024, files: 5 } });

vendorRouter.post(
  '/vendor/register',
  asyncHandler(async (req: Request, res: Response) => {
    const { name, vendorName, email, password, gstin, firmId, firm } = req.body || {};
    const orgName = String(vendorName || name || '').trim();
    const cleanEmail = String(email || '').toLowerCase().trim();
    if (!orgName || !cleanEmail || !password) {
      throw new BadRequestError('Vendor name, email, and password are required');
    }
    if (String(password).length < 8) {
      throw new BadRequestError('Password must be at least 8 characters');
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      throw new BadRequestError('A valid email address is required');
    }
    const existing = await UserModel.findOne({ email: cleanEmail });
    if (existing) throw new ConflictError('An account with this email already exists');

    const defaultFirm = await resolveFirmForSelfRegistration(firm || firmId || null);
    const resolvedFirmId = String(defaultFirm._id);

    // Vendor names are unique per deployment (MongoDB unique index): catch the
    // collision HERE so the form gets a clear message instead of a generic
    // "Duplicate resource" from the raw E11000 error.
    const vendorNameTaken = await VendorModel.findOne({ name: orgName }).lean();
    if (vendorNameTaken) {
      throw new ConflictError(
        'A vendor organization with this name is already registered. Use your registered organization name, or ask your firm administrator to add you to the existing vendor record.',
      );
    }

    const vendor = await VendorModel.create({
      companyId: resolvedFirmId,
      name: orgName,
      gstin: gstin || null,
    });

    const passwordHash = await bcrypt.hash(String(password), 12);
    const user = await UserModel.create({
      name: String(name || orgName),
      email: cleanEmail,
      passwordHash,
      role: 'VENDOR',
      companyId: resolvedFirmId,
      firmId: resolvedFirmId,
      vendorId: String(vendor._id),
      emailVerified: false,
    });

    // Brevo verification email (fire-and-forget style: registration succeeds
    // even when Brevo is unconfigured, but the state is honest).
    try {
      const { sendVerificationEmail } = await import('../../services/email/email-hooks.js');
      const verificationToken = crypto.randomBytes(32).toString('hex');
      const { env: appEnv } = await import('../../config/env.js');
      user.emailVerificationTokenHash = crypto.createHash('sha256').update(verificationToken).digest('hex');
      user.emailVerificationExpiresAt = new Date(Date.now() + appEnv.EMAIL_VERIFICATION_TOKEN_TTL_MINUTES * 60 * 1000);
      user.emailVerificationLastSentAt = new Date();
      await user.save();
      void sendVerificationEmail({
        to: user.email,
        name: user.name,
        token: verificationToken,
        expiresInMinutes: appEnv.EMAIL_VERIFICATION_TOKEN_TTL_MINUTES,
        userId: String(user._id),
        firmId: resolvedFirmId,
      }).catch(() => undefined);
    } catch {
      // Verification email must not block vendor registration.
    }

    const token = signToken({ sub: String(user._id), companyId: user.companyId, role: user.role });
    res.status(201).json({
      ok: true,
      vendor,
      user: {
        id: String(user._id),
        name: user.name,
        email: user.email,
        role: user.role,
        companyId: user.companyId,
        vendorId: String(vendor._id),
      },
      token,
    });
  }),
);

async function resolveVendor(user: AuthedRequest['user']) {
  const companyId = user.firmId || user.companyId!;
  let vendor = user.vendorId
    ? await VendorModel.findById(user.vendorId)
    : await VendorModel.findOne({ companyId, name: user.name });
  if (!vendor && !user.vendorId) {
    vendor = await VendorModel.create({ companyId, name: user.name, gstin: null });
  }
  if (!vendor) throw new NotFoundError('Vendor record not found');
  // A vendor record that belongs to another firm must never be reachable.
  if (String(vendor.companyId) !== String(companyId)) {
    throw new ForbiddenError('Vendor record does not belong to your firm');
  }
  return { companyId, vendor, vendorId: String(vendor._id) };
}

vendorRouter.get('/vendor/profile', ...vendorOnly, asyncHandler(async (req: Request, res: Response) => {
  const { vendor } = await resolveVendor((req as AuthedRequest).user);
  res.json({ ok: true, vendor });
}));

vendorRouter.patch('/vendor/profile', ...vendorOnly, asyncHandler(async (req: Request, res: Response) => {
  const { vendor } = await resolveVendor((req as AuthedRequest).user);
  if (req.body?.name) vendor.name = String(req.body.name).trim();
  if (req.body?.gstin !== undefined) vendor.gstin = req.body.gstin || null;
  await vendor.save();
  res.json({ ok: true, vendor });
}));

vendorRouter.get('/vendor/agreements', ...vendorOnly, asyncHandler(async (req: Request, res: Response) => {
  const { vendor } = await resolveVendor((req as AuthedRequest).user);
  res.json({
    ok: true,
    agreements: [
      {
        id: `agr_${String(vendor._id)}`,
        title: `Master Vendor Services Agreement — ${vendor.name}`,
        scope: 'Outsourced Operations & Specialist Fulfillment',
        startDate: vendor.createdAt,
        endDate: new Date(new Date(vendor.createdAt).getTime() + 365 * 86400 * 1000),
        status: 'active',
      },
    ],
  });
}));

vendorRouter.get('/vendor/assignments', ...vendorOnly, asyncHandler(async (req: Request, res: Response) => {
  const { companyId, vendorId } = await resolveVendor((req as AuthedRequest).user);
  const assignments = await FirmWorkItemModel.find({ firmId: companyId, vendorId }).sort({ createdAt: -1 }).lean();
  res.json({ ok: true, assignments });
}));

vendorRouter.get('/vendor/assignments/:id', ...vendorOnly, asyncHandler(async (req: Request, res: Response) => {
  const { companyId, vendorId } = await resolveVendor((req as AuthedRequest).user);
  const assignment = await FirmWorkItemModel.findOne({ _id: req.params.id, firmId: companyId, vendorId }).lean();
  if (!assignment) throw new NotFoundError('Work order not found');
  res.json({ ok: true, assignment });
}));

vendorRouter.post('/vendor/assignments/:id/deliverable', ...vendorOnly, asyncHandler(async (req: Request, res: Response) => {
  const { companyId, vendorId } = await resolveVendor((req as AuthedRequest).user);
  const item = await FirmWorkItemModel.findOne({ _id: req.params.id, firmId: companyId, vendorId });
  if (!item) throw new NotFoundError('Work order not found');
  if (item.status === 'APPROVED' || item.status === 'COMPLETED') {
    throw new ConflictError('This work order is already closed');
  }
  item.status = 'PENDING_APPROVAL';
  item.aiSummary = String(req.body?.summary || req.body?.notes || 'Vendor deliverable submitted for firm sign-off');
  await item.save();
  res.status(201).json({ ok: true, assignment: item });
}));

vendorRouter.get('/vendor/requests', ...vendorOnly, asyncHandler(async (req: Request, res: Response) => {
  const { companyId, vendorId } = await resolveVendor((req as AuthedRequest).user);
  const requests = await FirmWorkItemModel.find({ firmId: companyId, vendorId }).sort({ createdAt: -1 }).lean();
  res.json({ ok: true, requests });
}));

vendorRouter.get('/vendor/deliverables', ...vendorOnly, asyncHandler(async (req: Request, res: Response) => {
  const { companyId, vendorId } = await resolveVendor((req as AuthedRequest).user);
  // Deliverables are only visible when linked to a work item owned by this vendor.
  const ownedIds = (await FirmWorkItemModel.find({ firmId: companyId, vendorId }).select('_id').lean()).map((w: { _id: unknown }) => String(w._id));
  const deliverables = await DeliverableReportModel.find({ firmId: companyId, serviceRequestId: { $in: ownedIds } }).sort({ createdAt: -1 }).limit(50).lean();
  res.json({ ok: true, deliverables });
}));

vendorRouter.get('/vendor/payments', ...vendorOnly, asyncHandler(async (req: Request, res: Response) => {
  const { companyId, vendorId } = await resolveVendor((req as AuthedRequest).user);
  const payments = await FirmPaymentEventModel.find({ firmId: companyId, vendorId }).sort({ createdAt: -1 }).limit(50).lean();
  res.json({ ok: true, payments });
}));

vendorRouter.post('/vendor/invoices', ...vendorOnly, asyncHandler(async (req: Request, res: Response) => {
  const { companyId, vendor } = await resolveVendor((req as AuthedRequest).user);
  const amountPaise = Math.max(100, Math.round(Number(req.body?.amountPaise) || 0));
  vendor.invoiceCount += 1;
  vendor.totalBilledRupees += amountPaise / 100;
  await vendor.save();

  const item = await FirmWorkItemModel.create({
    firmId: companyId,
    vendorId: String(vendor._id),
    department: 'VENDOR_MANAGEMENT',
    title: `Vendor Invoice ${req.body?.invoiceNumber || randomUUID().slice(0, 8)} — ${vendor.name}`,
    description: String(req.body?.description || ''),
    amountPaise,
    status: 'PENDING_APPROVAL',
    requiresHumanApproval: true,
    externalActionBlocked: true,
  });
  res.status(201).json({ ok: true, invoice: item });
}));

vendorRouter.post('/vendor/documents', ...vendorOnly, vendorUpload.array('documents', 5), asyncHandler(async (req: Request, res: Response) => {
  const { companyId } = await resolveVendor((req as AuthedRequest).user);
  const files = (req.files as Express.Multer.File[]) ?? [];
  if (!files.length) throw new BadRequestError('At least one compliance document is required');
  const stored = files.map((f) =>
    saveUpload({ companyId, originalName: f.originalname, mimeType: f.mimetype, buffer: f.buffer }),
  );
  res.status(201).json({ ok: true, documents: stored });
}));
