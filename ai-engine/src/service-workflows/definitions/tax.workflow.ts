import type { ServiceWorkflowDefinition, ServiceStepContext, ServiceStepResult, DecisionRequest } from '../types.js';
import { evaluateChecklist } from '../helpers/checklist.js';
import { calculateGstAndTax } from '../../calculators/gst-tax.calculator.js';
import { paiseToRupees } from '../../utils/money.js';
import { createHash } from 'node:crypto';

/**
 * SERVICE 2 — TAX PREPARATION
 * Tax Request → Document Collection → Extraction → Data Validation → Tax
 * Calculation → Verification → Missing Information Detection → Human Review →
 * Preparation Package → Delivery.
 *
 * HARD RULES:
 *  - The engine NEVER claims a tax return was filed. There is no filing
 *    integration; the package is a preparation package for an authorized
 *    professional.
 *  - Outputs are computed by the deterministic GST/tax calculator; the LLM is
 *    never used for arithmetic.
 *  - Human sign-off is always required before the package is marked final.
 */

interface GstLine {
  description?: string | null;
  hsnSac?: string | null;
  quantity?: number | null;
  taxableValueRupees?: number | string | null;
  gstRatePercent?: number | null;
  isInterState?: boolean;
  placeOfSupply?: string | null;
}

function gstLines(ctx: ServiceStepContext): GstLine[] {
  const lines = Array.isArray(ctx.input.gstLines) ? ctx.input.gstLines : ctx.input.lines;
  if (!Array.isArray(lines)) return [];
  return lines.filter((l): l is GstLine => Boolean(l) && typeof l === 'object');
}

function missingInfoDecision(missing: string[], docs: string[]): DecisionRequest {
  return {
    code: 'clarification',
    title: 'Tax preparation information required',
    message: `Required tax information is missing: ${missing.join(', ') || 'none'}. Missing documents: ${docs.join(', ') || 'none'}. Provide the missing data or skip to produce a data-gap report.`,
    items: [
      ...missing.map((f) => ({ field: f, source: 'input' })),
      ...docs.map((d) => ({ field: d, source: 'document' })),
    ],
    blocking: true,
  };
}

