import mongoose from 'mongoose';
import { ConflictError, ForbiddenError } from '../utils/errors.js';
import { ServiceRequestModel, type IServiceRequest } from '../models/service-request.model.js';
import { UserModel } from '../models/user.model.js';
import { CompanyModel } from '../models/company.model.js';
import {
  notifyRequestStatusUpdate,
  notifyWorkflowCompletion,
  notifyWorkflowFailure,
  notifyDeliverableReady,
} from './email/email-hooks.js';

/**
 * Customer-visible statuses that trigger a Brevo status-update email after a
 * successful transition. Applied in one place so every workflow (and every
 * route that moves a job) sends consistent notifications; email failures are
 * fire-and-forget and can never fail the transition itself.
 */
const EMAIL_WORTHY_STATUSES: Partial<Record<JobStatus, 'update' | 'completed' | 'failed' | 'deliverable'>> = {
  DELIVERABLE_READY: 'deliverable',
  COMPLETED: 'completed',
  FAILED: 'failed',
  REJECTED: 'update',
  REQUEST_CHANGES: 'update',
};

/** Fire-and-forget status emails for the requesting customer. */
function sendTransitionEmail(updated: IServiceRequest, to: JobStatus): void {
  const kind = EMAIL_WORTHY_STATUSES[to];
  if (!kind || !updated.createdBy) return;
  void (async () => {
    try {
      const requester = await UserModel.findById(updated.createdBy).lean();
      if (!requester?.email) return;
      const firm = await CompanyModel.findById(updated.firmId).lean();
      const shared = {
        to: requester.email,
        name: requester.name,
        requestTitle: updated.title,
        requestRef: String(updated._id),
        serviceRequestId: String(updated._id),
        firmId: String(updated.firmId),
        userId: String(updated.createdBy),
      };
      if (kind === 'deliverable') {
        notifyDeliverableReady({ ...shared, deliverableTitle: updated.title, requestTitle: updated.title });
        notifyWorkflowCompletion({ ...shared, serviceName: firm?.name });
      } else if (kind === 'completed') {
        notifyWorkflowCompletion({ ...shared, serviceName: firm?.name });
      } else if (kind === 'failed') {
        notifyWorkflowFailure({ ...shared, stage: to, reason: updated.failureReason ?? undefined });
      } else {
        notifyRequestStatusUpdate({ ...shared, status: to, note: 'Open your workspace for the full timeline.' });
      }
    } catch {
      // Email notification must never break the workflow transition.
    }
  })();
}

export type ServiceRequestDocument = mongoose.HydratedDocument<IServiceRequest>;

/**
 * Authoritative service-job lifecycle engine (A2).
 *
 * Canonical pipeline:
 *   SUBMITTED → DOCUMENT_PENDING → DOCUMENT_REVIEW → AI_PROCESSING →
 *   HUMAN_REVIEW → APPROVAL_PENDING → QUALITY_CHECK → DELIVERABLE_READY → COMPLETED
 * Exception states: REJECTED, CANCELLED, FAILED, REQUEST_CHANGES.
 *
 * Rules enforced here (never in the frontend):
 *  - every transition must be allowed by the graph below;
 *  - the acting user's role must be permitted for the transition;
 *  - the previous status, new status, actor, timestamp and reason are appended
 *    to the job's statusHistory;
 *  - transitions are applied with an atomic compare-and-swap on the current
 *    status, so a duplicate submit cannot double-execute the job.
 */

export type JobStatus = IServiceRequest['processingStatus'];

/** Legacy statuses map onto their canonical counterparts for validation and display. */
export const LEGACY_STATUS_ALIAS: Partial<Record<JobStatus, JobStatus>> = {
  DRAFT: 'SUBMITTED',
  DOCS_PENDING: 'DOCUMENT_PENDING',
  IN_PROGRESS: 'AI_PROCESSING',
  AWAITING_EXPERT: 'HUMAN_REVIEW',
};

