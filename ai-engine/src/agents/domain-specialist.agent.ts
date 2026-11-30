import { runDomainCalculator, type CalculatorTrace } from '../calculators/index.js';
import { appendAudit } from '../services/invoice.service.js';
import type { CompanyOSState, CompanyOSUpdate } from '../state/graph.state.js';
import type { DomainSpecialistAssessment, ServiceDomain } from '../state/graph.types.js';

const SPECIALIST_DOMAINS = new Set<ServiceDomain>([
  'ACCOUNTING',
  'TAX_GST',
  'PAYROLL',
  'INSURANCE',
  'RECRUITMENT',
]);

export function isSpecialistDomain(domain: ServiceDomain | null | undefined): boolean {
  return Boolean(domain && SPECIALIST_DOMAINS.has(domain));
}

function buildDomainSummary(domain: ServiceDomain, trace: CalculatorTrace | null, requestText: string): string {
  if (!trace) {
    return `Customer support & operations triage completed for request: ${requestText.slice(0, 140)}`;
  }
  const out = trace.outputs as Record<string, any>;
  switch (domain) {
    case 'ACCOUNTING':
      return `Accounting analysis: Revenue INR ${out.revenueRupees}, Gross Margin ${out.grossMarginPercent}%, Net Profit INR ${out.netProfitRupees}, Trial Balance ${out.trialBalanceBalanced ? 'Balanced' : 'Unbalanced'}.`;
    case 'TAX_GST':
      return `GST/Tax computation: Taxable INR ${out.totalTaxableRupees}, Output GST INR ${out.totalOutputGstRupees}, Eligible ITC INR ${out.eligibleItcRupees}, Net Payable INR ${out.netGstPayableRupees}.`;
    case 'PAYROLL':
      return `Payroll register: ${out.totals?.employeeCount ?? 0} employees, Gross INR ${out.totals?.totalGrossEarningsRupees ?? 0}, Deductions INR ${out.totals?.totalDeductionsRupees ?? 0}, Net Payout INR ${out.totals?.totalNetPayoutRupees ?? 0}.`;
    case 'INSURANCE':
      return `Insurance claim assessment: Claimed INR ${out.claimedAmountRupees}, Assessed Loss INR ${out.assessedLossRupees}, Net Admissible Settlement INR ${out.netAdmissibleSettlementRupees}.`;
    case 'RECRUITMENT':
      return `Recruitment cost & scorecard: First-Year Cost INR ${out.firstYearTotalCostRupees}, Monthly Burn INR ${out.monthlyBurnRupees}, Within Budget: ${out.withinBudget ? 'Yes' : 'No'}.`;
    default:
      return `Specialist assessment completed for ${domain}.`;
  }
}

export async function domainSpecialistNode(state: CompanyOSState): Promise<CompanyOSUpdate> {
  const domain: ServiceDomain = state.serviceDomain ?? 'ACCOUNTING';
  const trace = runDomainCalculator(domain, state.domainPayload ?? {});
  const warnings = trace?.warnings ?? [];

  const signOffReasons: string[] = [...warnings];
  const requiresHumanSignOff =
    signOffReasons.length > 0 ||
    domain === 'TAX_GST' ||
    domain === 'PAYROLL' ||
    domain === 'INSURANCE';

  if (requiresHumanSignOff && signOffReasons.length === 0) {
    signOffReasons.push(`Statutory/financial domain (${domain}) requires expert reviewer sign-off prior to delivery`);
  }

  const assessment: DomainSpecialistAssessment = {
    domain,
    specialistRole: `${domain.toLowerCase()}_specialist`,
    summary: buildDomainSummary(domain, trace, state.userRequest),
    calculatorTrace: trace,
    requiresHumanSignOff,
    signOffReasons,
  };

  await appendAudit(state.companyId, {
    actorType: 'agent',
    actorId: state.userId,
    agent: 'domain_specialist',
    action: 'domain_specialist.assessed',
    resourceType: 'workflow',
    resourceId: state.executionId,
    executionId: state.executionId,
    metadata: {
      domain,
      calculatorId: trace?.calculatorId ?? null,
      calculatorHash: trace?.auditHash ?? null,
      warningsCount: warnings.length,
      requiresHumanSignOff,
    },
  });

  return {
    domainAssessment: assessment,
    history: [
      {
        node: 'domain_specialist',
        agent: 'domain_specialist',
        at: new Date().toISOString(),
        summary: assessment.summary,
        toolsUsed: trace ? [trace.calculatorId] : [],
      },
    ],
  };
}

