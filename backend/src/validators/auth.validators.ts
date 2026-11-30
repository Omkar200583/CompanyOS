import { z } from 'zod';

export const registerSchema = z.object({
  name: z.string().min(2).max(120),
  email: z.string().email().max(200),
  password: z.string().min(8).max(128),
  companyId: z.string().optional(),
});

/** Staff (manager / employee) access request. The role is only a request: the account stays inactive until a firm admin approves it. */
export const requestAccessSchema = z.object({
  name: z.string().min(2).max(120),
  email: z.string().email().max(200),
  password: z.string().min(8).max(128),
  /** Firm name or id. Optional: defaults to the platform's first firm. */
  firm: z.string().max(160).optional(),
  requestedRole: z.enum(['manager', 'accountant', 'EXPERT_REVIEWER']),
  phone: z.string().max(30).optional(),
});

export const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

export const createUserSchema = z.object({
  name: z.string().min(2).max(120),
  email: z.string().email().max(200),
  password: z.string().min(8).max(128),
  role: z.enum(['admin', 'manager', 'accountant', 'EXPERT_REVIEWER', 'viewer', 'VENDOR']).default('accountant'),
});

export const updateUserSchema = z.object({
  role: z.enum(['admin', 'manager', 'accountant', 'EXPERT_REVIEWER', 'viewer', 'VENDOR']).optional(),
  isActive: z.boolean().optional(),
});

export const forgotPasswordSchema = z.object({
  email: z.string().email().max(200),
});

export const resetPasswordSchema = z.object({
  token: z.string().min(32).max(256),
  password: z.string().min(8).max(128),
});

/** POST /auth/verify-email — consume the one-time verification token. */
export const verifyEmailSchema = z.object({
  token: z.string().min(32).max(256),
});

/** POST /auth/resend-verification — generic response, per-account cooldown applies. */
export const resendVerificationSchema = z.object({
  email: z.string().email().max(200),
});

/** POST /auth/change-password — authenticated password change. */
export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1).max(128),
  newPassword: z.string().min(8).max(128),
});

/**
 * POST /users/invite — admin invites a member of their own firm. The role is
 * fixed by the inviting admin from the allowed set; invited users choose their
 * own password via the single-use emailed link.
 */
export const inviteUserSchema = z.object({
  name: z.string().min(2).max(120),
  email: z.string().email().max(200),
  role: z.enum(['manager', 'accountant', 'EXPERT_REVIEWER', 'viewer', 'CLIENT_ADMIN', 'CLIENT_USER', 'VENDOR']),
  /** Vendor organization to attach a VENDOR invitee to (must belong to the firm). */
  vendorId: z.string().optional(),
});

/** POST /auth/accept-invitation — public; consumes the single-use invitation token. */
export const acceptInvitationSchema = z.object({
  token: z.string().min(32).max(256),
  password: z.string().min(8).max(128),
});

export type RequestAccessInput = z.infer<typeof requestAccessSchema>;
export type RegisterInput = z.infer<typeof registerSchema>;
export type LoginInput = z.infer<typeof loginSchema>;
export type ResetPasswordInput = z.infer<typeof resetPasswordSchema>;
export type VerifyEmailInput = z.infer<typeof verifyEmailSchema>;
export type ResendVerificationInput = z.infer<typeof resendVerificationSchema>;
export type ChangePasswordInput = z.infer<typeof changePasswordSchema>;
export type InviteUserInput = z.infer<typeof inviteUserSchema>;
export type AcceptInvitationInput = z.infer<typeof acceptInvitationSchema>;
