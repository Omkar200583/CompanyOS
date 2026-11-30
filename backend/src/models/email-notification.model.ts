import mongoose, { Schema } from 'mongoose';

/**
 * Persisted delivery tracking for every outgoing transactional email.
 *
 * Statuses follow the notification lifecycle — QUEUED -> SENDING -> SENT,
 * with RETRYING between failed attempts. SENT means "accepted by the Brevo
 * API" (provider acceptance), NOT confirmed delivery to the inbox; the
 * deliveredAt / bouncedAt / complainedAt fields are only updated from
 * authenticated Brevo webhook events.
 */
export type EmailNotificationStatus =
  | 'QUEUED'
  | 'SENDING'
  | 'SENT'
  | 'FAILED'
  | 'RETRYING'
  | 'SUPPRESSED';

export interface IEmailNotification extends mongoose.Document {
  /** Public correlation id (uuid) — safe to expose in logs/UI, unlike API keys. */
  notificationId: string;
  recipient: string;
  recipientName: string | null;
  template: string;
  subject: string;
  status: EmailNotificationStatus;
  attempts: number;
  maxAttempts: number;
  /** Idempotency key: duplicate notifications for the same key are not re-sent. */
  idempotencyKey: string | null;
  // Related entity ids for traceability (all optional, never secrets).
  firmId: string | null;
  userId: string | null;
  serviceRequestId: string | null;
  workflowExecutionId: string | null;
  invoiceId: string | null;
  paymentId: string | null;
  ticketId: string | null;
  notificationType: string | null;
  // Provider bookkeeping
  providerMessageId: string | null;
  providerStatusCode: number | null;
  lastError: string | null;
  lastAttemptAt: Date | null;
  nextRetryAt: Date | null;
  sentAt: Date | null;
  // Webhook-updated delivery facts
  deliveredAt: Date | null;
  bouncedAt: Date | null;
  bounceReason: string | null;
  complainedAt: Date | null;
  openedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const emailNotificationSchema = new Schema<IEmailNotification>(
  {
    notificationId: { type: String, required: true, unique: true, index: true },
    recipient: { type: String, required: true, index: true },
    recipientName: { type: String, default: null },
    template: { type: String, required: true, index: true },
    subject: { type: String, required: true },
    status: {
      type: String,
      enum: ['QUEUED', 'SENDING', 'SENT', 'FAILED', 'RETRYING', 'SUPPRESSED'],
      default: 'QUEUED',
      index: true,
    },
    attempts: { type: Number, default: 0 },
    maxAttempts: { type: Number, default: 3 },
    idempotencyKey: { type: String, default: null, index: true },
    firmId: { type: String, default: null, index: true },
    userId: { type: String, default: null, index: true },
    serviceRequestId: { type: String, default: null, index: true },
    workflowExecutionId: { type: String, default: null, index: true },
    invoiceId: { type: String, default: null, index: true },
    paymentId: { type: String, default: null, index: true },
    ticketId: { type: String, default: null, index: true },
    notificationType: { type: String, default: null, index: true },
    providerMessageId: { type: String, default: null, index: true },
    providerStatusCode: { type: Number, default: null },
    lastError: { type: String, default: null },
    lastAttemptAt: { type: Date, default: null },
    nextRetryAt: { type: Date, default: null },
    sentAt: { type: Date, default: null },
    deliveredAt: { type: Date, default: null },
    bouncedAt: { type: Date, default: null },
    bounceReason: { type: String, default: null },
    complainedAt: { type: Date, default: null },
    openedAt: { type: Date, default: null },
  },
  { timestamps: true, versionKey: false },
);

emailNotificationSchema.index({ idempotencyKey: 1, status: 1 });

export const EmailNotificationModel: mongoose.Model<IEmailNotification> =
  (mongoose.models.EmailNotification as mongoose.Model<IEmailNotification>) ||
  mongoose.model<IEmailNotification>('EmailNotification', emailNotificationSchema);
