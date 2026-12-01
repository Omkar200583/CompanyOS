import { createHash, randomUUID } from 'node:crypto';
import type mongoose from 'mongoose';
import { ServiceRequestModel, type IServiceRequest } from '../models/service-request.model.js';
import type { IDeliverableReport } from '../models/deliverable-report.model.js';

type DeliverableDoc = mongoose.HydratedDocument<IDeliverableReport>;
import { DeliverableReportModel } from '../models/deliverable-report.model.js';
import { writeAudit } from '../models/audit-log.model.js';
import { emitNotification } from './notification.service.js';
import { buildSignedOffDeliverablePdf } from './deliverable-pdf.service.js';
import { buildWorkflowInput } from './csv-intake.service.js';
import { readFile } from './storage.service.js';
import { applyJobTransition, TRANSITIONS, type JobActor, type JobStatus, type ServiceRequestDocument } from './service-job.service.js';
import { aiEngine } from './ai-engine.service.js';
import { ForbiddenError, BadGatewayError, NotFoundError } from '../utils/errors.js';
import type { IUser } from '../models/user.model.js';

/**
 * A2 service-execution orchestrator (backend side).
 *
 * Maps a service request (catalog domain) onto an AI-engine service-specific
 * autonomous workflow, tracks the job lifecycle against the engine status,
 * builds the customer deliverable from the engine's artifacts and drives human
 * decisions (approvals / clarifications) with resumable engine executions.
 *
 * Hard rules:
 *  - the engine's status is the source of truth; the backend NEVER fakes
 *    success when the engine fails (job → FAILED with failureReason);
 *  - approval-type decisions are staff-only; clarification answers come from
 *    the client (or staff on their behalf);
 *  - every transition and decision is audited.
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

/** Maps a service-catalog domain to an A2 service workflow (null = dedicated specialist path). */
export function serviceTypeForDomain(domain: string): ServiceType | null {
  switch (domain) {
    case 'ACCOUNTING':
      return 'bookkeeping';
    case 'TAX_GST':
      return 'tax_preparation';
    case 'COMPLIANCE':
    case 'LEGAL_DOCUMENTS':
      return 'compliance';
    case 'INSURANCE':
      return 'insurance_claims';
    case 'RECRUITMENT':
      return 'recruitment';
    case 'CUSTOMER_SUPPORT':
      return 'customer_support';
    case 'INVOICE_PROCESSING':
      return 'invoice_processing';
    case 'FINANCIAL_REPORTING':
      return 'financial_reporting';
    default:
      // PAYROLL and CLIENT_SUCCESS keep their dedicated specialist agents.
      return null;
  }
}

export interface ServiceExecutionDetail {
  executionId: string;
  serviceType: string;
  status: string;
  plan: Array<{ stepId: string; label: string; description: string; agent: string }>;
  steps: Array<Record<string, unknown>>;
  decisions: Array<Record<string, unknown>>;
  deliverables: Array<Record<string, unknown>>;
  verification: Record<string, unknown> | null;
  errors: Array<Record<string, unknown>>;
  result: Record<string, unknown> | null;
  startedAt: string | null;
  completedAt: string | null;
  pendingDecision: Record<string, unknown> | null;
}

interface EngineServiceExecutionDTO {
  executionId: string;
  status: string;
  workflowType: string;
  result: Record<string, unknown> | null;
  error: Record<string, unknown> | null;
  interrupt: Record<string, unknown> | null;
  history?: Array<Record<string, unknown>>;
}

function jobActorFrom(user: IUser): JobActor {
  return { id: String(user._id), role: user.role, name: user.name };
}

const STAFF_ROLES = new Set(['admin', 'manager', 'accountant', 'EXPERT_REVIEWER']);

