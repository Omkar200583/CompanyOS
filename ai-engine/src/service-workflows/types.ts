import type { Document } from 'mongoose';
import type { ServiceDomain } from '../state/graph.types.js';

/**
 * A2 service-specific autonomous workflows.
 *
 * Every A2 service (bookkeeping, tax, compliance, insurance claims,
 * recruitment, customer support, financial reporting, invoice processing)
 * is implemented as a REAL step-by-step execution pipeline:
 *  - deterministic business logic (never LLM arithmetic),
 *  - validation + discrepancy detection,
 *  - human decision pauses (approval / clarification) via LangGraph interrupts,
 *  - persistent step-by-step progress (MongoDB) with resumable execution,
 *  - structured deliverable generation,
 *  - audit history for every step and decision.
 */

export type ServiceType =
  | 'bookkeeping'
  | 'tax_preparation'
  | 'compliance'
  | 'insurance_claims'
  | 'recruitment'
  | 'customer_support'
  | 'financial_reporting'
  | 'invoice_processing';

export const SERVICE_TYPES: ServiceType[] = [
  'bookkeeping',
  'tax_preparation',
  'compliance',
  'insurance_claims',
  'recruitment',
  'customer_support',
  'financial_reporting',
  'invoice_processing',
];

export function isServiceType(value: unknown): value is ServiceType {
  return typeof value === 'string' && (SERVICE_TYPES as string[]).includes(value);
}

/** Uploaded document reference (metadata only — files stay in backend storage). */
export interface ServiceDocumentRef {
  documentId: string;
  originalName: string;
  mimeType: string;
  sizeBytes: number;
  checksum: string;
  documentType: string;
}

/** A structured artifact produced by a step (kept inside the execution record). */
export interface StepArtifact {
  kind: string;
  name: string;
  payload: Record<string, unknown>;
}

export type StepStatus = 'completed' | 'awaiting_decision' | 'skipped' | 'rejected' | 'failed';

/** Persisted outcome of one workflow step. */
export interface StepOutcome {
  stepId: string;
  label: string;
  agent: string;
  status: StepStatus;
  summary: string;
  output: Record<string, unknown>;
  artifacts: StepArtifact[];
  warnings: string[];
  startedAt: string;
  completedAt: string | null;
  durationMs: number | null;
}

/**
 * Request for a human decision raised by a step. Two codes:
 *  - approval:      a sensitive/authorized action needs a human approver;
 *  - clarification: information is missing and must be supplied by the client.
 */
export interface DecisionRequest {
  code: 'approval' | 'clarification';
  title: string;
  message: string;
  /** Machine-readable items the decision applies to (approval line items or missing fields). */
  items: Array<Record<string, unknown>>;
  escalateTo?: string;
  /** When true, the workflow cannot continue without the decision being supplied. */
  blocking: boolean;
}

export interface ServiceStepContext {
  executionId: string;
  companyId: string;
  clientCompanyId: string | null;
  userId: string;
  serviceRequestId: string | null;
  /** Service input payload (customer-provided data; enriched by clarification answers). */
  input: Record<string, unknown>;
  documents: ServiceDocumentRef[];
  config: Record<string, unknown>;
  /** Previously persisted step outcomes (loaded fresh from MongoDB). */
  stepOutputs: Record<string, StepOutcome>;
  /** Decision records for this execution keyed by the step that requested them. */
  decisions: Record<string, ServiceDecisionRecord>;
  now: Date;
}

export interface ServiceStepResult {
  status: StepStatus;
  summary: string;
  output: Record<string, unknown>;
  artifacts?: StepArtifact[];
  warnings?: string[];
  decision?: DecisionRequest;
}

export interface ServiceStep {
  id: string;
  label: string;
  agent: string;
  /** Description surfaced to the customer portal as the plan. */
  description: string;
  run(ctx: ServiceStepContext): Promise<ServiceStepResult>;
}

export interface VerificationCheck {
  check: string;
  passed: boolean;
  details: string;
}

export interface ServiceVerification {
  passed: boolean;
  checks: VerificationCheck[];
  verifiedAt?: string;
}

export interface DeliverableArtifact {
  deliverableId: string;
  kind: string;
  name: string;
  contentType: 'application/json' | 'text/csv';
  payload: Record<string, unknown> | string;
  auditHash: string;
  generatedAt: string;
}

export interface ServiceWorkflowDefinition {
  serviceType: ServiceType;
  domain: ServiceDomain;
  label: string;
  description: string;
  /** Input fields the workflow needs before it can run meaningfully. */
  requiredInputFields: string[];
  /** Document types the client must upload before full processing. */
  requiredDocumentTypes: string[];
  /** Domains whose final output always needs an authorized human sign-off. */
  requiresHumanSignOff: boolean;
  steps: ServiceStep[];
  verify(ctx: ServiceStepContext): Promise<ServiceVerification> | ServiceVerification;
  buildDeliverables(ctx: ServiceStepContext): Promise<Array<Omit<DeliverableArtifact, 'deliverableId' | 'auditHash' | 'generatedAt'>>>;
}

/** A recorded human decision (approval / clarification answer). */
export interface ServiceDecisionRecord {
  decisionId: string;
  stepId: string;
  code: 'approval' | 'clarification';
  title: string;
  message: string;
  items: Array<Record<string, unknown>>;
  requestedAt: string;
  action: 'approve' | 'reject' | 'provide' | 'skip' | null;
  decidedBy: string | null;
  comment: string | null;
  data: Record<string, unknown> | null;
  decidedAt: string | null;
}

export interface ServiceExecutionStepDoc extends StepOutcome {}

export interface IServiceExecution extends Omit<Document, 'errors'> {
  executionId: string;
  firmId: string;
  clientCompanyId: string | null;
  userId: string;
  serviceRequestId: string | null;
  serviceType: ServiceType;
  status:
    | 'queued'
    | 'running'
    | 'awaiting_decision'
    | 'verification_failed'
    | 'completed'
    | 'failed'
    | 'timeout';
  plan: Array<{ stepId: string; label: string; description: string; agent: string }>;
  steps: ServiceExecutionStepDoc[];
  decisions: ServiceDecisionRecord[];
  deliverables: DeliverableArtifact[];
  verification: ServiceVerification | null;
  errors: Array<{ stepId: string | null; message: string; at: string }>;
  result: Record<string, unknown> | null;
  retryCount: number;
  startedAt: Date | null;
  completedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}
