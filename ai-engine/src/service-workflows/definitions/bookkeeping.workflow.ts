import type {
  ServiceWorkflowDefinition,
  ServiceStepContext,
  ServiceStepResult,
  DecisionRequest,
} from '../types.js';
import { evaluateChecklist, mergeClarificationData } from '../helpers/checklist.js';
import {
  identifyTransactions,
  computeTotals,
  reconcile,
  type RawTransaction,
  type StatementLine,
} from '../helpers/classification.js';
import { paiseToRupees } from '../../utils/money.js';
import { createHash } from 'node:crypto';

/**
 * SERVICE 1 — BOOKKEEPING
 * Bookkeeping Request → Document Collection → Extraction → Transaction
 * Identification → Classification → Financial Calculation → Reconciliation →
 * Discrepancy Detection → Verification → Review if Required → Ledger Records →
 * Bookkeeping Report → Customer Delivery.
 *
 * All money math is integer-paise deterministic; the LLM is never used for
 * arithmetic. Anything ambiguous becomes a discrepancy, a follow-up task, or a
 * human decision — never a silently "fixed" number.
 */

const ACCEPTED_MIME = ['application/pdf', 'image/png', 'image/jpeg', 'image/jpg', 'text/csv'];
const MAX_DOCUMENT_BYTES = 20 * 1024 * 1024;

function rawTransactions(ctx: ServiceStepContext): RawTransaction[] {
  const txns = ctx.input.transactions;
  if (!Array.isArray(txns)) return [];
  return txns.filter((t): t is RawTransaction => Boolean(t) && typeof t === 'object');
}

function statementLines(ctx: ServiceStepContext): StatementLine[] {
  const lines = ctx.input.bankStatementLines;
  if (!Array.isArray(lines)) return [];
  return lines.filter((l): l is StatementLine => Boolean(l) && typeof l === 'object');
}

function discrepancyApproval(
  discrepancyCount: number,
  threshold: number,
  details: string[],
): DecisionRequest {
  return {
    code: 'approval',
    title: 'Bookkeeping discrepancies need a reviewer decision',
    message: `The reconciliation found ${discrepancyCount} discrepancy item(s) (threshold: ${threshold}). An authorized reviewer must approve continuing to ledger finalization with these discrepancies recorded, or reject so the client can correct the source data first.`,
    items: details.slice(0, 25).map((detail, i) => ({ id: `disc_${i}`, detail })),
    escalateTo: 'manager',
    blocking: true,
  };
}

function missingDataClarification(missingFields: string[], missingDocs: string[]): DecisionRequest {
  return {
    code: 'clarification',
    title: 'Bookkeeping information required',
    message: `The workflow cannot produce a ledger without the required inputs. Missing fields: ${missingFields.join(', ') || 'none'}. Missing documents: ${missingDocumentsLabel(missingDocs)}.`,
    items: [
      ...missingFields.map((f) => ({ field: f, source: 'input' })),
      ...missingDocs.map((d) => ({ field: d, source: 'document' })),
    ],
    blocking: true,
  };
}

function missingDocumentsLabel(docs: string[]): string {
  return docs.length ? docs.join(', ') : 'none';
}

