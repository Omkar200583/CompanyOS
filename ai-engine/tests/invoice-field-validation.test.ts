import { describe, it, expect } from 'vitest';
import { extractInvoiceWithRules, extractInvoiceFromText, emptyExtraction } from '../src/services/extraction.service.js';

const completeInvoiceText = `TAX INVOICE
Nimbus Supplies Pvt Ltd
GSTIN: 27AABCU9603R1ZM
Invoice Number: NS-2026-0042
Invoice Date: 05/11/2026
Due Date: 05/12/2026

Item                          Qty    Rate          Amount
Server Rack 19in              2      8,000.00      16,000.00
Cat6 Cable Box 150m           90     100.00        9,000.00

Subtotal: Rs 25,000.00
Taxable Amount: Rs 25,000.00
CGST (9%): Rs 2,250.00
SGST (9%): Rs 2,250.00
Total Tax: Rs 4,500.00
Grand Total: Rs 29,500.00
Currency: INR`;

const sparseInvoiceText = `INVOICE
Some Trading Co
Invoice Number: ST-99
Invoice Date: 2026-11-05
Grand Total: Rs 1,000.00`;

describe('Deterministic rule-based invoice extraction', () => {
  it('extracts all fields from a complete invoice document', () => {
    const result = extractInvoiceWithRules(completeInvoiceText, 'pdf_text');
    expect(result.invoiceNumber).toBe('NS-2026-0042');
    expect(result.vendorName).toBe('Nimbus Supplies Pvt Ltd');
    expect(result.vendorGstin).toBe('27AABCU9603R1ZM');
    expect(result.invoiceDate).toBe('2026-11-05');
    expect(result.dueDate).toBe('2026-12-05');
    expect(result.subtotal).toBe(25000);
    expect(result.taxableAmount).toBe(25000);
    expect(result.cgst).toBe(2250);
    expect(result.sgst).toBe(2250);
    expect(result.igst).toBeNull(); // IGST absent on the document
    expect(result.totalTax).toBe(4500);
    expect(result.grandTotal).toBe(29500);
    expect(result.currency).toBe('INR');
    expect(result.lineItems).toHaveLength(2);
    expect(result.lineItems[0]).toMatchObject({ description: 'Server Rack 19in', quantity: 2, unitPrice: 8000, amount: 16000 });
    expect(result.extractionMethod).toBe('rules');
    expect(result.warnings).toHaveLength(0);
  });

  it('returns null for missing information (never hallucinates)', () => {
    const result = extractInvoiceWithRules(sparseInvoiceText, 'pdf_text');
    expect(result.invoiceNumber).toBe('ST-99');
    expect(result.grandTotal).toBe(1000);
    expect(result.vendorGstin).toBeNull();
    expect(result.dueDate).toBeNull();
    expect(result.subtotal).toBeNull();
    expect(result.cgst).toBeNull();
    expect(result.sgst).toBeNull();
    expect(result.lineItems).toHaveLength(0);
  });

  it('returns an all-null extraction for unreadable documents', () => {
    const result = extractInvoiceWithRules('%%% unreadable scan %%%', 'ocr');
    expect(result.invoiceNumber).toBeNull();
    expect(result.grandTotal).toBeNull();
    expect(result.vendorName).toBeNull();
    expect(result.warnings.some((w) => w.includes('Grand total not found'))).toBe(true);
  });

  it('emptyExtraction yields the null-schema used when no text is available', () => {
    const empty = emptyExtraction('ocr', ['blank image']);
    expect(empty.grandTotal).toBeNull();
    expect(empty.extractionSource).toBe('ocr');
    expect(empty.warnings).toEqual(['blank image']);
  });

  it('LLM path falls back to rules when the LLM is not configured', async () => {
    // In tests GROQ_API_KEY is unset, so extraction must use deterministic rules.
    const result = await extractInvoiceFromText(completeInvoiceText, 'pdf_text');
    expect(result.extractionMethod).toBe('rules');
    expect(result.grandTotal).toBe(29500);
  });
});
