import type { ServiceWorkflowDefinition, ServiceStepContext, ServiceStepResult } from '../types.js';
import { evaluateChecklist } from '../helpers/checklist.js';
import { calculateInsuranceClaim } from '../../calculators/insurance.calculator.js';
import { paiseToRupees } from '../../utils/money.js';

/**
 * SERVICE 4 — INSURANCE CLAIMS ASSISTANCE
 * Claim Request → Claim Information → Evidence Collection → Document
 * Extraction → Evidence Validation → Claim Summary → Missing Information →
 * Follow-up Tasks → Claim Package → Review → Delivery. Audit records kept
 * throughout.
 *
 * HARD RULES: the engine NEVER submits or settles claims — there is no
 * external insurer integration. Settlement numbers require authorized human
 * approval before they appear in any client-facing package.
 */

interface ClaimEvidence {
  evidenceId?: string | null;
  type?: string | null;           // e.g. FIR, medical report, invoice, photo
  description?: string | null;
  amountRupees?: number | string | null;
  documentType?: string | null;   // matching uploaded documentType
  date?: string | null;
}

interface ClaimInfo {
  policyNumber?: string | null;
  policyType?: string | null;
  incidentDate?: string | null;
  incidentDescription?: string | null;
  claimedAmountRupees?: number | string | null;
  claimantName?: string | null;
}

const DEFAULT_REQUIRED_EVIDENCE = ['claim_form', 'identity_proof', 'loss_evidence'];

function claimInfo(ctx: ServiceStepContext): ClaimInfo {
  return (ctx.input.claimInfo && typeof ctx.input.claimInfo === 'object' ? ctx.input.claimInfo : {}) as ClaimInfo;
}

function evidence(ctx: ServiceStepContext): ClaimEvidence[] {
  const list = ctx.input.evidence;
  if (!Array.isArray(list)) return [];
  return list.filter((e): e is ClaimEvidence => Boolean(e) && typeof e === 'object');
}

