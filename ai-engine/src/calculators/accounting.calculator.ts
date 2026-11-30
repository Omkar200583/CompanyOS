import { round2 } from './types.js';

export interface LedgerEntryInput {
  accountCode?: string;
  accountName: string;
  debitRupees?: number;
  creditRupees?: number;
}

export interface AccountingCalculatorInput {
  revenueRupees?: number;
  cogsRupees?: number;
  operatingExpensesRupees?: number;
  netProfitRupees?: number;
  currentAssetsRupees?: number;
  inventoryRupees?: number;
  currentLiabilitiesRupees?: number;
  priorPeriodRevenueRupees?: number;
  ledgerEntries?: LedgerEntryInput[];
}

export function calculateAccountingMetrics(input: AccountingCalculatorInput) {
  const warnings: string[] = [];
  const revenue = round2(input.revenueRupees ?? 0);
  const cogs = round2(input.cogsRupees ?? 0);
  const opex = round2(input.operatingExpensesRupees ?? 0);
  const grossProfit = round2(revenue - cogs);
  const operatingProfit = round2(grossProfit - opex);
  const netProfit = input.netProfitRupees !== undefined ? round2(input.netProfitRupees) : operatingProfit;

  const grossMarginPercent = revenue > 0 ? round2((grossProfit / revenue) * 100) : 0;
  const operatingMarginPercent = revenue > 0 ? round2((operatingProfit / revenue) * 100) : 0;
  const netMarginPercent = revenue > 0 ? round2((netProfit / revenue) * 100) : 0;

  const currentAssets = round2(input.currentAssetsRupees ?? 0);
  const inventory = round2(input.inventoryRupees ?? 0);
  const currentLiabilities = round2(input.currentLiabilitiesRupees ?? 0);
  const workingCapitalRupees = round2(currentAssets - currentLiabilities);
  const currentRatio = currentLiabilities > 0 ? round2(currentAssets / currentLiabilities) : null;
  const quickRatio = currentLiabilities > 0 ? round2(Math.max(0, currentAssets - inventory) / currentLiabilities) : null;

  const priorRevenue = round2(input.priorPeriodRevenueRupees ?? 0);
  const revenueVarianceRupees = priorRevenue > 0 ? round2(revenue - priorRevenue) : null;
  const revenueGrowthPercent = priorRevenue > 0 ? round2(((revenue - priorRevenue) / priorRevenue) * 100) : null;

  const entries = input.ledgerEntries ?? [];
  const totalDebitRupees = round2(entries.reduce((s, e) => s + Number(e.debitRupees || 0), 0));
  const totalCreditRupees = round2(entries.reduce((s, e) => s + Number(e.creditRupees || 0), 0));
  const trialBalanceDiffRupees = round2(totalDebitRupees - totalCreditRupees);
  const trialBalanceBalanced = Math.abs(trialBalanceDiffRupees) < 0.01;

  if (entries.length > 0 && !trialBalanceBalanced) {
    warnings.push(`Trial balance out of balance by INR ${trialBalanceDiffRupees.toFixed(2)}`);
  }
  if (currentRatio !== null && currentRatio < 1.0) {
    warnings.push(`Current ratio (${currentRatio}) is below 1.00 liquidity threshold`);
  }
  if (netProfit < 0) {
    warnings.push(`Negative net profit detected (INR ${netProfit.toFixed(2)})`);
  }

  return {
    outputs: {
      revenueRupees: revenue,
      cogsRupees: cogs,
      grossProfitRupees: grossProfit,
      operatingExpensesRupees: opex,
      operatingProfitRupees: operatingProfit,
      netProfitRupees: netProfit,
      grossMarginPercent,
      operatingMarginPercent,
      netMarginPercent,
      workingCapitalRupees,
      currentRatio,
      quickRatio,
      revenueVarianceRupees,
      revenueGrowthPercent,
      totalDebitRupees,
      totalCreditRupees,
      trialBalanceDiffRupees,
      trialBalanceBalanced,
    },
    warnings,
  };
}
