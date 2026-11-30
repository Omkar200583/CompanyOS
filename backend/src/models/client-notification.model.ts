import mongoose, { Schema } from 'mongoose';

export type NotificationType =
  | 'MISSING_DOCUMENTS'
  | 'SLA_WARNING'
  | 'SLA_BREACH'
  | 'EXPERT_SIGNOFF_REQUIRED'
  | 'DELIVERABLE_APPROVED'
  | 'DELIVERABLE_REJECTED'
  | 'SUBSCRIPTION_RENEWAL'
  | 'SERVICE_REQUEST_CANCELLED'
  | 'SERVICE_REQUEST_FAILED'
  | 'APPROVAL_REQUIRED'
  | 'INFORMATION_REQUESTED';

export type NotificationSeverity = 'info' | 'warning' | 'critical';

export interface IClientNotification extends mongoose.Document {
  firmId: string;
  clientCompanyId: string;
  recipientScope: 'firm' | 'client' | 'all';
  type: NotificationType;
  severity: NotificationSeverity;
  title: string;
  message: string;
  serviceRequestId: string | null;
  deliverableId: string | null;
  dedupeKey: string | null;
  readBy: string[];
  metadata: Record<string, unknown>;
  createdAt: Date;
  updatedAt: Date;
}

const clientNotificationSchema = new Schema<IClientNotification>(
  {
    firmId: { type: String, required: true, index: true },
    clientCompanyId: { type: String, required: true, index: true },
    recipientScope: { type: String, enum: ['firm', 'client', 'all'], default: 'all', index: true },
    type: {
      type: String,
      enum: [
        'MISSING_DOCUMENTS',
        'SLA_WARNING',
        'SLA_BREACH',
        'EXPERT_SIGNOFF_REQUIRED',
        'DELIVERABLE_APPROVED',
        'DELIVERABLE_REJECTED',
        'SUBSCRIPTION_RENEWAL',
        'SERVICE_REQUEST_CANCELLED',
        'SERVICE_REQUEST_FAILED',
        'APPROVAL_REQUIRED',
        'INFORMATION_REQUESTED',
      ],
      required: true,
      index: true,
    },
    severity: { type: String, enum: ['info', 'warning', 'critical'], default: 'info' },
    title: { type: String, required: true },
    message: { type: String, required: true },
    serviceRequestId: { type: String, default: null, index: true },
    deliverableId: { type: String, default: null },
    dedupeKey: { type: String, default: null, index: true },
    readBy: { type: [String], default: [] },
    metadata: { type: Schema.Types.Mixed, default: {} },
  },
  { timestamps: true, versionKey: false },
);

export const ClientNotificationModel =
  (mongoose.models.ClientNotification as mongoose.Model<IClientNotification>) ||
  mongoose.model<IClientNotification>('ClientNotification', clientNotificationSchema);
