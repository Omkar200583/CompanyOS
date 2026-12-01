/**
 * Deterministic CSV intake: turns uploaded CSV documents into the structured
 * rows the AI-engine workflows consume (bookkeeping transactions, bank
 * statement lines, GST sales lines).
 *
 * Rules:
 *  - values are read from the file, never guessed: a row with a missing or
 *    unreadable amount, direction, date or rate is reported, not "repaired";
 *  - a CSV whose header is not recognised is left alone (stored, not parsed);
 *  - only SALES documents feed GST output-tax lines (purchase rows would
 *    otherwise be added to the tax payable);
 *  - PDF and image documents are NOT read here.
 *
 * Pure module (no I/O, no dependencies) so it can be tested in isolation.
 */

export const MAX_CSV_ROWS = 5000;

export type CsvTarget = 'transactions' | 'bankStatementLines' | 'gstLines';

export interface CsvParseResult {
  /** null when the document is not a CSV this service knows how to read. */
  target: CsvTarget | null;
  rows: Array<Record<string, unknown>>;
  errors: string[];
}

const SALES_TYPES = new Set(['sales_invoices', 'sales_register', 'sales_ledger']);

const ALIASES = {
  date: ['date', 'txndate', 'transactiondate', 'valuedate', 'invoicedate'],
  description: ['description', 'narration', 'particulars', 'details'],
  amount: ['amount', 'amountrupees', 'amountinr', 'amountrs'],
  debit: ['debit', 'withdrawal', 'withdrawalamt', 'debitamount'],
  credit: ['credit', 'deposit', 'depositamt', 'creditamount'],
  direction: ['direction', 'type', 'drcr', 'crdr'],
  counterparty: ['counterparty', 'party', 'vendor', 'customer', 'partyname'],
  reference: ['reference', 'ref', 'refno', 'referenceno', 'chequeno', 'utr', 'invoiceno', 'invoicenumber'],
  taxable: ['taxablevalue', 'taxablevaluerupees', 'taxableamount'],
  rate: ['gstrate', 'gstratepercent', 'gstpercent', 'taxrate'],
  hsn: ['hsnsac', 'hsn', 'sac', 'hsncode'],
  quantity: ['quantity', 'qty'],
  interState: ['isinterstate', 'interstate'],
  placeOfSupply: ['placeofsupply'],
} as const;

type Column = keyof typeof ALIASES;

/** RFC 4180 style parser: quoted fields, escaped quotes, CRLF, BOM. */
export function parseCsv(text: string): string[][] {
  const src = text.replace(/^﻿/, '');
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < src.length; i += 1) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"' && src[i + 1] === '"') {
        field += '"';
        i += 1;
      } else if (ch === '"') quoted = false;
      else field += ch;
    } else if (ch === '"' && field === '') quoted = true;
    else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i += 1;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else field += ch;
  }
  if (field !== '' || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

function toNumber(raw: string): number | null {
  const clean = raw.replace(/₹|,|\s/g, '').replace(/%$/, '');
  return /^-?\d+(\.\d+)?$/.test(clean) ? Number(clean) : null;
}

/** Accepts YYYY-MM-DD or DD-MM-YYYY / DD/MM/YYYY; returns ISO or null. */
function toIsoDate(raw: string): string | null {
  const value = raw.trim();
  let y: number;
  let m: number;
  let d: number;
  let match = value.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (match) [y, m, d] = [Number(match[1]), Number(match[2]), Number(match[3])];
  else {
    match = value.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/);
    if (!match) return null;
    [y, m, d] = [Number(match[3]), Number(match[2]), Number(match[1])];
  }
  const date = new Date(Date.UTC(y, m - 1, d));
  if (date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) return null;
  return date.toISOString().slice(0, 10);
}

function toDirection(raw: string): 'debit' | 'credit' | null {
  const v = raw.trim().toLowerCase().replace(/\./g, '');
  if (v === 'debit' || v === 'dr') return 'debit';
  if (v === 'credit' || v === 'cr') return 'credit';
  return null;
}

