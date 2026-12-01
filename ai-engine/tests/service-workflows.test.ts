import { describe, it, expect } from 'vitest';
import request from 'supertest';
import { app, auth, newCompany } from './helpers.js';

/**
 * A2 service-specific autonomous workflow tests (engine side).
 * Every suite drives a REAL service workflow through the engine HTTP API:
 * start → deterministic steps → decision pauses → resume → deliverables.
 */

function serviceRequest(companyId: string, body: Record<string, unknown>, wait = true) {
  return request(app)
    .post(`/api/v1/workflows/service${wait ? '?wait=true' : ''}`)
    .set(auth())
    .send({ companyId, userId: 'service-test-user', ...body });
}

async function resume(executionId: string, companyId: string, body: Record<string, unknown>) {
  return request(app)
    .post(`/api/v1/workflows/${executionId}/resume`)
    .set(auth())
    .send({ companyId, ...body });
}

async function detail(executionId: string, companyId: string) {
  const response = await request(app)
    .get(`/api/v1/workflows/service/${executionId}?companyId=${companyId}`)
    .set(auth());
  expect(response.status).toBe(200);
  return response.body.execution;
}

describe('Bookkeeping service workflow', () => {
  const transactions = [
    { date: '2026-11-02', description: 'Swiggy office lunch', amountRupees: 1450.5, direction: 'debit', counterparty: 'Swiggy' },
    { date: '2026-11-03', description: 'Airtel broadband bill', amountRupees: 1999, direction: 'debit', counterparty: 'Airtel' },
    { date: '2026-11-05', description: 'Client payment INV-204', amountRupees: 250000, direction: 'credit', counterparty: 'Acme Corp', reference: 'INV-204' },
    { date: '2026-11-02', description: 'Swiggy office lunch', amountRupees: 1450.5, direction: 'debit', counterparty: 'Swiggy' },
  ];
  const statementLines = [
    { date: '2026-11-03', description: 'AIRTEL BILL PAY', amountRupees: 1999, direction: 'debit' },
    { date: '2026-11-05', description: 'NEFT ACME CORP', amountRupees: 250000, direction: 'credit', reference: 'INV-204' },
    { date: '2026-11-06', description: 'Unknown credit', amountRupees: 5000, direction: 'credit' },
  ];

  it('executes end-to-end: classification, duplicate detection, totals, reconciliation, deliverables', async () => {
    const companyId = newCompany();
    const start = await serviceRequest(companyId, {
      serviceType: 'bookkeeping',
      input: { transactions, bankStatementLines: statementLines, periodLabel: 'November 2026' },
      config: { discrepancyApprovalThreshold: 10 },
    });
    expect([200, 202]).toContain(start.status);
    expect(start.body.status).toBe('completed');
    const executionId = start.body.executionId;

    const execution = await detail(executionId, companyId);
    expect(execution.status).toBe('completed');
    expect(execution.steps.length).toBe(8);
    for (const step of execution.steps) {
      expect(['completed', 'skipped']).toContain(step.status);
    }

    // Classification step: rule-based categories + duplicate marking.
    const classification = execution.steps.find((s: { stepId: string }) => s.stepId === 'classify_transactions');
    expect(classification.output.classifications.length).toBe(4);
    expect(classification.output.uncategorizedCount).toBe(0);

    // Duplicate detection: content hash marks the repeated Swiggy transaction.
    const extraction = execution.steps.find((s: { stepId: string }) => s.stepId === 'extract_transactions');
    expect(extraction.output.duplicateCount).toBe(1);
    expect(extraction.output.invalidRows.length).toBe(0);

    // Totals: duplicate excluded, integer-paise exact.
    const totals = execution.steps.find((s: { stepId: string }) => s.stepId === 'compute_totals').output.totals;
    expect(totals.transactionCount).toBe(3);
    expect(totals.totalDebitPaise).toBe(199900 + 145050);
    expect(totals.totalCreditPaise).toBe(25000000);

    // Reconciliation: reference + amount/date matching.
    const recon = execution.steps.find((s: { stepId: string }) => s.stepId === 'reconcile').output;
    expect(recon.matchedCount).toBe(2);
    expect(recon.unmatchedLedger.length).toBe(1);
    expect(recon.unmatchedStatement.length).toBe(1);
    expect(recon.varianceRupees).toBe(-499551.5); // ledger debit missing on statement + unmatched statement credit

    // Verification passed and deliverables generated.
    expect(execution.verification.passed).toBe(true);
    expect(execution.deliverables.length).toBe(2);
    const jsonDeliverable = execution.deliverables.find((d: { name: string }) => d.name === 'bookkeeping-report.json');
    expect(jsonDeliverable.auditHash).toBeTruthy();
    const payload = execution.result;
    expect(payload.stepsCompleted).toBe(execution.steps.length);
    expect(payload.humanSignOffRequired).toBe(false);
  });

  it('pauses for reviewer approval when discrepancies exceed the threshold, resumes after approval', async () => {
    const companyId = newCompany();
    const noisyTransactions = [
      ...transactions,
      { date: '2026-11-07', description: 'Mystery debit one', amountRupees: 100, direction: 'debit' },
      { date: '2026-11-08', description: 'Mystery debit two', amountRupees: 200, direction: 'debit' },
      { date: '2026-11-09', description: 'Mystery debit three', amountRupees: 300, direction: 'debit' },
      { date: '2026-11-10', description: 'Mystery debit four', amountRupees: 400, direction: 'debit' },
    ];
    const start = await serviceRequest(companyId, {
      serviceType: 'bookkeeping',
      input: { transactions: noisyTransactions, bankStatementLines: statementLines },
      config: { discrepancyApprovalThreshold: 2 },
    });
    expect([200, 202]).toContain(start.status);
    expect(start.body.status).toBe('waiting_for_input');
    expect(start.body.interrupt.type).toBe('service_decision');
    expect(start.body.interrupt.code).toBe('approval');

    const executionId = start.body.executionId;
    const decisionId = start.body.interrupt.decisionId;

    // Reject must be rejected? No: approve/reject are both valid; approve continues.
    const resumeResponse = await resume(executionId, companyId, {
      type: 'service_decision',
      action: 'approve',
      decidedBy: 'manager-1',
      comment: 'Discrepancies acknowledged; continue with exception tracking.',
    });
    expect([200, 202]).toContain(resumeResponse.status);
    expect(resumeResponse.body.status).toBe('completed');

    const execution = await detail(executionId, companyId);
    const decision = execution.decisions.find((d: { decisionId: string }) => d.decisionId === decisionId);
    expect(decision.action).toBe('approve');
    expect(decision.decidedBy).toBe('manager-1');
    const discrepancies = execution.steps.find((s: { stepId: string }) => s.stepId === 'detect_discrepancies');
    expect(discrepancies.output.decisionApplied).toBe('approve');
    expect(execution.verification.passed).toBe(true);
  });

  it('pauses for clarification when transactions are missing, resumes with provided data', async () => {
    const companyId = newCompany();
    const start = await serviceRequest(companyId, { serviceType: 'bookkeeping', input: {} });
    expect(start.body.status).toBe('waiting_for_input');
    expect(start.body.interrupt.code).toBe('clarification');

    const executionId = start.body.executionId;
    const decisionId = start.body.interrupt.decisionId;

    const resumeResponse = await resume(executionId, companyId, {
      type: 'service_decision',
      action: 'provide',
      decidedBy: 'client-user-1',
      data: { transactions: transactions.slice(0, 2) },
    });
    expect([200, 202]).toContain(resumeResponse.status);
    expect(resumeResponse.body.status).toBe('completed');

    const execution = await detail(executionId, companyId);
    expect(execution.decisions.find((d: { decisionId: string }) => d.decisionId === decisionId).action).toBe('provide');
    const extraction = execution.steps.find((s: { stepId: string }) => s.stepId === 'extract_transactions');
    expect(extraction.output.identifiedCount).toBe(2);
  });

  it('rejects invalid decision actions instead of guessing', async () => {
    const companyId = newCompany();
    const start = await serviceRequest(companyId, { serviceType: 'bookkeeping', input: {} });
    const executionId = start.body.executionId;
    const wrongType = await resume(executionId, companyId, {
      type: 'service_decision',
      action: 'approve',
      decidedBy: 'client-user-1',
    });
    // The engine surfaces the invalid decision as a failed execution (no fake success).
    expect(wrongType.status).toBe(200);
    expect(wrongType.body.status).toBe('failed');
    const execution = await detail(executionId, companyId);
    expect(execution.status).toBe('failed');
    expect(execution.errors.length).toBeGreaterThan(0);
  });
});

