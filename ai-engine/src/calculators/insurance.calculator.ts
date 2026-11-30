import { round2 } from './types.js';

export interface InsuranceClaimInput {
  claimId?: string;
  sumInsuredRupees: number;
  priorApprovedClaimsRupees?: number;
  claimedAmountRupees: number;
  nonPayableItemsRupees?: number;
  subLimitCapRupees?: number | null;
  depreciationPercent?: number;
  salvageValueRupees?: number;
  deductibleRupees?: number;
  copayPercent?: number;
}

export function calculateInsuranceClaim(input: InsuranceClaimInput) {
  const warnings: string[] = [];
  const sumInsured = round2(input.sumInsuredRupees ?? 0);
  const priorClaims = round2(input.priorApprovedClaimsRupees ?? 0);
  const remainingCover = round2(Math.max(0, sumInsured - priorClaims));

  const claimed = round2(input.claimedAmountRupees ?? 0);
  const nonPayable = round2(input.nonPayableItemsRupees ?? 0);
  const eligibleAfterExclusions = round2(Math.max(0, claimed - nonPayable));

  const subLimit = input.subLimitCapRupees !== undefined && input.subLimitCapRupees !== null
    ? round2(input.subLimitCapRupees)
    : null;
  const cappedBySubLimit = subLimit !== null ? Math.min(eligibleAfterExclusions, subLimit) : eligibleAfterExclusions;
  if (subLimit !== null && eligibleAfterExclusions > subLimit) {
    warnings.push(`Claim capped at policy sub-limit of INR ${subLimit.toFixed(2)}`);
  }

  const depPct = Math.max(0, Math.min(100, Number(input.depreciationPercent ?? 0)));
  const depreciationRupees = round2((cappedBySubLimit * depPct) / 100);
  const salvageRupees = round2(input.salvageValueRupees ?? 0);
  const assessedLossRupees = round2(Math.max(0, cappedBySubLimit - depreciationRupees - salvageRupees));

  const deductibleRupees = round2(input.deductibleRupees ?? 0);
  const afterDeductible = round2(Math.max(0, assessedLossRupees - deductibleRupees));

  const copayPct = Math.max(0, Math.min(100, Number(input.copayPercent ?? 0)));
  const copayRupees = round2((afterDeductible * copayPct) / 100);
  const netBeforeCoverCap = round2(Math.max(0, afterDeductible - copayRupees));

  const netAdmissibleSettlementRupees = round2(Math.min(netBeforeCoverCap, remainingCover));
  const disallowedAmountRupees = round2(Math.max(0, claimed - netAdmissibleSettlementRupees));

  if (netBeforeCoverCap > remainingCover) {
    warnings.push(`Admissible amount exceeds remaining sum insured (INR ${remainingCover.toFixed(2)}); capped at cover balance`);
  }
  if (netAdmissibleSettlementRupees >= 500000) {
    warnings.push(`High-value claim settlement (INR ${netAdmissibleSettlementRupees.toFixed(2)}) requires senior underwriter sign-off`);
  }

  return {
    outputs: {
      claimId: input.claimId ?? null,
      sumInsuredRupees: sumInsured,
      remainingCoverRupees: remainingCover,
      claimedAmountRupees: claimed,
      nonPayableItemsRupees: nonPayable,
      depreciationRupees,
      salvageValueRupees: salvageRupees,
      assessedLossRupees,
      deductibleRupees,
      copayRupees,
      netAdmissibleSettlementRupees,
      disallowedAmountRupees,
    },
    warnings,
  };
}
