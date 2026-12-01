import { createHash } from 'node:crypto';
import { parseAmountToPaise, sumPaise } from '../../utils/money.js';

/**
 * Deterministic transaction engine for the bookkeeping workflow:
 * identification, duplicate detection, chart-of-accounts classification,
 * totals and reconciliation. All arithmetic is integer-paise exact.
 */

export interface RawTransaction {
  date?: string | null;
  description?: string | null;
  amountRupees?: number | string | null;
  direction?: 'debit' | 'credit' | null;
  counterparty?: string | null;
  reference?: string | null;
}

export interface ClassifiedTransaction {
  index: number;
  date: string | null;
  description: string;
  counterparty: string | null;
  reference: string | null;
  direction: 'debit' | 'credit';
  amountPaise: number;
  category: string;
  accountCode: string;
  confidence: 'exact' | 'rule' | 'uncategorized';
  txnHash: string;
  duplicateOf: number | null;
}

export interface TransactionTotals {
  transactionCount: number;
  totalDebitPaise: number;
  totalCreditPaise: number;
  netMovementPaise: number;
  balanced: boolean;
  byCategory: Array<{ category: string; accountCode: string; count: number; debitPaise: number; creditPaise: number }>;
  byMonth: Array<{ month: string; debitPaise: number; creditPaise: number }>;
}

interface CategoryRule {
  accountCode: string;
  category: string;
  patterns: RegExp[];
}

/**
 * Indian small-business chart-of-accounts style classifier. Deterministic
 * keyword rules — no LLM — so the same input always classifies the same way.
 */
export const CATEGORY_RULES: CategoryRule[] = [
  { accountCode: '5110', category: 'Office Supplies', patterns: [/stationery/i, /office suppl/i, /pen.*paper/i, /xerox/i, /printer ink/i] },
  { accountCode: '5120', category: 'Software & SaaS', patterns: [/\bsaas\b/i, /software/i, /subscription/i, /microsoft/i, /google workspace/i, /zoom/i, /notion/i, /github/i] },
  { accountCode: '5130', category: 'Travel', patterns: [/uber/i, /ola/i, /irctc/i, /indigo/i, /airline/i, /hotel/i, /travel/i, /flight/i, /train/i] },
  { accountCode: '5140', category: 'Meals & Entertainment', patterns: [/restaurant/i, /swiggy/i, /zomato/i, /cafe/i, /coffee/i, /catering/i, /meal/i] },
  { accountCode: '5210', category: 'Rent', patterns: [/rent/i, /lease/i, /landlord/i] },
  { accountCode: '5220', category: 'Utilities', patterns: [/electricity/i, /water bill/i, /gas bill/i, /broadband/i, /internet/i, /phone bill/i, /airtel/i, /jio/i, /bsnl/i] },
  { accountCode: '5310', category: 'Marketing & Advertising', patterns: [/advert/i, /marketing/i, /google ads/i, /facebook ads/i, /seo/i, /sponsorship/i] },
  { accountCode: '5410', category: 'Professional Fees', patterns: [/legal/i, /advocate/i, /audit fee/i, /consult(ing|ant)?/i, /ca fee/i, /professional fee/i] },
  { accountCode: '5510', category: 'Salary & Wages', patterns: [/salary/i, /payroll/i, /wages/i, /stipend/i, /bonus/i] },
  { accountCode: '5520', category: 'Statutory Payments (TDS/PF/GST)', patterns: [/tds/i, /provident fund/i, /\bpf\b/i, /\bgst\b/i, /income tax/i, /advance tax/i, /esi/i] },
  { accountCode: '6110', category: 'Insurance Premium', patterns: [/insurance/i, /premium/i, /policy/i] },
  { accountCode: '7110', category: 'Bank Charges & Interest', patterns: [/bank charge/i, /processing fee/i, /interest/i, /sms charge/i, /neft charge/i, /imps charge/i] },
  { accountCode: '4110', category: 'Sales Revenue', patterns: [/invoice.*(payment|received)/i, /sales/i, /revenue/i, /client payment/i, /receivable/i] },
  { accountCode: '4210', category: 'Other Income', patterns: [/interest income/i, /refund/i, /cashback/i, /dividend/i] },
];

/** Asset/liability defaults when nothing matches. */
const FALLBACK_RULES: CategoryRule[] = [
  { accountCode: '1110', category: 'Cash & Bank', patterns: [/cash/i, /atm/i, /withdrawal/i, /deposit/i, /upi/i, /neft/i, /imps/i, /rtgs/i] },
];