describe('Tax preparation service workflow', () => {
  const gstInput = {
    period: '2026-11',
    gstin: '27AAAPZ1234C1ZV',
    gstLines: [
      { description: 'Consulting services', taxableValueRupees: 250000, gstRatePercent: 18, isInterState: false },
      { description: 'Inter-state supply', taxableValueRupees: 100000, gstRatePercent: 18, isInterState: true },
    ],
  };

  it('computes GST deterministically, keeps filingStatus NOT_FILED and requires review', async () => {
    const companyId = newCompany();
    const start = await serviceRequest(companyId, { serviceType: 'tax_preparation', input: gstInput, config: { requiredDocumentTypes: [] } });
    expect(start.body.status).toBe('completed');

    const execution = await detail(start.body.executionId, companyId);
    const calc = execution.steps.find((s: { stepId: string }) => s.stepId === 'tax_calculation').output.calculation;
    expect(calc.totalTaxableRupees).toBe(350000);
    expect(calc.totalOutputGstRupees).toBe(63000);

    const consistency = execution.steps.find((s: { stepId: string }) => s.stepId === 'tax_consistency_check').output;
    expect(consistency.taxableMatches).toBe(true);
    expect(consistency.gstMatches).toBe(true);

    const pkg = execution.steps.find((s: { stepId: string }) => s.stepId === 'tax_package').output.taxPackage;
    expect(pkg.filingStatus).toBe('NOT_FILED');
    expect(pkg.reviewRequired).toBe(true);

    expect(execution.verification.passed).toBe(true);
    expect(execution.result.humanSignOffRequired).toBe(true);
    expect(execution.deliverables.length).toBe(2);
  });

  it('records unsupported GST rates as validation issues and requires reviewer approval', async () => {
    const companyId = newCompany();
    const start = await serviceRequest(companyId, {
      serviceType: 'tax_preparation',
      input: { ...gstInput, gstLines: [{ taxableValueRupees: 50000, gstRatePercent: 9 }] },
      config: { requiredDocumentTypes: [] },
    });
    expect(start.body.status).toBe('waiting_for_input');
    expect(start.body.interrupt.code).toBe('approval');

    const execution = await detail(start.body.executionId, companyId);
    const validation = execution.steps.find((s: { stepId: string }) => s.stepId === 'tax_validation').output;
    expect(validation.issues.some((i: { code: string }) => i.code === 'UNSUPPORTED_GST_RATE')).toBe(true);

    const resumeResponse = await resume(start.body.executionId, companyId, {
      type: 'service_decision',
      action: 'reject',
      decidedBy: 'manager-1',
      comment: 'Fix the GST rate and resubmit.',
    });
    expect(resumeResponse.body.status).toBe('completed');
    const finalExecution = await detail(start.body.executionId, companyId);
    const reviewStep = finalExecution.steps.find((s: { stepId: string }) => s.stepId === 'missing_information_review');
    expect(reviewStep.status).toBe('rejected');
    // The package is still assembled as a rejected draft; verification passes because
    // the package correctly records NOT_FILED + review required.
    const pkg = finalExecution.steps.find((s: { stepId: string }) => s.stepId === 'tax_package');
    expect(pkg.status).toBe('completed');
    expect(pkg.output.taxPackage.filingStatus).toBe('NOT_FILED');
    expect(finalExecution.verification.passed).toBe(true);
  });
});