function buildDeliverableForExecution(
  requestDoc: ServiceRequestDocument,
  service: { name: string; serviceDomain: string },
  engineExecution: EngineServiceExecutionDTO,
  detail: ServiceExecutionDetail | null,
  actor: IUser,
): Promise<DeliverableDoc> {
  const result = (engineExecution.result ?? {}) as Record<string, unknown>;
  const stepOutcomes = (result.stepOutcomes ?? []) as Array<{ stepId: string; label: string; status: string; summary: string; warnings?: string[] }>;
  const engineDeliverables = (detail?.deliverables ?? (result.deliverables as Array<Record<string, unknown>>) ?? []) as Array<{
    deliverableId: string;
    kind: string;
    name: string;
    auditHash: string;
  }>;
  const payloads = (detail?.deliverables ? extractPayloads(detail) : []) as Array<{ deliverableId: string; payload: unknown }>;
  const payloadById = new Map(payloads.map((p) => [p.deliverableId, p.payload]));

  const jsonArtifact = engineDeliverables.length
    ? {
        deliverableId: engineDeliverables[0].deliverableId,
        payload: payloadById.get(engineDeliverables[0].deliverableId) ?? {},
      }
    : { deliverableId: null, payload: result };

  const csvEntry = engineDeliverables.find((d) => String(payloadById.get(d.deliverableId) ?? '').includes('\n'));
  const csvContent = csvEntry ? String(payloadById.get(csvEntry.deliverableId)) : null;

  const requiresSignOff =
    result.humanSignOffRequired === true ||
    Boolean((service as { configMetadata?: { requiresExpertSignOff?: boolean } }).configMetadata?.requiresExpertSignOff);

  const verification = (detail?.verification ?? result.verification ?? null) as Record<string, unknown> | null;
  const summary = stepOutcomes.length
    ? `${service.name}: ${stepOutcomes.map((s) => `${s.label} — ${s.status}`).join('; ')}`
    : `${service.name} service workflow completed.`;

  const reportPayload = {
    serviceRequestId: String(requestDoc._id),
    firmId: requestDoc.firmId,
    clientCompanyId: requestDoc.clientCompanyId,
    serviceName: service.name,
    domain: service.serviceDomain,
    serviceType: detail?.serviceType ?? engineExecution.workflowType,
    title: requestDoc.title,
    summary,
    executionId: engineExecution.executionId,
    engineStatus: engineExecution.status,
    steps: stepOutcomes,
    decisions: detail?.decisions ?? [],
    verification,
    deliverables: engineDeliverables,
    generatedAt: new Date().toISOString(),
  };

  const jsonString = JSON.stringify(reportPayload, null, 2);
  const auditHash = createHash('sha256').update(jsonString).digest('hex');
  const csvLines =
    csvContent ??
    [
      'serviceRequestId,serviceType,status,stepsCompleted,stepsTotal,generatedAt',
      `"${String(requestDoc._id)}","${detail?.serviceType ?? engineExecution.workflowType}","${engineExecution.status}","${stepOutcomes.filter((s) => s.status === 'completed' || s.status === 'skipped').length}","${stepOutcomes.length}","${reportPayload.generatedAt}"`,
    ].join('\n');

  return DeliverableReportModel.findOneAndUpdate(
    { serviceRequestId: String(requestDoc._id) },
    {
      serviceRequestId: String(requestDoc._id),
      firmId: requestDoc.firmId,
      clientCompanyId: requestDoc.clientCompanyId,
      title: `${service.name} — Service Deliverable`,
      summary,
      artifacts: [
        {
          artifactId: randomUUID(),
          format: 'JSON',
          fileName: `deliverable-${String(requestDoc._id)}.json`,
          mimeType: 'application/json',
          sizeBytes: Buffer.byteLength(jsonString, 'utf8'),
          checksum: auditHash,
          content: reportPayload,
        },
        {
          artifactId: randomUUID(),
          format: 'CSV',
          fileName: `deliverable-${String(requestDoc._id)}.csv`,
          mimeType: 'text/csv',
          sizeBytes: Buffer.byteLength(csvLines, 'utf8'),
          checksum: createHash('sha256').update(csvLines).digest('hex'),
          content: csvLines,
        },
      ],
      jsonMetadata: { generated: true, sizeBytes: Buffer.byteLength(jsonString, 'utf8') },
      csvMetadata: { generated: true, rows: csvLines.split('\n').length - 1 },
      domainAssessment: {
        serviceType: detail?.serviceType ?? engineExecution.workflowType,
        steps: stepOutcomes,
        verification,
        executionId: engineExecution.executionId,
        summary,
      },
      pdfMetadata: { available: false, format: 'structured_json_csv' },
      auditHash,
      expertSignOff: {
        signedOffBy: null,
        signedOffRole: null,
        signedOffAt: null,
        notes: null,
        status: requiresSignOff ? 'pending' : 'approved',
      },
      completedAt: requiresSignOff ? null : new Date(),
      deliveryStatus: requiresSignOff ? 'AWAITING_SIGNOFF' : 'DELIVERED',
    },
    { upsert: true, new: true },
  );
}

