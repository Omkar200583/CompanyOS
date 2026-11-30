import mongoose, { Schema } from 'mongoose';

export interface IAuditLog extends mongoose.Document {
  companyId: string | null;
  actor: {
    userId: string | null;
    email: string | null;
    role: string | null;
  };
  action: string;
  resourceType: string;
  resourceId: string | null;
  metadata: Record<string, unknown>;
  ip: string | null;
  createdAt: Date;
}

const auditLogSchema = new Schema<IAuditLog>(
  {
    companyId: { type: String, default: null, index: true },
    actor: {
      userId: { type: String, default: null },
      email: { type: String, default: null },
      role: { type: String, default: null },
    },
    action: { type: String, required: true, index: true },
    resourceType: { type: String, required: true },
    resourceId: { type: String, default: null, index: true },
    metadata: { type: Schema.Types.Mixed, default: {} },
    ip: { type: String, default: null },
  },
  { timestamps: { createdAt: true, updatedAt: false }, versionKey: false },
);

auditLogSchema.index({ companyId: 1, createdAt: -1 });

export const AuditLogModel =
  (mongoose.models.AuditLog as mongoose.Model<IAuditLog>) ||
  mongoose.model<IAuditLog>('AuditLog', auditLogSchema);

/** Central audit write helper. */
export async function writeAudit(entry: {
  companyId?: string | null;
  actor: { userId?: string | null; email?: string | null; role?: string | null };
  action: string;
  resourceType: string;
  resourceId?: string | null;
  metadata?: Record<string, unknown>;
  ip?: string | null;
}): Promise<void> {
  await AuditLogModel.create({
    companyId: entry.companyId ?? null,
    actor: {
      userId: entry.actor.userId ?? null,
      email: entry.actor.email ?? null,
      role: entry.actor.role ?? null,
    },
    action: entry.action,
    resourceType: entry.resourceType,
    resourceId: entry.resourceId ?? null,
    metadata: entry.metadata ?? {},
    ip: entry.ip ?? null,
  });
}
