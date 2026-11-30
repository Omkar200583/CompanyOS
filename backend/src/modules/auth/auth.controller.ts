import bcrypt from 'bcrypt';
import crypto from 'node:crypto';
import { UserModel } from '../../models/user.model.js';
import { signToken } from '../../utils/jwt.js';
import { UnauthorizedError, ConflictError, BadRequestError, CodedError } from '../../utils/errors.js';
import { env } from '../../config/env.js';
import { getMailTransport } from '../../services/mail.service.js';
import { isEmailServiceConfigured } from '../../services/email/email.service.js';
import {
  sendVerificationEmail,
  sendWelcomeEmail,
  sendPasswordChangedEmail,
  sendInvitationEmail,
  sendAccessApprovedEmail,
} from '../../services/email/email-hooks.js';
import { writeAudit } from '../../models/audit-log.model.js';
import type { AuthedRequest } from '../../middleware/auth.middleware.js';
import { CompanyModel } from '../../models/company.model.js';
import { resolveFirmForSelfRegistration } from '../../services/firm-resolution.service.js';
import { canonicalRole } from '../../utils/roles.util.js';
import type {
  RequestAccessInput,
  RegisterInput,
  LoginInput,
  ResetPasswordInput,
  VerifyEmailInput,
  ResendVerificationInput,
  ChangePasswordInput,
  InviteUserInput,
  AcceptInvitationInput,
} from '../../validators/auth.validators.js';

const BCRYPT_ROUNDS = 12;
export const PASSWORD_RESET_TTL_MINUTES = 30;
export const INVITATION_TTL_MINUTES = 7 * 24 * 60;

const sha256 = (value: string): string => crypto.createHash('sha256').update(value).digest('hex');

/** Which application's reset page the emailed link should open. */
function resetPathFor(role: string): string {
  switch (role) {
    case 'admin': return '/admin/reset-password';
    case 'manager': return '/manager/reset-password';
    case 'accountant':
    case 'EXPERT_REVIEWER': return '/employee/reset-password';
    case 'CLIENT_ADMIN':
    case 'CLIENT_USER': return '/user/reset-password';
    case 'VENDOR': return '/vendor/reset-password';
    default: return '/reset-password';
  }
}

/** Human-readable role label used in invitation / approval emails. */
export function roleLabelFor(role: string): string {
  switch (role) {
    case 'admin': return 'Firm administrator';
    case 'manager': return 'Manager';
    case 'accountant': return 'Employee (accountant)';
    case 'viewer': return 'Viewer';
    case 'CLIENT_ADMIN': return 'Customer administrator';
    case 'CLIENT_USER': return 'Customer user';
    case 'EXPERT_REVIEWER': return 'Expert reviewer';
    case 'VENDOR': return 'Vendor';
    default: return role;
  }
}

/**
 * Creates a single-use email-verification token (raw token only ever exists
 * in the email; only its SHA-256 is stored) and persists it on the user.
 */
async function issueVerificationToken(user: { _id: unknown; emailVerificationTokenHash: string | null; emailVerificationExpiresAt: Date | null; emailVerificationLastSentAt: Date | null; save(): Promise<unknown> }): Promise<string> {
  const token = crypto.randomBytes(32).toString('hex');
  user.emailVerificationTokenHash = sha256(token);
  user.emailVerificationExpiresAt = new Date(Date.now() + env.EMAIL_VERIFICATION_TOKEN_TTL_MINUTES * 60 * 1000);
  user.emailVerificationLastSentAt = new Date();
  await user.save();
  return token;
}