export function classifyTransaction(txn: { description?: string | null; counterparty?: string | null }): {
  category: string;
  accountCode: string;
  confidence: 'exact' | 'rule' | 'uncategorized';
} {
  const text = `${txn.description ?? ''} ${txn.counterparty ?? ''}`;
  for (const rule of [...CATEGORY_RULES, ...FALLBACK_RULES]) {
    if (rule.patterns.some((p) => p.test(text))) {
      return { category: rule.category, accountCode: rule.accountCode, confidence: 'rule' };
    }
  }
  return { category: 'Uncategorized', accountCode: '9999', confidence: 'uncategorized' };
}

/** Stable content hash of a transaction (duplicate detection is content-based). */
export function transactionHash(txn: RawTransaction): string {
  const amountPaise = parseAmountToPaise(txn.amountRupees) ?? 0;
  const canon = JSON.stringify({
    d: (txn.date ?? '').slice(0, 10),
    a: amountPaise,
    dir: txn.direction === 'credit' ? 'credit' : 'debit',
    c: (txn.counterparty ?? '').trim().toLowerCase(),
    r: (txn.reference ?? '').trim().toLowerCase(),
  });
  return createHash('sha256').update(canon).digest('hex').slice(0, 16);
}

export interface IdentifyResult {
  transactions: ClassifiedTransaction[];
  invalidRows: Array<{ index: number; reason: string; raw: RawTransaction }>;
  duplicateCount: number;
}

/** Identify + classify + duplicate-mark all raw transactions deterministically. */
export function identifyTransactions(raw: RawTransaction[]): IdentifyResult {
  const transactions: ClassifiedTransaction[] = [];
  const invalidRows: IdentifyResult['invalidRows'] = [];
  const seen = new Map<string, number>();

  raw.forEach((txn, index) => {
    const amountPaise = parseAmountToPaise(txn.amountRupees);
    if (amountPaise === null || amountPaise === 0) {
      invalidRows.push({ index, reason: 'Missing or non-numeric amount', raw: txn });
      return;
    }
    const description = (txn.description ?? '').trim();
    if (!description) {
      invalidRows.push({ index, reason: 'Missing description', raw: txn });
      return;
    }
    const direction: 'debit' | 'credit' = txn.direction === 'credit' ? 'credit' : 'debit';
    const cls = classifyTransaction(txn);
    const hash = transactionHash(txn);
    const duplicateOf = seen.get(hash) ?? null;
    if (duplicateOf === null) seen.set(hash, index);
    transactions.push({
      index,
      date: (txn.date ?? null)?.slice(0, 10) ?? null,
      description,
      counterparty: (txn.counterparty ?? null)?.trim() || null,
      reference: (txn.reference ?? null)?.trim() || null,
      direction,
      amountPaise,
      category: cls.category,
      accountCode: cls.accountCode,
      confidence: cls.confidence,
      txnHash: hash,
      duplicateOf,
    });
  });

  return {
    transactions,
    invalidRows,
    duplicateCount: transactions.filter((t) => t.duplicateOf !== null).length,
  };
}

export function computeTotals(transactions: ClassifiedTransaction[]): TransactionTotals {
  const active = transactions.filter((t) => t.duplicateOf === null);
  const totalDebitPaise = sumPaise(...active.filter((t) => t.direction === 'debit').map((t) => t.amountPaise));
  const totalCreditPaise = sumPaise(...active.filter((t) => t.direction === 'credit').map((t) => t.amountPaise));

  const catMap = new Map<string, { category: string; accountCode: string; count: number; debitPaise: number; creditPaise: number }>();
  const monthMap = new Map<string, { month: string; debitPaise: number; creditPaise: number }>();

  for (const t of active) {
    const cat = catMap.get(t.accountCode) ?? { category: t.category, accountCode: t.accountCode, count: 0, debitPaise: 0, creditPaise: 0 };
    cat.count += 1;
    if (t.direction === 'debit') cat.debitPaise += t.amountPaise;
    else cat.creditPaise += t.amountPaise;
    catMap.set(t.accountCode, cat);

    const month = (t.date ?? 'unknown').slice(0, 7);
    const m = monthMap.get(month) ?? { month, debitPaise: 0, creditPaise: 0 };
    if (t.direction === 'debit') m.debitPaise += t.amountPaise;
    else m.creditPaise += t.amountPaise;
    monthMap.set(month, m);
  }

  return {
    transactionCount: active.length,
    totalDebitPaise,
    totalCreditPaise,
    netMovementPaise: totalDebitPaise - totalCreditPaise,
    balanced: totalDebitPaise === totalCreditPaise,
    byCategory: [...catMap.values()].sort((a, b) => b.debitPaise + b.creditPaise - (a.debitPaise + a.creditPaise)),
    byMonth: [...monthMap.values()].sort((a, b) => a.month.localeCompare(b.month)),
  };
}