export const taxPreparationWorkflow: ServiceWorkflowDefinition = {
  serviceType: 'tax_preparation',
  domain: 'TAX_GST',
  label: 'Tax Preparation',
  description: 'GST/tax preparation: document checklist, extraction, validation, deterministic calculation, consistency checks, review and preparation package.',
  requiredInputFields: ['gstLines'],
  requiredDocumentTypes: [],
  requiresHumanSignOff: true,

  steps: [
    {
      id: 'tax_document_collection',
      label: 'Tax Document Collection',
      agent: 'document',
      description: 'Validate the request against the configured tax document checklist.',
      async run(ctx): Promise<ServiceStepResult> {
        const requiredDocs = (Array.isArray(ctx.config.requiredDocumentTypes) ? ctx.config.requiredDocumentTypes : ['sales_ledger', 'purchase_ledger']) as string[];
        const checklist = evaluateChecklist(ctx.input, ctx.documents, ['gstLines'], requiredDocs);
        const decision = ctx.decisions.tax_document_collection;

        if (!checklist.complete && !decision) {
          return {
            status: 'awaiting_decision',
            summary: 'Tax checklist incomplete — missing information requested from the client.',
            output: { checklist },
            decision: missingInfoDecision(checklist.missingFields, checklist.missingDocuments),
          };
        }

        const skipped = decision?.action === 'skip';
        return {
          status: 'completed',
          summary: skipped
            ? 'Client continued with data gaps recorded; package will list the missing items.'
            : `Tax document checklist complete (${checklist.items.filter((i) => i.present).length}/${checklist.items.length} items present).`,
          output: { checklist, decisionApplied: decision?.action ?? null },
          warnings: skipped ? [`Missing items recorded: ${[...checklist.missingFields, ...checklist.missingDocuments].join(', ')}`] : [],
        };
      },
    },
    {
      id: 'tax_extraction',
      label: 'Tax-Relevant Extraction',
      agent: 'document',
      description: 'Extract GST line items, period and taxpayer details from the request payload.',
      async run(ctx): Promise<ServiceStepResult> {
        const lines = gstLines(ctx);
        const period = typeof ctx.input.period === 'string' ? ctx.input.period : null;
        if (lines.length === 0 && ctx.decisions.tax_document_collection?.action !== 'skip') {
          return {
            status: 'awaiting_decision',
            summary: 'No GST lines were extractable — clarification requested.',
            output: { lineCount: 0 },
            decision: {
              code: 'clarification',
              title: 'No GST lines found',
              message: 'No GST line items (input.gstLines) were found in the request. Provide line items (description, HSN/SAC, taxable value, GST rate) or skip.',
              items: [{ field: 'gstLines', source: 'input' }],
              blocking: true,
            },
          };
        }
        return {
          status: 'completed',
          summary: `Extracted ${lines.length} GST line(s) for period ${period ?? 'unspecified'}.`,
          output: { lineCount: lines.length, period, taxpayerGstin: ctx.input.gstin ?? null },
        };
      },
    },
    {
      id: 'tax_validation',
      label: 'Data Validation',
      agent: 'verification',
      description: 'Validate GSTIN format, period format, line amounts and rates against supported ranges.',
      async run(ctx): Promise<ServiceStepResult> {
        const lines = gstLines(ctx);
        const issues: Array<{ code: string; detail: string; lineIndex?: number }> = [];
        const gstin = typeof ctx.input.gstin === 'string' ? ctx.input.gstin.trim().toUpperCase() : null;
        if (gstin && !/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/.test(gstin)) {
          issues.push({ code: 'INVALID_GSTIN_FORMAT', detail: `GSTIN "${gstin}" does not match the GSTIN checksum format.` });
        }
        const period = typeof ctx.input.period === 'string' ? ctx.input.period : '';
        if (period && !/^\d{4}-\d{2}$/.test(period)) {
          issues.push({ code: 'INVALID_PERIOD_FORMAT', detail: `Period "${period}" must be YYYY-MM.` });
        }
        const SUPPORTED_RATES = [0, 0.25, 3, 5, 12, 18, 28];
        lines.forEach((line, i) => {
          const taxable = Number(line.taxableValueRupees);
          if (!Number.isFinite(taxable) || taxable <= 0) issues.push({ code: 'INVALID_TAXABLE_VALUE', detail: `Line ${i}: taxable value must be a positive number.`, lineIndex: i });
          const rate = line.gstRatePercent === null || line.gstRatePercent === undefined ? NaN : Number(line.gstRatePercent);
          if (!Number.isFinite(rate) || !SUPPORTED_RATES.includes(rate)) {
            issues.push({ code: 'UNSUPPORTED_GST_RATE', detail: `Line ${i}: GST rate ${line.gstRatePercent} is not in the supported schedule [${SUPPORTED_RATES.join(', ')}].`, lineIndex: i });
          }
        });
        return {
          status: 'completed',
          summary: issues.length === 0 ? `Validated ${lines.length} line(s): no issues.` : `Validation found ${issues.length} issue(s); they are recorded and must be fixed by the client or accepted by the reviewer.`,
          output: { issues, validatedLineCount: lines.length },
        };
      },
    },
    {
      id: 'tax_calculation',
      label: 'Tax Calculation (deterministic)',
      agent: 'domain_specialist',
      description: 'Compute GST liability with the deterministic GST calculator (CGST/SGST/IGST split).',
      async run(ctx): Promise<ServiceStepResult> {
        const lines = gstLines(ctx);
        const calc = calculateGstAndTax({
          lines: lines.map((l) => ({
            taxableValueRupees: Number(l.taxableValueRupees ?? 0),
            gstRatePercent: Number(l.gstRatePercent ?? 0),
            isInterState: l.isInterState === true,
            itcEligible: undefined,
            itcClaimedRupees: undefined,
          })),
        });
        const out = calc.outputs as Record<string, unknown>;
        return {
          status: 'completed',
          summary: `GST computed: taxable ₹${out.totalTaxableRupees}, output GST ₹${out.totalOutputGstRupees}, eligible ITC ₹${out.eligibleItcRupees}, net payable ₹${out.netGstPayableRupees}.`,
          output: { calculatorId: 'calc.tax_gst.v1', warnings: calc.warnings, calculation: out },
        };
      },
    },
    {
      id: 'tax_consistency_check',
      label: 'Calculation Consistency Check',
      agent: 'verification',
      description: 'Independently recompute totals and cross-check the calculator output (never trust one computation alone).',
      async run(ctx): Promise<ServiceStepResult> {
        const lines = gstLines(ctx);
        const calcOut = (ctx.stepOutputs.tax_calculation?.output as { calculation?: Record<string, number> } | undefined)?.calculation;
        if (!calcOut) {
          return { status: 'failed', summary: 'Consistency check cannot run: tax_calculation output missing.', output: {} };
        }
        // Independent recompute with integer paise.
        let taxablePaise = 0;
        let outputGstPaise = 0;
        for (const l of lines) {
          const taxable = Math.round(Number(l.taxableValueRupees ?? 0) * 100);
          const rate = Number(l.gstRatePercent ?? 0);
          taxablePaise += taxable;
          outputGstPaise += Math.round((taxable * rate) / 100);
        }
        const calcTaxablePaise = Math.round(Number(calcOut.totalTaxableRupees ?? 0) * 100);
        const calcGstPaise = Math.round(Number(calcOut.totalOutputGstRupees ?? 0) * 100);
        const taxableMatches = taxablePaise === calcTaxablePaise;
        const gstMatches = outputGstPaise === calcGstPaise;
        return {
          status: 'completed',
          summary: `Independent recompute: taxable ${taxablePaise}p vs calculator ${calcTaxablePaise}p (${taxableMatches ? 'match' : 'MISMATCH'}); GST ${outputGstPaise}p vs ${calcGstPaise}p (${gstMatches ? 'match' : 'MISMATCH'}).`,
          output: {
            taxableMatches,
            gstMatches,
            recomputed: { taxablePaise, outputGstPaise },
            calculator: { taxablePaise: calcTaxablePaise, outputGstPaise: calcGstPaise },
          },
          warnings: taxableMatches && gstMatches ? [] : ['Calculator output and independent recompute disagree — package flagged for reviewer attention.'],
        };
      },
    },
    {
      id: 'missing_information_review',
      label: 'Missing Information Detection',
      agent: 'client_success',
      description: 'Re-check checklist + validation issues; decide whether the package can proceed to review.',
      async run(ctx): Promise<ServiceStepResult> {
        const validation = ctx.stepOutputs.tax_validation?.output as { issues?: Array<{ code: string }> } | undefined;
        const consistency = ctx.stepOutputs.tax_consistency_check?.output as { taxableMatches?: boolean; gstMatches?: boolean } | undefined;
        const blockers: string[] = [];
        const issueCount = validation?.issues?.length ?? 0;
        if (issueCount > 0) blockers.push(`${issueCount} validation issue(s) unresolved`);
        if (consistency?.taxableMatches === false || consistency?.gstMatches === false) blockers.push('calculation consistency mismatch');

        const decision = ctx.decisions.missing_information_review;
        if (blockers.length > 0 && !decision) {
          return {
            status: 'awaiting_decision',
            summary: 'Preparation blocked by unresolved items — reviewer decision requested (proceed with disclosures or hold).',
            output: { blockers },
            decision: {
              code: 'approval',
              title: 'Tax package has unresolved items',
              message: `The preparation package cannot be finalized automatically: ${blockers.join('; ')}. An authorized reviewer must approve proceeding with the items disclosed in the package, or reject so the client can correct the data.`,
              items: blockers.map((b, i) => ({ id: `blocker_${i}`, detail: b })),
              escalateTo: 'manager',
              blocking: true,
            },
          };
        }
        const rejected = decision?.action === 'reject';
        return {
          status: rejected ? 'rejected' : 'completed',
          summary: rejected
            ? 'Reviewer rejected proceeding with unresolved items — package not finalized; client correction requested.'
            : blockers.length === 0
              ? 'No missing information: package may proceed to professional review.'
              : `Reviewer approved proceeding with disclosed items (${blockers.join('; ')}).`,
          output: { blockers, decisionApplied: decision?.action ?? null },
        };
      },
    },
    {
      id: 'tax_package',
      label: 'Preparation Package',
      agent: 'reporting',
      description: 'Assemble the tax preparation package (NOT a filed return): computation, disclosures, review checklist.',
      async run(ctx): Promise<ServiceStepResult> {
        const calcOut = (ctx.stepOutputs.tax_calculation?.output as { calculation?: Record<string, unknown> } | undefined)?.calculation ?? {};
        const checklist = (ctx.stepOutputs.tax_document_collection?.output as { checklist?: Record<string, unknown> } | undefined)?.checklist ?? {};
        const validation = ctx.stepOutputs.tax_validation?.output as { issues?: unknown[] } | undefined;
        const package_ = {
          packageType: 'tax_preparation_package' as const,
          serviceType: 'tax_preparation' as const,
          period: ctx.input.period ?? null,
          taxpayerGstin: ctx.input.gstin ?? null,
          generatedAt: ctx.now.toISOString(),
          computation: calcOut,
          documentsChecklist: checklist,
          validationIssues: validation?.issues ?? [],
          filingStatus: 'NOT_FILED' as const,
          filingDisclaimer:
            'This is a PREPARATION PACKAGE only. No tax return has been filed. Filing must be performed by an authorized professional with verified credentials. AI outputs are not authoritative tax advice.',
          reviewRequired: true,
        };
        return {
          status: 'completed',
          summary: 'Tax preparation package assembled; filing status NOT_FILED; authorized review required before any filing decision.',
          output: { taxPackage: package_ },
          artifacts: [{ kind: 'package', name: 'tax-preparation-package.json', payload: package_ as unknown as Record<string, unknown> }],
        };
      },
    },
  ],

  verify(ctx) {
    const checks = [];
    const consistency = ctx.stepOutputs.tax_consistency_check?.output as { taxableMatches?: boolean; gstMatches?: boolean } | undefined;
    const pkg = (ctx.stepOutputs.tax_package?.output as { taxPackage?: Record<string, unknown> } | undefined)?.taxPackage;
    checks.push({
      check: 'calculation_consistency',
      passed: consistency?.taxableMatches !== false && consistency?.gstMatches !== false,
      details: 'Calculator output equals the independent paise-level recompute.',
    });
    checks.push({
      check: 'package_not_marked_filed',
      passed: Boolean(pkg) && pkg?.filingStatus === 'NOT_FILED',
      details: `Package filingStatus=${pkg?.filingStatus ?? 'missing'} — must always be NOT_FILED from this engine.`,
    });
    checks.push({
      check: 'human_review_required',
      passed: Boolean(pkg?.reviewRequired),
      details: 'Package explicitly requires authorized human review.',
    });
    return { passed: checks.every((c) => c.passed), checks, verifiedAt: ctx.now.toISOString() };
  },

  async buildDeliverables(ctx) {
    const pkg = (ctx.stepOutputs.tax_package?.output as { taxPackage?: Record<string, unknown> } | undefined)?.taxPackage ?? {};
    const calcOut = (ctx.stepOutputs.tax_calculation?.output as { calculation?: Record<string, number> } | undefined)?.calculation ?? {};
    const csv = [
      'section,metric,value',
      `computation,totalTaxableRupees,${calcOut.totalTaxableRupees ?? 0}`,
      `computation,totalOutputGstRupees,${calcOut.totalOutputGstRupees ?? 0}`,
      `computation,eligibleItcRupees,${calcOut.eligibleItcRupees ?? 0}`,
      `computation,netGstPayableRupees,${calcOut.netGstPayableRupees ?? 0}`,
      `status,filingStatus,NOT_FILED`,
    ].join('\n');
    return [
      { kind: 'package', name: 'tax-preparation-package.json', contentType: 'application/json' as const, payload: pkg },
      { kind: 'summary', name: 'tax-computation-summary.csv', contentType: 'text/csv' as const, payload: csv },
    ];
  },
};

/** Package audit hash (used by the runner when persisting deliverables). */
export function taxPackageHash(payload: unknown): string {
  return createHash('sha256').update(JSON.stringify(payload)).digest('hex');
}

export { paiseToRupees as _taxPaiseToRupees };