export async function register(input: RegisterInput, ip: string | null) {
  // NOTE on admin self-registration: POST /auth/register creates a FIRM admin
  // for a NEW tenant (companyId: null until they create their company). It can
  // never grant access to an existing firm — company membership is only set
  // when that admin creates their own company, and every admin-scoped route
  // filters by the caller's own companyId. Granting 'admin' to an EXISTING
  // user is admin-only (PATCH /users/:id), so no public path escalates roles.
  const existing = await UserModel.findOne({ email: input.email.toLowerCase() });
  if (existing) {
    throw new ConflictError('An account with this email already exists');
  }
  const passwordHash = await bcrypt.hash(input.password, BCRYPT_ROUNDS);
  const user = await UserModel.create({
    name: input.name,
    email: input.email.toLowerCase(),
    passwordHash,
    role: 'admin',
    companyId: null,
    emailVerified: false,
  });

  // Email verification lifecycle (Brevo): the account works immediately, but
  // the address is unproven until the single-use link is consumed. When
  // EMAIL_VERIFICATION_REQUIRED=true the login endpoint rejects unverified
  // accounts with a clear 403 + resend path.
  let verificationToken: string | null = null;
  try {
    verificationToken = await issueVerificationToken(user);
  } catch (error) {
    // Token persistence problems must not prevent account creation.
    console.error('Failed to persist verification token', error);
  }
  let emailStatus: { sent: boolean; outcome?: string; error?: string } = { sent: false };
  if (verificationToken) {
    const result = await sendVerificationEmail({
      to: user.email,
      name: user.name,
      token: verificationToken,
      expiresInMinutes: env.EMAIL_VERIFICATION_TOKEN_TTL_MINUTES,
      userId: String(user._id),
      firmId: null,
    });
    emailStatus = {
      sent: result.outcome === 'SENT',
      outcome: result.outcome,
      error: result.error,
    };
    if (!emailStatus.sent) {
      loggerEmailWarning('verification', user.email, emailStatus.error);
    }
  }

  await writeAudit({
    companyId: null,
    actor: { userId: String(user._id), email: user.email, role: user.role },
    action: 'auth.registered',
    resourceType: 'user',
    resourceId: String(user._id),
    metadata: { emailVerificationSent: emailStatus.sent },
    ip,
  });
  const token = signToken({ sub: String(user._id), companyId: user.companyId, role: user.role });
  return { user: publicUser(user), token, emailVerificationSent: emailStatus.sent };
}

function loggerEmailWarning(kind: string, to: string, error?: string): void {
  // Compact, secret-free warning: operators must see that a critical email did
  // not go out without leaking token material into logs.
  console.warn(`[email] ${kind} email to ${to} was NOT sent${error ? `: ${error}` : ''}`);
}

export async function requestAccess(input: RequestAccessInput, ip: string | null) {
  const email = input.email.toLowerCase();
  const existing = await UserModel.findOne({ email });
  if (existing) {
    if (existing.isActive) {
      throw new ConflictError('An account with this email already exists');
    }
    if (existing.accessStatus === 'PENDING') {
      // A pending request already exists: never create a duplicate record,
      // never grant access — just tell the requester clearly.
      throw new CodedError(
        409,
        'REQUEST_ALREADY_PENDING',
        'An access request for this email is already awaiting approval. A firm administrator will review it — you will be able to sign in once it is approved.',
      );
    }
    if (existing.accessStatus === 'REJECTED') {
      // Secure reapplication: the rejected request is reset to PENDING for a
      // fresh admin decision. The account stays inactive until approved.
      const firm = await resolveFirmForSelfRegistration(input.firm || null);
      existing.name = input.name;
      existing.role = input.requestedRole;
      existing.companyId = String(firm._id);
      existing.firmId = String(firm._id);
      existing.passwordHash = await bcrypt.hash(input.password, BCRYPT_ROUNDS);
      existing.accessStatus = 'PENDING';
      existing.accessRejectionReason = null;
      existing.isActive = false;
      await existing.save();
      await writeAudit({
        companyId: String(firm._id),
        actor: { userId: String(existing._id), email: existing.email, role: existing.role },
        action: 'auth.access_reapplied',
        resourceType: 'user',
        resourceId: String(existing._id),
        metadata: { requestedRole: input.requestedRole, previousStatus: 'REJECTED' },
        ip,
      });
      return {
        reapplied: true,
        message: 'Your new access request has been recorded and is awaiting approval by your firm administrator.',
      };
    }
    // Active-looking but inactive account without a pending request: treat as duplicate.
    throw new ConflictError('An account with this email already exists');
  }
  const firm = await resolveFirmForSelfRegistration(input.firm || null);
  const user = await UserModel.create({
    name: input.name,
    email,
    passwordHash: await bcrypt.hash(input.password, BCRYPT_ROUNDS),
    role: input.requestedRole,
    companyId: String(firm._id),
    firmId: String(firm._id),
    isActive: false,
    accessStatus: 'PENDING',
    emailVerified: false,
  });
  await writeAudit({
    companyId: String(firm._id),
    actor: { userId: String(user._id), email: user.email, role: user.role },
    action: 'auth.access_requested',
    resourceType: 'user',
    resourceId: String(user._id),
    metadata: { requestedRole: input.requestedRole },
    ip,
  });
  return { message: 'Request sent. Once a firm admin approves your account you can sign in.' };
}

