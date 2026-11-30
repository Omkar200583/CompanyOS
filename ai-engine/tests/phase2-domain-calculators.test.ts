import { describe, it, expect } from 'vitest';
import {
  calculateAccountingMetrics,
  calculateGstAndTax,
  calculatePayrollRegister,
  calculateInsuranceClaim,
  calculateRecruitmentMetrics,
  runDomainCalculator,
} from '../src/calculators/index.js';
import { buildCompanyOSGraph } from '../src/graph/companyos.graph.js';

describe('Phase 2 Deterministic Domain Calculators & Specialist Graph Routing', () => {
  it('computes exact accounting margins, ratios, and trial balance reconciliation', () => {
    const res = calculateAccountingMetrics({
      revenueRupees: 1000000,
      cogsRupees: 400000,
      operatingExpensesRupees: 250000,
      currentAssetsRupees: 500000,
      inventoryRupees: 100000,
      currentLiabilitiesRupees: 250000,
      priorPeriodRevenueRupees: 800000,
      ledgerEntries: [
        { accountName: 'Cash', debitRupees: 500000 },
        { accountName: 'Capital', creditRupees: 500000 },
      ],
    });
    expect(res.outputs.grossProfitRupees).toBe(600000);
    expect(res.outputs.grossMarginPercent).toBe(60);
    expect(res.outputs.netProfitRupees).toBe(350000);
    expect(res.outputs.netMarginPercent).toBe(35);
    expect(res.outputs.currentRatio).toBe(2);
    expect(res.outputs.quickRatio).toBe(1.6);
    expect(res.outputs.revenueGrowthPercent).toBe(25);
    expect(res.outputs.trialBalanceBalanced).toBe(true);
    expect(res.warnings).toHaveLength(0);
  });

  it('computes intra-state CGST/SGST, inter-state IGST, blocked ITC, and late interest', () => {
    const res = calculateGstAndTax({
      supplierStateCode: 'MH',
      recipientStateCode: 'MH',
      daysLate: 10,
      lines: [
        { taxableValueRupees: 100000, gstRatePercent: 18, itcEligible: true, itcClaimedRupees: 5000 },
        { taxableValueRupees: 50000, gstRatePercent: 18, isInterState: true, itcEligible: false, itcClaimedRupees: 2000 },
      ],
    });
    expect(res.outputs.cgstRupees).toBe(9000);
    expect(res.outputs.sgstRupees).toBe(9000);
    expect(res.outputs.igstRupees).toBe(9000);
    expect(res.outputs.eligibleItcRupees).toBe(5000);
    expect(res.outputs.blockedItcRupees).toBe(2000);
    expect(res.outputs.netGstPayableRupees).toBe(22000);
    expect(res.outputs.interestExposureRupees).toBeGreaterThan(0);
  });

  it('computes payroll register statutory EPF, ESI, PT, and net payout deterministically', () => {
    const res = calculatePayrollRegister({
      payPeriod: '2026-11',
      employees: [
        { employeeId: 'E1', employeeName: 'Asha', monthlyCtcRupees: 20000, overtimeHours: 0 },
        { employeeId: 'E2', employeeName: 'Rohan', monthlyCtcRupees: 60000, tdsMonthlyRupees: 2500 },
      ],
    });
    expect(res.outputs.totals.employeeCount).toBe(2);
    expect(res.outputs.employees[0].employeeEsiRupees).toBe(150);
    expect(res.outputs.employees[1].employeeEpfRupees).toBe(1800);
    expect(res.outputs.totals.totalNetPayoutRupees).toBe(
      res.outputs.totals.totalGrossEarningsRupees - res.outputs.totals.totalDeductionsRupees,
    );
  });

  it('computes insurance claim admissibility with sub-limits, depreciation, deductible, and co-pay', () => {
    const res = calculateInsuranceClaim({
      claimId: 'CLM-101',
      sumInsuredRupees: 1000000,
      claimedAmountRupees: 200000,
      nonPayableItemsRupees: 20000,
      subLimitCapRupees: 150000,
      depreciationPercent: 10,
      deductibleRupees: 5000,
      copayPercent: 10,
    });
    expect(res.outputs.assessedLossRupees).toBe(135000);
    expect(res.outputs.netAdmissibleSettlementRupees).toBe(117000);
    expect(res.warnings.length).toBeGreaterThan(0);
  });

  it('computes recruitment first-year cost, budget variance, and weighted candidate ranking', () => {
    const res = calculateRecruitmentMetrics({
      roleTitle: 'Senior Backend Engineer',
      annualBaseSalaryRupees: 1800000,
      variableBonusPercent: 10,
      employerBenefitsPercent: 12,
      agencyFeePercent: 8,
      onboardingCostRupees: 25000,
      approvedAnnualBudgetRupees: 2500000,
      candidates: [
        { candidateId: 'C1', candidateName: 'Devika', technicalScore: 92, experienceScore: 85, communicationScore: 88, expectedCtcRupees: 1750000 },
        { candidateId: 'C2', candidateName: 'Kabir', technicalScore: 78, experienceScore: 90, communicationScore: 80, expectedCtcRupees: 1900000 },
      ],
    });
    expect(res.outputs.firstYearTotalCostRupees).toBe(2365000);
    expect(res.outputs.withinBudget).toBe(true);
    expect(res.outputs.rankedCandidates[0].candidateId).toBe('C1');
  });

  it('produces identical SHA-256 audit hashes across repeated calculator invocations', () => {
    const trace1 = runDomainCalculator('ACCOUNTING', { revenueRupees: 500000, cogsRupees: 200000 });
    const trace2 = runDomainCalculator('ACCOUNTING', { cogsRupees: 200000, revenueRupees: 500000 });
    expect(trace1?.auditHash).toBe(trace2?.auditHash);
  });

  it('routes TAX_GST service engagements through manager -> domain_specialist -> client_success -> reporting', async () => {
    const graph = buildCompanyOSGraph();
    const finalState = await graph.invoke({
      executionId: 'exec-phase2-gst',
      companyId: 'firm-1',
      userId: 'user-1',
      workflowType: 'agent_task',
      userRequest: 'Compute Q3 GST filing and ITC summary',
      requestedAgent: 'domain_specialist',
      serviceDomain: 'TAX_GST',
      serviceRequestId: 'sr-gst-1',
      clientCompanyId: 'client-1',
      domainPayload: {
        supplierStateCode: 'MH',
        recipientStateCode: 'KA',
        lines: [{ taxableValueRupees: 200000, gstRatePercent: 18, itcEligible: true, itcClaimedRupees: 10000 }],
      },
    });

    const visited = finalState.history.map((h) => h.node);
    expect(visited).toEqual(['manager', 'domain_specialist', 'client_success', 'reporting']);
    expect(finalState.domainAssessment?.calculatorTrace?.calculatorId).toBe('calc.tax_gst.v1');
    expect((finalState.domainAssessment?.calculatorTrace?.outputs as any).igstRupees).toBe(36000);
    expect((finalState.domainAssessment?.calculatorTrace?.outputs as any).netGstPayableRupees).toBe(26000);
    expect(finalState.domainAssessment?.requiresHumanSignOff).toBe(true);
  });
});