export const TRANSITIONS: Partial<Record<JobStatus, JobStatus[]>> = {
  SUBMITTED: ['DOCUMENT_PENDING', 'DOCUMENT_REVIEW', 'AI_PROCESSING', 'CANCELLED'],
  DOCUMENT_PENDING: ['DOCUMENT_REVIEW', 'AI_PROCESSING', 'CANCELLED'],
  DOCUMENT_REVIEW: ['AI_PROCESSING', 'DOCUMENT_PENDING', 'REQUEST_CHANGES', 'CANCELLED'],
  AI_PROCESSING: ['HUMAN_REVIEW', 'APPROVAL_PENDING', 'QUALITY_CHECK', 'FAILED', 'CANCELLED'],
  HUMAN_REVIEW: ['APPROVAL_PENDING', 'QUALITY_CHECK', 'REQUEST_CHANGES', 'REJECTED', 'CANCELLED'],
  APPROVAL_PENDING: ['QUALITY_CHECK', 'DELIVERABLE_READY', 'REQUEST_CHANGES', 'REJECTED', 'CANCELLED'],
  QUALITY_CHECK: ['DELIVERABLE_READY', 'REQUEST_CHANGES', 'FAILED'],
  DELIVERABLE_READY: ['COMPLETED', 'REQUEST_CHANGES'],
  REQUEST_CHANGES: ['DOCUMENT_PENDING', 'DOCUMENT_REVIEW', 'AI_PROCESSING', 'CANCELLED'],
  FAILED: ['SUBMITTED', 'DOCUMENT_PENDING', 'DOCUMENT_REVIEW', 'AI_PROCESSING', 'CANCELLED'],
  REJECTED: ['DOCUMENT_PENDING', 'SUBMITTED', 'CANCELLED'], // admin/manager may reopen a rejected job
  COMPLETED: [],
  CANCELLED: [],
  // legacy states behave like their canonical aliases
  DRAFT: ['DOCUMENT_PENDING', 'DOCUMENT_REVIEW', 'AI_PROCESSING', 'CANCELLED'],
  DOCS_PENDING: ['DOCUMENT_REVIEW', 'AI_PROCESSING', 'CANCELLED'],
  IN_PROGRESS: ['HUMAN_REVIEW', 'APPROVAL_PENDING', 'QUALITY_CHECK', 'COMPLETED', 'FAILED', 'CANCELLED'],
  AWAITING_EXPERT: ['APPROVAL_PENDING', 'QUALITY_CHECK', 'COMPLETED', 'REQUEST_CHANGES', 'REJECTED', 'CANCELLED'],
};

/** Who may drive a job out of its current state. Customers can advance their own early-stage jobs; staff control review onwards. */
function assertRoleAllowed(role: string, from: JobStatus, to: JobStatus): void {
  const staff = ['admin', 'manager', 'accountant', 'EXPERT_REVIEWER'];
  if (staff.includes(role)) return;
  if (role === 'CLIENT_ADMIN' || role === 'CLIENT_USER') {
    const customerTransitions: Partial<Record<JobStatus, JobStatus[]>> = {
      SUBMITTED: ['DOCUMENT_PENDING', 'AI_PROCESSING', 'CANCELLED'],
      DOCUMENT_PENDING: ['DOCUMENT_REVIEW', 'AI_PROCESSING', 'CANCELLED'],
      DOCUMENT_REVIEW: ['AI_PROCESSING', 'CANCELLED'],
      REQUEST_CHANGES: ['DOCUMENT_PENDING', 'DOCUMENT_REVIEW', 'AI_PROCESSING', 'CANCELLED'],
      FAILED: ['DOCUMENT_PENDING', 'DOCUMENT_REVIEW', 'AI_PROCESSING', 'CANCELLED'],
      DRAFT: ['DOCUMENT_PENDING', 'AI_PROCESSING', 'CANCELLED'],
      DOCS_PENDING: ['DOCUMENT_REVIEW', 'AI_PROCESSING', 'CANCELLED'],
    };
    if ((customerTransitions[from] ?? []).includes(to)) return;
  }
  throw new ForbiddenError(`Role ${role} is not allowed to move a job from ${from} to ${to}`);
}