export function parseDocumentCsv(
  text: string,
  documentType: string,
  domain: string,
): CsvParseResult {
  const none: CsvParseResult = { target: null, rows: [], errors: [] };
  if (domain !== 'ACCOUNTING' && domain !== 'TAX_GST') return none;

  const table = parseCsv(text);
  if (!table.length) return none;
  const header = table[0].map((h) => h.toLowerCase().replace(/[^a-z0-9]/g, ''));
  const index = {} as Record<Column, number>;
  for (const key of Object.keys(ALIASES) as Column[]) {
    index[key] = header.findIndex((h) => (ALIASES[key] as readonly string[]).includes(h));
  }
  const has = (c: Column) => index[c] >= 0;

  let target: CsvTarget;
  if (domain === 'TAX_GST') {
    if (!SALES_TYPES.has(documentType) || !has('taxable') || !has('rate')) return none;
    target = 'gstLines';
  } else {
    const hasMoney = (has('amount') && has('direction')) || (has('debit') && has('credit'));
    if (!has('description') || !hasMoney) return none;
    target = documentType === 'bank_statement' ? 'bankStatementLines' : 'transactions';
  }

  const body = table
    .slice(1)
    .map((cells, i) => ({ cells, line: i + 2 }))
    .filter((r) => r.cells.some((c) => c.trim() !== ''));
  if (!body.length) return { target, rows: [], errors: ['the file has a header but no data rows'] };
  if (body.length > MAX_CSV_ROWS) {
    return { target, rows: [], errors: [`the file has more than ${MAX_CSV_ROWS} rows; split it`] };
  }

  const rows: Array<Record<string, unknown>> = [];
  const errors: string[] = [];
  for (const { cells, line } of body) {
    const get = (c: Column) => (has(c) ? (cells[index[c]] ?? '').trim() : '');

    if (target === 'gstLines') {
      const taxable = toNumber(get('taxable'));
      const rate = toNumber(get('rate'));
      if (taxable === null || rate === null) {
        errors.push(`row ${line}: taxable value and GST rate must be numbers`);
        continue;
      }
      const inter = get('interState').toLowerCase();
      if (has('interState') && !['', 'true', 'false', 'yes', 'no'].includes(inter)) {
        errors.push(`row ${line}: inter-state must be yes/no or true/false`);
        continue;
      }
      rows.push({
        description: get('description') || null,
        hsnSac: get('hsn') || null,
        quantity: toNumber(get('quantity')),
        taxableValueRupees: taxable,
        gstRatePercent: rate,
        isInterState: inter === 'true' || inter === 'yes',
        placeOfSupply: get('placeOfSupply') || null,
      });
      continue;
    }

    let amount: number | null = null;
    let direction: 'debit' | 'credit' | null = null;
    if (has('amount') && has('direction')) {
      amount = toNumber(get('amount'));
      direction = toDirection(get('direction'));
    } else {
      const debit = get('debit') ? toNumber(get('debit')) : 0;
      const credit = get('credit') ? toNumber(get('credit')) : 0;
      if (debit !== null && credit !== null && (debit === 0) !== (credit === 0)) {
        amount = debit || credit;
        direction = debit ? 'debit' : 'credit';
      }
    }
    const description = get('description');
    const rawDate = get('date');
    const date = rawDate ? toIsoDate(rawDate) : null;
    if (amount === null || amount <= 0 || !direction) {
      errors.push(`row ${line}: needs one positive amount marked debit or credit`);
    } else if (!description) {
      errors.push(`row ${line}: description is empty`);
    } else if (rawDate && !date) {
      errors.push(`row ${line}: date "${rawDate}" is not YYYY-MM-DD or DD/MM/YYYY`);
    } else {
      rows.push({
        date,
        description,
        amountRupees: amount,
        direction,
        counterparty: get('counterparty') || null,
        reference: get('reference') || null,
      });
    }
  }
  return { target, rows, errors };
}

export interface CsvDocument {
  originalName: string;
  documentType: string;
  checksum: string;
  text: string;
}

/**
 * Merge rows from every readable CSV into the workflow input. Values the
 * request already carries win; identical files (same checksum) count once.
 * Throws when a recognised file contains unreadable rows.
 */
export function buildWorkflowInput(
  metadata: Record<string, unknown>,
  documents: CsvDocument[],
  domain: string,
): Record<string, unknown> {
  const collected: Partial<Record<CsvTarget, Array<Record<string, unknown>>>> = {};
  const sources: Array<{ file: string; target: CsvTarget; rows: number }> = [];
  const seen = new Set<string>();

  for (const doc of documents) {
    if (seen.has(doc.checksum)) continue;
    seen.add(doc.checksum);
    const parsed = parseDocumentCsv(doc.text, doc.documentType, domain);
    if (!parsed.target) continue;
    if (parsed.errors.length) {
      throw new Error(`"${doc.originalName}": ${parsed.errors.slice(0, 5).join('; ')}`);
    }
    (collected[parsed.target] ??= []).push(...parsed.rows);
    sources.push({ file: doc.originalName, target: parsed.target, rows: parsed.rows.length });
  }

  const input: Record<string, unknown> = { ...metadata };
  for (const [key, rows] of Object.entries(collected)) {
    const existing = input[key];
    if (!Array.isArray(existing) || existing.length === 0) input[key] = rows;
  }
  if (sources.length) input.csvSources = sources;
  return input;
}
