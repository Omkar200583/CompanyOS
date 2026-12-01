// backend/src/modules/users/users.routes.ts
import { Router } from 'express';
import bcrypt from 'bcrypt';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { requireAuth, requireCompany, type AuthedRequest } from '../../middleware/auth.middleware.js';
import { requireRole } from '../../middleware/role.middleware.js';
import { validate } from '../../middleware/validate.middleware.js';
import { createUserSchema, updateUserSchema, inviteUserSchema } from '../../validators/auth.validators.js';
import { UserModel } from '../../models/user.model.js';
import { BadRequestError, ConflictError, CodedError, NotFoundError } from '../../utils/errors.js';
import * as authController from '../auth/auth.controller.js';
import { writeAudit } from '../../models/audit-log.model.js';
import { CompanyModel } from '../../models/company.model.js';
import { sendAccessApprovedEmail } from '../../services/email/email-hooks.js';

export const usersRouter = Router();
const BCRYPT_ROUNDS = 12;

/** GET /api/v1/users — list users of the current company (admin, filterable, paginated). */
usersRouter.get('/users', requireAuth, requireCompany, requireRole('admin'), asyncHandler(async (req, res) => {
  const admin = (req as AuthedRequest).user;
  const query: Record<string, unknown> = { companyId: admin.companyId };

  const role = typeof req.query.role === 'string' ? req.query.role.trim() : '';
  if (role) query.role = role;

  const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
  if (q) {
    const rx = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    query.$or = [{ name: rx }, { email: rx }];
  }

  const status = typeof req.query.status === 'string' ? req.query.status.trim().toLowerCase() : '';
  if (status === 'active') query.isActive = true;
  else if (status === 'pending') {
    query.isActive = false;
    query.accessStatus = 'PENDING';
  } else if (status === 'rejected') query.accessStatus = 'REJECTED';
  else if (status === 'suspended') {
    query.isActive = false;
    query.accessStatus = { $in: [null, 'REJECTED'] };
  }

  const page = Math.max(1, Number(req.query.page) || 1);
  const limit = Math.min(200, Math.max(1, Number(req.query.limit) || 100));
  const [docs, total] = await Promise.all([
    UserModel.find(query).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit),
    UserModel.countDocuments(query),
  ]);
  res.json({
    ok: true,
    users: docs.map((u) => authController.publicUser(u)),
    total,
    page,
    limit,
    pages: Math.ceil(total / limit),
  });
}));

/** POST /api/v1/users — create a user inside the current company (admin). */
usersRouter.post('/users', requireAuth, requireCompany, requireRole('admin'), validate(createUserSchema), asyncHandler(async (req, res) => {
  const admin = (req as AuthedRequest).user;
  const email = req.body.email.toLowerCase();
  const existing = await UserModel.findOne({ email });
  if (existing) {
    throw new ConflictError('An account with this email already exists');
  }
  const passwordHash = await bcrypt.hash(req.body.password, BCRYPT_ROUNDS);
  const created = await UserModel.create({
    name: req.body.name,
    email,
    passwordHash,
    role: req.body.role,
    companyId: admin.companyId,
  });
  await writeAudit({
    companyId: admin.companyId!,
    actor: { userId: String(admin._id), email: admin.email, role: admin.role },
    action: 'user.created',
    resourceType: 'user',
    resourceId: String(created._id),
    metadata: { role: created.role },
    ip: req.ip ?? null,
  });
  res.status(201).json({ ok: true, user: authController.publicUser(created) });
}));

/**
 * POST /api/v1/users/invite — invite a member into the current firm (admin).
 * The invited account is created inactive; the emailed single-use link
 * ( Brevo ) is the only way to set credentials. The invitee cannot choose a
 * privileged role and is always attached to the INVITING admin's firm.
 */
usersRouter.post('/users/invite', requireAuth, requireCompany, requireRole('admin'), validate(inviteUserSchema), asyncHandler(async (req, res) => {
  const admin = (req as AuthedRequest).user;
  const result = await authController.inviteUser(admin, req.body, req.ip ?? null);
  res.status(201).json({ ok: true, ...result });
}));

/** PATCH /api/v1/users/:id — change role / deactivate (admin). */
usersRouter.patch('/users/:id', requireAuth, requireCompany, requireRole('admin'), validate(updateUserSchema), asyncHandler(async (req, res) => {
  const admin = (req as AuthedRequest).user;
  const target = await UserModel.findOne({ _id: req.params.id, companyId: admin.companyId });
  if (!target) throw new NotFoundError('User not found in your company');
  if (req.body.role !== undefined) target.role = req.body.role;
  let approvedPendingRequest = false;
  if (req.body.isActive !== undefined) {
    approvedPendingRequest = req.body.isActive === true && target.accessStatus === 'PENDING';
    target.isActive = req.body.isActive;
    // Approving (or explicitly deactivating) resolves any pending access request.
    target.accessStatus = null;
    if (req.body.isActive === false) target.accessRejectionReason = null;
  }
  await target.save();
  await writeAudit({
    companyId: admin.companyId!,
    actor: { userId: String(admin._id), email: admin.email, role: admin.role },
    action: approvedPendingRequest ? 'auth.access_approved' : 'user.updated',
    resourceType: 'user',
    resourceId: String(target._id),
    metadata: { ...req.body, approvedRole: approvedPendingRequest ? target.role : undefined },
    ip: req.ip ?? null,
  });
  // Notify the approved user through Brevo (fire-and-forget; never blocks approval).
  if (approvedPendingRequest) {
    const firm = await CompanyModel.findById(admin.companyId).lean();
    void sendAccessApprovedEmail({
      to: target.email,
      name: target.name,
      firmName: firm?.name ?? 'your firm',
      roleLabel: authController.roleLabelFor(target.role),
      userId: String(target._id),
      firmId: admin.companyId,
    }).catch(() => undefined);
  }
  res.json({ ok: true, user: authController.publicUser(target) });
}));

/** POST /api/v1/users/:id/reject-access — reject a pending access request with a reason (admin). */
usersRouter.post('/users/:id/reject-access', requireAuth, requireCompany, requireRole('admin'), asyncHandler(async (req, res) => {
  const admin = (req as AuthedRequest).user;
  const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim() : '';
  if (reason.length < 3) {
    throw new BadRequestError('A rejection reason of at least 3 characters is required');
  }
  const target = await UserModel.findOne({ _id: req.params.id, companyId: admin.companyId });
  if (!target) throw new NotFoundError('User not found in your company');
  if (target.isActive) {
    throw new CodedError(409, 'REQUEST_NOT_PENDING', 'This account is already active — only pending access requests can be rejected.');
  }
  if (target.accessStatus === 'REJECTED') {
    throw new CodedError(409, 'REQUEST_NOT_PENDING', 'This access request has already been rejected.');
  }
  target.accessStatus = 'REJECTED';
  target.accessRejectionReason = reason.slice(0, 500);
  target.isActive = false;
  await target.save();
  await writeAudit({
    companyId: admin.companyId!,
    actor: { userId: String(admin._id), email: admin.email, role: admin.role },
    action: 'auth.access_rejected',
    resourceType: 'user',
    resourceId: String(target._id),
    metadata: { requestedRole: target.role, reason: target.accessRejectionReason },
    ip: req.ip ?? null,
  });
  res.json({ ok: true, user: authController.publicUser(target) });
}));