/* ------------------------------------------------------------------ */
/* Reconciliation engine                                               */
/* ------------------------------------------------------------------ */

export interface StatementLine {
  date?: string | null;
  description?: string | null;
  amountRupees?: number | string | null;
  direction?: 'debit' | 'credit' | null;
  reference?: string | null;
}

export interface ReconciliationMatch {
  ledgerIndex: number;
  statementIndex: number;
  matchedOn: 'exact_reference' | 'exact_amount_date' | 'amount_only';
  amountPaise: number;
}

export interface ReconciliationResult {
  matched: ReconciliationMatch[];
  unmatchedLedger: number[];
  unmatchedStatement: number[];
  matchRate: number;
  statementTotalPaise: number;
  ledgerTotalPaise: number;
  variancePaise: number;
}

/**
 * Match ledger transactions against external statement lines:
 * 1. exact reference match,
 * 2. exact (amount, direction, date) match,
 * 3. amount+direction match (1:1, greedy by date proximity).
 */
export function reconcile(
  ledger: ClassifiedTransaction[],
  statement: StatementLine[],
): ReconciliationResult {
  const matched: ReconciliationMatch[] = [];
  const usedStatement = new Set<number>();
  const unmatchedLedger = new Set<number>();

  const stmtLines = statement
    .map((line, index) => ({ line, index, amountPaise: parseAmountToPaise(line.amountRupees) }))
    .filter((s) => s.amountPaise !== null && s.amountPaise !== 0) as Array<{
    line: StatementLine;
    index: number;
    amountPaise: number;
  }>;

  const activeLedger = ledger.filter((t) => t.duplicateOf === null);
  activeLedger.forEach((t) => unmatchedLedger.add(t.index));

  // Pass 1: exact reference.
  for (const t of activeLedger) {
    if (!t.reference) continue;
    const stmt = stmtLines.find(
      (s) => !usedStatement.has(s.index) && Boolean(t.reference) && (s.line.reference ?? '').trim().toLowerCase() === (t.reference ?? '').trim().toLowerCase(),
    );
    if (stmt) {
      usedStatement.add(stmt.index);
      unmatchedLedger.delete(t.index);
      matched.push({ ledgerIndex: t.index, statementIndex: stmt.index, matchedOn: 'exact_reference', amountPaise: t.amountPaise });
    }
  }

  // Pass 2: amount + direction + date.
  for (const t of activeLedger) {
    if (!unmatchedLedger.has(t.index)) continue;
    const dir = t.direction;
    const stmt = stmtLines.find((s) => {
      if (usedStatement.has(s.index)) return false;
      const sDir = s.line.direction === 'credit' ? 'credit' : 'debit';
      if (sDir !== dir || s.amountPaise !== t.amountPaise) return false;
      const sDate = (s.line.date ?? null)?.slice(0, 10) ?? null;
      return sDate !== null && t.date !== null && sDate === t.date;
    });
    if (stmt) {
      usedStatement.add(stmt.index);
      unmatchedLedger.delete(t.index);
      matched.push({ ledgerIndex: t.index, statementIndex: stmt.index, matchedOn: 'exact_amount_date', amountPaise: t.amountPaise });
    }
  }

  // Pass 3: amount + direction only.
  for (const t of activeLedger) {
    if (!unmatchedLedger.has(t.index)) continue;
    const dir = t.direction;
    const stmt = stmtLines.find((s) => {
      if (usedStatement.has(s.index)) return false;
      const sDir = s.line.direction === 'credit' ? 'credit' : 'debit';
      return sDir === dir && s.amountPaise === t.amountPaise;
    });
    if (stmt) {
      usedStatement.add(stmt.index);
      unmatchedLedger.delete(t.index);
      matched.push({ ledgerIndex: t.index, statementIndex: stmt.index, matchedOn: 'amount_only', amountPaise: t.amountPaise });
    }
  }

  const ledgerTotalPaise = sumPaise(...activeLedger.map((t) => (t.direction === 'debit' ? t.amountPaise : -t.amountPaise)));
  const statementTotalPaise = sumPaise(...stmtLines.map((s) => (s.line.direction === 'credit' ? s.amountPaise : -s.amountPaise)));

  return {
    matched,
    unmatchedLedger: [...unmatchedLedger].sort((a, b) => a - b),
    unmatchedStatement: stmtLines.filter((s) => !usedStatement.has(s.index)).map((s) => s.index),
    matchRate: activeLedger.length ? matched.length / activeLedger.length : 0,
    statementTotalPaise,
    ledgerTotalPaise,
    variancePaise: ledgerTotalPaise - statementTotalPaise,
  };
}
