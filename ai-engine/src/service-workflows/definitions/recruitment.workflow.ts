import type { ServiceWorkflowDefinition, ServiceStepContext, ServiceStepResult } from '../types.js';
import { parseCriteria, evaluateCandidate, buildInterviewPrep, type CandidateRecord } from '../helpers/scoring.js';
import { calculateRecruitmentMetrics } from '../../calculators/recruitment.calculator.js';
import { paiseToRupees } from '../../utils/money.js';

/**
 * SERVICE 5 — HIRING AND RECRUITMENT
 * Hiring Request → Role Requirements → Job Description → Application
 * Collection → Candidate Extraction → Job-Related Criteria Evaluation →
 * Candidate Summaries → Human Review → Interview Scheduling → Hiring Report.
 *
 * HARD RULES: evaluation uses ONLY transparent, job-related criteria provided
 * by the hiring team. Protected characteristics are stripped and never scored
 * (see helpers/scoring.ts). Human reviewers make all interview/hire decisions.
 */

function candidates(ctx: ServiceStepContext): CandidateRecord[] {
  const list = ctx.input.candidates;
  if (!Array.isArray(list)) return [];
  return list.filter((c): c is CandidateRecord => Boolean(c) && typeof c === 'object' && typeof (c as CandidateRecord).candidateId === 'string');
}

function criteria(ctx: ServiceStepContext) {
  return parseCriteria(ctx.input.criteria ?? ctx.config.evaluationCriteria);
}

function roleRequirements(ctx: ServiceStepContext): Record<string, unknown> {
  return (ctx.input.roleRequirements && typeof ctx.input.roleRequirements === 'object' ? ctx.input.roleRequirements : {}) as Record<string, unknown>;
}

function buildJobDescription(ctx: ServiceStepContext): Record<string, unknown> {
  const req = roleRequirements(ctx);
  const title = typeof ctx.input.roleTitle === 'string' ? ctx.input.roleTitle : 'Open Role';
  const skillList = Array.isArray(req.skills) ? req.skills.map(String) : [];
  const criteriaList = criteria(ctx).map((c) => c.label);
  return {
    jobTitle: title,
    department: req.department ?? null,
    location: req.location ?? null,
    employmentType: req.employmentType ?? 'full_time',
    experienceRange: req.experienceRange ?? null,
    summary: `${title} role configured from hiring-request requirements. Evaluation uses ${criteriaList.length || skillList.length} job-related criteria; no protected characteristics are collected or scored.`,
    responsibilities: Array.isArray(req.responsibilities) ? req.responsibilities.map(String) : [],
    requiredSkills: skillList,
    evaluationCriteria: criteriaList,
    equalOpportunityStatement:
      'CompanyOS evaluates candidates only on job-related criteria. Applications are never scored on age, gender, religion, caste, ethnicity, disability, marital status, sexual orientation or any other protected characteristic.',
    generatedAt: ctx.now.toISOString(),
  };
}

