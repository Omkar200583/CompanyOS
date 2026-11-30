import { isSpecialistDomain } from '../agents/domain-specialist.agent.js';
import type { CompanyOSState } from '../state/graph.state.js';

/**
 * Conditional routing functions for the CompanyOS graph.
 * Each returns the NAME of the next node.
 */

/**
 * After manager: typed service-domain engagements or explicit client_success
 * requests route to client_success; all standard invoice/report workflows
 * continue to document without changing existing edge topology.
 */
export function routeAfterManager(state: CompanyOSState): 'domain_specialist' | 'client_success' | 'document' {
  const hasDomainPayload = Boolean(state.domainPayload && Object.keys(state.domainPayload).length > 0);
  if (state.requestedAgent === 'domain_specialist' || (isSpecialistDomain(state.serviceDomain) && hasDomainPayload)) {
    return 'domain_specialist';
  }
  if (state.requestedAgent === 'client_success' || Boolean(state.serviceDomain)) {
    return 'client_success';
  }
  return 'document';
}

/**
 * After verification: flagged invoices (duplicate/invalid) go to human
 * review unless the human already decided. Everything else proceeds to
 * the finance agent.
 */
export function routeAfterVerification(state: CompanyOSState): 'human_review' | 'finance' {
  if (state.reviewDecision) return 'finance';
  const flagged = Object.values(state.verificationResults).some(
    (r) => r.status === 'duplicate' || r.status === 'invalid',
  );
  return flagged ? 'human_review' : 'finance';
}

/**
 * After compliance: invoices above the approval threshold wait for an
 * authorized human manager; otherwise go straight to reporting.
 */
export function routeAfterCompliance(state: CompanyOSState): 'human_approval' | 'reporting' {
  if (state.approvalDecisions.length > 0) return 'reporting';
  const needsApproval = Object.values(state.complianceResults).some((r) => r.requiresApproval);
  return needsApproval ? 'human_approval' : 'reporting';
}


