import { Router, type Request, type Response } from 'express';
import crypto from 'node:crypto';
import rateLimit from 'express-rate-limit';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { requireAuth } from '../../middleware/auth.middleware.js';
import { requireRole } from '../../middleware/role.middleware.js';
import { env } from '../../config/env.js';
import { EmailNotificationModel } from '../../models/email-notification.model.js';
import { applyWebhookEvent, emailServiceStatus, isValidWebhookEventName, type BrevoWebhookEvent } from '../../services/email/email.service.js';
import type { AuthedRequest } from '../../middleware/auth.middleware.js';
import { CodedError } from '../../utils/errors.js';

/**
 * Email routes:
 *   POST /email/webhook  — Brevo transactional webhook (delivery / bounce /
 *                          complaint events). Authenticated EITHER by the
 *                          HMAC-SHA256 signature header (X-Brevo-Signature /
 *                          X-Mailin-Signature over the raw body using
 *                          BREVO_WEBHOOK_SECRET) OR by a secret token in the
 *                          webhook URL (?token=...), matching Brevo's
 *                          documented webhook securing options. If neither is
 *                          configured the webhook accepts nothing and reports
 *                          itself disabled — production must set the secret.
 *   GET  /email/status   — operator-visible email service health (admin).
 *   GET  /email/notifications — delivery tracking list (admin, firm-scoped).
 */

export const emailRouter = Router();

function timingSafeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

/** Hex/base64 HMAC-SHA256 check, constant-time on both representations. */
function signatureMatches(rawBody: Buffer, headerValue: string | undefined, secret: string): boolean {
  if (!headerValue || !secret) return false;
  const value = headerValue.trim();
  const digestHex = crypto.createHmac('sha256', secret).update(rawBody).digest('hex');
  const digestB64 = crypto.createHmac('sha256', secret).update(rawBody).digest('base64');
  return timingSafeEqual(value.toLowerCase(), digestHex) || timingSafeEqual(value, digestB64);
}

emailRouter.post('/email/webhook', asyncHandler(async (req: Request, res: Response) => {
  const secret = env.BREVO_WEBHOOK_SECRET;
  const urlToken = typeof req.query.token === 'string' ? req.query.token : '';

  const signatureHeader = req.header('x-brevo-signature') ?? req.header('x-mailin-signature');
  const signatureOk = Boolean(secret) && signatureMatches((req as Request & { rawBody?: Buffer }).rawBody ?? Buffer.from(''), signatureHeader, secret);
  const urlTokenOk = Boolean(secret) && Boolean(urlToken) && timingSafeEqual(urlToken, secret);

  if (!secret) {
    throw new CodedError(503, 'WEBHOOK_DISABLED', 'Email webhook is disabled: BREVO_WEBHOOK_SECRET is not configured.');
  }
  if (!signatureOk && !urlTokenOk) {
    throw new CodedError(401, 'WEBHOOK_UNAUTHORIZED', 'Webhook signature validation failed.');
  }

  const payload = req.body as BrevoWebhookEvent | undefined;
  if (!payload || typeof payload !== 'object' || !isValidWebhookEventName(payload.event)) {
    res.status(400).json({ ok: false, error: { code: 'BAD_REQUEST', message: 'Unknown webhook event' } });
    return;
  }

  const matched = await applyWebhookEvent(payload);
  // Always answer 200 for valid, signed events so Brevo does not retry forever;
  // unmatched message ids are logged inside applyWebhookEvent.
  res.json({ ok: true, matched });
}));

const emailAdminLimiter = rateLimit({ windowMs: 60_000, limit: 60, standardHeaders: 'draft-7', legacyHeaders: false });

/** GET /email/status — no secrets, safe for dashboards. */
emailRouter.get('/email/status', emailAdminLimiter, requireAuth, requireRole('admin'), (_req, res) => {
  res.json({ ok: true, status: emailServiceStatus() });
});

/**
 * GET /email/notifications — delivery tracking for the caller's firm.
 * Shows the real status: QUEUED/SENDING/SENT (= Brevo accepted) / FAILED /
 * RETRYING / SUPPRESSED, plus webhook-confirmed delivery/bounce facts.
 */
emailRouter.get('/email/notifications', emailAdminLimiter, requireAuth, requireRole('admin'), asyncHandler(async (req: Request, res: Response) => {
  const admin = (req as AuthedRequest).user;
  const firmId = typeof admin.companyId === 'string' ? admin.companyId : null;
  const query: Record<string, unknown> = {};
  if (firmId) query.firmId = firmId;
  const status = typeof req.query.status === 'string' ? req.query.status.toUpperCase() : '';
  if (['QUEUED', 'SENDING', 'SENT', 'FAILED', 'RETRYING', 'SUPPRESSED'].includes(status)) query.status = status;

  const limit = Math.min(200, Math.max(1, Number(req.query.limit) || 50));
  const [docs, total, counts] = await Promise.all([
    EmailNotificationModel.find(query).sort({ createdAt: -1 }).limit(limit).lean(),
    EmailNotificationModel.countDocuments(query),
    EmailNotificationModel.aggregate([
      { $match: firmId ? { firmId } : {} },
      { $group: { _id: '$status', count: { $sum: 1 } } },
    ]),
  ]);

  res.json({
    ok: true,
    total,
    counts: Object.fromEntries(counts.map((c: { _id: string; count: number }) => [c._id, c.count])),
    notifications: docs.map((n) => ({
      id: n.notificationId,
      recipient: n.recipient,
      template: n.template,
      subject: n.subject,
      status: n.status,
      attempts: n.attempts,
      providerMessageId: n.providerMessageId,
      lastError: n.lastError,
      createdAt: n.createdAt,
      sentAt: n.sentAt,
      deliveredAt: n.deliveredAt,
      bouncedAt: n.bouncedAt,
      bounceReason: n.bounceReason,
      complainedAt: n.complainedAt,
    })),
  });
}));
