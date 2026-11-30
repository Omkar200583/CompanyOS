import mongoose, { Schema } from 'mongoose';
import { createHash } from 'node:crypto';

/**
 * Append-only audit log with a per-company hash chain.
 * Each entry hashes (previousHash + canonical entry JSON) so tampering with
 * a historical record breaks every subsequent hash.
 */

export type ActorType = 'user' | 'agent' | 'tool' | 'system';

export interface IAuditLog extends mongoose.Document {
  companyId: string;
  executionId: string | null;
  actorType: ActorType;
  actorId: string;
  agent: string | null;
  action: string;
  resourceType: string;
  resourceId: string | null;
  metadata: Record<string, unknown>;
  previousHash: string;
  hash: string;
  createdAt: Date;
}

const auditLogSchema = new Schema<IAuditLog>(
  {
    companyId: { type: String, required: true, index: true },
    executionId: { type: String, default: null, index: true },
    actorType: { type: String, enum: ['user', 'agent', 'tool', 'system'], required: true },
    actorId: { type: String, required: true },
    agent: { type: String, default: null },
    action: { type: String, required: true, index: true },
    resourceType: { type: String, required: true },
    resourceId: { type: String, default: null, index: true },
    metadata: { type: Schema.Types.Mixed, default: {} },
    previousHash: { type: String, required: true },
    hash: { type: String, required: true },
  },
  { timestamps: { createdAt: true, updatedAt: false }, versionKey: false },
);

auditLogSchema.index({ companyId: 1, createdAt: -1 });

auditLogSchema.statics.computeHash = function computeHash(
  previousHash: string,
  entry: Record<string, unknown>,
): string {
  const canonical = JSON.stringify({ previousHash, ...sortKeys(entry) });
  return createHash('sha256').update(canonical).digest('hex');
};

function sortKeys(obj: Record<string, unknown>): Record<string, unknown> {
  return Object.keys(obj)
    .sort()
    .reduce<Record<string, unknown>>((acc, key) => {
      acc[key] = obj[key];
      return acc;
    }, {});
}

export interface AuditLogModelType extends mongoose.Model<IAuditLog> {
  computeHash(previousHash: string, entry: Record<string, unknown>): string;
}

export const AuditLogModel =
  (mongoose.models.AuditLog as AuditLogModelType) ||
  (mongoose.model<IAuditLog, AuditLogModelType>('AuditLog', auditLogSchema));