export async function login(input: LoginInput, ip: string | null) {
  const user = await UserModel.findOne({ email: input.email.toLowerCase() });
  if (!user) {
    throw new UnauthorizedError('Invalid email or password');
  }
  if (!user.isActive) {
    // Only someone who proves they know the password learns the account is awaiting approval
    // (no account enumeration). Admin-deactivated accounts keep the generic 401.
    const pendingOk =
      user.accessStatus === 'PENDING' && (await bcrypt.compare(input.password, user.passwordHash));
    if (pendingOk) {
      throw new CodedError(
        403,
        'ACCOUNT_PENDING_APPROVAL',
        'Your access request is awaiting approval by your firm administrator. You can sign in once it is approved.',
      );
    }
    const rejectedOk =
      user.accessStatus === 'REJECTED' && (await bcrypt.compare(input.password, user.passwordHash));
    if (rejectedOk) {
      throw new CodedError(
        403,
        'ACCOUNT_REJECTED',
        'Your access request was rejected by your firm administrator. Contact your firm administrator or submit a new request.',
      );
    }
    throw new UnauthorizedError('Invalid email or password');
  }
  const ok = await bcrypt.compare(input.password, user.passwordHash);
  if (!ok) {
    await writeAudit({
      companyId: user.companyId,
      actor: { userId: String(user._id), email: user.email, role: user.role },
      action: 'auth.login_failed',
      resourceType: 'user',
      resourceId: String(user._id),
      ip,
    });
    throw new UnauthorizedError('Invalid email or password');
  }
  // Email verification gate (enabled via EMAIL_VERIFICATION_REQUIRED=true).
  if (env.EMAIL_VERIFICATION_REQUIRED && !user.emailVerified) {
    throw new CodedError(
      403,
      'EMAIL_NOT_VERIFIED',
      'Your email address is not verified yet. Open the verification link we emailed you, or request a new one from the sign-in screen.',
    );
  }
  // Self-heal legacy role casing ('ADMIN' from an older version): the save
  // below runs full mongoose validation, and a legacy-cased role would fail
  // the enum and reject the login with 400. Canonicalizing first both heals
  // the stored record permanently and lets the login through.
  const healedRole = canonicalRole(user.role);
  if (healedRole && healedRole !== user.role) {
    user.role = healedRole as typeof user.role;
  }
  user.lastLoginAt = new Date();
  await user.save();
  await writeAudit({
    companyId: user.companyId,
    actor: { userId: String(user._id), email: user.email, role: user.role },
    action: 'auth.login',
    resourceType: 'user',
    resourceId: String(user._id),
    ip,
  });
  const token = signToken({ sub: String(user._id), companyId: user.companyId, role: user.role });
  return { user: publicUser(user), token };
}

export function publicUser(user: {
  _id: unknown;
  name: string;
  email: string;
  role: string;
  companyId: string | null;
  firmId?: string | null;
  vendorId?: string | null;
  isActive: boolean;
  emailVerified?: boolean | null;
  createdAt: Date;
  accessStatus?: 'PENDING' | 'REJECTED' | null;
  accessRejectionReason?: string | null;
}) {
  return {
    id: String(user._id),
    name: user.name,
    email: user.email,
    role: canonicalRole(user.role) ?? user.role,
    companyId: user.companyId,
    firmId: user.firmId ?? null,
    vendorId: user.vendorId ?? null,
    isActive: user.isActive,
    emailVerified: user.emailVerified ?? false,
    createdAt: user.createdAt,
    accessStatus: user.accessStatus ?? null,
    accessRejectionReason: user.accessRejectionReason ?? null,
  };
}

