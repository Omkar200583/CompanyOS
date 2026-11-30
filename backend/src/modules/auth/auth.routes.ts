import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { validate } from '../../middleware/validate.middleware.js';
import { requireAuth } from '../../middleware/auth.middleware.js';
import {
  registerSchema,
  requestAccessSchema,
  loginSchema,
  forgotPasswordSchema,
  resetPasswordSchema,
  verifyEmailSchema,
  resendVerificationSchema,
  changePasswordSchema,
  acceptInvitationSchema,
} from '../../validators/auth.validators.js';
import * as controller from './auth.controller.js';
import { logger } from '../../utils/logger.js';

export const authRouter = Router();

/** Stricter limiter for credential endpoints (brute-force protection). */
const credentialsLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 50,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: { code: 'RATE_LIMITED', message: 'Too many attempts, try again later' } },
});

/** POST /api/v1/auth/register — create a company administrator account. */
authRouter.post('/auth/register', credentialsLimiter, validate(registerSchema), asyncHandler(async (req, res) => {
  const result = await controller.register(req.body, req.ip ?? null);
  res.status(201).json({ ok: true, ...result });
}));

/**
 * POST /api/v1/auth/request-access — manager / employee sign-up. Creates an
 * INACTIVE account in the named firm; no token is issued. A firm admin
 * approves it (PATCH /users/:id { isActive: true }), after which the user
 * signs in normally.
 */
authRouter.post('/auth/request-access', credentialsLimiter, validate(requestAccessSchema), asyncHandler(async (req, res) => {
  const result = await controller.requestAccess(req.body, req.ip ?? null);
  res.status(202).json({ ok: true, ...result });
}));

/** POST /api/v1/auth/login */
authRouter.post('/auth/login', credentialsLimiter, validate(loginSchema), asyncHandler(async (req, res) => {
  const result = await controller.login(req.body, req.ip ?? null);
  res.json({ ok: true, ...result });
}));

/** POST /api/v1/auth/logout — stateless JWT: the client discards the token. */
authRouter.post('/auth/logout', requireAuth, asyncHandler(async (req, res) => {
  res.json({ ok: true, message: 'Logged out. Discard the bearer token on the client.' });
}));

/** GET /api/v1/auth/me */
authRouter.get('/auth/me', requireAuth, asyncHandler(async (req, res) => {
  res.json({ ok: true, user: controller.me(req as never) });
}));

/** Tight limiter for recovery endpoints (email-bombing / token guessing). */
const recoveryLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: { code: 'RATE_LIMITED', message: 'Too many attempts, try again later' } },
});

const FORGOT_PASSWORD_MESSAGE = 'If an account exists for that email, a password reset link has been sent.';

/**
 * POST /api/v1/auth/forgot-password — always answers the same way. The work is
 * done after the response so timing does not reveal whether the email exists.
 */
authRouter.post('/auth/forgot-password', recoveryLimiter, validate(forgotPasswordSchema), (req, res) => {
  const email = String(req.body.email);
  const ip = req.ip ?? null;
  res.json({ ok: true, message: FORGOT_PASSWORD_MESSAGE });
  setImmediate(() => {
    controller.requestPasswordReset(email, ip).catch((error) => {
      logger.error({ err: error }, 'Password reset request failed');
    });
  });
});

/** POST /api/v1/auth/reset-password — consume the one-time token and set a new password. */
authRouter.post('/auth/reset-password', recoveryLimiter, validate(resetPasswordSchema), asyncHandler(async (req, res) => {
  await controller.resetPassword(req.body, req.ip ?? null);
  res.json({ ok: true, message: 'Password updated. Sign in with your new password.' });
}));

/** POST /api/v1/auth/verify-email — consume the single-use verification token. */
authRouter.post('/auth/verify-email', recoveryLimiter, validate(verifyEmailSchema), asyncHandler(async (req, res) => {
  const result = await controller.verifyEmail(req.body, req.ip ?? null);
  res.json({ ok: true, message: 'Your email address is verified.', ...result });
}));

/** POST /api/v1/auth/resend-verification — rate-limited, enumeration-safe. */
authRouter.post('/auth/resend-verification', recoveryLimiter, validate(resendVerificationSchema), asyncHandler(async (req, res) => {
  const result = await controller.resendVerification(req.body, req.ip ?? null);
  res.json({ ok: true, ...result });
}));

/** POST /api/v1/auth/change-password — authenticated password change (invalidates other sessions). */
authRouter.post('/auth/change-password', requireAuth, credentialsLimiter, validate(changePasswordSchema), asyncHandler(async (req, res) => {
  const user = (req as import('../../middleware/auth.middleware.js').AuthedRequest).user;
  const result = await controller.changePassword(user, req.body, req.ip ?? null);
  res.json({ ok: true, ...result });
}));

/** POST /api/v1/auth/accept-invitation — public; consumes the single-use invitation token. */
authRouter.post('/auth/accept-invitation', recoveryLimiter, validate(acceptInvitationSchema), asyncHandler(async (req, res) => {
  const result = await controller.acceptInvitation(req.body, req.ip ?? null);
  res.json({ ok: true, ...result });
}));
