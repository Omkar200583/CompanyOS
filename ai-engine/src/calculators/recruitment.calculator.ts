import { round2 } from './types.js';

export interface CandidateScoreInput {
  candidateId: string;
  candidateName: string;
  technicalScore: number;
  experienceScore: number;
  communicationScore: number;
  expectedCtcRupees: number;
}

export interface RecruitmentCalculatorInput {
  roleTitle?: string;
  annualBaseSalaryRupees: number;
  variableBonusPercent?: number;
  employerBenefitsPercent?: number;
  agencyFeePercent?: number;
  onboardingCostRupees?: number;
  approvedAnnualBudgetRupees?: number;
  weights?: {
    technical?: number;
    experience?: number;
    communication?: number;
  };
  candidates?: CandidateScoreInput[];
}

export function calculateRecruitmentMetrics(input: RecruitmentCalculatorInput) {
  const warnings: string[] = [];
  const base = round2(input.annualBaseSalaryRupees ?? 0);
  const variableRupees = round2((base * Number(input.variableBonusPercent ?? 0)) / 100);
  const benefitsRupees = round2((base * Number(input.employerBenefitsPercent ?? 12)) / 100);
  const agencyFeeRupees = round2((base * Number(input.agencyFeePercent ?? 0)) / 100);
  const onboardingRupees = round2(input.onboardingCostRupees ?? 0);

  const firstYearTotalCostRupees = round2(base + variableRupees + benefitsRupees + agencyFeeRupees + onboardingRupees);
  const recurringAnnualCostRupees = round2(base + variableRupees + benefitsRupees);
  const monthlyBurnRupees = round2(recurringAnnualCostRupees / 12);

  const budget = input.approvedAnnualBudgetRupees !== undefined ? round2(input.approvedAnnualBudgetRupees) : null;
  const budgetVarianceRupees = budget !== null ? round2(budget - firstYearTotalCostRupees) : null;
  const withinBudget = budgetVarianceRupees !== null ? budgetVarianceRupees >= 0 : true;

  if (!withinBudget && budgetVarianceRupees !== null) {
    warnings.push(`First-year hiring cost exceeds approved budget by INR ${Math.abs(budgetVarianceRupees).toFixed(2)}`);
  }

  const wTech = Number(input.weights?.technical ?? 0.5);
  const wExp = Number(input.weights?.experience ?? 0.3);
  const wComm = Number(input.weights?.communication ?? 0.2);
  const wSum = wTech + wExp + wComm || 1;

  const rankedCandidates = (input.candidates ?? [])
    .map((c) => {
      const weightedScore = round2(
        ((Number(c.technicalScore || 0) * wTech +
          Number(c.experienceScore || 0) * wExp +
          Number(c.communicationScore || 0) * wComm) /
          wSum),
      );
      return {
        candidateId: c.candidateId,
        candidateName: c.candidateName,
        weightedScore,
        expectedCtcRupees: round2(c.expectedCtcRupees ?? 0),
        withinRoleBase: Number(c.expectedCtcRupees ?? 0) <= base,
      };
    })
    .sort((a, b) => b.weightedScore - a.weightedScore);

  return {
    outputs: {
      roleTitle: input.roleTitle ?? null,
      annualBaseSalaryRupees: base,
      variableBonusRupees: variableRupees,
      employerBenefitsRupees: benefitsRupees,
      agencyFeeRupees,
      onboardingCostRupees: onboardingRupees,
      firstYearTotalCostRupees,
      recurringAnnualCostRupees,
      monthlyBurnRupees,
      approvedAnnualBudgetRupees: budget,
      budgetVarianceRupees,
      withinBudget,
      rankedCandidates,
    },
    warnings,
  };
}
