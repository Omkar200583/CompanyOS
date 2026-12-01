/**
 * Transparent, job-related candidate evaluation for the recruitment workflow.
 *
 * HARD SAFEGUARD: candidate evaluation uses ONLY the configured, job-related
 * criteria supplied by the hiring team. Protected characteristics (age, gender,
 * religion, caste, ethnicity, disability, marital/family status, sexual
 * orientation and similar fields) are NEVER evaluated: if they appear in a
 * candidate record they are stripped, logged as rejected inputs, and never
 * influence scoring.
 */

export interface EvaluationCriterion {
  criterionId: string;
  label: string;
  /** normalised 0..100 expected level; e.g. must-have skill with weight. */
  weight: number;
  mandatory: boolean;
}

export interface CandidateRecord {
  candidateId: string;
  name: string;
  email?: string | null;
  roleTitle?: string | null;
  experienceYears?: number | null;
  skills?: string[];
  education?: string | null;
  certifications?: string[];
  noticePeriodDays?: number | null;
  expectedSalaryPaise?: number | null;
  answers?: Record<string, unknown>;
  metadata?: Record<string, unknown>;
}

export interface CandidateEvaluation {
  candidateId: string;
  name: string;
  score: number;
  maxScore: number;
  percent: number;
  mandatoryMet: boolean;
  breakdown: Array<{ criterionId: string; label: string; earned: number; possible: number; evidence: string }>;
  strippedProtectedFields: string[];
  summary: string;
}

/** Fields that must never influence evaluation. */
export const PROTECTED_FIELD_PATTERNS: RegExp[] = [
  /age/i, /dob|date.*birth|birth.*date/i, /gender|sex/i, /religion|caste|creed/i,
  /ethnic|race/i, /disab/i, /marital|married/i, /pregnan/i, /orientation/i,
  /mother.tongue/i, /nationality/i, /photo/i,
];

const PROTECTED_VALUES = new Set([
  'age', 'date_of_birth', 'dob', 'gender', 'sex', 'religion', 'caste', 'ethnicity', 'race',
  'disability', 'marital_status', 'sexual_orientation', 'nationality', 'mother_tongue', 'photo',
]);

export function stripProtectedFields(candidate: CandidateRecord): { clean: CandidateRecord; stripped: string[] } {
  const stripped: string[] = [];
  const clean: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(candidate)) {
    if (PROTECTED_FIELD_PATTERNS.some((p) => p.test(key))) {
      stripped.push(key);
      continue;
    }
    if (key === 'metadata' && value && typeof value === 'object') {
      const cleanMeta: Record<string, unknown> = {};
      for (const [mk, mv] of Object.entries(value as Record<string, unknown>)) {
        if (PROTECTED_VALUES.has(mk.toLowerCase()) || PROTECTED_FIELD_PATTERNS.some((p) => p.test(mk))) {
          stripped.push(`metadata.${mk}`);
          continue;
        }
        cleanMeta[mk] = mv;
      }
      clean[key] = cleanMeta;
      continue;
    }
    if (key === 'answers' && value && typeof value === 'object') {
      const cleanAnswers: Record<string, unknown> = {};
      for (const [ak, av] of Object.entries(value as Record<string, unknown>)) {
        if (PROTECTED_VALUES.has(ak.toLowerCase()) || PROTECTED_FIELD_PATTERNS.some((p) => p.test(ak))) {
          stripped.push(`answers.${ak}`);
          continue;
        }
        cleanAnswers[ak] = av;
      }
      clean[key] = cleanAnswers;
      continue;
    }
    clean[key] = value;
  }
  return { clean: clean as unknown as CandidateRecord, stripped: [...new Set(stripped)] };
}

export function parseCriteria(raw: unknown): EvaluationCriterion[] {
  if (!Array.isArray(raw)) return [];
  const out: EvaluationCriterion[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const c = item as Record<string, unknown>;
    if (typeof c.criterionId !== 'string' || typeof c.label !== 'string') continue;
    const weight = Math.max(0, Math.min(100, Math.round(Number(c.weight) || 0)));
    out.push({
      criterionId: c.criterionId,
      label: c.label,
      weight,
      mandatory: c.mandatory === true,
    });
  }
  return out;
}