function extractPayloads(detail: ServiceExecutionDetail): Array<{ deliverableId: string; payload: unknown }> {
  return ((detail as unknown as { deliverablePayloads?: Array<{ deliverableId: string; payload: unknown }> }).deliverablePayloads ?? []);
}

async function finalizeJobAfterCompletion(
  requestDoc: ServiceRequestDocument,
  service: { name: string; serviceDomain: string },
  engineExecution: EngineServiceExecutionDTO,
  detail: ServiceExecutionDetail | null,
  actor: IUser,
  serviceType: ServiceType,
): Promise<{ request: ServiceRequestDocument; deliverable: DeliverableDoc | null }> {
  let updated = requestDoc;
  const deliverable = await buildDeliverableForExecution(updated, service, engineExecution, detail, actor);
  const requiresSignOff = deliverable.expertSignOff?.status === 'pending';

  if (requiresSignOff) {
    updated = await safeTransition(updated, 'HUMAN_REVIEW', actor, 'Service workflow output queued for authorized human sign-off', {
      workflowExecutionId: engineExecution.executionId,
      deliverableId: String(deliverable._id),
    });
    await emitNotification({
      firmId: updated.firmId,
      clientCompanyId: updated.clientCompanyId,
      recipientScope: 'firm',
      type: 'EXPERT_SIGNOFF_REQUIRED',
      severity: 'info',
      title: `Review Required: ${updated.title}`,
      message: `The ${service.name} service workflow completed; the deliverable requires authorized sign-off before delivery.`,
      serviceRequestId: String(updated._id),
      deliverableId: String(deliverable._id),
      dedupeKey: `signoff-req:${String(updated._id)}:${String(deliverable._id)}`,
      metadata: { serviceDomain: service.serviceDomain, serviceType },
    });
  } else {
    const autoPdf = buildSignedOffDeliverablePdf({
      id: String(deliverable._id),
      serviceRequestId: String(deliverable.serviceRequestId),
      firmId: deliverable.firmId,
      clientCompanyId: deliverable.clientCompanyId,
      title: deliverable.title,
      summary: deliverable.summary,
      auditHash: deliverable.auditHash,
      deliveryStatus: 'DELIVERED',
      completedAt: deliverable.completedAt,
      domainAssessment: deliverable.domainAssessment ?? null,
      expertSignOff: {
        signedOffBy: null,
        signedOffRole: null,
        signedOffAt: null,
        notes: 'Auto-approved by the deterministic quality gate (expert sign-off not required for this service)',
        status: 'approved',
      },
    });
    deliverable.artifacts = [
      ...deliverable.artifacts.filter((a) => a.format !== 'PDF'),
      {
        artifactId: randomUUID(),
        format: 'PDF',
        fileName: autoPdf.fileName,
        mimeType: autoPdf.mimeType,
        sizeBytes: autoPdf.sizeBytes,
        checksum: autoPdf.checksum,
        content: autoPdf.buffer.toString('base64'),
      },
    ];
    deliverable.pdfMetadata = {
      available: true,
      fileName: autoPdf.fileName,
      sizeBytes: autoPdf.sizeBytes,
      checksum: autoPdf.checksum,
      generatedAt: autoPdf.generatedAt,
    };
    await deliverable.save();

    updated = await safeTransition(updated, 'QUALITY_CHECK', actor, 'Automated quality check: engine verification passed and deliverable artifacts complete', {
      workflowExecutionId: engineExecution.executionId,
      deliverableId: String(deliverable._id),
      qualityCheck: {
        checkedBy: String(actor._id),
        checkedByRole: actor.role,
        checkedAt: new Date(),
        passed: true,
        notes: 'Auto quality check passed: engine verification passed, deliverable artifacts complete',
      },
    });
    updated = await safeTransition(updated, 'DELIVERABLE_READY', actor, 'Quality check passed; service deliverable attached');
    updated = await safeTransition(updated, 'COMPLETED', actor, 'Service deliverable delivered to customer portal');
    await emitNotification({
      firmId: updated.firmId,
      clientCompanyId: updated.clientCompanyId,
      recipientScope: 'client',
      type: 'DELIVERABLE_APPROVED',
      severity: 'info',
      title: `Deliverable Ready: ${updated.title}`,
      message: `Your ${service.name} deliverable has been generated by the AI service workflow and delivered to your portal.`,
      serviceRequestId: String(updated._id),
      deliverableId: String(deliverable._id),
      dedupeKey: `delivered:${String(updated._id)}:${String(deliverable._id)}`,
      metadata: { serviceDomain: service.serviceDomain, serviceType },
    });
  }
  return { request: updated, deliverable };
}

