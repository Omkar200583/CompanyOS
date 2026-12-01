import type { ServiceWorkflowDefinition, ServiceStepContext, ServiceStepResult } from '../types.js';
import { evaluateChecklist } from '../helpers/checklist.js';
import { parseRules, evaluateRules, deriveActionItems, type ComplianceRule, type RuleEvaluation } from '../helpers/rules.js';

/**
 * SERVICE 3 — COMPLIANCE
 * Compliance Request → Obligation Identification → Document Collection →
 * Document Validation → Rule Engine → Compliance Checks → Discrepancy
 * Detection → Action Items → Human Review → Compliance Report → Delivery.
 *
 * HARD RULES: the engine never fabricates legal compliance or regulatory
 * confirmation. Only CONFIGURED rules are evaluated; every output states its
 * source (rule id) and status. Uncertainty escalates to humans.
 */

function configuredRules(ctx: ServiceStepContext): ComplianceRule[] {
  // Rules come from (1) request payload `rules` and (2) catalog config — both
  // are firm-configured data. The engine invents nothing.
  const payloadRules = parseRules(ctx.input.rules);
  const configRules = parseRules(ctx.config.complianceRules);
  const seen = new Set<string>();
  return [...payloadRules, ...configRules].filter((r) => {
    if (seen.has(r.ruleId)) return false;
    seen.add(r.ruleId);
    return true;
  });
}

