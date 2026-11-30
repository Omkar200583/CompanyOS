import { describe, it, expect } from 'vitest';
import {
  parseAmountToPaise,
  paiseToRupees,
  sumPaise,
  formatINR,
  paiseEquals,
  rupeesToPaise,
} from '../src/utils/money.js';
import { createTools } from '../src/tools/index.js';
import { InvoiceModel } from '../src/models/invoice.model.js';
import { newCompany, uploadInvoices } from './helpers.js';

describe('Deterministic Paise-Based Financial Calculations', () => {
  it('avoids IEEE-754 floating-point drift (0.1 + 0.2 === 0.30)', () => {
    const a = parseAmountToPaise(0.1)!;
    const b = parseAmountToPaise(0.2)!;
    const total = sumPaise(a, b);
    expect(a).toBe(10);
    expect(b).toBe(20);
    expect(total).toBe(30);
    expect(paiseToRupees(total)).toBe(0.3);
    expect(formatINR(total)).toBe('₹0.30');
  });

  it('parses formatted Indian and international currency strings accurately', () => {
    expect(parseAmountToPaise('₹29,500.00')).toBe(2950000);
    expect(parseAmountToPaise('Rs. 1,23,456.78')).toBe(12345678);
    expect(parseAmountToPaise('INR 75000')).toBe(7500000);
    expect(parseAmountToPaise('  $19.99  ')).toBe(1999);
    expect(parseAmountToPaise('-450.50')).toBe(-45050);
    expect(parseAmountToPaise(19.995)).toBe(2000); // Half-up rounding to nearest paise
  });

  it('rejects null, empty, NaN, Infinity, and malformed strings safely', () => {
    expect(parseAmountToPaise(null)).toBeNull();
    expect(parseAmountToPaise(undefined)).toBeNull();
    expect(parseAmountToPaise('')).toBeNull();
    expect(parseAmountToPaise('   ')).toBeNull();
    expect(parseAmountToPaise('INR abc')).toBeNull();
    expect(parseAmountToPaise('12.34.56')).toBeNull();
    expect(parseAmountToPaise(Number.NaN)).toBeNull();
    expect(parseAmountToPaise(Number.POSITIVE_INFINITY)).toBeNull();
    expect(rupeesToPaise(null)).toBeNull();
    expect(rupeesToPaise(Number.NaN)).toBeNull();
  });

  it('sumPaise ignores null/undefined and paiseEquals respects tolerance', () => {
    expect(sumPaise(10000, null, undefined, 25050, 0)).toBe(35050);
    expect(paiseEquals(10000, 10000)).toBe(true);
    expect(paiseEquals(10000, 10001, 0)).toBe(false);
    expect(paiseEquals(10000, 10001, 1)).toBe(true);
    expect(paiseEquals(null, 10000)).toBe(false);
  });

  it('computes exact GST splits (CGST + SGST vs IGST) and discounts without rounding errors', async () => {
    const companyId = newCompany();
    const [inv1, inv2] = await uploadInvoices(companyId, [
      { fileName: 'invoice-a.pdf' },
      { fileName: 'invoice-b.pdf' },
    ]);

    // Invoice 1: Intra-state 18% GST (9% CGST + 9% SGST) on 33,333.33 -> 3000.00 + 3000.00 = 39,333.33
    await InvoiceModel.updateOne(
      { _id: inv1.invoiceId, companyId },
      {
        $set: {
          status: 'valid',
          vendorName: 'Vendor Alpha',
          vendorGstin: '27AABCU9603R1ZM',
          invoiceDate: '2026-04-10',
          currency: 'INR',
          subtotal: 35000.0,
          taxableAmount: 33333.33, // after 1666.67 discount
          cgst: 3000.0,
          sgst: 3000.0,
          igst: 0,
          totalTax: 6000.0,
          grandTotal: 39333.33,
        },
      },
    );

    // Invoice 2: Inter-state 18% IGST on 10,000.11 -> 1800.02 = 11,800.13
    await InvoiceModel.updateOne(
      { _id: inv2.invoiceId, companyId },
      {
        $set: {
          status: 'approved',
          vendorName: 'Vendor Beta',
          vendorGstin: '29AABCU9603R1ZI',
          invoiceDate: '2026-04-15',
          currency: 'INR',
          subtotal: 10000.11,
          taxableAmount: 10000.11,
          cgst: 0,
          sgst: 0,
          igst: 1800.02,
          totalTax: 1800.02,
          grandTotal: 11800.13,
        },
      },
    );

    const tools = createTools({ companyId, userId: 'fin-tester', executionId: 'exec-money-1' });
    const res = await tools.calculateFinancialSummary.invoke({
      invoiceIds: [inv1.invoiceId, inv2.invoiceId],
      includeBudget: false,
    });

    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.data.summary.totals.subtotalPaise).toBe(4500011);
    expect(res.data.summary.totals.taxableAmountPaise).toBe(4333344);
    expect(res.data.summary.totals.cgstPaise).toBe(300000);
    expect(res.data.summary.totals.sgstPaise).toBe(300000);
    expect(res.data.summary.totals.igstPaise).toBe(180002);
    expect(res.data.summary.totals.totalTaxPaise).toBe(780002);
    expect(res.data.summary.totals.grandTotalPaise).toBe(5113346);
  });
});