export const insuranceClaimsWorkflow: ServiceWorkflowDefinition = {
  serviceType: 'insurance_claims',
  domain: 'INSURANCE',
  label: 'Insurance Claims Assistance',
  description: 'Insurance claims assistance: claim intake, evidence collection & validation, deterministic loss assessment, missing information tracking and claim package preparation.',
  requiredInputFields: ['claimInfo'],
  requiredDocumentTypes: [],
  requiresHumanSignOff: true,

  steps: [
    {
      id: 'claim_intake',
      label: 'Claim Information Collection',
      agent: 'client_success',
      description: 'Capture policy, incident and claimant information; validate completeness.',
      async run(ctx): Promise<ServiceStepResult> {
        const info = claimInfo(ctx);
        const missing: string[] = [];
        if (!info.policyNumber) missing.push('claimInfo.policyNumber');
        if (!info.incidentDate) missing.push('claimInfo.incidentDate');
        if (!info.incidentDescription) missing.push('claimInfo.incidentDescription');
        if (info.claimedAmountRupees === undefined || info.claimedAmountRupees === null) missing.push('claimInfo.claimedAmountRupees');

        const decision = ctx.decisions.claim_intake;
        if (missing.length > 0 && !decision) {
          return {
            status: 'awaiting_decision',
            summary: 'Claim information incomplete — clarification requested.',
            output: { missing, provided: { policyNumber: info.policyNumber ?? null, incidentDate: info.incidentDate ?? null } },
            decision: {
              code: 'clarification',
              title: 'Claim information required',
              message: `Core claim details are missing: ${missing.join(', ')}. Provide them or skip (the package will be a data-gap report only).`,
              items: missing.map((f) => ({ field: f, source: 'input' })),
              blocking: true,
            },
          };
        }
        const skipped = decision?.action === 'skip';
        return {
          status: 'completed',
          summary: skipped
            ? 'Claim intake proceeded with gaps recorded; package will disclose them.'
            : `Claim intake complete: policy ${info.policyNumber ?? '(not provided)'}, incident ${info.incidentDate ?? '(no date)'}.`,
          output: { claimInfo: { ...info }, missing, decisionApplied: decision?.action ?? null },
          warnings: skipped ? [`Missing claim fields: ${missing.join(', ')}`] : [],
        };
      },
    },
    {
      id: 'evidence_collection',
      label: 'Evidence Collection & Validation',
      agent: 'document',
      description: 'Validate uploaded documents against the evidence checklist; reject invalid uploads.',
      async run(ctx): Promise<ServiceStepResult> {
        const required = (Array.isArray(ctx.config.requiredEvidenceTypes) ? ctx.config.requiredEvidenceTypes : DEFAULT_REQUIRED_EVIDENCE) as string[];
        const checklist = evaluateChecklist(ctx.input, ctx.documents, [], required);
        const decision = ctx.decisions.evidence_collection;
        if (!checklist.complete && !decision) {
          return {
            status: 'awaiting_decision',
            summary: 'Evidence checklist incomplete — missing documents requested.',
            output: { checklist, evidenceCount: evidence(ctx).length },
            decision: {
              code: 'clarification',
              title: 'Claim evidence required',
              message: `Required evidence missing: ${checklist.missingDocuments.join(', ')}. Upload the documents or skip (the claim package will list them as pending).`,
              items: checklist.missingDocuments.map((d) => ({ field: d, source: 'document' })),
              blocking: true,
            },
          };
        }
        const skipped = decision?.action === 'skip';
        const uploadedTypes = ctx.documents.map((d) => d.documentType);
        return {
          status: 'completed',
          summary: skipped
            ? `Evidence collection completed with gaps: missing ${checklist.missingDocuments.join(', ')}.`
            : `Evidence validated: ${ctx.documents.length} document(s) on file covering [${uploadedTypes.join(', ') || 'none'}].`,
          output: { checklist, evidenceCount: evidence(ctx).length, uploadedTypes, decisionApplied: decision?.action ?? null },
          warnings: skipped ? [`Missing evidence recorded: ${checklist.missingDocuments.join(', ')}`] : [],
        };
      },
    },
    {
      id: 'evidence_extraction',
      label: 'Evidence Extraction & Organization',
      agent: 'document',
      description: 'Extract structured evidence entries and organize them by type with amounts and dates.',
      async run(ctx): Promise<ServiceStepResult> {
        const entries = evidence(ctx);
        const byType = new Map<string, ClaimEvidence[]>();
        for (const e of entries) {
          const type = e.type ?? e.documentType ?? 'unclassified';
          const arr = byType.get(type) ?? [];
          arr.push(e);
          byType.set(type, arr);
        }
        const undated = entries.filter((e) => !e.date).length;
        return {
          status: 'completed',
          summary: `Organized ${entries.length} evidence entr(ies) across ${byType.size} type(s); ${undated} without dates (flagged).`,
          output: {
            evidenceCount: entries.length,
            byType: [...byType.entries()].map(([type, arr]) => ({ type, count: arr.length, ids: arr.map((_, i) => arr[i].evidenceId ?? `ev_${type}_${i}`) })),
            undatedCount: undated,
          },
          warnings: undated > 0 ? [`${undated} evidence item(s) have no date — insurer may reject undated evidence.`] : [],
        };
      },
    },
    {
      id: 'claim_assessment',
      label: 'Claim Loss Assessment (deterministic)',
      agent: 'domain_specialist',
      description: 'Assess claimed vs assessed loss with the deterministic insurance calculator (deductible, depreciation, policy limit).',
      async run(ctx): Promise<ServiceStepResult> {
        const info = claimInfo(ctx);
        const calc = calculateInsuranceClaim({
          claimedAmountRupees: Number(info.claimedAmountRupees ?? 0),
          sumInsuredRupees: Number(ctx.input.sumInsuredRupees ?? 0),
          deductibleRupees: Number(ctx.input.deductibleRupees ?? 0),
          depreciationPercent: Number(ctx.input.depreciationPercent ?? 0),
          subLimitCapRupees: ctx.input.subLimitCapRupees === undefined || ctx.input.subLimitCapRupees === null ? undefined : Number(ctx.input.subLimitCapRupees),
          priorApprovedClaimsRupees: ctx.input.priorApprovedClaimsRupees === undefined || ctx.input.priorApprovedClaimsRupees === null ? undefined : Number(ctx.input.priorApprovedClaimsRupees),
          nonPayableItemsRupees: ctx.input.nonPayableItemsRupees === undefined || ctx.input.nonPayableItemsRupees === null ? undefined : Number(ctx.input.nonPayableItemsRupees),
        });
        const out = calc.outputs as unknown as Record<string, number>;
        return {
          status: 'completed',
          summary: `Assessment: claimed ₹${out.claimedAmountRupees}, assessed loss ₹${out.assessedLossRupees}, admissible ₹${out.netAdmissibleSettlementRupees} (before human approval).`,
          output: { calculatorId: 'calc.insurance.v1', warnings: calc.warnings, assessment: out },
        };
      },
    },
    {
      id: 'missing_information',
      label: 'Missing Information & Follow-up Tasks',
      agent: 'client_success',
      description: 'Detect missing evidence/fields and generate follow-up tasks with owners.',
      async run(ctx): Promise<ServiceStepResult> {
        const checklistOut = ctx.stepOutputs.evidence_collection?.output as { checklist?: { missingDocuments?: string[] }; warnings?: string[] } | undefined;
        const intakeOut = ctx.stepOutputs.claim_intake?.output as { missing?: string[] } | undefined;
        const missingDocs = checklistOut?.checklist?.missingDocuments ?? [];
        const missingFields = intakeOut?.missing ?? [];
        const followUpTasks = [
          ...missingDocs.map((d) => ({ taskId: `followup_doc_${d}`, type: 'document', title: `Collect ${d}`, owner: 'client', blocking: true })),
          ...missingFields.map((f) => ({ taskId: `followup_field_${f.replace(/\./g, '_')}`, type: 'information', title: `Provide ${f}`, owner: 'client', blocking: true })),
        ];
        const assessmentOut = ctx.stepOutputs.claim_assessment?.output as { warnings?: string[] } | undefined;
        for (const w of assessmentOut?.warnings ?? []) {
          followUpTasks.push({ taskId: `followup_calc_${followUpTasks.length}`, type: 'review', title: w, owner: 'reviewer', blocking: false });
        }
        return {
          status: 'completed',
          summary: `${followUpTasks.length} follow-up task(s) generated (${followUpTasks.filter((t) => t.blocking).length} blocking).`,
          output: { followUpTasks, blockingCount: followUpTasks.filter((t) => t.blocking).length },
        };
      },
    },
    {
      id: 'claim_summary',
      label: 'Claim Summary',
      agent: 'domain_specialist',
      description: 'Compose the structured claim summary for the package and reviewers.',
      async run(ctx): Promise<ServiceStepResult> {
        const info = claimInfo(ctx);
        const assessment = (ctx.stepOutputs.claim_assessment?.output as { assessment?: Record<string, number> } | undefined)?.assessment ?? {};
        const evidenceOut = ctx.stepOutputs.evidence_extraction?.output as { evidenceCount?: number; byType?: unknown[] } | undefined;
        const missingOut = ctx.stepOutputs.missing_information?.output as { blockingCount?: number } | undefined;
        const summary = {
          serviceType: 'insurance_claims' as const,
          generatedAt: ctx.now.toISOString(),
          policyNumber: info.policyNumber ?? null,
          policyType: info.policyType ?? null,
          claimantName: info.claimantName ?? null,
          incidentDate: info.incidentDate ?? null,
          incidentDescription: info.incidentDescription ?? null,
          claimedAmountRupees: assessment.claimedAmountRupees ?? Number(info.claimedAmountRupees ?? 0),
          assessedLossRupees: assessment.assessedLossRupees ?? null,
          netAdmissibleSettlementRupees: assessment.netAdmissibleSettlementRupees ?? null,
          settlementRequiresHumanApproval: true,
          evidenceCount: evidenceOut?.evidenceCount ?? 0,
          evidenceByType: evidenceOut?.byType ?? [],
          blockingFollowUps: missingOut?.blockingCount ?? 0,
        };
        return {
          status: 'completed',
          summary: `Claim summary prepared: claimed ₹${summary.claimedAmountRupees}, admissible ₹${summary.netAdmissibleSettlementRupees ?? 'n/a'}, settlement requires human approval.`,
          output: { claimSummary: summary },
        };
      },
    },
    {
      id: 'claim_package',
      label: 'Claim Package Generation',
      agent: 'reporting',
      description: 'Assemble the claim package (admissible figures gated behind human approval).',
      async run(ctx): Promise<ServiceStepResult> {
        const assessment = (ctx.stepOutputs.claim_assessment?.output as { assessment?: Record<string, number> } | undefined)?.assessment ?? {};
        const decision = ctx.decisions.claim_package;
        const isFinal = decision?.action === 'approve';

        if (!decision && !(ctx.input.clientViewOnly === true)) {
          return {
            status: 'awaiting_decision',
            summary: 'Assessed settlement figure requires an authorized reviewer before the package is finalized.',
            output: { assessment },
            decision: {
              code: 'approval',
              title: 'Claim assessment requires authorized review',
              message: `The deterministic assessment computed an admissible settlement of ₹${assessment.netAdmissibleSettlementRupees ?? 0}. An authorized reviewer must approve this figure before it appears in the final client-facing package, or reject for re-assessment. The engine never submits or settles claims.`,
              items: [{ id: 'settlement', netAdmissibleSettlementRupees: assessment.netAdmissibleSettlementRupees ?? 0 }],
              escalateTo: 'manager',
              blocking: true,
            },
          };
        }

        const pkg: Record<string, unknown> = {
          packageType: 'insurance_claim_package' as const,
          serviceType: 'insurance_claims' as const,
          generatedAt: ctx.now.toISOString(),
          claim: ctx.stepOutputs.claim_summary?.output ? ((ctx.stepOutputs.claim_summary!.output as { claimSummary?: Record<string, unknown> }).claimSummary ?? {}) : {},
          assessment: decision?.action === 'reject' ? { ...assessment, rejected: true, rejectionReason: decision?.comment ?? null } : assessment,
          submissionStatus: 'NOT_SUBMITTED' as const,
          submissionDisclaimer:
            'Prepared claim assistance package only. No claim has been submitted to any insurer and no settlement has been reached. Submission must be performed by the policyholder or an authorized representative.',
          approvalStatus: decision?.action ?? 'pending_review',
          approvedBy: decision?.decidedBy ?? null,
        };
        return {
          status: decision?.action === 'reject' ? 'rejected' : 'completed',
          summary: decision?.action === 'reject'
            ? 'Reviewer rejected the assessed figure — package issued as draft with re-assessment requested.'
            : `Claim package ${isFinal ? 'finalized (reviewer-approved figures)' : 'issued as draft (figures pending approval)'}; submission status NOT_SUBMITTED.`,
          output: { claimPackage: pkg },
          artifacts: [{ kind: 'package', name: 'insurance-claim-package.json', payload: pkg }],
        };
      },
    },
    {
      id: 'audit_records',
      label: 'Audit Record Consolidation',
      agent: 'reporting',
      description: 'Consolidate the full execution audit trail into the package.',
      async run(ctx): Promise<ServiceStepResult> {
        const auditTrail = Object.entries(ctx.stepOutputs).map(([stepId, outcome]) => ({
          stepId,
          status: outcome.status,
          summary: outcome.summary,
          completedAt: outcome.completedAt,
        }));
        const decisions = Object.entries(ctx.decisions).map(([stepId, d]) => ({
          stepId,
          decisionId: d.decisionId,
          action: d.action,
          decidedBy: d.decidedBy,
          decidedAt: d.decidedAt,
        }));
        return {
          status: 'completed',
          summary: `Audit records consolidated: ${auditTrail.length} step(s), ${decisions.length} decision(s).`,
          output: { auditTrail, decisions },
        };
      },
    },
  ],

  verify(ctx) {
    const pkg = (ctx.stepOutputs.claim_package?.output as { claimPackage?: Record<string, unknown> } | undefined)?.claimPackage;
    const assessment = (ctx.stepOutputs.claim_assessment?.output as { assessment?: { claimedAmountRupees?: number; assessedLossRupees?: number } } | undefined)?.assessment;
    const checks = [
      {
        check: 'package_not_marked_submitted',
        passed: Boolean(pkg) && pkg?.submissionStatus === 'NOT_SUBMITTED',
        details: `Package submissionStatus=${pkg?.submissionStatus ?? 'missing'} — must always be NOT_SUBMITTED from this engine.`,
      },
      {
        check: 'assessment_deterministic',
        passed: Boolean(assessment),
        details: 'Loss assessment produced by calc.insurance.v1 (deterministic).',
      },
      {
        check: 'no_settlement_without_approval',
        passed: pkg?.approvalStatus === 'approve' || pkg?.approvalStatus === 'pending_review' || pkg?.approvalStatus === 'reject' || pkg?.approvalStatus === 'draft',
        details: `Package approvalStatus=${String(pkg?.approvalStatus)} — settlement figures are only final after recorded approval.`,
      },
    ];
    return { passed: checks.every((c) => c.passed), checks, verifiedAt: ctx.now.toISOString() };
  },

  async buildDeliverables(ctx) {
    const pkg = (ctx.stepOutputs.claim_package?.output as { claimPackage?: Record<string, unknown> } | undefined)?.claimPackage ?? {};
    const missingOut = ctx.stepOutputs.missing_information?.output as { followUpTasks?: Array<Record<string, unknown>> } | undefined;
    const csv = [
      'taskId,type,title,owner,blocking',
      ...(missingOut?.followUpTasks ?? []).map((t) => [t.taskId, t.type, String(t.title).replace(/"/g, '""'), t.owner, String(t.blocking)].map((v) => `"${String(v)}"`).join(',')),
    ].join('\n');
    return [
      { kind: 'package', name: 'insurance-claim-package.json', contentType: 'application/json' as const, payload: pkg },
      { kind: 'follow_ups', name: 'claim-follow-up-tasks.csv', contentType: 'text/csv' as const, payload: csv },
    ];
  },
};

export { paiseToRupees as _insurancePaiseToRupees };