export function me(req: AuthedRequest) {
  return publicUser(req.user);
}

/**
 * Consume a verification token: single-use, expiring, stored hashed.
 * Marks the address as proven and (fire-and-forget) sends the welcome email.
 */
export async function verifyEmail(input: VerifyEmailInput, ip: string | null) {
  const user = await UserModel.findOne({
    emailVerificationTokenHash: sha256(input.token),
    emailVerificationExpiresAt: { $gt: new Date() },
  });
  if (!user) {
    throw new BadRequestError('This verification link is invalid or has expired. Request a new one.');
  }
  user.emailVerified = true;
  user.emailVerificationTokenHash = null;
  user.emailVerificationExpiresAt = null;
  await user.save();
  await writeAudit({
    companyId: user.companyId,
    actor: { userId: String(user._id), email: user.email, role: user.role },
    action: 'auth.email_verified',
    resourceType: 'user',
    resourceId: String(user._id),
    ip,
  });
  void sendWelcomeEmail({ to: user.email, name: user.name, userId: String(user._id), firmId: user.companyId }).catch(() => undefined);
  return { user: publicUser(user) };
}

/**
 * Resend a verification email. Anti-abuse: generic response for unknown /
 * already-verified addresses (no enumeration) plus a per-account cooldown.
 */
export async function resendVerification(input: ResendVerificationInput, ip: string | null) {
  const user = await UserModel.findOne({ email: input.email.toLowerCase() });
  if (!user || user.emailVerified || !user.isActive || user.accessStatus === 'PENDING') {
    return { message: 'If your account still needs verification, a new link has been sent to your email address.' };
  }
  if (user.emailVerificationLastSentAt) {
    const elapsedMs = Date.now() - user.emailVerificationLastSentAt.getTime();
    const cooldownMs = env.EMAIL_VERIFICATION_RESEND_COOLDOWN_MINUTES * 60 * 1000;
    if (elapsedMs < cooldownMs) {
      const retryAfterSeconds = Math.max(1, Math.ceil((cooldownMs - elapsedMs) / 1000));
      throw new CodedError(429, 'VERIFICATION_COOLDOWN', `A verification email was just sent. Wait ${retryAfterSeconds} seconds before requesting another one.`, { retryAfter: retryAfterSeconds });
    }
  }
  const token = await issueVerificationToken(user);
  const result = await sendVerificationEmail({
    to: user.email,
    name: user.name,
    token,
    expiresInMinutes: env.EMAIL_VERIFICATION_TOKEN_TTL_MINUTES,
    userId: String(user._id),
    firmId: user.companyId,
  });
  await writeAudit({
    companyId: user.companyId,
    actor: { userId: String(user._id), email: user.email, role: user.role },
    action: 'auth.verification_resent',
    resourceType: 'user',
    resourceId: String(user._id),
    metadata: { sent: result.outcome === 'SENT' },
    ip,
  });
  if (result.outcome !== 'SENT') {
    loggerEmailWarning('verification resend', user.email, result.error);
  }
  return {
    message: 'If your account still needs verification, a new link has been sent to your email address.',
    emailSent: result.outcome === 'SENT',
  };
}

/**
 * Authenticated password change: verifies the current password, invalidates
 * every session issued before now (passwordChangedAt) and notifies via Brevo.
 */
export async function changePassword(user: NonNullable<AuthedRequest['user']>, input: ChangePasswordInput, ip: string | null) {
  const ok = await bcrypt.compare(input.currentPassword, user.passwordHash);
  if (!ok) {
    throw new UnauthorizedError('Your current password is incorrect');
  }
  if (input.currentPassword === input.newPassword) {
    throw new BadRequestError('The new password must be different from the current password');
  }
  user.passwordHash = await bcrypt.hash(input.newPassword, BCRYPT_ROUNDS);
  user.passwordChangedAt = new Date();
  // Any outstanding reset/verification links are void after a password change.
  user.passwordResetTokenHash = null;
  user.passwordResetExpiresAt = null;
  await user.save();
  await writeAudit({
    companyId: user.companyId,
    actor: { userId: String(user._id), email: user.email, role: user.role },
    action: 'auth.password_changed',
    resourceType: 'user',
    resourceId: String(user._id),
    ip,
  });
  // Notification (non-blocking): a Brevo outage must not fail the change itself.
  void sendPasswordChangedEmail({ to: user.email, name: user.name, userId: String(user._id), firmId: user.companyId }).catch(() => undefined);
  return { message: 'Password updated. Other sessions have been signed out.' };
}