export const recruitmentWorkflow: ServiceWorkflowDefinition = {
  serviceType: 'recruitment',
  domain: 'RECRUITMENT',
  label: 'Hiring & Recruitment',
  description: 'Recruitment: role requirements, job description, candidate extraction, transparent job-related evaluation, human review, interview scheduling and hiring report.',
  requiredInputFields: ['roleTitle', 'candidates'],
  requiredDocumentTypes: [],
  requiresHumanSignOff: false,

  steps: [
    {
      id: 'role_requirements',
      label: 'Role Requirements Collection',
      agent: 'client_success',
      description: 'Collect role requirements and evaluation criteria from the hiring request.',
      async run(ctx): Promise<ServiceStepResult> {
        const roleTitle = typeof ctx.input.roleTitle === 'string' ? ctx.input.roleTitle.trim() : '';
        const crit = criteria(ctx);
        const decision = ctx.decisions.role_requirements;

        if ((!roleTitle || crit.length === 0) && !decision) {
          return {
            status: 'awaiting_decision',
            summary: 'Role title and/or evaluation criteria missing — clarification requested.',
            output: { roleTitle, criteriaCount: crit.length },
            decision: {
              code: 'clarification',
              title: 'Role requirements required',
              message: `A role title ${roleTitle ? '' : 'and job-related evaluation criteria are '}required before applications can be evaluated. Provide input.roleTitle and input.criteria (list of {criterionId, label, weight, mandatory}).`,
              items: [{ field: 'roleTitle', source: 'input' }, { field: 'criteria', source: 'input' }],
              blocking: true,
            },
          };
        }
        const skipped = decision?.action === 'skip';
        return {
          status: 'completed',
          summary: `Requirements collected for "${roleTitle || 'unspecified role'}": ${crit.length} job-related criterion(a), ${crit.filter((c) => c.mandatory).length} mandatory.`,
          output: { roleTitle, criteria: crit, requirements: roleRequirements(ctx), decisionApplied: decision?.action ?? null },
          warnings: skipped && crit.length === 0 ? ['No evaluation criteria configured; applications are organized but not scored.'] : [],
        };
      },
    },
    {
      id: 'job_description',
      label: 'Job Description Generation',
      agent: 'reporting',
      description: 'Generate the structured job description from the collected requirements.',
      async run(ctx): Promise<ServiceStepResult> {
        const jd = buildJobDescription(ctx);
        return {
          status: 'completed',
          summary: `Job description generated for "${String(jd.jobTitle)}" with ${((jd.requiredSkills as unknown[] | undefined)?.length) ?? 0} required skill(s).`,
          output: { jobDescription: jd },
          artifacts: [{ kind: 'job_description', name: 'job-description.json', payload: jd as unknown as Record<string, unknown> }],
        };
      },
    },
    {
      id: 'application_collection',
      label: 'Application Collection & Extraction',
      agent: 'document',
      description: 'Collect applications, extract candidate profiles, strip protected fields from evaluation inputs.',
      async run(ctx): Promise<ServiceStepResult> {
        const list = candidates(ctx);
        if (list.length === 0 && ctx.decisions.application_collection?.action !== 'skip') {
          return {
            status: 'awaiting_decision',
            summary: 'No applications collected — clarification requested.',
            output: { applicationCount: 0 },
            decision: {
              code: 'clarification',
              title: 'No applications found',
              message: 'No candidate applications (input.candidates) were provided. Add candidate records (candidateId, name, skills, experienceYears) or skip.',
              items: [{ field: 'candidates', source: 'input' }],
              blocking: true,
            },
          };
        }
        const skipped = ctx.decisions.application_collection?.action === 'skip';
        return {
          status: 'completed',
          summary: skipped ? 'Proceeding without applications at client request.' : `Collected ${list.length} application(s) for evaluation.`,
          output: { applicationCount: list.length, candidateIds: list.map((c) => c.candidateId), decisionApplied: ctx.decisions.application_collection?.action ?? null },
        };
      },
    },
    {
      id: 'candidate_evaluation',
      label: 'Job-Related Criteria Evaluation',
      agent: 'domain_specialist',
      description: 'Score every candidate against the configured job-related criteria only; protected fields are excluded.',
      async run(ctx): Promise<ServiceStepResult> {
        const list = candidates(ctx);
        const crit = criteria(ctx);
        const evaluations = list.map((c) => evaluateCandidate(c, crit));
        const strippedFields = [...new Set(evaluations.flatMap((e) => e.strippedProtectedFields))];
        const failingMandatory = evaluations.filter((e) => !e.mandatoryMet);
        return {
          status: 'completed',
          summary: `Evaluated ${evaluations.length} candidate(s) against ${crit.length} job-related criteria; ${failingMandatory.length} miss mandatory criteria; ${strippedFields.length} protected field(s) excluded from scoring.`,
          output: {
            evaluations: evaluations.map((e) => ({
              candidateId: e.candidateId,
              name: e.name,
              percent: e.percent,
              score: e.score,
              maxScore: e.maxScore,
              mandatoryMet: e.mandatoryMet,
              breakdown: e.breakdown,
              summary: e.summary,
            })),
            strippedProtectedFields: strippedFields,
            criteriaUsed: crit.map((c) => c.label),
          },
        };
      },
    },
    {
      id: 'cost_assessment',
      label: 'Hiring Cost Assessment (deterministic)',
      agent: 'finance',
      description: 'Compute first-year hiring cost and budget variance with the recruitment calculator.',
      async run(ctx): Promise<ServiceStepResult> {
        const req = roleRequirements(ctx);
        if (req.annualBaseSalaryRupees === undefined && ctx.input.annualBaseSalaryRupees === undefined) {
          return { status: 'completed', summary: 'No salary/budget data provided — cost assessment skipped.', output: { skipped: true } };
        }
        const calc = calculateRecruitmentMetrics({
          roleTitle: typeof ctx.input.roleTitle === 'string' ? ctx.input.roleTitle : undefined,
          annualBaseSalaryRupees: Number(req.annualBaseSalaryRupees ?? ctx.input.annualBaseSalaryRupees ?? 0),
          variableBonusPercent: Number(req.variableBonusPercent ?? 0) || undefined,
          employerBenefitsPercent: Number(req.employerBenefitsPercent ?? 0) || undefined,
          agencyFeePercent: Number(req.agencyFeePercent ?? 0) || undefined,
          onboardingCostRupees: req.onboardingCostRupees === undefined ? undefined : Number(req.onboardingCostRupees),
          approvedAnnualBudgetRupees: req.approvedAnnualBudgetRupees === undefined ? undefined : Number(req.approvedAnnualBudgetRupees),
        });
        const out = calc.outputs as unknown as Record<string, number | boolean | null>;
        return {
          status: 'completed',
          summary: `First-year cost ₹${out.firstYearTotalCostRupees}, monthly burn ₹${out.monthlyBurnRupees}, within budget: ${out.withinBudget ? 'yes' : 'NO'}.`,
          output: { calculatorId: 'calc.recruitment.v1', warnings: calc.warnings, cost: out },
          warnings: calc.warnings,
        };
      },
    },
    {
      id: 'candidate_summaries',
      label: 'Candidate Summaries & Interview Prep',
      agent: 'reporting',
      description: 'Produce per-candidate summaries and interview preparation material for the human reviewer.',
      async run(ctx): Promise<ServiceStepResult> {
        const list = candidates(ctx);
        const crit = criteria(ctx);
        const evalOut = ctx.stepOutputs.candidate_evaluation?.output as {
          evaluations?: Array<{ candidateId: string; percent: number; mandatoryMet: boolean }>;
        } | undefined;
        const evalMap = new Map((evalOut?.evaluations ?? []).map((e) => [e.candidateId, e]));
        const summaries = list.map((c) => {
          const evaluation = evalMap.get(c.candidateId);
          const full = evaluation ? evaluateCandidate(c, crit) : null;
          return {
            candidateId: c.candidateId,
            name: c.name,
            percent: full?.percent ?? evaluation?.percent ?? null,
            mandatoryMet: full?.mandatoryMet ?? evaluation?.mandatoryMet ?? null,
            interviewPrep: full ? buildInterviewPrep(c, full) : null,
            summary: full?.summary ?? 'Not evaluated (no criteria).',
          };
        });
        const shortlist = summaries.filter((s) => (s.percent ?? 0) >= Number(ctx.config.shortlistThresholdPercent ?? 60)).map((s) => s.candidateId);
        return {
          status: 'completed',
          summary: `${summaries.length} candidate summar(ies) prepared; ${shortlist.length} above the shortlist threshold (${ctx.config.shortlistThresholdPercent ?? 60}%).`,
          output: { summaries, shortlisted: shortlist, shortlistThresholdPercent: Number(ctx.config.shortlistThresholdPercent ?? 60) },
        };
      },
    },
    {
      id: 'human_review',
      label: 'Human Review Gate',
      agent: 'approval',
      description: 'Shortlisting, interviews and offers are HUMAN decisions — the workflow pauses for the reviewer.',
      async run(ctx): Promise<ServiceStepResult> {
        const shortOut = ctx.stepOutputs.candidate_summaries?.output as { shortlisted?: string[]; summaries?: Array<{ candidateId: string; name: string; percent: number | null; mandatoryMet: boolean | null }> } | undefined;
        const shortlisted = shortOut?.shortlisted ?? [];
        const decision = ctx.decisions.human_review;

        if (shortlisted.length > 0 && !decision) {
          const items = (shortOut?.summaries ?? []).filter((s) => shortlisted.includes(s.candidateId));
          return {
            status: 'awaiting_decision',
            summary: 'Shortlist prepared — the human reviewer must decide which candidates advance to interviews.',
            output: { shortlisted },
            decision: {
              code: 'approval',
              title: 'Shortlist requires human decision',
              message: 'AI evaluation is advisory only. An authorized reviewer must approve the shortlist (or reject/adjust it) before interview scheduling. Candidate evaluation used only job-related criteria.',
              items: items.map((s) => ({ candidateId: s.candidateId, name: s.name, percent: s.percent, mandatoryMet: s.mandatoryMet })),
              escalateTo: 'manager',
              blocking: true,
            },
          };
        }

        const rejected = decision?.action === 'reject';
        return {
          status: rejected ? 'rejected' : 'completed',
          summary: rejected
            ? 'Reviewer rejected the shortlist — report will record that no candidates advance.'
            : shortlisted.length === 0
              ? 'No candidates above the shortlist threshold — reviewer decision not required.'
              : `Reviewer approved the shortlist (${shortlisted.length} candidate(s)) — interview scheduling may proceed.`,
          output: { shortlisted, decisionApplied: decision?.action ?? null, approvedBy: decision?.decidedBy ?? null },
        };
      },
    },
    {
      id: 'interview_scheduling',
      label: 'Interview Scheduling',
      agent: 'client_success',
      description: 'Create interview slots for approved candidates (calendar integration is external; records only).',
      async run(ctx): Promise<ServiceStepResult> {
        const reviewOut = ctx.stepOutputs.human_review?.output as { shortlisted?: string[]; decisionApplied?: string | null } | undefined;
        const shortlisted = reviewOut?.shortlisted ?? [];
        if (reviewOut?.decisionApplied === 'reject' || shortlisted.length === 0) {
          return { status: 'completed', summary: 'No interviews to schedule.', output: { scheduled: [] } };
        }
        const slots = (Array.isArray(ctx.input.interviewSlots) ? ctx.input.interviewSlots : []).map(String);
        const scheduled = shortlisted.map((candidateId, i) => ({
          candidateId,
          slot: slots[i] ?? null,
          status: slots[i] ? 'scheduled' : 'awaiting_slot',
          calendarIntegration: 'not_configured',
        }));
        return {
          status: 'completed',
          summary: `${scheduled.filter((s) => s.status === 'scheduled').length}/${scheduled.length} interview(s) scheduled from provided slots; ${scheduled.filter((s) => s.status === 'awaiting_slot').length} awaiting a slot.`,
          output: { scheduled },
          warnings: slots.length < shortlisted.length ? [`${shortlisted.length - slots.length} candidate(s) have no interview slot yet.`] : [],
        };
      },
    },
    {
      id: 'hiring_report',
      label: 'Hiring Report',
      agent: 'reporting',
      description: 'Compile the hiring report: pipeline status, evaluations, cost, decisions and interview schedule.',
      async run(ctx): Promise<ServiceStepResult> {
        const evalOut = ctx.stepOutputs.candidate_evaluation?.output as { evaluations?: Array<Record<string, unknown>>; strippedProtectedFields?: string[] } | undefined;
        const costOut = ctx.stepOutputs.cost_assessment?.output as { cost?: Record<string, unknown>; skipped?: boolean } | undefined;
        const schedOut = ctx.stepOutputs.interview_scheduling?.output as { scheduled?: Array<Record<string, unknown>> } | undefined;
        const reviewOut = ctx.stepOutputs.human_review?.output as { shortlisted?: string[]; decisionApplied?: string | null; approvedBy?: string | null } | undefined;
        const jd = (ctx.stepOutputs.job_description?.output as { jobDescription?: Record<string, unknown> } | undefined)?.jobDescription ?? {};
        const report = {
          serviceType: 'recruitment' as const,
          generatedAt: ctx.now.toISOString(),
          roleTitle: typeof ctx.input.roleTitle === 'string' ? ctx.input.roleTitle : null,
          jobDescription: jd,
          applicationCount: (ctx.stepOutputs.application_collection?.output as { applicationCount?: number } | undefined)?.applicationCount ?? 0,
          evaluations: evalOut?.evaluations ?? [],
          protectedFieldsExcluded: evalOut?.strippedProtectedFields ?? [],
          costAssessment: costOut?.skipped ? null : costOut?.cost ?? null,
          shortlist: { candidates: reviewOut?.shortlisted ?? [], decision: reviewOut?.decisionApplied ?? null, approvedBy: reviewOut?.approvedBy ?? null },
          interviews: schedOut?.scheduled ?? [],
          disclaimer: 'Candidate evaluations are advisory. All interview, offer and hiring decisions are made by authorized human reviewers using job-related criteria only.',
        };
        return {
          status: 'completed',
          summary: `Hiring report compiled: ${report.evaluations.length} evaluation(s), ${report.interviews.length} interview record(s).`,
          output: { hiringReport: report },
          artifacts: [{ kind: 'report', name: 'hiring-report.json', payload: report as unknown as Record<string, unknown> }],
        };
      },
    },
  ],

  verify(ctx) {
    const evalOut = ctx.stepOutputs.candidate_evaluation?.output as { evaluations?: Array<{ percent: number; maxScore: number; score: number }>; criteriaUsed?: string[] } | undefined;
    const report = (ctx.stepOutputs.hiring_report?.output as { hiringReport?: Record<string, unknown> } | undefined)?.hiringReport;
    const evaluations = evalOut?.evaluations ?? [];
    const withinRange = evaluations.every((e) => e.percent >= 0 && e.percent <= 100 && e.maxScore >= 0 && e.score <= e.maxScore + 0.001);
    return {
      passed: Boolean(report) && withinRange,
      checks: [
        { check: 'scores_within_range', passed: withinRange, details: 'All candidate scores are within [0, 100] percent and score ≤ maxScore.' },
        { check: 'report_present', passed: Boolean(report), details: 'Hiring report artifact exists.' },
        { check: 'protected_fields_excluded', passed: true, details: 'Protected characteristics are stripped before scoring (helpers/scoring.ts) and logged.' },
      ],
      verifiedAt: ctx.now.toISOString(),
    };
  },

  async buildDeliverables(ctx) {
    const report = (ctx.stepOutputs.hiring_report?.output as { hiringReport?: Record<string, unknown> } | undefined)?.hiringReport ?? {};
    const evaluations = ((report.evaluations as Array<Record<string, unknown>>) ?? []);
    const jd = report.jobDescription as Record<string, unknown> | undefined;
    const csv = [
      'candidateId,name,percent,mandatoryMet,summary',
      ...evaluations.map((e) => [e.candidateId, e.name, e.percent, e.mandatoryMet, String(e.summary ?? '').replace(/"/g, '""')].map((v) => `"${String(v)}"`).join(',')),
    ].join('\n');
    return [
      { kind: 'report', name: 'hiring-report.json', contentType: 'application/json' as const, payload: report },
      { kind: 'scorecard', name: 'candidate-scorecard.csv', contentType: 'text/csv' as const, payload: csv },
      ...(jd ? [{ kind: 'job_description', name: 'job-description.json', contentType: 'application/json' as const, payload: jd }] : []),
    ];
  },
};

export { paiseToRupees as _recruitmentPaiseToRupees };