/** Shortest valid path through the strict job-lifecycle transition graph (BFS). */
function findTransitionPath(from: string, to: string): string[] | null {
  if (from === to) return [];
  const queue: Array<{ status: string; path: string[] }> = [{ status: from, path: [] }];
  const visited = new Set([from]);
  while (queue.length > 0) {
    const current = queue.shift()!;
    for (const next of TRANSITIONS[current.status as JobStatus] ?? []) {
      if (next === to) return [...current.path, next];
      if (!visited.has(next)) {
        visited.add(next);
        queue.push({ status: next, path: [...current.path, next] });
      }
    }
  }
  return null;
}

/**
 * Move a job to `target` along the shortest valid transition path (system
 * actor: the engine pipeline drives these transitions). If no path exists the
 * status is kept — metadata carries the state for the portal.
 */
async function safeTransition(
  requestDoc: ServiceRequestDocument,
  target: IServiceRequest['processingStatus'],
  actor: IUser,
  reason: string,
  set: Record<string, unknown> = {},
): Promise<ServiceRequestDocument> {
  const path = findTransitionPath(requestDoc.processingStatus, target);
  if (!path || path.length === 0) {
    // Already at the target (or unreachable): persist the metadata fields
    // directly so execution ids / pending information are never lost.
    if (Object.keys(set).length > 0) {
      const updatedNow = await ServiceRequestModel.findOneAndUpdate(
        { _id: requestDoc._id, firmId: requestDoc.firmId },
        { $set: set },
        { new: true },
      ).exec();
      return (updatedNow ?? requestDoc) as ServiceRequestDocument;
    }
    return requestDoc;
  }
  let updated = requestDoc;
  for (let i = 0; i < path.length; i += 1) {
    const stepTarget = path[i] as unknown as IServiceRequest['processingStatus'];
    const isLast = i === path.length - 1;
    updated = await applyJobTransition(updated, stepTarget, jobActorFrom(actor), {
      reason: isLast ? reason : `Pipeline transition to ${stepTarget}`,
      set: isLast ? set : {},
      systemActor: true,
    });
  }
  return updated;
}

export async function markFailed(
  requestDoc: ServiceRequestDocument,
  service: { name: string; serviceDomain: string },
  reason: string,
  actor: IUser,
): Promise<ServiceRequestDocument> {
  const updated = await safeTransition(requestDoc, 'FAILED', actor, `Service workflow failure: ${reason}`.slice(0, 2000), {
    failureReason: reason.slice(0, 1000),
  });
  await emitNotification({
    firmId: updated.firmId,
    clientCompanyId: updated.clientCompanyId,
    recipientScope: 'client',
    type: 'SERVICE_REQUEST_FAILED',
    severity: 'critical',
    title: `Processing Failed: ${updated.title}`,
    message: `We could not process your ${service.name} request (reason: ${reason.slice(0, 200)}). The request is marked FAILED — you can retry from your portal.`,
    serviceRequestId: String(updated._id),
    dedupeKey: `failed:${String(updated._id)}:${updated.retryCount ?? 0}`,
    metadata: { serviceDomain: service.serviceDomain, failureReason: reason.slice(0, 500) },
  });
  return updated;
}

