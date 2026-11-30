/**
 * Deterministic compliance rule engine. Rules are CONFIGURED data (never
 * invented by an LLM): each rule names an obligation, a check type and its
 * parameters. The engine only ever reports what the configured rules state.
 */

export type ComplianceCheckType = 'document_present' | 'field_present' | 'deadline_before' | 'boolean_attestation';

export interface ComplianceRule {
  ruleId: string;
  obligation: string;
  description: string;
  checkType: ComplianceCheckType;
  /** document_present: required documentType; field_present: input field; boolean_attestation: input field expected true. */
  target: string;
  /** deadline_before: ISO date the obligation must be completed before. */
  deadline?: string | null;
  severity: 'low' | 'medium' | 'high' | 'critical';
  category?: string | null;
}

export interface RuleEvaluation {
  ruleId: string;
  obligation: string;
  status: 'compliant' | 'non_compliant' | 'at_risk' | 'not_evaluable';
  severity: ComplianceRule['severity'];
  detail: string;
  deadline: string | null;
  daysRemaining: number | null;
}

export interface RuleEngineResult {
  evaluations: RuleEvaluation[];
  compliantCount: number;
  nonCompliantCount: number;
  atRiskCount: number;
  notEvaluableCount: number;
}

export function parseRules(raw: unknown): ComplianceRule[] {
  if (!Array.isArray(raw)) return [];
  const rules: ComplianceRule[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const r = item as Record<string, unknown>;
    if (typeof r.ruleId !== 'string' || typeof r.obligation !== 'string') continue;
    if (!['document_present', 'field_present', 'deadline_before', 'boolean_attestation'].includes(String(r.checkType))) continue;
    if (typeof r.target !== 'string') continue;
    rules.push({
      ruleId: r.ruleId,
      obligation: r.obligation,
      description: typeof r.description === 'string' ? r.description : '',
      checkType: r.checkType as ComplianceCheckType,
      target: r.target,
      deadline: typeof r.deadline === 'string' ? r.deadline : null,
      severity: (['low', 'medium', 'high', 'critical'] as const).includes(r.severity as 'low')
        ? (r.severity as ComplianceRule['severity'])
        : 'medium',
      category: typeof r.category === 'string' ? r.category : null,
    });
  }
  return rules;
}

function daysUntil(dateIso: string, now: Date): number | null {
  const then = new Date(dateIso);
  if (Number.isNaN(then.getTime())) return null;
  return Math.ceil((then.getTime() - now.getTime()) / (24 * 60 * 60 * 1000));
}

export function evaluateRules(
  rules: ComplianceRule[],
  input: Record<string, unknown>,
  documents: Array<{ documentType: string }>,
  now: Date,
): RuleEngineResult {
  const docTypes = new Set(documents.map((d) => d.documentType));
  const evaluations: RuleEvaluation[] = [];

  for (const rule of rules) {
    let status: RuleEvaluation['status'] = 'not_evaluable';
    let detail = '';

    switch (rule.checkType) {
      case 'document_present': {
        const present = docTypes.has(rule.target);
        status = present ? 'compliant' : 'non_compliant';
        detail = present
          ? `Required document "${rule.target}" is on file.`
          : `Required document "${rule.target}" is missing.`;
        break;
      }
      case 'field_present': {
        const v = input[rule.target];
        const present = v !== undefined && v !== null && String(v).trim() !== '';
        status = present ? 'compliant' : 'non_compliant';
        detail = present
          ? `Required field "${rule.target}" provided.`
          : `Required field "${rule.target}" is missing.`;
        break;
      }
      case 'boolean_attestation': {
        const v = input[rule.target];
        if (typeof v !== 'boolean') {
          status = 'not_evaluable';
          detail = `Attestation "${rule.target}" not provided (expected true/false).`;
        } else {
          status = v ? 'compliant' : 'non_compliant';
          detail = v ? `Attestation "${rule.target}" confirmed.` : `Attestation "${rule.target}" is false.`;
        }
        break;
      }
      case 'deadline_before': {
        const remaining = rule.deadline ? daysUntil(rule.deadline, now) : null;
        if (remaining === null) {
          status = 'not_evaluable';
          detail = 'Deadline is not configured or unparseable.';
        } else if (remaining < 0) {
          status = 'non_compliant';
          detail = `Deadline ${rule.deadline} has passed (${Math.abs(remaining)} days ago).`;
        } else if (remaining <= 14) {
          status = 'at_risk';
          detail = `Deadline ${rule.deadline} is in ${remaining} day(s) — action required soon.`;
        } else {
          status = 'compliant';
          detail = `Deadline ${rule.deadline} is in ${remaining} day(s).`;
        }
        break;
      }
    }

    evaluations.push({
      ruleId: rule.ruleId,
      obligation: rule.obligation,
      status,
      severity: rule.severity,
      detail,
      deadline: rule.deadline ?? null,
      daysRemaining: rule.deadline ? daysUntil(rule.deadline, now) : null,
    });
  }

  return {
    evaluations,
    compliantCount: evaluations.filter((e) => e.status === 'compliant').length,
    nonCompliantCount: evaluations.filter((e) => e.status === 'non_compliant').length,
    atRiskCount: evaluations.filter((e) => e.status === 'at_risk').length,
    notEvaluableCount: evaluations.filter((e) => e.status === 'not_evaluable').length,
  };
}

export interface ActionItem {
  id: string;
  obligation: string;
  action: string;
  severity: string;
  dueBy: string | null;
  source: string;
}

export function deriveActionItems(evaluations: RuleEvaluation[], rules: ComplianceRule[]): ActionItem[] {
  const ruleById = new Map(rules.map((r) => [r.ruleId, r]));
  const items: ActionItem[] = [];
  evaluations
    .filter((e) => e.status !== 'compliant')
    .forEach((e, i) => {
      const rule = ruleById.get(e.ruleId);
      const action =
        e.status === 'non_compliant'
          ? `Remediate: ${rule?.description || e.detail}`
          : e.status === 'at_risk'
            ? `Schedule completion: ${rule?.description || e.detail}`
            : `Obtain missing information for: ${rule?.description || e.detail}`;
      items.push({
        id: `action_${e.ruleId}_${i}`,
        obligation: e.obligation,
        action,
        severity: e.severity,
        dueBy: e.deadline,
        source: e.status,
      });
    });
  return items;
}
