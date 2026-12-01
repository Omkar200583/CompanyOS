/**
 * Single source of truth for service-request status groups, mirroring the
 * backend lifecycle (backend/src/services/service-job.service.ts):
 *   SUBMITTED → DOCUMENT_PENDING → DOCUMENT_REVIEW → AI_PROCESSING →
 *   HUMAN_REVIEW → APPROVAL_PENDING → QUALITY_CHECK → DELIVERABLE_READY → COMPLETED
 * plus REQUEST_CHANGES / FAILED / REJECTED / CANCELLED, and the legacy aliases
 * DRAFT, DOCS_PENDING, IN_PROGRESS, AWAITING_EXPERT.
 *
 * Every dashboard counter must use these helpers. Hard-coded lists such as
 * ['IN_PROGRESS','AWAITING_EXPERT','DOCS_PENDING'] missed DOCUMENT_REVIEW,
 * AI_PROCESSING, HUMAN_REVIEW ... and showed 0 for requests that were open.
 */
export const CLOSED_STATUSES = ['COMPLETED', 'REJECTED', 'CANCELLED'];
export const REVIEW_STATUSES = ['AWAITING_EXPERT', 'HUMAN_REVIEW', 'APPROVAL_PENDING'];
export const DOCUMENT_STATUSES = ['DOCS_PENDING', 'DOCUMENT_PENDING', 'DOCUMENT_REVIEW'];
/** Work the firm is actively handling (excludes untouched drafts, FAILED and closed jobs). */
export const IN_FLIGHT_STATUSES = [
  'SUBMITTED', 'DOCS_PENDING', 'DOCUMENT_PENDING', 'DOCUMENT_REVIEW', 'IN_PROGRESS', 'AI_PROCESSING',
  'AWAITING_EXPERT', 'HUMAN_REVIEW', 'APPROVAL_PENDING', 'QUALITY_CHECK', 'DELIVERABLE_READY', 'REQUEST_CHANGES',
];

/** Not finished: everything that is not COMPLETED / REJECTED / CANCELLED (FAILED stays open: it needs a retry). */
export const isOpenStatus = (s) => !CLOSED_STATUSES.includes(s);
export const isInFlight = (s) => IN_FLIGHT_STATUSES.includes(s);
export const isReviewStatus = (s) => REVIEW_STATUSES.includes(s);
export const isDocumentStage = (s) => DOCUMENT_STATUSES.includes(s);