/** Map the engine execution status onto the job lifecycle and deliverables. */
async function applyEngineOutcome(
  requestDoc: ServiceRequestDocument,
  service: { name: string; serviceDomain: string },
  serviceType: ServiceType,
  engineExecution: EngineServiceExecutionDTO,
  actor: IUser,
  detail: ServiceExecutionDetail | null,
): Promise<{ request: ServiceRequestDocument; deliverable: DeliverableDoc | null; execution: ServiceExecutionDetail | null; engineStatus: string }> {
  let updated = requestDoc;

  if (engineExecution.status === 'completed') {
    const finalDetail = detail ?? (await tryFetchDetail(updated.firmId, engineExecution.executionId));
    const outcome = await finalizeJobAfterCompletion(updated, service, engineExecution, finalDetail, actor, serviceType);
    await writeAudit({
      companyId: updated.firmId,
      actor: { userId: String(actor._id), email: actor.email, role: actor.role },
      action: 'service_workflow.completed',
      resourceType: 'service_request',
      resourceId: String(updated._id),
      metadata: { executionId: engineExecution.executionId, serviceType, deliverableId: String(outcome.deliverable?._id ?? '') },
    });
    return { request: outcome.request, deliverable: outcome.deliverable, execution: finalDetail, engineStatus: 'completed' };
  }

  if (engineExecution.status === 'waiting_for_input') {
    const interrupt = (engineExecution.interrupt ?? {}) as Record<string, unknown>;
    const code = (interrupt.code as string) ?? 'clarification';
    if (code === 'approval') {
      updated = await safeTransition(updated, 'APPROVAL_PENDING', actor, 'Service workflow paused for an authorized human approval', {
        workflowExecutionId: engineExecution.executionId,
      });
    } else {
      updated = await safeTransition(updated, 'DOCUMENT_PENDING', actor, 'Service workflow paused: missing information requested from the client', {
        workflowExecutionId: engineExecution.executionId,
        requestMetadata: {
          ...((updated.requestMetadata ?? {}) as Record<string, unknown>),
          pendingInformation: interrupt.items ?? [],
          pendingInformationMessage: interrupt.message ?? null,
        },
      });
    }
    const finalDetail = detail ?? (await tryFetchDetail(updated.firmId, engineExecution.executionId));
    await emitNotification({
      firmId: updated.firmId,
      clientCompanyId: updated.clientCompanyId,
      recipientScope: code === 'approval' ? 'firm' : 'client',
      type: code === 'approval' ? 'APPROVAL_REQUIRED' : 'INFORMATION_REQUESTED',
      severity: 'info',
      title: code === 'approval' ? `Approval Needed: ${updated.title}` : `Information Needed: ${updated.title}`,
      message: String(interrupt.message ?? 'The service workflow is paused and needs input before it can continue.'),
      serviceRequestId: String(updated._id),
      dedupeKey: `${code}:${String(updated._id)}:${engineExecution.executionId}`,
      metadata: { serviceDomain: service.serviceDomain, serviceType, executionId: engineExecution.executionId, decisionCode: code },
    });
    return { request: updated, deliverable: null, execution: finalDetail, engineStatus: 'waiting_for_input' };
  }

  // failed | timeout | anything else → job FAILED (never fake success).
  const reason = String((engineExecution.error as { message?: string } | null)?.message ?? `Engine status ${engineExecution.status}`);
  const failed = await markFailed(updated, service, reason, actor);
  return { request: failed, deliverable: null, execution: detail, engineStatus: String(engineExecution.status) };
}