/**
 * Start a password reset. Always completes silently for unknown or inactive
 * accounts so callers cannot learn which emails are registered. Only a SHA-256
 * hash of the one-time token is stored; the raw token exists only in the email.
 */
export async function requestPasswordReset(email: string, ip: string | null): Promise<void> {
  const user = await UserModel.findOne({ email: email.toLowerCase() });
  if (!user || !user.isActive) return;

  const token = crypto.randomBytes(32).toString('hex');
  user.passwordResetTokenHash = sha256(token);
  user.passwordResetExpiresAt = new Date(Date.now() + PASSWORD_RESET_TTL_MINUTES * 60 * 1000);
  await user.save();

  await writeAudit({
    companyId: user.companyId,
    actor: { userId: String(user._id), email: user.email, role: user.role },
    action: 'auth.password_reset_requested',
    resourceType: 'user',
    resourceId: String(user._id),
    ip,
  });

  // The default transport delegates to the centralized Brevo email service
  // (services/email/*) with full tracking; tests may inject a capture transport.
  const base = env.FRONTEND_URL.replace(/\/+$/, '');
  await getMailTransport().sendPasswordReset({
    to: user.email,
    name: user.name,
    resetUrl: `${base}${resetPathFor(user.role)}?token=${token}`,
    expiresInMinutes: PASSWORD_RESET_TTL_MINUTES,
  });
}

/** Complete a reset: single-use, expiring token; ends all earlier sessions. */
export async function resetPassword(input: ResetPasswordInput, ip: string | null): Promise<void> {
  const user = await UserModel.findOne({
    passwordResetTokenHash: sha256(input.token),
    passwordResetExpiresAt: { $gt: new Date() },
  });
  if (!user || !user.isActive) {
    throw new BadRequestError('This reset link is invalid or has expired. Request a new one.');
  }
  user.passwordHash = await bcrypt.hash(input.password, BCRYPT_ROUNDS);
  user.passwordResetTokenHash = null;
  user.passwordResetExpiresAt = null;
  user.passwordChangedAt = new Date();
  await user.save();

  await writeAudit({
    companyId: user.companyId,
    actor: { userId: String(user._id), email: user.email, role: user.role },
    action: 'auth.password_reset_completed',
    resourceType: 'user',
    resourceId: String(user._id),
    ip,
  });
  // Confirmation notification through Brevo (non-blocking).
  void sendPasswordChangedEmail({ to: user.email, name: user.name, userId: String(user._id), firmId: user.companyId }).catch(() => undefined);
}

// ---------------------------------------------------------------------------
// Invitations
// ---------------------------------------------------------------------------

const INVITATION_TEMPLATE_BY_ROLE: Record<string, 'MANAGER_INVITATION' | 'EMPLOYEE_INVITATION' | 'VENDOR_INVITATION' | 'CUSTOMER_INVITATION' | 'FIRM_INVITATION'> = {
  manager: 'MANAGER_INVITATION',
  accountant: 'EMPLOYEE_INVITATION',
  EXPERT_REVIEWER: 'EMPLOYEE_INVITATION',
  viewer: 'EMPLOYEE_INVITATION',
  CLIENT_ADMIN: 'CUSTOMER_INVITATION',
  CLIENT_USER: 'CUSTOMER_INVITATION',
  VENDOR: 'VENDOR_INVITATION',
  admin: 'FIRM_INVITATION',
};

/**
 * Admin invites a member into their OWN firm. The invited account is created
 * inactive with no usable password; the emailed single-use token is the only
 * way to set credentials. Roles cannot be chosen by the invitee.
 */
