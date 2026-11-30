import { extractedInvoiceSchema, type ExtractedInvoice, type LineItem } from '../schemas/invoice.schema.js';
import { invokeStructured } from './llm.service.js';
import { DOCUMENT_EXTRACTION_SYSTEM_PROMPT, buildExtractionUserPrompt } from '../prompts/document.prompt.js';
import { parseAmountToPaise } from '../utils/money.js';
import { logger } from '../utils/logger.js';

export type ExtractionSource = 'pdf_text' | 'ocr' | 'manual';

function parseRupeeAmount(raw: string | null | undefined): number | null {
  const paise = parseAmountToPaise(raw);
  return paise === null ? null : paise / 100;
}

const MONTHS: Record<string, number> = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6,
  jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12,
};

export function parseDateToIso(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const s = raw.trim();
  if (!s) return null;

  let m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);
  if (m) return toIso(Number(m[1]), Number(m[2]), Number(m[3]));

  m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})$/);
  if (m) {
    const day = Number(m[1]);
    const month = Number(m[2]);
    let year = Number(m[3]);
    if (year < 100) year += 2000;
    return toIso(year, month, day);
  }

  m = s.match(/^(\d{1,2})[\s-]+([A-Za-z]{3,9})[\s,-]+(\d{2,4})$/);
  if (m) {
    const month = MONTHS[m[2].toLowerCase().slice(0, 4)] ?? MONTHS[m[2].toLowerCase().slice(0, 3)];
    if (month) {
      let year = Number(m[3]);
      if (year < 100) year += 2000;
      return toIso(year, month, Number(m[1]));
    }
  }

  m = s.match(/^([A-Za-z]{3,9})\s+(\d{1,2}),?\s+(\d{2,4})$/);
  if (m) {
    const month = MONTHS[m[1].toLowerCase().slice(0, 4)] ?? MONTHS[m[1].toLowerCase().slice(0, 3)];
    if (month) {
      let year = Number(m[3]);
      if (year < 100) year += 2000;
      return toIso(year, month, Number(m[2]));
    }
  }
  return null;
}

function toIso(year: number, month: number, day: number): string | null {
  if (month < 1 || month > 12 || day < 1 || day > 31 || year < 1900 || year > 2200) return null;
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
  return date.toISOString().slice(0, 10);
}

function detectCurrency(text: string): string | null {
  if (/\u20b9|\bINR\b|\bRs\.?\b/i.test(text)) return 'INR';
  if (/\$|\bUSD\b/.test(text)) return 'USD';
  if (/\u20ac|\bEUR\b/.test(text)) return 'EUR';
  return null;
}

function firstMatch(text: string, patterns: RegExp[]): string | null {
  for (const pattern of patterns) {
    const m = text.match(pattern);
    if (m && m[1]) return m[1].trim();
  }
  return null;
}

function firstNonPercentAmount(text: string): string | null {
  const re = /(?:\u20b9|\u20ac|rs\.?|inr|usd|eur|\$)?\s*([0-9][0-9,]*(?:\.[0-9]{1,2})?)/gi;
  let match: RegExpExecArray | null;
  while ((match = re.exec(text)) !== null) {
    const after = text.slice(match.index + match[0].length, match.index + match[0].length + 1);
    if (after === '%') continue;
    return match[1];
  }
  return null;
}

function labeledAmount(text: string, labels: RegExp[]): number | null {
  const lines = text.split(/\r?\n/);
  for (let i = 0; i < lines.length; i += 1) {
    for (const label of labels) {
      const lineMatch = lines[i].match(label);
      if (!lineMatch) continue;
      const afterLabel = lines[i].slice(lineMatch.index! + lineMatch[0].length);
      const sameLine = firstNonPercentAmount(afterLabel);
      if (sameLine) return parseRupeeAmount(sameLine);
      for (let j = i + 1; j < Math.min(i + 3, lines.length); j += 1) {
        const nextLine = firstNonPercentAmount(lines[j]);
        if (nextLine) return parseRupeeAmount(nextLine);
        if (/[:\w]/.test(lines[j]) === false) break;
      }
    }
  }
  return null;
}