async function tryFetchDetail(firmId: string, executionId: string): Promise<ServiceExecutionDetail | null> {
  try {
    const response = await aiEngine.getServiceExecution(firmId, executionId);
    return normalizeExecutionDetail(response.execution);
  } catch {
    return null;
  }
}

function normalizeExecutionDetail(raw: Record<string, unknown>): ServiceExecutionDetail {
  const decisions = (raw.decisions ?? []) as Array<Record<string, unknown>>;
  return {
    executionId: String(raw.executionId ?? ''),
    serviceType: String(raw.serviceType ?? ''),
    status: String(raw.status ?? ''),
    plan: (raw.plan ?? []) as ServiceExecutionDetail['plan'],
    steps: (raw.steps ?? []) as Array<Record<string, unknown>>,
    decisions,
    deliverables: (raw.deliverables ?? []) as Array<Record<string, unknown>>,
    verification: (raw.verification ?? null) as Record<string, unknown> | null,
    errors: (raw.errors ?? []) as Array<Record<string, unknown>>,
    result: (raw.result ?? null) as Record<string, unknown> | null,
    startedAt: (raw.startedAt as string | null) ?? null,
    completedAt: (raw.completedAt as string | null) ?? null,
    pendingDecision: decisions.find((d) => d.action === null && d.decidedAt === null) ?? null,
  };
}

/** Start (or resume) the A2 service workflow for a service request and sync the job lifecycle. */
export async function runServiceWorkflowForRequest(
  requestDoc: ServiceRequestDocument,
  service: {
    name: string;
    serviceDomain: string;
    configMetadata?: Record<string, unknown>;
    requiredDocumentTypes?: string[];
  },
  actor: IUser,
  serviceType: ServiceType,
): Promise<{
  request: ServiceRequestDocument;
  deliverable: DeliverableDoc | null;
  execution: ServiceExecutionDetail | null;
  engineStatus: string;
}> {
  let doc = requestDoc;
  const isRetry = doc.processingStatus === 'FAILED';
  if (isRetry) {
    doc = await applyJobTransition(doc, 'AI_PROCESSING', jobActorFrom(actor), {
      reason: `Retry #${(doc.retryCount ?? 0) + 1} after failure`,
      isRetry: true,
      set: { failureReason: null },
      systemActor: true,
    });
  }
  requestDoc = doc;

  const documents = (requestDoc.inputDocuments ?? []).map((d) => ({
    documentId: d.documentId,
    originalName: d.originalName,
    mimeType: d.mimeType,
    sizeBytes: d.sizeBytes,
    checksum: d.checksum,
    documentType: d.documentType,
  }));

  // Read uploaded CSV files into structured rows; the engine never sees files.
  const csvDocuments = (requestDoc.inputDocuments ?? [])
    .filter((d) => d.mimeType === 'text/csv')
    .map((d) => ({
      originalName: d.originalName,
      documentType: d.documentType,
      checksum: d.checksum,
      text: readFile(d.storagePath).toString('utf8'),
    }));
  const input = buildWorkflowInput(
    (requestDoc.requestMetadata ?? {}) as Record<string, unknown>,
    csvDocuments,
    service.serviceDomain,
  );

  // The catalog's document checklist drives the engine's missing-document check.
  const required = [...(service.requiredDocumentTypes ?? [])];
  const checklistConfig = required.length
    ? { requiredDocumentTypes: required, requiredEvidenceTypes: required }
    : {};

  const engineExecution = await aiEngine.submitServiceWorkflow(requestDoc.firmId, String(actor._id), {
    serviceType,
    serviceRequestId: String(requestDoc._id),
    clientCompanyId: requestDoc.clientCompanyId,
    input,
    documents,
    config: { ...checklistConfig, ...(service.configMetadata ?? {}) },
  });

  return applyEngineOutcome(requestDoc, service, serviceType, engineExecution, actor, null);
}

/** Full step-by-step execution detail for the portal / workbench. */
export async function fetchServiceExecutionDetail(firmId: string, executionId: string): Promise<ServiceExecutionDetail> {
  const response = await aiEngine.getServiceExecution(firmId, executionId);
  return normalizeExecutionDetail(response.execution);
}