describe('Compliance service workflow', () => {
  const rules = [
    { ruleId: 'R1', obligation: 'Fire safety certificate renewed', description: 'Certificate must be on file', checkType: 'document_present', target: 'fire_safety_certificate', severity: 'high' },
    { ruleId: 'R2', obligation: 'GST registration active', description: 'GSTIN must be provided', checkType: 'field_present', target: 'gstin', severity: 'critical' },
    { ruleId: 'R3', obligation: 'Annual return acknowledgement', description: 'Attestation required', checkType: 'boolean_attestation', target: 'annualReturnFiled', severity: 'medium' },
    { ruleId: 'R4', obligation: 'Data protection review', description: 'Due before year end', checkType: 'deadline_before', target: 'data_protection', deadline: '2020-01-01', severity: 'medium' },
  ];

  it('evaluates configured rules deterministically and produces action items', async () => {
    const companyId = newCompany();
    const start = await serviceRequest(companyId, {
      serviceType: 'compliance',
      input: { rules, gstin: '27AAAPZ1234C1ZV', annualReturnFiled: true },
      documents: [{ documentId: 'd1', originalName: 'fire.pdf', mimeType: 'application/pdf', sizeBytes: 1024, checksum: 'chk', documentType: 'fire_safety_certificate' }],
    });
    expect(start.body.status).toBe('completed');

    const execution = await detail(start.body.executionId, companyId);
    const ruleEngine = execution.steps.find((s: { stepId: string }) => s.stepId === 'rule_engine').output;
    expect(ruleEngine.compliantCount).toBe(3);
    expect(ruleEngine.nonCompliantCount).toBe(1); // expired deadline
    expect(ruleEngine.notEvaluableCount).toBe(0);

    const actions = execution.steps.find((s: { stepId: string }) => s.stepId === 'action_items').output.actionItems;
    expect(actions.length).toBeGreaterThanOrEqual(1);
    expect(actions[0].source).toBe('non_compliant');

    const report = execution.steps.find((s: { stepId: string }) => s.stepId === 'compliance_report').output.complianceReport;
    expect(report.disclaimer).toContain('NOT legal advice');
    expect(execution.verification.passed).toBe(true);
  });

  it('pauses for reviewer approval when critical items are non-compliant', async () => {
    const companyId = newCompany();
    const start = await serviceRequest(companyId, {
      serviceType: 'compliance',
      input: { rules: [rules[1]] }, // critical rule, no gstin → non_compliant
    });
    expect(start.body.status).toBe('waiting_for_input');
    expect(start.body.interrupt.code).toBe('approval');

    const resumeResponse = await resume(start.body.executionId, companyId, {
      type: 'service_decision',
      action: 'approve',
      decidedBy: 'compliance-lead',
      comment: 'Remediation plan accepted.',
    });
    expect(resumeResponse.body.status).toBe('completed');
    const execution = await detail(start.body.executionId, companyId);
    expect(execution.verification.passed).toBe(true);
  });

  it('pauses when no rules are configured instead of inventing obligations', async () => {
    const companyId = newCompany();
    const start = await serviceRequest(companyId, { serviceType: 'compliance', input: {} });
    expect(start.body.status).toBe('waiting_for_input');
    expect(start.body.interrupt.code).toBe('clarification');
    expect(start.body.interrupt.message).toContain('never invents legal requirements');
  });
});

