import type { CalculatorTrace } from '../calculators/types.js';
import type { ExtractedInvoice, VerificationResult, ComplianceResult, FinanceSummary } from '../schemas/invoice.schema.js';
import type { ApprovalDecision } from '../schemas/agent.schema.js';
import type { StructuredReport } from '../tools/report-generation.tool.js';
import type { DuplicateMatch } from '../schemas/invoice.schema.js';

export type ServiceDomain =
  | 'ACCOUNTING'
  | 'TAX_GST'
  | 'LEGAL_DOCUMENTS'
  | 'PAYROLL'
  | 'INSURANCE'
  | 'RECRUITMENT'
  | 'COMPLIANCE'
  | 'CUSTOMER_SUPPORT'
  | 'CLIENT_SUCCESS'
  | 'INVOICE_PROCESSING';

export interface DomainSpecialistAssessment {
  domain: ServiceDomain;
  specialistRole: string;
  summary: string;
  calculatorTrace: CalculatorTrace | null;
  requiresHumanSignOff: boolean;
  signOffReasons: string[];
}

export interface ClientSuccessAssessment {
  serviceRequestId: string | null;
  clientCompanyId: string | null;
  serviceDomain: ServiceDomain | null;
  slaStatus: 'on_track' | 'approaching_deadline' | 'overdue';
  missingDocuments: string[];
  alerts: string[];
  recommendedNextSteps: string[];
  monthlyValueSummary: {
    activeServiceRequests: number;
    completedDeliverables: number;
    slaComplianceLabel: string;
  };
}

/** Interrupt payload shown to the human reviewer for flagged invoices. */
export interface HumanReviewInterrupt {
  type: 'human_review';
  message: string;
  flaggedInvoices: Array<{
    invoiceId: string;
    status: string;
    reasons: string[];
    invoiceNumber: string | null;
    vendorName: string | null;
    grandTotal: number | null;
  }>;
}

/** Interrupt payload listing approval requests awaiting a human decision. */
export interface HumanApprovalInterrupt {
  type: 'human_approval';
  message: string;
  approvals: Array<{
    approvalId: string;
    invoiceId: string;
    invoiceNumber: string | null;
    vendorName: string | null;
    amountPaise: number;
    currency: string | null;
    reason: string;
    assignedRole: string;
  }>;
}

/** Reviewer decision supplied when resuming a human_review interrupt. */
export interface ReviewDecision {
  action: 'continue' | 'exclude';
  invoiceIds?: string[];
  reviewedBy: string;
  comment?: string;
}

export interface DuplicateCheckResult {
  isDuplicate: boolean;
  duplicates: DuplicateMatch[];
  warnings?: string[];
}

/** One recorded agent execution step (kept in state and persisted). */
export interface AgentStep {
  node: string;
  agent: string;
  at: string;
  summary: string;
  toolsUsed: string[];
}

export interface GraphError {
  node: string;
  agent: string;
  message: string;
  at: string;
  invoiceId?: string;
}

export interface CompanyOSResult {
  workflowType: string;
  executionId: string;
  companyId: string;
  status: 'completed';
  invoiceIds: string[];
  serviceRequestId?: string | null;
  clientCompanyId?: string | null;
  serviceDomain?: ServiceDomain | null;
  clientSuccess?: ClientSuccessAssessment | null;
  domainAssessment?: DomainSpecialistAssessment | null;
  plan: { requestType: string; steps: string[] } | null;
  extractedCount: number;
  verification: { valid: number; invalid: number; duplicate: number; excluded: number };
  financeSummary: FinanceSummary | null;
  compliance: { compliant: number; requiresApproval: number; violations: number };
  approvals: Array<{ approvalId: string; status: string; decidedBy: string | null }>;
  report: StructuredReport | null;
  reviewDecision: ReviewDecision | null;
  approvalDecisions: ApprovalDecision[];
  errors: GraphError[];
}

export type { ExtractedInvoice, VerificationResult, ComplianceResult, FinanceSummary, StructuredReport, ApprovalDecision };

