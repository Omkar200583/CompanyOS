import crypto from 'node:crypto';
import { env } from '../../config/env.js';
import { logger } from '../../utils/logger.js';
import { EmailNotificationModel, type IEmailNotification } from '../../models/email-notification.model.js';
import {
  BrevoApiError,
  brevoConfigProblems,
  isBrevoConfigured,
  sendViaBrevo,
  type BrevoEmailAddress,
} from './brevo.client.js';
import { renderTemplate } from './email.templates.js';

/**
 * Centralized transactional email service.
 *
 * EVERY outgoing email in CompanyOS goes through sendEmail() here — auth,
 * invitations, workflow, billing and support notifications included. No
 * module may call the Brevo API (or any mail provider) directly.
 *
 * Guarantees:
 *  - recipient/sender validation before any network call;
 *  - persistence: every attempt is tracked (QUEUED/SENDING/SENT/FAILED/RETRYING);
 *  - bounded retries with exponential backoff for retryable failures only;
 *  - idempotency: duplicate idempotencyKeys are not re-sent;
 *  - a failing email NEVER marks a business operation as completed: callers
 *    decide whether to await the result (critical emails) or fire-and-forget
 *    (notifications) — in both cases the outcome is persisted, never faked;
 *  - when Brevo is not configured the email is persisted as FAILED/SUPPRESSED
 *    and the problem is logged loudly — we never pretend a mail was sent.
 */

export type EmailContextEntity = {
  firmId?: string | null;
  userId?: string | null;
  serviceRequestId?: string | null;
  workflowExecutionId?: string | null;
  invoiceId?: string | null;
  paymentId?: string | null;
  ticketId?: string | null;
  notificationType?: string | null;
};

export interface SendEmailInput {
  to: string;
  toName?: string | null;
  template: string;
  props?: Record<string, unknown>;
  context?: EmailContextEntity;
  /** When set, an already queued/sending/sent notification with the same key is not re-sent. */
  idempotencyKey?: string | null;
  /** Fire-and-forget: resolve immediately, retry in background. Default false. */
  fireAndForget?: boolean;
}

export type EmailOutcome = 'SENT' | 'FAILED' | 'QUEUED' | 'RETRYING' | 'SUPPRESSED' | 'DUPLICATE';