describe('Insurance claims service workflow', () => {
  const claimInput = {
    claimInfo: {
      policyNumber: 'POL-9911',
      policyType: 'property',
      incidentDate: '2026-11-01',
      incidentDescription: 'Water damage in warehouse B',
      claimedAmountRupees: 500000,
      claimantName: 'Acme Corp',
    },
    sumInsuredRupees: 1000000,
    deductibleRupees: 10000,
    evidence: [
      { evidenceId: 'ev1', type: 'loss_evidence', description: 'Photos of damage', date: '2026-11-01' },
    ],
  };
  const documents = [
    { documentId: 'd1', originalName: 'claim-form.pdf', mimeType: 'application/pdf', sizeBytes: 2048, checksum: 'chk1', documentType: 'claim_form' },
    { documentId: 'd2', originalName: 'id.pdf', mimeType: 'application/pdf', sizeBytes: 2048, checksum: 'chk2', documentType: 'identity_proof' },
    { documentId: 'd3', originalName: 'photos.pdf', mimeType: 'application/pdf', sizeBytes: 2048, checksum: 'chk3', documentType: 'loss_evidence' },
  ];

  it('assesses the loss deterministically and keeps submissionStatus NOT_SUBMITTED behind approval', async () => {
    const companyId = newCompany();
    const start = await serviceRequest(companyId, { serviceType: 'insurance_claims', input: claimInput, documents });
    expect(start.body.status).toBe('waiting_for_input');
    expect(start.body.interrupt.code).toBe('approval');

    const execution = await detail(start.body.executionId, companyId);
    const assessment = execution.steps.find((s: { stepId: string }) => s.stepId === 'claim_assessment').output.assessment;
    expect(assessment.claimedAmountRupees).toBe(500000);
    expect(assessment.assessedLossRupees).toBe(500000);
    expect(assessment.deductibleRupees).toBe(10000);
    expect(assessment.netAdmissibleSettlementRupees).toBe(490000);

    const resumeResponse = await resume(start.body.executionId, companyId, {
      type: 'service_decision',
      action: 'approve',
      decidedBy: 'senior-underwriter',
    });
    expect(resumeResponse.body.status).toBe('completed');
    const finalExecution = await detail(start.body.executionId, companyId);
    const pkg = finalExecution.steps.find((s: { stepId: string }) => s.stepId === 'claim_package').output.claimPackage;
    expect(pkg.submissionStatus).toBe('NOT_SUBMITTED');
    expect(pkg.approvalStatus).toBe('approve');
    expect(finalExecution.verification.passed).toBe(true);
  });
});

