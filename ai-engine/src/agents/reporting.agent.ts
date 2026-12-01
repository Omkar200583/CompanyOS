import { createTools } from '../tools/index.js';
import { appendAudit, listPendingApprovals } from '../services/invoice.service.js';
import { isLLMConfigured } from '../config/env.js';
import { invokeText } from '../services/llm.service.js';
import { REPORTING_NARRATIVE_SYSTEM_PROMPT, buildReportingNarrativeUserPrompt } from '../prompts/reporting.prompt.js';
import { formatINR } from '../utils/money.js';
import type { CompanyOSState, CompanyOSUpdate } from '../state/graph.state.js';
import type { StructuredReport } from '../tools/report-generation.tool.js';
import type { CompanyOSResult } from '../state/graph.types.js';

/**
 * AGENT 7 — REPORTING AGENT
 * Generates the structured JSON report, attaches the deterministic finance
 * summary and compliance results, records agent execution history and
 * aggregates the final workflow result.
 */
export async function reportingNode(state: CompanyOSState): Promise<CompanyOSUpdate> {
  if (!state.plan?.steps.includes('reporting')) return {};

  const tools = createTools({ companyId: state.companyId, userId: state.userId, executionId: state.executionId });

  let report: StructuredReport | null = null;

  if (state.workflowType === 'monthly_report') {
    const res = await tools.generateFinancialReport.invoke({
      reportType: 'monthly',
      month: state.month ?? undefined,
    });
    if (res.ok) report = res.data;
    const expensesRes = await tools.generateFinancialReport.invoke({
      reportType: 'expenses',
      month: state.month ?? undefined,
    });
    if (expensesRes.ok) {
      report = {
        ...(report ?? expensesRes.data),
        data: { ...(report?.data ?? {}), expenses: expensesRes.data.data },
      } as StructuredReport;
    }
  } else if (state.workflowType === 'invoice_processing') {
    const res = await tools.generateFinancialReport.invoke({
      reportType: 'invoice_summary',
      invoiceIds: state.invoiceIds,
    });
    if (res.ok) report = res.data;
  } else {
    const res = state.invoiceIds.length
      ? await tools.generateFinancialReport.invoke({ reportType: 'invoice_summary', invoiceIds: state.invoiceIds })
      : await tools.generateFinancialReport.invoke({ reportType: 'invoice_summary' });
    if (res.ok) report = res.data;
  }

  if (!report) {
    return {
      errors: [
        { node: 'reporting', agent: 'reporting', message: 'Report generation failed', at: new Date().toISOString() },
      ],
    };
  }

  const approvals = await listPendingApprovals(state.companyId, state.executionId);
  const enriched = {
    ...(report.data as Record<string, unknown>),
    financeSummary: state.financeSummary,
    clientSuccess: state.clientSuccess,
    compliance: Object.values(state.complianceResults).map((c) => ({
      invoiceId: c.invoiceId,
      compliant: c.compliant,
      requiresApproval: c.requiresApproval,
      violations: c.violations,
      warnings: c.warnings,
      requiredActions: c.requiredActions,
    })),
    approvals: state.approvalDecisions.map((d) => ({ ...d })),
    pendingApprovals: approvals.map((a) => ({ approvalId: a.approvalId, invoiceId: a.invoiceId, status: a.status })),
    reviewDecision: state.reviewDecision,
  };

  const finalReport: StructuredReport = { ...report, data: enriched };

  let narrative: string | null = null;
  if (isLLMConfigured()) {
    narrative = await invokeText(REPORTING_NARRATIVE_SYSTEM_PROMPT, buildReportingNarrativeUserPrompt(JSON.stringify({
      totals: state.financeSummary?.totals,
      invoiceCount: state.financeSummary?.invoiceCount ?? finalReport.invoiceCount,
      approvals: state.approvalDecisions,
    })));
  }

  await appendAudit(state.companyId, {
    actorType: 'agent',
    actorId: state.userId,
    agent: 'reporting',
    action: 'workflow.report_generated',
    resourceType: 'report',
    resourceId: finalReport.reportId,
    executionId: state.executionId,
    metadata: { reportType: finalReport.reportType, invoiceCount: finalReport.invoiceCount },
  });

  const summaryText = state.financeSummary
    ? `Totals: ${formatINR(state.financeSummary.totals.grandTotalPaise)} across ${state.financeSummary.invoiceCount} invoice(s)`
    : `${finalReport.invoiceCount} invoice(s) in report`;

  return {
    report: { ...finalReport, data: { ...enriched, narrative } },
    history: [
      {
        node: 'reporting',
        agent: 'reporting',
        at: new Date().toISOString(),
        summary: `Generated ${finalReport.reportType} report (${finalReport.reportId.slice(0, 8)}); ${summaryText}`,
        toolsUsed: ['generate_financial_report'],
      },
    ],
  };
}

/** Final aggregation used by the workflow service (Manager's aggregate step). */
export function aggregateResult(state: CompanyOSState, status: 'completed'): CompanyOSResult {
  return {
    workflowType: state.workflowType,
    executionId: state.executionId,
    companyId: state.companyId,
    status,
    invoiceIds: state.invoiceIds,
    serviceRequestId: state.serviceRequestId ?? null,
    clientCompanyId: state.clientCompanyId ?? null,
    serviceDomain: state.serviceDomain ?? null,
    clientSuccess: state.clientSuccess ?? null,
    domainAssessment: state.domainAssessment ?? null,
    plan: state.plan ? { requestType: state.plan.requestType, steps: state.plan.steps } : null,
    extractedCount: Object.keys(state.extractedInvoices).length,
    verification: {
      valid: Object.values(state.verificationResults).filter((r) => r.status === 'valid').length,
      invalid: Object.values(state.verificationResults).filter((r) => r.status === 'invalid').length,
      duplicate: Object.values(state.verificationResults).filter((r) => r.status === 'duplicate').length,
      excluded: state.reviewDecision?.action === 'exclude' ? (state.reviewDecision.invoiceIds?.length ?? 0) : 0,
    },
    financeSummary: state.financeSummary,
    compliance: {
      compliant: Object.values(state.complianceResults).filter((c) => c.compliant).length,
      requiresApproval: Object.values(state.complianceResults).filter((c) => c.requiresApproval).length,
      violations: Object.values(state.complianceResults).reduce((acc, c) => acc + c.violations.length, 0),
    },
    approvals: state.approvalDecisions.map((d) => ({ approvalId: d.approvalId, status: d.decision, decidedBy: d.decidedBy })),
    report: state.report,
    reviewDecision: state.reviewDecision,
    approvalDecisions: state.approvalDecisions,
    errors: state.errors,
  };
}

