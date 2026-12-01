import mongoose, { Schema } from 'mongoose';

export type DeliveryStatus = 'GENERATED' | 'AWAITING_SIGNOFF' | 'DELIVERED' | 'DOWNLOADED' | 'REVOKED';

export interface DeliverableArtifact {
  artifactId: string;
  format: 'PDF' | 'JSON' | 'CSV';
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  checksum: string;
  content: Record<string, unknown> | string;
}

export interface IDeliverableReport extends mongoose.Document {
  serviceRequestId: string;
  firmId: string;
  clientCompanyId: string;
  title: string;
  summary: string;
  artifacts: DeliverableArtifact[];
  pdfMetadata: Record<string, unknown> | null;
  jsonMetadata: Record<string, unknown> | null;
  csvMetadata: Record<string, unknown> | null;
  domainAssessment: Record<string, unknown> | null;
  auditHash: string;
  expertSignOff: {
    signedOffBy: string | null;
    signedOffRole: string | null;
    signedOffAt: Date | null;
    notes: string | null;
    status: 'pending' | 'approved' | 'rejected';
  };
  completedAt: Date | null;
  deliveryStatus: DeliveryStatus;
  createdAt: Date;
  updatedAt: Date;
}

const deliverableArtifactSchema = new Schema<DeliverableArtifact>(
  {
    artifactId: { type: String, required: true },
    format: { type: String, enum: ['PDF', 'JSON', 'CSV'], required: true },
    fileName: { type: String, required: true },
    mimeType: { type: String, required: true },
    sizeBytes: { type: Number, required: true },
    checksum: { type: String, required: true },
    content: { type: Schema.Types.Mixed, required: true },
  },
  { _id: false },
);

const deliverableReportSchema = new Schema<IDeliverableReport>(
  {
    serviceRequestId: { type: String, required: true, unique: true, index: true },
    firmId: { type: String, required: true, index: true },
    clientCompanyId: { type: String, required: true, index: true },
    title: { type: String, required: true },
    summary: { type: String, required: true },
    artifacts: { type: [deliverableArtifactSchema], default: [] },
    pdfMetadata: { type: Schema.Types.Mixed, default: null },
    jsonMetadata: { type: Schema.Types.Mixed, default: null },
    csvMetadata: { type: Schema.Types.Mixed, default: null },
    domainAssessment: { type: Schema.Types.Mixed, default: null },
    auditHash: { type: String, required: true },
    expertSignOff: {
      signedOffBy: { type: String, default: null },
      signedOffRole: { type: String, default: null },
      signedOffAt: { type: Date, default: null },
      notes: { type: String, default: null },
      status: { type: String, enum: ['pending', 'approved', 'rejected'], default: 'pending' },
    },
    completedAt: { type: Date, default: null },
    deliveryStatus: {
      type: String,
      enum: ['GENERATED', 'AWAITING_SIGNOFF', 'DELIVERED', 'DOWNLOADED', 'REVOKED'],
      default: 'GENERATED',
      index: true,
    },
  },
  { timestamps: true, versionKey: false },
);

export const DeliverableReportModel =
  (mongoose.models.DeliverableReport as mongoose.Model<IDeliverableReport>) ||
  mongoose.model<IDeliverableReport>('DeliverableReport', deliverableReportSchema);