export const bookkeepingWorkflow: ServiceWorkflowDefinition = {
  serviceType: 'bookkeeping',
  domain: 'ACCOUNTING',
  label: 'Bookkeeping',
  description: 'End-to-end bookkeeping: extraction, classification, totals, reconciliation, discrepancy handling, ledger records and report.',
  requiredInputFields: ['transactions'],
  requiredDocumentTypes: [],
  requiresHumanSignOff: false,

  steps: [
    {
      id: 'document_intake',
      label: 'Document Collection & Validation',
      agent: 'document',
      description: 'Validate uploaded files (type, size, checksum) and the request payload checklist.',
      async run(ctx): Promise<ServiceStepResult> {
        const invalidDocs = ctx.documents
          .filter((d) => !ACCEPTED_MIME.includes(d.mimeType))
          .map((d) => `${d.originalName} (unsupported type ${d.mimeType})`);
        const oversized = ctx.documents.filter((d) => d.sizeBytes > MAX_DOCUMENT_BYTES).map((d) => d.originalName);

        const checklist = evaluateChecklist(ctx.input, ctx.documents, ['transactions'], []);
        const noTransactions = !Array.isArray(ctx.input.transactions) || rawTransactions(ctx).length === 0;
        if (noTransactions && checklist.missingFields.length === 0) {
          checklist.missingFields.push('transactions');
          checklist.complete = false;
        }

        if (checklist.missingFields.length > 0 && !ctx.decisions.document_intake) {
          return {
            status: 'awaiting_decision',
            summary: 'Required bookkeeping inputs are missing — requested from the client.',
            output: { checklist, invalidDocuments: invalidDocs, oversizedDocuments: oversized },
            decision: missingDataClarification(checklist.missingFields, checklist.missingDocuments),
          };
        }

        const skipped = ctx.decisions.document_intake?.action === 'skip';
        const warnings: string[] = [];
        if (skipped) warnings.push('Client continued without the requested additional information; report will note the gaps.');

        return {
          status: 'completed',
          summary: `Validated ${ctx.documents.length} uploaded document(s)${invalidDocs.length ? `, ${invalidDocs.length} rejected` : ''}; transaction payload ${noTransactions && !skipped ? 'pending' : 'accepted'}.`,
          output: {
            checklist,
            invalidDocuments: invalidDocs,
            oversizedDocuments: oversized,
            decisionApplied: ctx.decisions.document_intake?.action ?? null,
          },
          warnings,
        };
      },
    },
    {
      id: 'extract_transactions',
      label: 'Transaction Extraction & Identification',
      agent: 'document',
      description: 'Parse raw transactions, reject invalid rows, and identify duplicates by content hash.',
      async run(ctx): Promise<ServiceStepResult> {
        const raw = rawTransactions(ctx);
        if (raw.length === 0 && ctx.decisions.document_intake?.action !== 'skip') {
          return {
            status: 'awaiting_decision',
            summary: 'No transactions were extractable from the request — clarification requested.',
            output: { rawCount: 0 },
            decision: {
              code: 'clarification',
              title: 'No transactions found',
              message: 'No usable transaction rows were found in the request payload (input.transactions). Provide the transaction list (date, description, amount, direction) or skip to produce an exception report only.',
              items: [{ field: 'transactions', source: 'input' }],
              blocking: true,
            },
          };
        }

        const identified = identifyTransactions(raw);
        return {
          status: 'completed',
          summary: `Identified ${identified.transactions.length} transaction(s); ${identified.duplicateCount} duplicate(s) marked; ${identified.invalidRows.length} invalid row(s) excluded.`,
          output: {
            rawCount: raw.length,
            identifiedCount: identified.transactions.length,
            duplicateCount: identified.duplicateCount,
            invalidRows: identified.invalidRows.map((r) => ({ index: r.index, reason: r.reason })),
          },
        };
      },
    },
    {
      id: 'classify_transactions',
      label: 'Transaction Classification',
      agent: 'domain_specialist',
      description: 'Classify each transaction against the configured chart-of-accounts rule set.',
      async run(ctx): Promise<ServiceStepResult> {
        const raw = rawTransactions(ctx);
        const identified = identifyTransactions(raw);
        const uncategorized = identified.transactions.filter((t) => t.confidence === 'uncategorized');
        const ruleMatched = identified.transactions.filter((t) => t.confidence === 'rule');
        return {
          status: 'completed',
          summary: `Classified ${identified.transactions.length} transaction(s): ${ruleMatched.length} by category rule, ${uncategorized.length} uncategorized (flagged for review).`,
          output: {
            classifications: identified.transactions.map((t) => ({
              index: t.index,
              category: t.category,
              accountCode: t.accountCode,
              confidence: t.confidence,
            })),
            uncategorizedCount: uncategorized.length,
            ruleSetVersion: 'coa.v1',
          },
          warnings: uncategorized.length ? [`${uncategorized.length} transaction(s) could not be classified and use account 9999.`] : [],
        };
      },
    },
    {
      id: 'compute_totals',
      label: 'Financial Calculation',
      agent: 'finance',
      description: 'Compute integer-paise totals, category rollups and monthly movement.',
      async run(ctx): Promise<ServiceStepResult> {
        const identified = identifyTransactions(rawTransactions(ctx));
        const totals = computeTotals(identified.transactions);
        return {
          status: 'completed',
          summary: `Totals: ${totals.transactionCount} active txn(s), debits ₹${paiseToRupees(totals.totalDebitPaise)}, credits ₹${paiseToRupees(totals.totalCreditPaise)}, balanced=${totals.balanced}.`,
          output: {
            totals: {
              ...totals,
              totalDebitRupees: paiseToRupees(totals.totalDebitPaise),
              totalCreditRupees: paiseToRupees(totals.totalCreditPaise),
              netMovementRupees: paiseToRupees(totals.netMovementPaise),
            },
          },
        };
      },
    },
    {
      id: 'reconcile',
      label: 'Reconciliation',
      agent: 'finance',
      description: 'Match ledger transactions against bank statement lines (reference, amount+date, amount).',
      async run(ctx): Promise<ServiceStepResult> {
        const identified = identifyTransactions(rawTransactions(ctx));
        const lines = statementLines(ctx);
        if (lines.length === 0) {
          return {
            status: 'completed',
            summary: 'No bank statement lines supplied — reconciliation skipped (recorded as a limitation).',
            output: { skipped: true, reason: 'no_statement_lines' },
            warnings: ['Reconciliation was skipped because no bankStatementLines were provided.'],
          };
        }
        const result = reconcile(identified.transactions, lines);
        return {
          status: 'completed',
          summary: `Reconciled ${result.matched.length}/${identified.transactions.filter((t) => t.duplicateOf === null).length} ledger txn(s) (match rate ${(result.matchRate * 100).toFixed(1)}%), variance ₹${paiseToRupees(result.variancePaise)}.`,
          output: {
            matchedCount: result.matched.length,
            unmatchedLedger: result.unmatchedLedger,
            unmatchedStatement: result.unmatchedStatement,
            matchRate: result.matchRate,
            ledgerNetRupees: paiseToRupees(result.ledgerTotalPaise),
            statementNetRupees: paiseToRupees(result.statementTotalPaise),
            varianceRupees: paiseToRupees(result.variancePaise),
            matches: result.matched,
          },
        };
      },
    },
    {
      id: 'detect_discrepancies',
      label: 'Discrepancy Detection & Exception Tracking',
      agent: 'verification',
      description: 'Collect duplicates, invalid rows, unbalanced totals, unmatched items and uncategorized entries.',
      async run(ctx): Promise<ServiceStepResult> {
        const raw = rawTransactions(ctx);
        const identified = identifyTransactions(raw);
        const totals = computeTotals(identified.transactions);
        const lines = statementLines(ctx);
        const recon = lines.length ? reconcile(identified.transactions, lines) : null;

        const discrepancies: Array<{ code: string; severity: string; detail: string }> = [];
        if (identified.duplicateCount > 0) {
          discrepancies.push({ code: 'DUPLICATE_TRANSACTIONS', severity: 'high', detail: `${identified.duplicateCount} duplicate transaction(s) detected by content hash.` });
        }
        if (identified.invalidRows.length > 0) {
          discrepancies.push({ code: 'INVALID_ROWS', severity: 'medium', detail: `${identified.invalidRows.length} invalid row(s) excluded from the ledger.` });
        }
        if (!totals.balanced && ctx.input.expectBalanced === true) {
          discrepancies.push({ code: 'UNBALANCED', severity: 'high', detail: `Debits ${totals.totalDebitPaise}p ≠ credits ${totals.totalCreditPaise}p (expectBalanced=true).` });
        }
        if (recon && recon.unmatchedLedger.length > 0) {
          discrepancies.push({ code: 'UNMATCHED_LEDGER', severity: 'medium', detail: `${recon.unmatchedLedger.length} ledger transaction(s) not found on the statement.` });
        }
        if (recon && recon.unmatchedStatement.length > 0) {
          discrepancies.push({ code: 'UNMATCHED_STATEMENT', severity: 'medium', detail: `${recon.unmatchedStatement.length} statement line(s) not matched to any ledger transaction.` });
        }
        if (recon && recon.variancePaise !== 0) {
          discrepancies.push({ code: 'VARIANCE', severity: 'high', detail: `Ledger vs statement variance of ₹${paiseToRupees(recon.variancePaise)}.` });
        }
        const uncategorized = identified.transactions.filter((t) => t.confidence === 'uncategorized');
        if (uncategorized.length > 0) {
          discrepancies.push({ code: 'UNCATEGORIZED', severity: 'low', detail: `${uncategorized.length} transaction(s) left uncategorized.` });
        }

        const threshold = Math.max(0, Number(ctx.config.discrepancyApprovalThreshold ?? 3));
        const decision = ctx.decisions.detect_discrepancies;
        const needsApproval = discrepancies.length > threshold && decision?.action !== 'approve' && decision?.action !== 'reject';

        const followUpTasks = discrepancies.map((d, i) => ({
          taskId: `task_${d.code}_${i}`,
          title: `Resolve ${d.code}`,
          detail: d.detail,
          severity: d.severity,
          owner: d.severity === 'high' ? 'manager' : 'employee',
        }));

        if (needsApproval) {
          return {
            status: 'awaiting_decision',
            summary: `${discrepancies.length} discrepancy item(s) exceed the approval threshold (${threshold}) — reviewer decision requested.`,
            output: { discrepancies, followUpTasks, threshold },
            decision: discrepancyApproval(discrepancies.length, threshold, discrepancies.map((d) => d.detail)),
          };
        }

        const rejected = decision?.action === 'reject';
        return {
          status: rejected ? 'rejected' : 'completed',
          summary: rejected
            ? `Reviewer rejected continuing with ${discrepancies.length} discrepancy item(s) — ledger finalization halted; client correction requested.`
            : `${discrepancies.length} discrepancy item(s) recorded and tracked${decision?.action === 'approve' ? ' (reviewer approved continuing)' : ''}.`,
          output: { discrepancies, followUpTasks, threshold, decisionApplied: decision?.action ?? null },
        };
      },
    },
    {
      id: 'build_ledger',
      label: 'Structured Bookkeeping Records',
      agent: 'finance',
      description: 'Build the final ledger records (journal entries) from verified, deduplicated transactions.',
      async run(ctx): Promise<ServiceStepResult> {
        const discrepancyDecision = ctx.decisions.detect_discrepancies;
        if (discrepancyDecision?.action === 'reject') {
          return {
            status: 'rejected',
            summary: 'Ledger build skipped: reviewer rejected finalization with outstanding discrepancies.',
            output: { skipped: true, reason: 'reviewer_rejected_discrepancies' },
          };
        }

        const identified = identifyTransactions(rawTransactions(ctx));
        const totals = computeTotals(identified.transactions);
        const journal = identified.transactions
          .filter((t) => t.duplicateOf === null)
          .map((t) => ({
            date: t.date,
            description: t.description,
            counterparty: t.counterparty,
            reference: t.reference,
            accountCode: t.accountCode,
            category: t.category,
            direction: t.direction,
            amountPaise: t.amountPaise,
            amountRupees: paiseToRupees(t.amountPaise),
          }));

        return {
          status: 'completed',
          summary: `Built ${journal.length} journal entr(ies) across ${totals.byCategory.length} account category(ies).`,
          output: { journal, totals: { transactionCount: totals.transactionCount, balanced: totals.balanced } },
        };
      },
    },
    {
      id: 'bookkeeping_report',
      label: 'Bookkeeping Report',
      agent: 'reporting',
      description: 'Compile the bookkeeping report: totals, reconciliation status, exceptions and journal.',
      async run(ctx): Promise<ServiceStepResult> {
        const identified = identifyTransactions(rawTransactions(ctx));
        const totals = computeTotals(identified.transactions);
        const discOut = ctx.stepOutputs.detect_discrepancies?.output as { discrepancies?: unknown[] } | undefined;
        const ledgerOut = ctx.stepOutputs.build_ledger?.output as { journal?: unknown[] } | undefined;
        const report = {
          serviceType: 'bookkeeping' as const,
          generatedAt: ctx.now.toISOString(),
          periodLabel: typeof ctx.input.periodLabel === 'string' ? ctx.input.periodLabel : null,
          totals: {
            transactionCount: totals.transactionCount,
            totalDebitRupees: paiseToRupees(totals.totalDebitPaise),
            totalCreditRupees: paiseToRupees(totals.totalCreditPaise),
            balanced: totals.balanced,
          },
          byCategory: totals.byCategory.map((c) => ({ ...c, debitRupees: paiseToRupees(c.debitPaise), creditRupees: paiseToRupees(c.creditPaise) })),
          byMonth: totals.byMonth,
          discrepancyCount: Array.isArray(discOut?.discrepancies) ? discOut!.discrepancies!.length : 0,
          journalCount: Array.isArray(ledgerOut?.journal) ? ledgerOut!.journal!.length : 0,
          disclaimer: 'Deterministic bookkeeping computation. Uncategorized items and discrepancies are recorded, never auto-corrected.',
        };
        return {
          status: 'completed',
          summary: `Bookkeeping report compiled: ${report.journalCount} journal entr(ies), ${report.discrepancyCount} discrepancy item(s).`,
          output: { report },
          artifacts: [{ kind: 'report', name: 'bookkeeping-report.json', payload: report as unknown as Record<string, unknown> }],
        };
      },
    },
  ],

  verify(ctx): { passed: boolean; checks: Array<{ check: string; passed: boolean; details: string }> } {
    const raw = rawTransactions(ctx);
    const identified = identifyTransactions(raw);
    const totals = computeTotals(identified.transactions);
    const ledgerOut = ctx.stepOutputs.build_ledger?.output as { journal?: Array<{ amountPaise: number; direction: string }> } | undefined;
    const journal = ledgerOut?.journal ?? [];

    const recomputedDebit = journal.filter((j) => j.direction === 'debit').reduce((s, j) => s + j.amountPaise, 0);
    const recomputedCredit = journal.filter((j) => j.direction === 'credit').reduce((s, j) => s + j.amountPaise, 0);
    const checks = [
      {
        check: 'journal_matches_source',
        passed: journal.length === identified.transactions.filter((t) => t.duplicateOf === null).length,
        details: `Journal entries (${journal.length}) == deduplicated source transactions (${identified.transactions.filter((t) => t.duplicateOf === null).length}).`,
      },
      {
        check: 'debit_credit_totals_recomputed',
        passed: recomputedDebit === totals.totalDebitPaise && recomputedCredit === totals.totalCreditPaise,
        details: `Recomputed debits ${recomputedDebit}p / credits ${recomputedCredit}p vs totals ${totals.totalDebitPaise}p / ${totals.totalCreditPaise}p.`,
      },
      {
        check: 'no_negative_amounts',
        passed: journal.every((j) => j.amountPaise > 0),
        details: 'All journal amounts are positive paise integers.',
      },
    ];
    return { passed: checks.every((c) => c.passed), checks };
  },

  async buildDeliverables(ctx) {
    const report = (ctx.stepOutputs.bookkeeping_report?.output as { report?: Record<string, unknown> } | undefined)?.report ?? {};
    const ledgerOut = ctx.stepOutputs.build_ledger?.output as { journal?: Array<Record<string, unknown>> } | undefined;
    const journal = ledgerOut?.journal ?? [];

    const csvHeader = 'date,description,counterparty,reference,accountCode,category,direction,amountRupees';
    const csvRows = journal.map((j) =>
      [j.date ?? '', String(j.description ?? '').replace(/"/g, '""'), j.counterparty ?? '', j.reference ?? '', j.accountCode, j.category, j.direction, j.amountRupees]
        .map((v) => `"${String(v)}"`)
        .join(','),
    );

    return [
      { kind: 'report', name: 'bookkeeping-report.json', contentType: 'application/json' as const, payload: report },
      { kind: 'ledger', name: 'bookkeeping-ledger.csv', contentType: 'text/csv' as const, payload: [csvHeader, ...csvRows].join('\n') },
    ];
  },
};

/** Canonical audit hash helper shared by deliverable generation. */
export function deliverableAuditHash(payload: unknown): string {
  return createHash('sha256').update(JSON.stringify(payload)).digest('hex');
}

export { mergeClarificationData };