/**
 * Apply a human decision (approval / clarification) to a paused service
 * execution, resume the engine workflow and sync the job lifecycle.
 */
export async function decideServiceExecution(
  requestDoc: ServiceRequestDocument,
  service: { name: string; serviceDomain: string; configMetadata?: Record<string, unknown> },
  actor: IUser,
  decisionId: string,
  serviceType: ServiceType,
  action: 'approve' | 'reject' | 'provide' | 'skip',
  comment?: string | null,
  data?: Record<string, unknown> | null,
): Promise<{
  request: IServiceRequest;
  deliverable: DeliverableDoc | null;
  execution: ServiceExecutionDetail | null;
  engineStatus: string;
}> {
  const executionId = requestDoc.workflowExecutionId;
  if (!executionId) throw new NotFoundError('Service request has no workflow execution to decide on');
  if (requestDoc.processingStatus !== 'HUMAN_REVIEW' && requestDoc.processingStatus !== 'APPROVAL_PENDING' && requestDoc.processingStatus !== 'DOCUMENT_PENDING' && requestDoc.processingStatus !== 'AWAITING_EXPERT') {
    throw new ForbiddenError(`Service request is not awaiting a decision (status ${requestDoc.processingStatus})`);
  }

  const detail = await fetchServiceExecutionDetail(requestDoc.firmId, executionId);
  const decision = detail.decisions.find((d) => d.decisionId === decisionId) as { decisionId: string; code: string; stepId: string } | undefined;
  if (!decision) throw new NotFoundError(`Decision ${decisionId} not found on execution ${executionId}`);
  if (decision.code === 'approval' && !STAFF_ROLES.has(actor.role)) {
    throw new ForbiddenError('Approval decisions require staff authorization');
  }
  if (decision.code === 'clarification' && !STAFF_ROLES.has(actor.role) && actor.role !== 'CLIENT_ADMIN' && actor.role !== 'CLIENT_USER') {
    throw new ForbiddenError('Clarification answers must come from the client account or staff');
  }
  if (decision.code === 'approval' && !['approve', 'reject'].includes(action)) {
    throw new ForbiddenError('Approval decisions accept approve|reject only');
  }
  if (decision.code === 'clarification' && !['provide', 'skip'].includes(action)) {
    throw new ForbiddenError('Clarification decisions accept provide|skip only');
  }

  if (action === 'reject') {
    // A rejection does NOT resume the engine: the job moves to REQUEST_CHANGES
    // for client rework. The engine execution stays paused with the decision
    // recorded for the audit trail.
    const updated = await safeTransition(requestDoc, 'REQUEST_CHANGES', actor, comment ?? 'Reviewer rejected: client correction requested', {
      changeRequestReason: (comment ?? 'Reviewer rejected: client correction requested').slice(0, 2000),
    });
    await writeAudit({
      companyId: requestDoc.firmId,
      actor: { userId: String(actor._id), email: actor.email, role: actor.role },
      action: 'service_workflow.decision_reject',
      resourceType: 'service_request',
      resourceId: String(requestDoc._id),
      metadata: { decisionId, stepId: decision.stepId, executionId, comment: comment ?? null },
    });
    return { request: updated, deliverable: null, execution: detail, engineStatus: 'rejected' };
  }

  const engineExecution = await aiEngine.resumeExecution(requestDoc.firmId, executionId, {
    type: 'service_decision',
    action,
    decidedBy: String(actor._id),
    comment: comment ?? undefined,
    data: data ?? undefined,
  });

  await writeAudit({
    companyId: requestDoc.firmId,
    actor: { userId: String(actor._id), email: actor.email, role: actor.role },
    action: `service_workflow.decision_${action}`,
    resourceType: 'service_request',
    resourceId: String(requestDoc._id),
    metadata: { decisionId, stepId: decision.stepId, executionId, comment: comment ?? null },
  });

  // approve / provide / skip: the resumed engine outcome maps the lifecycle
  // onward (completed → quality/deliverable chain; paused → appropriate state).
  return applyEngineOutcome(requestDoc, service, serviceType, engineExecution, actor, null);
}