export async function inviteUser(admin: NonNullable<AuthedRequest['user']>, input: InviteUserInput, ip: string | null) {
  if (!admin.companyId) {
    throw new BadRequestError('Create your firm before inviting members');
  }
  const email = input.email.toLowerCase().trim();
  const existing = await UserModel.findOne({ email });
  if (existing) {
    throw new ConflictError('An account with this email already exists');
  }
  if (input.role === 'VENDOR') {
    const { VendorModel } = await import('../../models/vendor.model.js');
    const vendor = await VendorModel.findOne({ _id: input.vendorId, companyId: admin.companyId });
    if (!vendor) {
      throw new BadRequestError('A valid vendor organization in your firm is required for vendor invitations');
    }
  }

  // Random unusable password: nobody can sign in until the invitation link sets one.
  const unusablePasswordHash = await bcrypt.hash(crypto.randomBytes(24).toString('hex'), BCRYPT_ROUNDS);
  const invitationToken = crypto.randomBytes(32).toString('hex');
  const user = await UserModel.create({
    name: input.name,
    email,
    passwordHash: unusablePasswordHash,
    role: input.role,
    companyId: admin.companyId,
    firmId: admin.firmId ?? admin.companyId,
    vendorId: input.role === 'VENDOR' ? input.vendorId ?? null : null,
    isActive: false,
    emailVerified: false,
    invitationTokenHash: sha256(invitationToken),
    invitationExpiresAt: new Date(Date.now() + INVITATION_TTL_MINUTES * 60 * 1000),
    invitationInvitedBy: String(admin._id),
  });
  await writeAudit({
    companyId: admin.companyId,
    actor: { userId: String(admin._id), email: admin.email, role: admin.role },
    action: 'user.invited',
    resourceType: 'user',
    resourceId: String(user._id),
    metadata: { role: input.role },
    ip,
  });

  const firm = await CompanyModel.findById(admin.companyId).lean();
  const result = await sendInvitationEmail({
    to: user.email,
    name: user.name,
    firmName: firm?.name ?? 'your firm',
    roleLabel: roleLabelFor(input.role),
    template: INVITATION_TEMPLATE_BY_ROLE[input.role] ?? 'EMPLOYEE_INVITATION',
    token: invitationToken,
    expiresInMinutes: INVITATION_TTL_MINUTES,
    inviterName: admin.name,
    userId: String(user._id),
    firmId: admin.companyId,
  });

  return {
    user: publicUser(user),
    emailSent: result.outcome === 'SENT',
    emailOutcome: result.outcome,
    emailError: result.error,
  };
}

/** Public acceptance: single-use expiring token; sets the first password and activates the account. */
export async function acceptInvitation(input: AcceptInvitationInput, ip: string | null) {
  const user = await UserModel.findOne({
    invitationTokenHash: sha256(input.token),
    invitationExpiresAt: { $gt: new Date() },
  });
  if (!user) {
    throw new BadRequestError('This invitation link is invalid or has expired. Ask your firm administrator for a new invitation.');
  }
  if (user.isActive) {
    throw new CodedError(409, 'INVITATION_ALREADY_ACCEPTED', 'This invitation has already been accepted. Sign in with your password instead.');
  }
  user.passwordHash = await bcrypt.hash(input.password, BCRYPT_ROUNDS);
  user.isActive = true;
  // Clicking the emailed link proves ownership of the mailbox.
  user.emailVerified = true;
  user.invitationTokenHash = null;
  user.invitationExpiresAt = null;
  user.invitationAcceptedAt = new Date();
  user.lastLoginAt = new Date();
  await user.save();
  await writeAudit({
    companyId: user.companyId,
    actor: { userId: String(user._id), email: user.email, role: user.role },
    action: 'auth.invitation_accepted',
    resourceType: 'user',
    resourceId: String(user._id),
    ip,
  });
  const token = signToken({ sub: String(user._id), companyId: user.companyId, role: user.role });
  return { user: publicUser(user), token };
}

/** Email-service health for the operator UI / status route. */
export function emailConfigurationStatus() {
  return { configured: isEmailServiceConfigured() };
}