describe('Recruitment service workflow', () => {
  const criteria = [
    { criterionId: 'c1', label: 'TypeScript', weight: 40, mandatory: true },
    { criterionId: 'c2', label: 'LangGraph', weight: 30, mandatory: false },
    { criterionId: 'c3', label: 'Experience', weight: 30, mandatory: false },
  ];
  const candidates = [
    { candidateId: 'cand-1', name: 'A. Candidate', skills: ['typescript', 'langgraph'], experienceYears: 5, age: 34, gender: 'female' },
    { candidateId: 'cand-2', name: 'B. Candidate', skills: ['python'], experienceYears: 2 },
  ];
  const input = { roleTitle: 'AI Engineer', criteria, candidates, roleRequirements: { annualBaseSalaryRupees: 2400000, approvedAnnualBudgetRupees: 3000000 } };

  it('evaluates job-related criteria only, strips protected fields, and pauses for the shortlist decision', async () => {
    const companyId = newCompany();
    const start = await serviceRequest(companyId, { serviceType: 'recruitment', input });
    expect(start.body.status).toBe('waiting_for_input');
    expect(start.body.interrupt.code).toBe('approval');

    const execution = await detail(start.body.executionId, companyId);
    const evaluation = execution.steps.find((s: { stepId: string }) => s.stepId === 'candidate_evaluation').output;
    expect(evaluation.strippedProtectedFields).toEqual(expect.arrayContaining(['age', 'gender']));
    expect(evaluation.criteriaUsed).toEqual(['TypeScript', 'LangGraph', 'Experience']);
    const cand1 = evaluation.evaluations.find((e: { candidateId: string }) => e.candidateId === 'cand-1');
    expect(cand1.percent).toBeGreaterThan(80);
    const cand2 = evaluation.evaluations.find((e: { candidateId: string }) => e.candidateId === 'cand-2');
    expect(cand2.mandatoryMet).toBe(false);

    const resumeResponse = await resume(start.body.executionId, companyId, {
      type: 'service_decision',
      action: 'approve',
      decidedBy: 'hiring-manager',
    });
    expect(resumeResponse.body.status).toBe('completed');
    const finalExecution = await detail(start.body.executionId, companyId);
    const report = finalExecution.steps.find((s: { stepId: string }) => s.stepId === 'hiring_report').output.hiringReport;
    expect(report.protectedFieldsExcluded.length).toBeGreaterThan(0);
    expect(report.disclaimer).toContain('job-related criteria only');
    expect(finalExecution.verification.passed).toBe(true);
  });
});

describe('Customer support service workflow', () => {
  const knowledgeBase = [
    { articleId: 'kb-1', title: 'Reset your password', keywords: ['password', 'reset', 'login'], resolution: 'Use the Forgot Password link on the login page; a reset email arrives within 5 minutes.' },
  ];

  it('auto-resolves routine tickets from the knowledge base and closes them', async () => {
    const companyId = newCompany();
    const start = await serviceRequest(companyId, {
      serviceType: 'customer_support',
      input: { subject: 'Cannot login to portal', message: 'I forgot my password and need to reset it', knowledgeBase },
      config: { slaHours: 8 },
    });
    expect(start.body.status).toBe('completed');

    const execution = await detail(start.body.executionId, companyId);
    const classification = execution.steps.find((s: { stepId: string }) => s.stepId === 'ticket_classification').output.classification;
    expect(classification.category).toBe('technical');
    const resolution = execution.steps.find((s: { stepId: string }) => s.stepId === 'resolution').output.plan;
    expect(resolution.action).toBe('auto_resolve');
    const closure = execution.steps.find((s: { stepId: string }) => s.stepId === 'ticket_closure').output.supportSummary;
    expect(closure.closureStatus).toBe('resolved');
    expect(execution.verification.passed).toBe(true);
  });

  it('always escalates billing tickets to a human', async () => {
    const companyId = newCompany();
    const start = await serviceRequest(companyId, {
      serviceType: 'customer_support',
      input: { subject: 'Refund required for double charge', message: 'Invoice duplicate, need refund on my payment', knowledgeBase },
    });
    expect(start.body.status).toBe('waiting_for_input');
    expect(start.body.interrupt.code).toBe('approval');
    expect(start.body.interrupt.escalateTo).toBe('support_staff');

    const resumeResponse = await resume(start.body.executionId, companyId, {
      type: 'service_decision',
      action: 'approve',
      decidedBy: 'support-staff-1',
    });
    expect(resumeResponse.body.status).toBe('completed');
    const execution = await detail(start.body.executionId, companyId);
    const closure = execution.steps.find((s: { stepId: string }) => s.stepId === 'ticket_closure').output.supportSummary;
    expect(closure.closureStatus).toBe('resolved');
    const verification = execution.verification;
    expect(verification.checks.find((c: { check: string }) => c.check === 'billing_never_auto_resolved').passed).toBe(true);
  });
});

