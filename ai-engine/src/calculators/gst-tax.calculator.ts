import { round2 } from './types.js';

export interface GstLineInput {
  taxableValueRupees: number;
  gstRatePercent: number;
  isInterState?: boolean;
  itcEligible?: boolean;
  itcClaimedRupees?: number;
}

export interface GstTaxCalculatorInput {
  supplierStateCode?: string;
  recipientStateCode?: string;
  lines?: GstLineInput[];
  tdsApplicableRupees?: number;
  tdsRatePercent?: number;
  advanceTaxPaidRupees?: number;
  estimatedAnnualTaxRupees?: number;
  daysLate?: number;
}

const VALID_GST_SLABS = new Set([0, 0.25, 3, 5, 12, 18, 28]);

export function calculateGstAndTax(input: GstTaxCalculatorInput) {
  const warnings: string[] = [];
  const lines = input.lines ?? [];
  const inferredInterState =
    Boolean(input.supplierStateCode && input.recipientStateCode) &&
    input.supplierStateCode!.trim().toUpperCase() !== input.recipientStateCode!.trim().toUpperCase();

  let totalTaxableRupees = 0;
  let cgstRupees = 0;
  let sgstRupees = 0;
  let igstRupees = 0;
  let eligibleItcRupees = 0;
  let blockedItcRupees = 0;

  for (const line of lines) {
    const taxable = round2(line.taxableValueRupees ?? 0);
    const rate = Number(line.gstRatePercent ?? 18);
    if (!VALID_GST_SLABS.has(rate)) {
      warnings.push(`Non-standard GST slab ${rate}% detected`);
    }
    const interState = line.isInterState !== undefined ? Boolean(line.isInterState) : inferredInterState;
    const taxAmount = round2((taxable * rate) / 100);
    totalTaxableRupees = round2(totalTaxableRupees + taxable);

    if (interState) {
      igstRupees = round2(igstRupees + taxAmount);
    } else {
      const half = round2(taxAmount / 2);
      const otherHalf = round2(taxAmount - half);
      cgstRupees = round2(cgstRupees + half);
      sgstRupees = round2(sgstRupees + otherHalf);
    }

    const claimedItc = round2(line.itcClaimedRupees ?? 0);
    if (claimedItc > 0) {
      if (line.itcEligible === false) {
        blockedItcRupees = round2(blockedItcRupees + claimedItc);
        warnings.push(`Blocked ITC of INR ${claimedItc.toFixed(2)} excluded under Section 17(5)`);
      } else {
        eligibleItcRupees = round2(eligibleItcRupees + claimedItc);
      }
    }
  }

  const totalOutputGstRupees = round2(cgstRupees + sgstRupees + igstRupees);
  const netGstPayableRupees = round2(Math.max(0, totalOutputGstRupees - eligibleItcRupees));
  const excessItcCarryForwardRupees = round2(Math.max(0, eligibleItcRupees - totalOutputGstRupees));

  const daysLate = Math.max(0, Math.floor(Number(input.daysLate ?? 0)));
  const interestExposureRupees =
    daysLate > 0 && netGstPayableRupees > 0 ? round2((netGstPayableRupees * 0.18 * daysLate) / 365) : 0;
  if (daysLate > 0) {
    warnings.push(`Late filing by ${daysLate} days incurs estimated 18% p.a. interest of INR ${interestExposureRupees.toFixed(2)}`);
  }

  const tdsBase = round2(input.tdsApplicableRupees ?? 0);
  const tdsRate = Number(input.tdsRatePercent ?? 0);
  const tdsDeductedRupees = round2((tdsBase * tdsRate) / 100);

  const estimatedAnnualTax = round2(input.estimatedAnnualTaxRupees ?? 0);
  const advanceTaxPaid = round2(input.advanceTaxPaidRupees ?? 0);
  const advanceTaxShortfallRupees = round2(Math.max(0, estimatedAnnualTax - advanceTaxPaid));

  return {
    outputs: {
      totalTaxableRupees,
      cgstRupees,
      sgstRupees,
      igstRupees,
      totalOutputGstRupees,
      eligibleItcRupees,
      blockedItcRupees,
      netGstPayableRupees,
      excessItcCarryForwardRupees,
      interestExposureRupees,
      tdsDeductedRupees,
      advanceTaxShortfallRupees,
    },
    warnings,
  };
}
