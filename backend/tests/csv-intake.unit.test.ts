import { describe, it, expect } from 'vitest';
import { parseCsv, parseDocumentCsv, buildWorkflowInput } from '../src/services/csv-intake.service.js';

const doc = (originalName: string, documentType: string, text: string, checksum = originalName) => ({
  originalName, documentType, text, checksum,
});

describe('CSV intake', () => {
  it('handles quotes, BOM and CRLF', () => {
    expect(parseCsv('﻿a,b\r\n"x, y","say ""hi"""\r\n')).toEqual([['a', 'b'], ['x, y', 'say "hi"']]);
  });

  it('reads bank statements with debit/credit columns', () => {
    const r = parseDocumentCsv('Date,Narration,Debit,Credit\n05/04/2026,Office rent,"25,000.00",\n', 'bank_statement', 'ACCOUNTING');
    expect(r.errors).toEqual([]);
    expect(r.target).toBe('bankStatementLines');
    expect(r.rows[0]).toMatchObject({ date: '2026-04-05', amountRupees: 25000, direction: 'debit' });
  });

  it('reports unreadable rows instead of guessing', () => {
    const r = parseDocumentCsv('description,amount,direction\nRent,abc,debit\nFees,10,\n', 'sales_register', 'ACCOUNTING');
    expect(r.rows).toEqual([]);
    expect(r.errors).toHaveLength(2);
  });

  it('only sales documents feed GST output lines', () => {
    const csv = 'taxable_value,gst_rate\n1000,18%\n';
    expect(parseDocumentCsv(csv, 'sales_invoices', 'TAX_GST').rows).toHaveLength(1);
    expect(parseDocumentCsv(csv, 'purchase_register', 'TAX_GST').target).toBeNull();
  });

  it('leaves unrecognised files and domains alone', () => {
    expect(parseDocumentCsv('a,b\n1,2\n', 'bank_statement', 'ACCOUNTING').target).toBeNull();
    expect(parseDocumentCsv('description,amount,direction\nx,1,dr\n', 'x', 'PAYROLL').target).toBeNull();
  });

  it('merges files, counts identical uploads once and keeps request values', () => {
    const csv = 'description,amount,direction\nRent,100,dr\n';
    const input = buildWorkflowInput({}, [doc('a.csv', 'sales_register', csv, 'same'), doc('b.csv', 'sales_register', csv, 'same')], 'ACCOUNTING');
    expect(input.transactions).toHaveLength(1);
    const kept = buildWorkflowInput({ transactions: [{ description: 'manual' }] }, [doc('a.csv', 'sales_register', csv)], 'ACCOUNTING');
    expect(kept.transactions).toEqual([{ description: 'manual' }]);
  });

  it('refuses to run on a recognised file with bad rows', () => {
    expect(() => buildWorkflowInput({}, [doc('bad.csv', 'sales_register', 'description,amount,direction\nx,,dr\n')], 'ACCOUNTING')).toThrow(/bad\.csv/);
  });
});