describe('Financial reporting service workflow', () => {
  const dataset = [
    { date: '2026-11-02', vendorName: 'Vendor A', totalRupees: 10000, taxRupees: 1800, status: 'approved' },
    { date: '2026-11-15', vendorName: 'Vendor B', totalRupees: 5000, taxRupees: 900, status: 'verified' },
    { date: '2026-11-16', vendorName: 'Vendor C', totalRupees: 2000, taxRupees: 360, status: 'rejected' },
  ];

  it('produces a verified report with deterministic totals over the dataset', async () => {
    const companyId = newCompany();
    const start = await serviceRequest(companyId, { serviceType: 'financial_reporting', input: { reportType: 'expenses', dataset } });
    expect(start.body.status).toBe('completed');

    const execution = await detail(start.body.executionId, companyId);
    const totals = execution.steps.find((s: { stepId: string }) => s.stepId === 'financial_calculations').output;
    expect(totals.includedRowCount).toBe(2); // rejected row excluded
    expect(totals.totals.grandTotalPaise).toBe(1500000);
    expect(totals.totals.taxTotalPaise).toBe(270000);
    const verification = execution.steps.find((s: { stepId: string }) => s.stepId === 'metric_verification').output;
    expect(verification.grandMatches).toBe(true);
    expect(verification.taxMatches).toBe(true);
    const report = execution.steps.find((s: { stepId: string }) => s.stepId === 'report_generation').output.financialReport;
    expect(report.metricVerification.passed).toBe(true);
    expect(execution.verification.passed).toBe(true);
    expect(execution.deliverables.length).toBe(2);
  });

  it('rejects unsupported report types with a clarification pause', async () => {
    const companyId = newCompany();
    const start = await serviceRequest(companyId, { serviceType: 'financial_reporting', input: { reportType: 'horoscope' } });
    expect(start.body.status).toBe('waiting_for_input');
    expect(start.body.interrupt.code).toBe('clarification');
    expect(start.body.interrupt.message).toContain('supported');
  });
});

describe('Service workflow catalog & tenant isolation', () => {
  it('lists all eight A2 service workflows with their real steps', async () => {
    const response = await request(app).get('/api/v1/workflows/services').set(auth());
    expect(response.status).toBe(200);
    const services = response.body.services;
    expect(services.map((s: { serviceType: string }) => s.serviceType).sort()).toEqual(
      ['bookkeeping', 'compliance', 'customer_support', 'financial_reporting', 'insurance_claims', 'invoice_processing', 'recruitment', 'tax_preparation'].sort(),
    );
    const bookkeeping = services.find((s: { serviceType: string }) => s.serviceType === 'bookkeeping');
    expect(bookkeeping.steps.length).toBe(8);
    expect(bookkeeping.steps.map((s: { id: string }) => s.id)).toContain('reconcile');
  });

  it('enforces tenant isolation on service execution detail', async () => {
    const companyA = newCompany();
    const companyB = newCompany();
    const start = await serviceRequest(companyA, {
      serviceType: 'bookkeeping',
      input: { transactions: [{ date: '2026-11-02', description: 'x', amountRupees: 10, direction: 'debit' }] },
    });
    expect(start.body.status).toBe('completed');

    const crossFetch = await request(app)
      .get(`/api/v1/workflows/service/${start.body.executionId}?companyId=${companyB}`)
      .set(auth());
    expect(crossFetch.status).toBe(404);

    const crossResume = await request(app)
      .post(`/api/v1/workflows/${start.body.executionId}/resume`)
      .set(auth())
      .send({ companyId: companyB, type: 'service_decision', action: 'approve', decidedBy: 'attacker' });
    expect([404, 409]).toContain(crossResume.status);
  });

  it('rejects unknown service types', async () => {
    const companyId = newCompany();
    const response = await serviceRequest(companyId, { serviceType: 'astrology', input: {} });
    expect(response.status).toBe(400);
  });
});
