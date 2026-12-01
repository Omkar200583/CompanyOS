import { domainSpecialistNode } from '../agents/domain-specialist.agent.js';
import { managerNode } from '../agents/manager.agent.js';
import { documentNode } from '../agents/document.agent.js';
import { verificationNode } from '../agents/verification.agent.js';
import { humanReviewNode, humanApprovalNode } from '../agents/approval.agent.js';
import { financeNode } from '../agents/finance.agent.js';
import { complianceNode } from '../agents/compliance.agent.js';
import { reportingNode } from '../agents/reporting.agent.js';
import { clientSuccessNode } from '../agents/client-success.agent.js';

/**
 * Graph node registry: each CompanyOS agent is a LangGraph node.
 */
export const graphNodes = {
  manager: managerNode,
  document: documentNode,
  verification: verificationNode,
  human_review: humanReviewNode,
  finance: financeNode,
  compliance: complianceNode,
  human_approval: humanApprovalNode,
  reporting: reportingNode,
  client_success: clientSuccessNode,
  domain_specialist: domainSpecialistNode,
} as const;

export type GraphNodeName = keyof typeof graphNodes;

export const AGENT_NODE_DESCRIPTIONS: Array<{ node: GraphNodeName; agent: string; description: string }> = [
  { node: 'manager', agent: 'Manager Agent', description: 'Understands the request, creates the workflow plan, coordinates agents and aggregates results' },
  { node: 'document', agent: 'Document Processing Agent', description: 'Reads PDFs, runs OCR for scanned invoices, extracts and normalizes invoice fields (null for missing)' },
  { node: 'verification', agent: 'Verification Agent', description: 'Deterministic field validation, arithmetic checks (integer paise), GSTIN/date checks and duplicate detection' },
  { node: 'human_review', agent: 'Approval Agent (human-in-the-loop)', description: 'Pauses the workflow for a human reviewer on duplicate/invalid invoices' },
  { node: 'finance', agent: 'Finance Agent', description: 'Decimal-safe expense/tax totals, vendor-wise and monthly summaries, budget comparison' },
  { node: 'compliance', agent: 'Compliance Agent', description: 'Screens invoices against configured policy; creates human approval requests (never legal/tax certification)' },
  { node: 'human_approval', agent: 'Approval Agent (human-in-the-loop)', description: 'Pauses the workflow until an authorized manager approves/rejects; never auto-approves' },
  { node: 'reporting', agent: 'Reporting Agent', description: 'Generates structured JSON reports and aggregates the final workflow result' },
  { node: 'client_success', agent: 'Client Success Agent', description: 'Monitors missing client documents, SLA deadlines, overdue service requests, and monthly client value summaries' },
  { node: 'domain_specialist', agent: 'Domain Specialist Agent', description: 'Executes deterministic domain calculators for Accounting, GST/Tax, Payroll, Insurance, and Recruitment with human sign-off flags' },
];

