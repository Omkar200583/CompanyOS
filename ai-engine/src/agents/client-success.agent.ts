import { appendAudit } from '../services/invoice.service.js';
import type { CompanyOSState, CompanyOSUpdate } from '../state/graph.state.js';
import type { ClientSuccessAssessment } from '../state/graph.types.js';

/**
 * AGENT 8 — CLIENT SUCCESS AGENT
 * Monitors missing recurring client documents, approaching SLA deadlines,
 * overdue service requests, and compiles executive client value summaries.
 */
export async function clientSuccessNode(state: CompanyOSState): Promise<CompanyOSUpdate> {
  const payload = (state.domainPayload ?? {}) as Record<string, unknown>;
  const requiredDocs = Array.isArray(payload.requiredDocumentTypes)
    ? (payload.requiredDocumentTypes as string[])
    : [];
  const uploadedDocs = Array.isArray(payload.uploadedDocumentTypes)
    ? (payload.uploadedDocumentTypes as string[])
    : [];

  const uploadedSet = new Set(uploadedDocs.map((d) => d.toLowerCase()));
  const missingDocuments = requiredDocs.filter((req) => !uploadedSet.has(req.toLowerCase()));

  const slaDueAtRaw = typeof payload.slaDueAt === 'string' ? payload.slaDueAt : null;
  let slaStatus: ClientSuccessAssessment['slaStatus'] = 'on_track';
  const alerts: string[] = [];

  if (missingDocuments.length > 0) {
    alerts.push(`Missing required client documents: ${missingDocuments.join(', ')}`);
  }

  if (slaDueAtRaw) {
    const dueMs = new Date(slaDueAtRaw).getTime();
    const hoursRemaining = (dueMs - Date.now()) / (1000 * 60 * 60);
    if (!Number.isNaN(hoursRemaining)) {
      if (hoursRemaining < 0) {
        slaStatus = 'overdue';
        alerts.push(`Service request SLA breached by ${Math.abs(Math.round(hoursRemaining))}h`);
      } else if (hoursRemaining <= 6) {
        slaStatus = 'approaching_deadline';
        alerts.push(`Service request SLA deadline approaching (${Math.max(1, Math.round(hoursRemaining))}h remaining)`);
      }
    }
  }

  const recommendedNextSteps: string[] = [];
  if (missingDocuments.length > 0) {
    recommendedNextSteps.push('Notify CLIENT_ADMIN to upload missing source documents in the Client Document Vault.');
  }
  if (slaStatus === 'overdue' || slaStatus === 'approaching_deadline') {
    recommendedNextSteps.push('Prioritize specialist review queue and notify firm engagement manager.');
  }
  if (recommendedNextSteps.length === 0) {
    recommendedNextSteps.push('Proceed with domain specialist agent execution and expert sign-off.');
  }

  const assessment: ClientSuccessAssessment = {
    serviceRequestId: state.serviceRequestId ?? null,
    clientCompanyId: state.clientCompanyId ?? null,
    serviceDomain: state.serviceDomain ?? null,
    slaStatus,
    missingDocuments,
    alerts,
    recommendedNextSteps,
    monthlyValueSummary: {
      activeServiceRequests: Number(payload.activeServiceRequests ?? 1),
      completedDeliverables: Number(payload.completedDeliverables ?? 0),
      slaComplianceLabel: slaStatus === 'overdue' ? 'Action Required' : 'Within SLA',
    },
  };

  await appendAudit(state.companyId, {
    actorType: 'agent',
    actorId: state.userId,
    agent: 'client_success',
    action: 'client_success.assessed',
    resourceType: 'service_request',
    resourceId: state.serviceRequestId ?? state.executionId,
    executionId: state.executionId,
    metadata: {
      clientCompanyId: state.clientCompanyId,
      serviceDomain: state.serviceDomain,
      slaStatus,
      missingCount: missingDocuments.length,
    },
  }).catch(() => undefined);

  return {
    clientSuccess: assessment,
    history: [
      {
        node: 'client_success',
        agent: 'client_success',
        at: new Date().toISOString(),
        summary: `Client Success assessment (${slaStatus}): ${alerts.length} alert(s), ${missingDocuments.length} missing doc(s)`,
        toolsUsed: [],
      },
    ],
  };
}