function extractLineItemsWithRules(text: string): LineItem[] {
  const items: LineItem[] = [];
  const lines = text.split(/\r?\n/);
  const currPrefix = '(?:\\u20b9|\\u20ac|rs\\.?|inr|\\$)?\\s*';
  const rowRegex = new RegExp(
    `^(.+?)[\\s|]+(\\d+(?:\\.\\d+)?)[\\s|]+${currPrefix}([0-9][0-9,]*(?:\\.[0-9]{1,2})?)[\\s|]+${currPrefix}([0-9][0-9,]*(?:\\.[0-9]{1,2})?)\\s*$`,
    'i',
  );

  for (const line of lines) {
    const m = line.match(rowRegex);
    if (!m) continue;
    const description = m[1].replace(/^[^A-Za-z0-9]+|[^A-Za-z0-9)%]+$/g, '').trim();
    if (!description || description.length < 3) continue;
    if (/(subtotal|taxable|total|cgst|sgst|igst|gst|amount due|invoice|date|gstin|currency|tax)/i.test(description)) continue;
    items.push({
      description,
      quantity: Number(m[2]),
      unitPrice: parseRupeeAmount(m[3]),
      amount: parseRupeeAmount(m[4]),
    });
  }
  return items.slice(0, 50);
}

export function extractInvoiceWithRules(documentText: string, source: ExtractionSource): ExtractedInvoice {
  const warnings: string[] = [];
  const text = documentText.replace(/\u00a0/g, ' ');

  const invoiceNumber = firstMatch(text, [
    /invoice\s*(?:no\.?|number|#)\s*[:#]?\s*([A-Z0-9][A-Z0-9/_-]{2,})/i,
    /^\s*(?:tax\s+)?invoice\s*[:#]\s*([A-Z0-9][A-Z0-9/_-]{2,})\s*$/im,
    /(?:bill|document)\s*(?:no\.?|number)\s*[:#]?\s*([A-Z0-9][A-Z0-9/_-]{2,})/i,
  ]);

  const vendorGstin = firstMatch(text, [/\b([0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z])\b/]);

  let vendorName: string | null = null;
  const fromLine = text.match(/^\s*(?:from|vendor|seller|supplier|billed\s*by)\s*[:-]\s*(.+)$/im);
  if (fromLine) {
    vendorName = fromLine[1].trim().slice(0, 120);
  } else {
    const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    for (const line of lines.slice(0, 12)) {
      if (/^(tax\s+)?invoice\b/i.test(line)) continue;
      if (/(gstin|gst\s*in|invoice\s*(no|number|#)|date|bill\s*to|ship\s*to|state|pan|address)/i.test(line)) continue;
      const isClean = /^[A-Za-z0-9][A-Za-z0-9 ()&.,'-]*$/.test(line) && (line.match(/[A-Za-z]/g)?.length ?? 0) >= 2;
      if (isClean && !/^[0-9\s.,-]+$/.test(line)) {
        vendorName = line.slice(0, 120);
        break;
      }
    }
  }

  const invoiceDateRaw = firstMatch(text, [
    /invoice\s*date\s*[:#]?\s*([0-9]{1,4}[-/.][0-9]{1,2}[-/.][0-9]{2,4}|[0-9]{1,2}\s+[A-Za-z]{3,9},?\s+[0-9]{2,4}|[A-Za-z]{3,9}\s+[0-9]{1,2},?\s+[0-9]{2,4})/i,
    /^\s*date\s*[:#]\s*(.+)$/im,
  ]);
  const dueDateRaw = firstMatch(text, [
    /(?:due|payment\s*due|pay\s*by)\s*date\s*[:#]?\s*([0-9]{1,4}[-/.][0-9]{1,2}[-/.][0-9]{2,4}|[0-9]{1,2}\s+[A-Za-z]{3,9},?\s+[0-9]{2,4}|[A-Za-z]{3,9}\s+[0-9]{1,2},?\s+[0-9]{2,4})/i,
  ]);
  const invoiceDate = parseDateToIso(invoiceDateRaw);
  const dueDate = parseDateToIso(dueDateRaw);
  if (invoiceDateRaw && !invoiceDate) warnings.push(`Could not parse invoice date "${invoiceDateRaw}"`);
  if (dueDateRaw && !dueDate) warnings.push(`Could not parse due date "${dueDateRaw}"`);

  const subtotal = labeledAmount(text, [/^\s*(?:sub\s*total|subtotal|net\s*(?:amount|total))\b/i]);
  const taxableAmount =
    labeledAmount(text, [/^\s*(?:taxable\s*(?:amount|value)|assessable\s*value|value\s*of\s*(?:goods|services))\b/i]) ?? subtotal;
  const cgst = labeledAmount(text, [/^\s*cgst\b/i, /^\s*c\.?g\.?s\.?t\b/i]);
  const sgst = labeledAmount(text, [/^\s*sgst\b/i, /^\s*s\.?g\.?s\.?t\b/i]);
  const igst = labeledAmount(text, [/^\s*igst\b/i, /^\s*i\.?g\.?s\.?t\b/i]);

  const componentTax = [cgst, sgst, igst].reduce<number | null>(
    (acc, value) => (value !== null ? (acc ?? 0) + value : acc),
    null,
  );

  const explicitTotalTax = labeledAmount(text, [
    /^\s*total\s*tax\b/i,
    /^\s*tax\s*(?:amount|total)\b/i,
  ]);

  const genericGst = labeledAmount(text, [/^\s*gst\b/i]);

  const totalTax = explicitTotalTax ?? componentTax ?? genericGst;
  const grandTotal = labeledAmount(text, [
    /^\s*grand\s*total\b/i,
    /^\s*(?:total\s*amount|invoice\s*total|total\s*(?:amount\s*)?payable|amount\s*payable|final\s*total)\b/i,
    /^\s*total\s*due\b/i,
    /^\s*total\b(?!.*(tax|qty|items))/i,
  ]);

  if (!grandTotal) warnings.push('Grand total not found in document text');

  const result: ExtractedInvoice = {
    invoiceNumber,
    vendorName,
    vendorGstin,
    invoiceDate,
    dueDate,
    subtotal,
    taxableAmount,
    cgst,
    sgst,
    igst,
    totalTax,
    grandTotal,
    currency: detectCurrency(text),
    lineItems: extractLineItemsWithRules(text),
    extractionSource: source,
    extractionMethod: 'rules',
    warnings,
  };
  return extractedInvoiceSchema.parse(result);
}

const llmExtractionSchema = extractedInvoiceSchema.omit({ extractionSource: true, extractionMethod: true, warnings: true });

export function emptyExtraction(source: ExtractionSource, warnings: string[] = []): ExtractedInvoice {
  return extractedInvoiceSchema.parse({
    invoiceNumber: null,
    vendorName: null,
    vendorGstin: null,
    invoiceDate: null,
    dueDate: null,
    subtotal: null,
    taxableAmount: null,
    cgst: null,
    sgst: null,
    igst: null,
    totalTax: null,
    grandTotal: null,
    currency: null,
    lineItems: [],
    extractionSource: source,
    extractionMethod: 'rules',
    warnings,
  });
}

export async function extractInvoiceFromText(
  documentText: string,
  source: ExtractionSource,
): Promise<ExtractedInvoice> {
  const llmResult = await invokeStructured(
    DOCUMENT_EXTRACTION_SYSTEM_PROMPT,
    buildExtractionUserPrompt(documentText, source),
    llmExtractionSchema,
  );
  if (llmResult) {
    logger.debug({ method: 'llm', source }, 'Invoice extracted via LLM');
    return extractedInvoiceSchema.parse({
      ...llmResult,
      extractionSource: source,
      extractionMethod: 'llm',
      warnings: [],
    });
  }
  const rulesResult = extractInvoiceWithRules(documentText, source);
  logger.debug({ method: 'rules', source, warnings: rulesResult.warnings }, 'Invoice extracted via deterministic rules');
  return rulesResult;
}
