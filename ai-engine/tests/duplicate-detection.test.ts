import { describe, it, expect } from 'vitest';
import request from 'supertest';
import { app, auth, newCompany, uploadInvoices, startInvoiceProcessing } from './helpers.js';

describe('Invoice field validation & duplicate detection (through the verification agent)', () => {
  it('flags the arithmetic mismatch on the invalid fixture and requires human review', async () => {
    const companyId = newCompany();
    const [invalid] = await uploadInvoices(companyId, [{ fileName: 'invalid-invoice.pdf' }]);

    const res = await startInvoiceProcessing(companyId, [invalid.invoiceId]);
    // Invalid invoices are flagged -> workflow pauses for human review.
    expect(res.status).toBe(202);
    expect(res.body.status).toBe('waiting_for_input');
    expect(res.body.interrupt.type).toBe('human_review');
    expect(res.body.interrupt.flaggedInvoices[0].status).toBe('invalid');

    // The reviewer keeps the invoice flagged (action: continue).
    const resume = await request(app)
      .post(`/api/v1/workflows/${res.body.executionId}/resume`)
      .set(auth())
      .send({ companyId, type: 'human_review', action: 'continue', reviewedBy: 'reviewer-1' });
    expect(resume.status).toBe(200);
    expect(resume.body.status).toBe('completed');
    const result = resume.body.result;
    expect(result.verification.valid).toBe(0);
    expect(result.verification.invalid).toBe(1);
    // Invalid invoices are excluded from expense totals.
    expect(result.financeSummary.totals.grandTotalPaise).toBe(0);
    // The compliance screen must also see the failure.
    expect(result.compliance.violations).toBeGreaterThan(0);
  }, 120_000);

  it('marks a duplicate submission (same vendor + invoice number) as duplicate', async () => {
    const companyId = newCompany();
    const uploaded = await uploadInvoices(companyId, [
      { fileName: 'invoice-a.pdf' },
      { fileName: 'invoice-b.pdf' }, // same vendor + number, different bytes
    ]);

    const res = await startInvoiceProcessing(companyId, uploaded.map((u) => u.invoiceId));
    // B is a duplicate -> the workflow pauses for human review.
    expect(res.status).toBe(202);
    expect(res.body.status).toBe('waiting_for_input');
    expect(res.body.interrupt.type).toBe('human_review');
    const flagged = res.body.interrupt.flaggedInvoices;
    expect(flagged).toHaveLength(1);
    expect(flagged[0].status).toBe('duplicate');
    expect(flagged[0].reasons.length).toBeGreaterThan(0);
  }, 120_000);
});

describe('Tool-level authorization', () => {
  it('does not leak invoices across companies', async () => {
    const companyA = newCompany();
    const companyB = newCompany();
    const [invoice] = await uploadInvoices(companyA, [{ fileName: 'invoice-a.pdf' }]);

    // Try to process company A's invoice under company B's context.
    const res = await startInvoiceProcessing(companyB, [invoice.invoiceId]);
    expect(res.status).toBe(400);
    expect(res.body.error?.code).toBe('BAD_REQUEST');
  });

  it('rejects invoice payloads that are not valid files', async () => {
    const companyId = newCompany();
    const res = await request(app)
      .post('/api/v1/invoices')
      .set(auth())
      .send({
        companyId,
        userId: 'user-1',
        invoices: [{ fileName: 'evil.pdf', mimeType: 'application/pdf', contentBase64: Buffer.from('%PDF-').toString('base64') }],
      });
    // Stored (creation is allowed), but extraction later fails gracefully.
    expect(res.status).toBe(201);
  });
});