function skillMatch(skills: string[] | undefined, criterionLabel: string): { earned: number; evidence: string } {
  const list = (skills ?? []).map((s) => s.toLowerCase().trim());
  const needle = criterionLabel.toLowerCase().trim();
  if (!needle) return { earned: 0, evidence: 'No criterion label' };
  const direct = list.find((s) => s === needle);
  if (direct) return { earned: 1, evidence: `Skill "${criterionLabel}" listed explicitly` };
  const partial = list.find((s) => s.includes(needle) || needle.includes(s));
  if (partial) return { earned: 0.8, evidence: `Skill "${partial}" partially matches "${criterionLabel}"` };
  return { earned: 0, evidence: `No evidence of "${criterionLabel}" in listed skills` };
}

/**
 * Score a candidate against job-related criteria only.
 * Each criterion contributes weight points; mandatory criteria that score 0
 * fail the candidate regardless of total (transparent rule, applied evenly).
 */
export function evaluateCandidate(
  candidate: CandidateRecord,
  criteria: EvaluationCriterion[],
): CandidateEvaluation {
  const { clean, stripped } = stripProtectedFields(candidate);
  const breakdown: CandidateEvaluation['breakdown'] = [];
  let earnedTotal = 0;
  let possibleTotal = 0;
  let mandatoryMet = true;

  for (const criterion of criteria) {
    possibleTotal += criterion.weight;
    let ratio = 0;
    let evidence = '';

    // Skill criteria match against candidate skills; experience criteria against
    // years; custom criteria against structured answers keyed by criterionId.
    if (/experience|years/i.test(criterion.label) && typeof clean.experienceYears === 'number') {
      const required = Number(clean.answers?.[`${criterion.criterionId}__min`] ?? 0) || undefined;
      ratio = required ? Math.min(1, clean.experienceYears / required) : (clean.experienceYears > 0 ? 1 : 0);
      evidence = `${clean.experienceYears} year(s) experience`;
    } else if (clean.answers && criterion.criterionId in (clean.answers as Record<string, unknown>)) {
      const answer = (clean.answers as Record<string, unknown>)[criterion.criterionId];
      const numeric = Number(answer);
      if (Number.isFinite(numeric)) {
        ratio = Math.max(0, Math.min(1, numeric / 100));
        evidence = `Self-assessed ${numeric}/100 for "${criterion.label}"`;
      } else if (typeof answer === 'string' && answer.trim()) {
        ratio = 0.5;
        evidence = `Stated: "${answer.trim().slice(0, 80)}"`;
      }
    } else {
      const skill = skillMatch(clean.skills ?? [], criterion.label);
      ratio = skill.earned;
      evidence = skill.evidence;
    }

    const earned = Math.round(criterion.weight * ratio * 100) / 100;
    earnedTotal += earned;
    if (criterion.mandatory && ratio === 0) mandatoryMet = false;
    breakdown.push({ criterionId: criterion.criterionId, label: criterion.label, earned, possible: criterion.weight, evidence });
  }

  const percent = possibleTotal > 0 ? Math.round((earnedTotal / possibleTotal) * 1000) / 10 : 0;
  const summary = mandatoryMet
    ? `${clean.name}: ${percent}% match against ${criteria.length} job-related criteria${stripped.length ? ` (${stripped.length} protected field(s) excluded from evaluation)` : ''}.`
    : `${clean.name}: does not meet at least one mandatory criterion (${criteria.filter((c) => c.mandatory).map((c) => c.label).join(', ')}). ${percent}% partial match.`;

  return {
    candidateId: clean.candidateId,
    name: clean.name,
    score: Math.round(earnedTotal * 100) / 100,
    maxScore: possibleTotal,
    percent,
    mandatoryMet,
    breakdown,
    strippedProtectedFields: stripped,
    summary,
  };
}

/** Deterministic interview-prep pack for shortlisted candidates. */
export function buildInterviewPrep(candidate: CandidateRecord, evaluation: CandidateEvaluation): Record<string, unknown> {
  const weak = evaluation.breakdown.filter((b) => b.earned < b.possible).slice(0, 3);
  return {
    candidateId: candidate.candidateId,
    candidateName: candidate.name,
    focusAreas: weak.map((b) => ({ criterion: b.label, evidence: b.evidence })),
    suggestedQuestions: weak.map(
      (b) => `Ask ${candidate.name} to describe concrete experience with "${b.label}" (evaluation evidence: ${b.evidence}).`,
    ),
    strengths: evaluation.breakdown.filter((b) => b.earned >= b.possible && b.possible > 0).map((b) => b.label),
    mandatoryStatus: evaluation.mandatoryMet ? 'meets_mandatory_criteria' : 'missing_mandatory_criteria',
  };
}