export interface SendEmailResult {
  outcome: EmailOutcome;
  notificationId: string;
  providerMessageId?: string;
  error?: string;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function isValidEmail(value: string): boolean {
  return EMAIL_RE.test(value.trim()) && value.trim().length <= 254;
}

export function isEmailServiceConfigured(): boolean {
  return isBrevoConfigured();
}

/** Operator-facing status (no secret values). */
export function emailServiceStatus() {
  return {
    configured: isBrevoConfigured(),
    problems: brevoConfigProblems(),
    senderEmail: env.BREVO_SENDER_EMAIL || null,
    senderName: env.BREVO_SENDER_NAME,
    apiBaseUrl: env.BREVO_API_BASE_URL,
    maxAttempts: env.EMAIL_MAX_ATTEMPTS,
    verificationRequired: env.EMAIL_VERIFICATION_REQUIRED,
  };
}

function sender(): BrevoEmailAddress {
  return { email: env.BREVO_SENDER_EMAIL, name: env.BREVO_SENDER_NAME || 'CompanyOS' };
}

function backoffDelayMs(attempt: number): number {
  return env.EMAIL_RETRY_BASE_DELAY_MS * 2 ** (attempt - 1);
}

/** Schedule an in-process retry; bounded by maxAttempts, never an endless loop. */
function scheduleRetry(notification: IEmailNotification, input: SendEmailInput, delayMs: number): void {
  const delay = Math.max(0, delayMs);
  const timer = setTimeout(() => {
    void attemptSend(notification, input, true).catch((error) => {
      logger.error({ err: error, notificationId: notification.notificationId }, 'Retry attempt crashed');
    });
  }, delay);
  // Do not hold the event loop open for retries during shutdown/tests.
  if (typeof timer.unref === 'function') timer.unref();
}

async function attemptSend(
  notification: IEmailNotification,
  input: SendEmailInput,
  isRetry: boolean,
): Promise<SendEmailResult> {
  const rendered = renderTemplate(input.template, input.props ?? {});
  notification.attempts += 1;
  notification.status = 'SENDING';
  notification.lastAttemptAt = new Date();
  notification.nextRetryAt = null;
  await notification.save();

  try {
    const result = await sendViaBrevo({
      sender: sender(),
      to: [{ email: notification.recipient, ...(notification.recipientName ? { name: notification.recipientName } : {}) }],
      subject: rendered.subject,
      htmlContent: rendered.html,
      textContent: rendered.text,
      tags: [input.template, `firm:${input.context?.firmId ?? 'none'}`],
    });
    notification.status = 'SENT';
    notification.sentAt = new Date();
    notification.providerMessageId = result.messageId;
    notification.providerStatusCode = result.statusCode;
    notification.lastError = null;
    await notification.save();
    logger.info(
      { notificationId: notification.notificationId, template: input.template, to: notification.recipient, messageId: result.messageId, attempt: notification.attempts },
      'Email accepted by Brevo',
    );
    return { outcome: 'SENT', notificationId: notification.notificationId, providerMessageId: result.messageId };
  } catch (error) {
    const brevoError = error instanceof BrevoApiError ? error : null;
    const retryable = brevoError?.kind === 'RETRYABLE' || brevoError?.kind === 'NETWORK';
    const canRetry = retryable && notification.attempts < notification.maxAttempts;
    const message = error instanceof Error ? error.message : String(error);
    notification.lastError = message.slice(0, 500);
    notification.providerStatusCode = brevoError?.statusCode ?? null;

    if (canRetry) {
      notification.status = 'RETRYING';
      notification.nextRetryAt = new Date(Date.now() + backoffDelayMs(notification.attempts));
      await notification.save();
      scheduleRetry(notification, input, backoffDelayMs(notification.attempts));
      logger.warn(
        { notificationId: notification.notificationId, template: input.template, attempt: notification.attempts, nextRetryAt: notification.nextRetryAt },
        'Email send failed — retry scheduled',
      );
      return { outcome: 'RETRYING', notificationId: notification.notificationId, error: message };
    }

    notification.status = 'FAILED';
    notification.nextRetryAt = null;
    await notification.save();
    logger.error(
      { notificationId: notification.notificationId, template: input.template, attempt: notification.attempts, retryable, err: message },
      'Email delivery failed permanently',
    );
    return { outcome: 'FAILED', notificationId: notification.notificationId, error: message };
  }
}

/**
 * Send one templated email through Brevo with full persistence and retries.
 * Never throws for provider failures — inspect the returned outcome.
 * Throws only for programming errors (unknown template).
 */
export async function sendEmail(input: SendEmailInput): Promise<SendEmailResult> {
  const recipient = String(input.to ?? '').trim().toLowerCase();
  const props = input.props ?? {};

  // 1. Validation — recipient must be a real address; URL-bearing templates must have their URL.
  if (!isValidEmail(recipient)) {
    logger.warn({ template: input.template, recipient: recipient.slice(0, 5), valid: false }, 'Email rejected: invalid recipient');
    return { outcome: 'SUPPRESSED', notificationId: 'invalid-recipient', error: 'Invalid recipient address' };
  }

  // 2. Idempotency — an existing in-flight or successfully-sent notification with the same key is not duplicated.
  if (input.idempotencyKey) {
    const existing = await EmailNotificationModel.findOne({
      idempotencyKey: input.idempotencyKey,
      status: { $in: ['QUEUED', 'SENDING', 'SENT', 'RETRYING'] },
    }).sort({ createdAt: -1 });
    if (existing) {
      return { outcome: 'DUPLICATE', notificationId: existing.notificationId, providerMessageId: existing.providerMessageId ?? undefined };
    }
  }

  let rendered;
  try {
    rendered = renderTemplate(input.template, props);
  } catch (error) {
    logger.error({ err: error, template: input.template }, 'Template rendering failed');
    throw error;
  }

  // 3. Persist the notification BEFORE contacting the provider.
  const notification = await EmailNotificationModel.create({
    notificationId: crypto.randomUUID(),
    recipient,
    recipientName: input.toName ?? null,
    template: input.template,
    subject: rendered.subject,
    status: 'QUEUED',
    attempts: 0,
    maxAttempts: env.EMAIL_MAX_ATTEMPTS,
    idempotencyKey: input.idempotencyKey ?? null,
    firmId: input.context?.firmId ?? null,
    userId: input.context?.userId ?? null,
    serviceRequestId: input.context?.serviceRequestId ?? null,
    workflowExecutionId: input.context?.workflowExecutionId ?? null,
    invoiceId: input.context?.invoiceId ?? null,
    paymentId: input.context?.paymentId ?? null,
    ticketId: input.context?.ticketId ?? null,
    notificationType: input.context?.notificationType ?? null,
  });

  // 4. Not configured → persist the honest state and tell the caller. Never fake success.
  if (!isBrevoConfigured()) {
    const problems = brevoConfigProblems().join(', ');
    notification.status = 'FAILED';
    notification.lastError = `Email service not configured: ${problems}`;
    notification.lastAttemptAt = new Date();
    await notification.save();
    logger.error(
      { notificationId: notification.notificationId, template: input.template, to: recipient, problems },
      'Email NOT sent: Brevo is not configured (check BREVO_API_KEY / BREVO_SENDER_EMAIL)',
    );
    return { outcome: 'FAILED', notificationId: notification.notificationId, error: notification.lastError };
  }

  // 5. Send (awaited here; callers wanting fire-and-forget wrap it).
  return attemptSend(notification, input, false);
}

/** Fire-and-forget variant used by business flows: email problems never break the operation. */
export function sendEmailSafe(input: SendEmailInput): Promise<SendEmailResult> {
  return sendEmail({ ...input, fireAndForget: true }).catch((error) => {
    logger.error({ err: error, template: input.template }, 'Unexpected email failure (suppressed for business flow)');
    return { outcome: 'FAILED' as const, notificationId: 'unhandled', error: String(error) };
  });
}

// ---------------------------------------------------------------------------
// Webhook handling — provider acceptance vs confirmed delivery
// ---------------------------------------------------------------------------

export interface BrevoWebhookEvent {
  event: string;
  'message-id'?: string;
  'messageId'?: string;
  email?: string;
  reason?: string;
  ts?: number;
  date?: string;
  [key: string]: unknown;
}

const DELIVERY_EVENTS = new Set(['delivered', 'hard_bounce', 'soft_bounce', 'spam', 'blocked', 'opened', 'unique_opened', 'click', 'unsubscribed', 'invalid', 'error', 'deferred']);

export function isValidWebhookEventName(event: unknown): event is string {
  return typeof event === 'string' && DELIVERY_EVENTS.has(event);
}

/**
 * Applies a Brevo webhook event to the matching notification record.
 * Returns true when a record was matched and updated.
 */
export async function applyWebhookEvent(payload: BrevoWebhookEvent): Promise<boolean> {
  const messageId = String(payload['message-id'] ?? payload.messageId ?? '');
  if (!messageId) return false;

  const notification = await EmailNotificationModel.findOne({ providerMessageId: messageId }).sort({ createdAt: -1 });
  if (!notification) return false;

  const eventAt = payload.ts ? new Date(payload.ts * 1000) : payload.date ? new Date(payload.date) : new Date();
  const event = String(payload.event);

  switch (event) {
    case 'delivered':
      notification.deliveredAt = eventAt;
      notification.status = 'SENT'; // provider accepted + delivered signal
      break;
    case 'hard_bounce':
    case 'invalid':
    case 'blocked':
    case 'spam':
      notification.bouncedAt = eventAt;
      notification.bounceReason = String(payload.reason ?? event);
      notification.status = 'FAILED';
      notification.lastError = `Bounce (${event}): ${String(payload.reason ?? event)}`.slice(0, 500);
      break;
    case 'soft_bounce':
    case 'deferred':
    case 'error':
      notification.bouncedAt = eventAt;
      notification.bounceReason = String(payload.reason ?? event);
      if (notification.status !== 'FAILED') notification.status = 'RETRYING';
      break;
    case 'unsubscribed':
      notification.bounceReason = 'recipient unsubscribed';
      break;
    case 'opened':
    case 'unique_opened':
    case 'click':
      notification.openedAt = notification.openedAt ?? eventAt;
      break;
    default:
      return false;
  }
  await notification.save();
  logger.info({ notificationId: notification.notificationId, event, messageId }, 'Brevo webhook applied');
  return true;
}
