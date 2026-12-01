import mongoose, { Schema } from 'mongoose';
import type { ServiceDomain } from './service-catalog.model.js';

/**
 * Service-job lifecycle (A2):
 *   SUBMITTED → DOCUMENT_PENDING → DOCUMENT_REVIEW → AI_PROCESSING →
 *   HUMAN_REVIEW → APPROVAL_PENDING → QUALITY_CHECK → DELIVERABLE_READY → COMPLETED
 * Terminal/exception states: REJECTED, CANCELLED, FAILED, REQUEST_CHANGES.
 * The legacy states below were the pre-A2 lifecycle; they remain valid so
 * existing records and in-flight flows keep working. They are treated as
 * aliases of their canonical counterparts by the job-transition service
 * (see services/service-job.service.ts).
 */
export type ServiceRequestStatus =
  | 'DRAFT'
  | 'DOCS_PENDING'
  | 'IN_PROGRESS'
  | 'AWAITING_EXPERT'
  | 'COMPLETED'
  | 'REJECTED'
  | 'FAILED'
  // canonical A2 lifecycle states
  | 'SUBMITTED'
  | 'DOCUMENT_PENDING'
  | 'DOCUMENT_REVIEW'
  | 'AI_PROCESSING'
  | 'HUMAN_REVIEW'
  | 'APPROVAL_PENDING'
  | 'QUALITY_CHECK'
  | 'DELIVERABLE_READY'
  | 'REQUEST_CHANGES'
  | 'CANCELLED';

export interface ServiceRequestStatusChange {
  from: string;
  to: string;
  by: string;
  byRole: string;
  byName: string;
  reason: string | null;
  at: Date;
}

export interface ServiceJobQualityCheck {
  checkedBy: string | null;
  checkedByRole: string | null;
  checkedAt: Date | null;
  passed: boolean;
  notes: string | null;
}

export interface InputDocumentRef {
  documentId: string;
  originalName: string;
  storedName: string;
  storagePath: string;
  mimeType: string;
  sizeBytes: number;
  checksum: string;
  documentType: string;
  uploadedAt: Date;
  uploadedBy: string;
}

export interface IServiceRequest extends mongoose.Document {
  firmId: string;
  clientCompanyId: string;
  serviceId: string;
  subscriptionId: string | null;
  requestedDomain: ServiceDomain;
  title: string;
  description: string | null;
  workflowExecutionId: string | null;
  inputDocuments: InputDocumentRef[];
  requestMetadata: Record<string, unknown>;
  processingStatus: ServiceRequestStatus;
  /** Set when the AI Engine could not run the job (status FAILED); cleared on a successful retry. */
  failureReason: string | null;
  /** Reviewer rejection reason (status REJECTED). */
  rejectionReason: string | null;
  /** Reviewer change-request reason (REQUEST_CHANGES / rework). */
  changeRequestReason: string | null;
  /** Reason recorded when the job is cancelled. */
  cancelReason: string | null;
  /** Number of times a FAILED job was retried. */
  retryCount: number;
  assignedEmployeeId: string | null;
  assignedManagerId: string | null;
  qualityCheck: ServiceJobQualityCheck;
  /** Full transition audit trail: previous status, new status, actor, timestamp, reason. */
  statusHistory: ServiceRequestStatusChange[];
  deliverableId: string | null;
  slaDueAt: Date | null;
  createdBy: string;
  createdAt: Date;
  updatedAt: Date;
}

const statusChangeSchema = new Schema<ServiceRequestStatusChange>(
  {
    from: { type: String, required: true },
    to: { type: String, required: true },
    by: { type: String, required: true },
    byRole: { type: String, required: true },
    byName: { type: String, default: '' },
    reason: { type: String, default: null },
    at: { type: Date, default: Date.now },
  },
  { _id: false },
);

const inputDocumentSchema = new Schema<InputDocumentRef>(
  {
    documentId: { type: String, required: true },
    originalName: { type: String, required: true },
    storedName: { type: String, required: true },
    storagePath: { type: String, required: true },
    mimeType: { type: String, required: true },
    sizeBytes: { type: Number, required: true },
    checksum: { type: String, required: true },
    documentType: { type: String, default: 'supporting_document' },
    uploadedAt: { type: Date, default: Date.now },
    uploadedBy: { type: String, required: true },
  },
  { _id: false },
);

const SERVICE_REQUEST_STATUSES = [
  'DRAFT', 'DOCS_PENDING', 'IN_PROGRESS', 'AWAITING_EXPERT', 'COMPLETED', 'REJECTED', 'FAILED',
  'SUBMITTED', 'DOCUMENT_PENDING', 'DOCUMENT_REVIEW', 'AI_PROCESSING', 'HUMAN_REVIEW',
  'APPROVAL_PENDING', 'QUALITY_CHECK', 'DELIVERABLE_READY', 'REQUEST_CHANGES', 'CANCELLED',
] as const;

const serviceRequestSchema = new Schema<IServiceRequest>(
  {
    firmId: { type: String, required: true, index: true },
    clientCompanyId: { type: String, required: true, index: true },
    serviceId: { type: String, required: true, index: true },
    subscriptionId: { type: String, default: null },
    requestedDomain: {
      type: String,
      enum: [
        'ACCOUNTING',
        'TAX_GST',
        'LEGAL_DOCUMENTS',
        'PAYROLL',
        'INSURANCE',
        'RECRUITMENT',
        'COMPLIANCE',
        'CUSTOMER_SUPPORT',
        'CLIENT_SUCCESS',
        'INVOICE_PROCESSING',
        'FINANCIAL_REPORTING',
      ],
      required: true,
      index: true,
    },
    title: { type: String, required: true, trim: true, maxlength: 200 },
    description: { type: String, default: null, maxlength: 4000 },
    workflowExecutionId: { type: String, default: null, index: true },
    inputDocuments: { type: [inputDocumentSchema], default: [] },
    requestMetadata: { type: Schema.Types.Mixed, default: {} },
    processingStatus: {
      type: String,
      enum: SERVICE_REQUEST_STATUSES,
      default: 'DRAFT',
      index: true,
    },
    failureReason: { type: String, default: null, maxlength: 1000 },
    rejectionReason: { type: String, default: null, maxlength: 2000 },
    changeRequestReason: { type: String, default: null, maxlength: 2000 },
    cancelReason: { type: String, default: null, maxlength: 1000 },
    retryCount: { type: Number, default: 0, min: 0 },
    assignedEmployeeId: { type: String, default: null, index: true },
    assignedManagerId: { type: String, default: null, index: true },
    qualityCheck: {
      checkedBy: { type: String, default: null },
      checkedByRole: { type: String, default: null },
      checkedAt: { type: Date, default: null },
      passed: { type: Boolean, default: false },
      notes: { type: String, default: null, maxlength: 2000 },
    },
    statusHistory: { type: [statusChangeSchema], default: [] },
    deliverableId: { type: String, default: null, index: true },
    slaDueAt: { type: Date, default: null, index: true },
    createdBy: { type: String, required: true },
  },
  { timestamps: true, versionKey: false },
);

serviceRequestSchema.index({ firmId: 1, clientCompanyId: 1, createdAt: -1 });
serviceRequestSchema.index({ firmId: 1, processingStatus: 1 });

export const ServiceRequestModel =
  (mongoose.models.ServiceRequest as mongoose.Model<IServiceRequest>) ||
  mongoose.model<IServiceRequest>('ServiceRequest', serviceRequestSchema);
