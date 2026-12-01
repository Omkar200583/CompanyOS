import { describe, it, expect } from 'vitest';
import { extractPdfText, isPdfBuffer } from '../src/services/pdf.service.js';
import { parseAmountToPaise, formatINR, sumPaise, paiseEquals, rupeesToPaise, paiseToRupees } from '../src/utils/money.js';
import { parseDateToIso } from '../src/services/extraction.service.js';
import fs from 'node:fs';
import path from 'node:path';

describe('PDF text extraction', () => {
  it('detects PDF magic bytes', () => {
    const buffer = fs.readFileSync(path.join(__dirname, 'fixtures', 'invoice-a.pdf'));
    expect(isPdfBuffer(buffer)).toBe(true);
    expect(isPdfBuffer(Buffer.from('not a pdf'))).toBe(false);
  });

  it('extracts the text layer of the fixture invoice', async () => {
    const buffer = fs.readFileSync(path.join(__dirname, 'fixtures', 'invoice-a.pdf'));
    const { text, pages } = await extractPdfText(buffer);
    expect(pages).toBeGreaterThanOrEqual(1);
    expect(text).toContain('Nimbus Supplies Pvt Ltd');
    expect(text).toContain('NS-2026-0042');
    expect(text).toContain('29,500.00');
    expect(text).toContain('GSTIN: 27AABCU9603R1ZM');
  });

  it('throws for non-PDF content', async () => {
    await expect(extractPdfText(Buffer.from('hello world, definitely not a pdf'))).rejects.toThrow();
  });
});

describe('Decimal-safe money helpers', () => {
  it('parses human amount strings into integer paise without float drift', () => {
    expect(parseAmountToPaise('₹29,500.00')).toBe(2_950_000);
    expect(parseAmountToPaise('Rs 25,000.00')).toBe(2_500_000);
    expect(parseAmountToPaise('INR 1,234.5')).toBe(123_450);
    expect(parseAmountToPaise('75000')).toBe(7_500_000);
    expect(parseAmountToPaise('')).toBeNull();
    expect(parseAmountToPaise('N/A')).toBeNull();
    expect(parseAmountToPaise(null)).toBeNull();
  });

  it('round-trips rupees and paise', () => {
    expect(rupeesToPaise(29500)).toBe(2_950_000);
    expect(paiseToRupees(2_950_000)).toBe(29500);
    expect(formatINR(2_950_000)).toBe('₹29,500.00');
  });

  it('sums paise exactly (0.1 + 0.2 problem avoided)', () => {
    // 0.1 + 0.2 in rupees: floats would give 0.30000000000000004
    expect(sumPaise(10, 20)).toBe(30);
    expect(sumPaise(1, 2, null, undefined)).toBe(3);
    expect(paiseEquals(sumPaise(10, 20), 30)).toBe(true);
    expect(paiseEquals(100, 101, 0)).toBe(false);
    expect(paiseEquals(100, 101, 1)).toBe(true);
    expect(paiseEquals(null, 100)).toBe(false);
  });
});

describe('Date parsing', () => {
  it('parses DD/MM/YYYY (Indian convention) to ISO', () => {
    expect(parseDateToIso('05/11/2026')).toBe('2026-11-05');
    expect(parseDateToIso('5-11-2026')).toBe('2026-11-05');
  });

  it('parses ISO and textual dates', () => {
    expect(parseDateToIso('2026-11-05')).toBe('2026-11-05');
    expect(parseDateToIso('05 Nov 2026')).toBe('2026-11-05');
    expect(parseDateToIso('Nov 5, 2026')).toBe('2026-11-05');
  });

  it('returns null for garbage instead of guessing', () => {
    expect(parseDateToIso('not a date')).toBeNull();
    expect(parseDateToIso('')).toBeNull();
    expect(parseDateToIso('31/02/2026')).toBeNull();
    expect(parseDateToIso(null)).toBeNull();
  });
});