export function assertJobTransition(from: JobStatus, to: JobStatus): void {
  if (from === to) {
    throw new ConflictError(`Job is already in status ${to}`);
  }
  const allowed = TRANSITIONS[from] ?? [];
  if (!allowed.includes(to)) {
    throw new ConflictError(`Invalid status transition: ${from} → ${to}`);
  }
}

export interface JobActor {
  id: string;
  role: string;
  name?: string;
}

export interface JobTransitionOptions {
  reason?: string | null;
  /** Retry semantics: increments retryCount (used when restarting a FAILED job). */
  isRetry?: boolean;
  /** Extra fields to set atomically together with the status (e.g. failureReason). */
  set?: Record<string, unknown>;
  /**
   * Workflow-internal advance (AI finished → review/quality/completed). The
   * transition graph is still enforced and the human actor is recorded, but
   * the per-role gate is bypassed: the submitting customer must be able to
   * move their job into review states as part of the engine's pipeline.
   */
  systemActor?: boolean;
}

/**
 * Atomically move a job from its current status to `to`. Throws ConflictError
 * when the transition is invalid or another actor already changed the status
 * (compare-and-swap miss), which prevents duplicate processing.
 */
export async function applyJobTransition(
  request: { _id: unknown; processingStatus: JobStatus; retryCount?: number },
  to: JobStatus,
  actor: JobActor,
  options: JobTransitionOptions = {},
): Promise<ServiceRequestDocument> {
  const from = request.processingStatus;
  assertJobTransition(from, to);
  if (!options.systemActor) {
    assertRoleAllowed(actor.role, from, to);
  }

  const historyEntry = {
    from,
    to,
    by: actor.id,
    byRole: actor.role,
    byName: actor.name ?? '',
    reason: options.reason?.slice(0, 2000) ?? null,
    at: new Date(),
  };

  const updated = await ServiceRequestModel.findOneAndUpdate(
    { _id: request._id, processingStatus: from },
    {
      $set: { processingStatus: to, ...(options.set ?? {}) },
      $push: { statusHistory: historyEntry },
      ...(options.isRetry ? { $inc: { retryCount: 1 } } : {}),
    },
    { new: true },
  ).exec();

  if (!updated) {
    // Someone else moved the job first — surface the current authoritative state.
    const current = await ServiceRequestModel.findById(request._id).lean();
    throw new ConflictError(
      `Job status changed concurrently: expected ${from} but found ${current?.processingStatus ?? 'deleted'}`,
    );
  }
  // Customer status notifications via the centralized Brevo service
  // (fire-and-forget: an email outage never breaks the workflow).
  sendTransitionEmail(updated, to);
  return updated;
}

/** Canonical status for display/queries (legacy values map forward). */
export function canonicalStatus(status: string): JobStatus {
  return (LEGACY_STATUS_ALIAS as Record<string, JobStatus>)[status] ?? (status as JobStatus);
}

/** Display status: a DOCUMENT_PENDING job with a recorded change request shows as REQUEST_CHANGES. */
export function displayStatus(
  sr: { processingStatus?: string | null; changeRequestReason?: string | null },
): string {
  if (sr.processingStatus === 'DOCS_PENDING' && sr.changeRequestReason) return 'REQUEST_CHANGES';
  return canonicalStatus(String(sr.processingStatus ?? ''));
}

/** Statuses that count as "in the workbench queue" for reviewers. */
export const REVIEW_QUEUE_STATUSES = ['AWAITING_EXPERT', 'HUMAN_REVIEW', 'APPROVAL_PENDING'];