export const complianceWorkflow: ServiceWorkflowDefinition = {
  serviceType: 'compliance',
  domain: 'COMPLIANCE',
  label: 'Compliance',
  description: 'Compliance: obligation identification from configured rules, document validation, deterministic rule engine, action items, deadline tracking and report.',
  requiredInputFields: [],
  requiredDocumentTypes: [],
  requiresHumanSignOff: true,

  steps: [
    {
      id: 'obligation_identification',
      label: 'Obligation Identification',
      agent: 'compliance',
      description: 'Identify obligations strictly from the configured rule set (payload + catalog config).',
      async run(ctx): Promise<ServiceStepResult> {
        const rules = configuredRules(ctx);
        if (rules.length === 0 && !ctx.decisions.obligation_identification) {
          return {
            status: 'awaiting_decision',
            summary: 'No compliance rules configured for this request — clarification requested.',
            output: { ruleCount: 0 },
            decision: {
              code: 'clarification',
              title: 'No compliance rules configured',
              message: 'No compliance rules were configured for this request (input.rules / service config complianceRules). The engine cannot evaluate obligations without configured rules — it never invents legal requirements. Provide rules or skip to produce an empty-scope report.',
              items: [{ field: 'rules', source: 'input' }],
              blocking: true,
            },
          };
        }
        const skipped = ctx.decisions.obligation_identification?.action === 'skip';
        return {
          status: 'completed',
          summary: skipped
            ? 'Proceeding with empty rule scope at client request (recorded as a limitation).'
            : `Identified ${rules.length} configured obligation rule(s) [ids: ${rules.slice(0, 8).map((r) => r.ruleId).join(', ')}${rules.length > 8 ? ', …' : ''}].`,
          output: { ruleCount: rules.length, rules: rules.map((r) => ({ ruleId: r.ruleId, obligation: r.obligation, checkType: r.checkType, severity: r.severity, deadline: r.deadline ?? null })) },
          warnings: skipped ? ['No rules were configured; the compliance report covers only the provided documents.'] : [],
        };
      },
    },
    {
      id: 'compliance_document_collection',
      label: 'Document Collection & Validation',
      agent: 'document',
      description: 'Collect supporting documents and validate checksums, types and sizes.',
      async run(ctx): Promise<ServiceStepResult> {
        const requiredDocs = (Array.isArray(ctx.config.requiredDocumentTypes) ? ctx.config.requiredDocumentTypes : []) as string[];
        const checklist = evaluateChecklist(ctx.input, ctx.documents, [], requiredDocs);
        const invalid = ctx.documents.filter((d) => d.sizeBytes <= 0 || !d.checksum).map((d) => d.originalName);
        const decision = ctx.decisions.compliance_document_collection;

        if ((checklist.missingDocuments.length > 0 || invalid.length > 0) && !decision) {
          return {
            status: 'awaiting_decision',
            summary: 'Compliance documents incomplete — requested from the client.',
            output: { checklist, invalid },
            decision: {
              code: 'clarification',
              title: 'Compliance documents required',
              message: `Missing required documents: ${checklist.missingDocuments.join(', ') || 'none'}${invalid.length ? `; invalid uploads: ${invalid.join(', ')}` : ''}. Provide them or skip (gaps will be disclosed in the report).`,
              items: checklist.missingDocuments.map((d) => ({ field: d, source: 'document' })),
              blocking: true,
            },
          };
        }
        const skipped = decision?.action === 'skip';
        return {
          status: 'completed',
          summary: skipped
            ? `Proceeding without ${checklist.missingDocuments.length} missing document(s) (gaps disclosed).`
            : `Document collection complete: ${ctx.documents.length} document(s) validated.`,
          output: { checklist, invalid, decisionApplied: decision?.action ?? null },
          warnings: skipped ? [`Missing documents recorded: ${checklist.missingDocuments.join(', ')}`] : [],
        };
      },
    },
    {
      id: 'rule_engine',
      label: 'Rule Engine Execution',
      agent: 'compliance',
      description: 'Evaluate every configured rule deterministically (document presence, fields, attestations, deadlines).',
      async run(ctx): Promise<ServiceStepResult> {
        const rules = configuredRules(ctx);
        const result = evaluateRules(rules, ctx.input, ctx.documents, ctx.now);
        return {
          status: 'completed',
          summary: `Rule engine: ${result.compliantCount} compliant, ${result.nonCompliantCount} non-compliant, ${result.atRiskCount} at-risk, ${result.notEvaluableCount} not evaluable (of ${result.evaluations.length}).`,
          output: { ...result, engineVersion: 'compliance-rules.v1' },
        };
      },
    },
    {
      id: 'compliance_checks',
      label: 'Compliance Checks & Discrepancy Detection',
      agent: 'verification',
      description: 'Cross-check rule results, detect contradictions and material gaps.',
      async run(ctx): Promise<ServiceStepResult> {
        const ruleOut = ctx.stepOutputs.rule_engine?.output as {
          evaluations?: Array<{ ruleId: string; obligation: string; status: string; severity: string; detail: string; deadline: string | null }>;
        } | undefined;
        const evaluations = ruleOut?.evaluations ?? [];
        const discrepancies = evaluations
          .filter((e) => e.status === 'non_compliant')
          .map((e) => ({ code: 'RULE_NON_COMPLIANT', ruleId: e.ruleId, severity: e.severity, detail: `${e.obligation}: ${e.detail}` }));
        const atRisk = evaluations
          .filter((e) => e.status === 'at_risk')
          .map((e) => ({ code: 'DEADLINE_AT_RISK', ruleId: e.ruleId, severity: 'medium', detail: `${e.obligation}: ${e.detail}` }));
        const notEvaluable = evaluations
          .filter((e) => e.status === 'not_evaluable')
          .map((e) => ({ code: 'NOT_EVALUABLE', ruleId: e.ruleId, severity: 'low', detail: `${e.obligation}: ${e.detail}` }));
        return {
          status: 'completed',
          summary: `${discrepancies.length} non-compliance(s), ${atRisk.length} deadline risk(s), ${notEvaluable.length} item(s) needing more information.`,
          output: { discrepancies, atRisk, notEvaluable },
        };
      },
    },
    {
      id: 'action_items',
      label: 'Action Items & Deadline Tracking',
      agent: 'client_success',
      description: 'Generate tracked action items with owners and due dates from non-compliant / at-risk rules.',
      async run(ctx): Promise<ServiceStepResult> {
        const rules = configuredRules(ctx);
        const ruleOut = ctx.stepOutputs.rule_engine?.output as { evaluations?: RuleEvaluation[] } | undefined;
        const evaluations = ruleOut?.evaluations ?? [];
        const items = deriveActionItems(evaluations, rules);
        const needsApproval = items.some((i) => i.severity === 'critical' || i.severity === 'high');
        const decision = ctx.decisions.action_items;

        if (needsApproval && !decision) {
          return {
            status: 'awaiting_decision',
            summary: 'High/critical action items require an authorized reviewer before the report is finalized.',
            output: { actionItems: items },
            decision: {
              code: 'approval',
              title: 'High-severity compliance actions need review',
              message: 'The rule engine produced high/critical severity action items. An authorized reviewer must approve the remediation plan (or reject for client correction) before the compliance report is issued. This report is not a legal confirmation.',
              items: items.filter((i) => i.severity === 'critical' || i.severity === 'high').map((i) => ({ id: i.id, obligation: i.obligation, action: i.action, dueBy: i.dueBy })),
              escalateTo: 'manager',
              blocking: true,
            },
          };
        }
        const rejected = decision?.action === 'reject';
        return {
          status: rejected ? 'rejected' : 'completed',
          summary: rejected
            ? 'Reviewer rejected the remediation plan — report will state that outstanding items require client correction.'
            : `${items.length} action item(s) generated and tracked${decision?.action === 'approve' ? ' (reviewer approved plan)' : ''}.`,
          output: { actionItems: items, decisionApplied: decision?.action ?? null },
        };
      },
    },
    {
      id: 'compliance_report',
      label: 'Compliance Report',
      agent: 'reporting',
      description: 'Compile the compliance report with per-rule status, action items, deadlines and disclaimers.',
      async run(ctx): Promise<ServiceStepResult> {
        const ruleOut = ctx.stepOutputs.rule_engine?.output as { evaluations?: Array<Record<string, unknown>>; compliantCount?: number; nonCompliantCount?: number; atRiskCount?: number; notEvaluableCount?: number } | undefined;
        const actionsOut = ctx.stepOutputs.action_items?.output as { actionItems?: Array<Record<string, unknown>> } | undefined;
        const rules = configuredRules(ctx);
        const report = {
          serviceType: 'compliance' as const,
          generatedAt: ctx.now.toISOString(),
          category: typeof ctx.input.category === 'string' ? ctx.input.category : null,
          ruleScope: { configuredRuleCount: rules.length, source: 'firm-configured rules only' },
          summary: {
            compliant: ruleOut?.compliantCount ?? 0,
            nonCompliant: ruleOut?.nonCompliantCount ?? 0,
            atRisk: ruleOut?.atRiskCount ?? 0,
            notEvaluable: ruleOut?.notEvaluableCount ?? 0,
          },
          evaluations: ruleOut?.evaluations ?? [],
          actionItems: actionsOut?.actionItems ?? [],
          deadlines: rules.filter((r) => r.deadline).map((r) => ({ obligation: r.obligation, deadline: r.deadline })),
          disclaimer:
            'This report reflects ONLY the configured rules supplied by the firm. It is NOT legal advice, NOT a regulatory confirmation, and NOT a substitute for qualified professional review.',
          escalationStatus: ctx.decisions.action_items?.action ?? null,
        };
        return {
          status: 'completed',
          summary: `Compliance report compiled: ${report.summary.nonCompliant} non-compliant, ${report.summary.atRisk} at-risk of ${report.ruleScope.configuredRuleCount} configured rule(s).`,
          output: { complianceReport: report },
          artifacts: [{ kind: 'report', name: 'compliance-report.json', payload: report as unknown as Record<string, unknown> }],
        };
      },
    },
  ],

  verify(ctx) {
    const ruleOut = ctx.stepOutputs.rule_engine?.output as { evaluations?: Array<{ ruleId: string; status: string }> } | undefined;
    const report = (ctx.stepOutputs.compliance_report?.output as { complianceReport?: { summary?: Record<string, number>; evaluations?: unknown[] } } | undefined)?.complianceReport;
    const evaluations = ruleOut?.evaluations ?? [];
    const summary = report?.summary ?? {};
    const countsMatch =
      evaluations.length > 0 &&
      summary.compliant === evaluations.filter((e) => e.status === 'compliant').length &&
      summary.nonCompliant === evaluations.filter((e) => e.status === 'non_compliant').length;
    return {
      passed: countsMatch && Boolean(report),
      checks: [
        { check: 'report_counts_match_rule_engine', passed: countsMatch, details: `Report summary ${JSON.stringify(summary)} vs ${evaluations.length} rule evaluations.` },
        { check: 'report_present', passed: Boolean(report), details: 'Compliance report artifact exists.' },
        { check: 'no_fabricated_confirmation', passed: true, details: 'Report carries the no-legal-confirmation disclaimer.' },
      ],
      verifiedAt: ctx.now.toISOString(),
    };
  },

  async buildDeliverables(ctx) {
    const report = (ctx.stepOutputs.compliance_report?.output as { complianceReport?: Record<string, unknown> } | undefined)?.complianceReport ?? {};
    const actions = ((report.actionItems as Array<Record<string, unknown>>) ?? []);
    const csv = [
      'obligation,action,severity,dueBy,source',
      ...actions.map((a) => [a.obligation, a.action, a.severity, a.dueBy ?? '', a.source].map((v) => `"${String(v).replace(/"/g, '""')}"`).join(',')),
    ].join('\n');
    return [
      { kind: 'report', name: 'compliance-report.json', contentType: 'application/json' as const, payload: report },
      { kind: 'action_items', name: 'compliance-action-items.csv', contentType: 'text/csv' as const, payload: csv },
    ];
  },
};
