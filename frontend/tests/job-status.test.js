import { describe, it, expect } from 'vitest';
import { isOpenStatus, isInFlight, isReviewStatus, isDocumentStage } from '../src/shared/utilities/jobStatus.js';

describe('service-request status groups', () => {
  it('counts the real lifecycle statuses as open work (was 0 for DOCUMENT_REVIEW)', () => {
    for (const s of ['DOCUMENT_REVIEW', 'AI_PROCESSING', 'HUMAN_REVIEW', 'APPROVAL_PENDING', 'QUALITY_CHECK', 'REQUEST_CHANGES']) {
      expect(isInFlight(s)).toBe(true);
      expect(isOpenStatus(s)).toBe(true);
    }
  });
  it('treats finished jobs as closed and FAILED as still open', () => {
    for (const s of ['COMPLETED', 'REJECTED', 'CANCELLED']) expect(isOpenStatus(s)).toBe(false);
    expect(isOpenStatus('FAILED')).toBe(true);
    expect(isInFlight('FAILED')).toBe(false);
  });
  it('knows review and document stages, including legacy aliases', () => {
    expect(isReviewStatus('AWAITING_EXPERT')).toBe(true);
    expect(isReviewStatus('HUMAN_REVIEW')).toBe(true);
    expect(isDocumentStage('DOCUMENT_REVIEW')).toBe(true);
    expect(isDocumentStage('DOCS_PENDING')).toBe(true);
  });
});
