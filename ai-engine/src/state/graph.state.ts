import { Annotation } from '@langchain/langgraph';
import type { ExtractedInvoice, VerificationResult, ComplianceResult, FinanceSummary } from '../schemas/invoice.schema.js';
import type { WorkflowPlan, ApprovalDecision } from '../schemas/agent.schema.js';
import type { StructuredReport } from '../tools/report-generation.tool.js';
import type {
  AgentStep,
  GraphError,
  ReviewDecision,
  DuplicateCheckResult,
  ServiceDomain,
  ClientSuccessAssessment,
  DomainSpecialistAssessment,
} from './graph.types.js';

/**
 * Typed CompanyOS workflow state (LangGraph channels).
 * Every reduced channel merges updates so parallel-safe accumulation is the
 * default; single-value channels are last-writer-wins.
 */

const mergeRecord = <T>() => (_current: Record<string, T>, next: Record<string, T>) => ({
  ...(next ?? {}),
});

function appendOnly<T>(current: T[], next: T[]): T[] {
  return [...current, ...(next ?? [])];
}

function lastWins<T>(current: T | null, next: T | null): T | null {
  if (next === null || next === undefined) return current ?? null;
  return next;
}

export const CompanyOSStateAnnotation = Annotation.Root({
  executionId: Annotation<string>,
  companyId: Annotation<string>,
  userId: Annotation<string>,
  workflowType: Annotation<string>,
  userRequest: Annotation<string>({ reducer: (_c, n) => n ?? '', default: () => '' }),
  requestedAgent: Annotation<string | null>({ reducer: (_c, n) => n ?? null, default: () => null }),
  invoiceIds: Annotation<string[]>({ reducer: (_c, n) => (n && n.length ? n : _c ?? []), default: () => [] }),
  month: Annotation<string | null>({ reducer: (_c, n) => (n !== undefined ? n : _c ?? null), default: () => null }),

  // Phase 1+ Service-Domain & Client Engagement Channels (optional, non-breaking)
  serviceRequestId: Annotation<string | null>({ reducer: lastWins<string>, default: () => null }),
  clientCompanyId: Annotation<string | null>({ reducer: lastWins<string>, default: () => null }),
  serviceDomain: Annotation<ServiceDomain | null>({ reducer: lastWins<ServiceDomain>, default: () => null }),
  domainPayload: Annotation<Record<string, unknown>>({ reducer: mergeRecord<unknown>(), default: () => ({}) }),
  clientSuccess: Annotation<ClientSuccessAssessment | null>({ reducer: lastWins<ClientSuccessAssessment>, default: () => null }),
  domainAssessment: Annotation<DomainSpecialistAssessment | null>({ reducer: lastWins<DomainSpecialistAssessment>, default: () => null }),

  plan: Annotation<WorkflowPlan | null>({ reducer: lastWins<WorkflowPlan>, default: () => null }),

  extractedInvoices: Annotation<Record<string, ExtractedInvoice>>({ reducer: mergeRecord<ExtractedInvoice>(), default: () => ({}) }),
  verificationResults: Annotation<Record<string, VerificationResult>>({ reducer: mergeRecord<VerificationResult>(), default: () => ({}) }),
  duplicateResults: Annotation<Record<string, DuplicateCheckResult>>({ reducer: mergeRecord<DuplicateCheckResult>(), default: () => ({}) }),
  financeSummary: Annotation<FinanceSummary | null>({ reducer: lastWins<FinanceSummary>, default: () => null }),
  complianceResults: Annotation<Record<string, ComplianceResult>>({ reducer: mergeRecord<ComplianceResult>(), default: () => ({}) }),
  pendingApprovals: Annotation<Array<Record<string, unknown>>>({ reducer: appendOnly, default: () => [] }),
  report: Annotation<StructuredReport | null>({ reducer: lastWins<StructuredReport>, default: () => null }),

  reviewDecision: Annotation<ReviewDecision | null>({ reducer: lastWins<ReviewDecision>, default: () => null }),
  approvalDecisions: Annotation<ApprovalDecision[]>({ reducer: appendOnly, default: () => [] }),

  history: Annotation<AgentStep[]>({ reducer: appendOnly, default: () => [] }),
  errors: Annotation<GraphError[]>({ reducer: appendOnly, default: () => [] }),
});

export type CompanyOSState = typeof CompanyOSStateAnnotation.State;
export type CompanyOSUpdate = Partial<CompanyOSState>;

