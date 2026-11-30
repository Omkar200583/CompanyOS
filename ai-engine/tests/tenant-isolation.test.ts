import { describe, it, expect } from 'vitest';
import { Types } from 'mongoose';
import request from 'supertest';
import {
  attachExecutionToInvoice,
  getInvoiceById,
  getInvoicesByIds,
  searchInvoices,
  updateInvoiceExtraction,
  updateInvoiceVerification,
  updateInvoiceCompliance,
  setInvoiceStatus,
  createApprovalRecord,
  getApprovalById,
  updateApprovalDecision,
  listAuditLogs,
  appendAudit,
} from '../src/services/invoice.service.js';
import { InvoiceModel } from '../src/models/invoice.model.js';
import { BadRequestError, NotFoundError } from '../src/utils/errors.js';
import { app, auth, newCompany, uploadInvoices } from './helpers.js';

describe('Invoice Execution & Multi-Tenant Isolation', () => {
  it('attachExecutionToInvoice attaches executionId only when companyId matches', async () => {
    const companyA = newCompany();
    const companyB = newCompany();
    const [invA] = await uploadInvoices(companyA, [{ fileName: 'invoice-a.pdf' }]);

    // Cross-tenant attach attempt must NOT modify Company A's invoice
    await attachExecutionToInvoice(companyB, invA.invoiceId, 'exec-intruder-999');
    const afterIntruder = await getInvoiceById(companyA, invA.invoiceId);
    expect(afterIntruder.workflowExecutionIds).not.toContain('exec-intruder-999');

    // Authorized tenant attach succeeds and is idempotent ($addToSet)
    await attachExecutionToInvoice(companyA, invA.invoiceId, 'exec-legit-001');
    await attachExecutionToInvoice(companyA, invA.invoiceId, 'exec-legit-001');
    const afterLegit = await getInvoiceById(companyA, invA.invoiceId);
    expect(afterLegit.workflowExecutionIds).toEqual(['exec-legit-001']);
  });

  it('rejects malformed invoiceId and missing companyId/invoice combinations', async () => {
    const companyA = newCompany();
    const missingId = new Types.ObjectId().toString();

    await expect(attachExecutionToInvoice(companyA, 'not-an-object-id', 'exec-1')).rejects.toThrow(BadRequestError);
    await expect(getInvoiceById(companyA, 'bad-id')).rejects.toThrow(BadRequestError);
    await expect(getInvoiceById(companyA, missingId)).rejects.toThrow(NotFoundError);

    // Non-existent invoice update is a safe no-op when scoped by companyId
    await expect(attachExecutionToInvoice(companyA, missingId, 'exec-1')).resolves.toBeUndefined();
  });

  it('prevents cross-tenant reads, status mutations, and extraction/compliance overwrites', async () => {
    const companyA = newCompany();
    const companyB = newCompany();
    const [invA] = await uploadInvoices(companyA, [{ fileName: 'invoice-a.pdf' }]);
    const [invB] = await uploadInvoices(companyB, [{ fileName: 'invoice-b.pdf' }]);

    await expect(getInvoiceById(companyB, invA.invoiceId)).rejects.toThrow(NotFoundError);

    const fetched = await getInvoicesByIds(companyA, [invA.invoiceId, invB.invoiceId]);
    expect(fetched.map((i) => String(i._id))).toEqual([invA.invoiceId]);

    await expect(
      updateInvoiceExtraction(
        invA.invoiceId,
        {
          invoiceNumber: 'HACKED-001',
          vendorName: 'Mallory Corp',
          vendorGstin: null,
          invoiceDate: '2026-03-01',
          dueDate: null,
          subtotal: 100,
          taxableAmount: 100,
          cgst: 0,
          sgst: 0,
          igst: 0,
          totalTax: 0,
          grandTotal: 100,
          currency: 'INR',
          lineItems: [],
          extractionSource: 'manual',
          extractionMethod: 'rules',
          warnings: [],
        },
        companyB,
      ),
    ).rejects.toThrow(NotFoundError);

    await updateInvoiceVerification(
      invA.invoiceId,
      {
        invoiceId: invA.invoiceId,
        ok: true,
        status: 'valid',
        checks: {
          requiredFieldsPresent: true,
          arithmeticConsistent: true,
          gstinValid: true,
          datesConsistent: true,
          lineItemsSumConsistent: true,
        },
        issues: [],
        duplicates: [],
        verifiedAt: new Date().toISOString(),
      },
      companyB,
    );
    expect((await getInvoiceById(companyA, invA.invoiceId)).status).toBe('created');

    await expect(
      updateInvoiceCompliance(
        invA.invoiceId,
        {
          invoiceId: invA.invoiceId,
          compliant: true,
          requiresApproval: true,
          violations: [],
          warnings: [],
          requiredActions: [],
          policyId: null,
          checkedAt: new Date().toISOString(),
          disclaimer: 'test',
        },
        companyB,
      ),
    ).rejects.toThrow(NotFoundError);

    await setInvoiceStatus(invA.invoiceId, 'approved', companyB);
    expect((await getInvoiceById(companyA, invA.invoiceId)).status).toBe('created');
  });

  it('isolates invoice search, approval records, and audit logs by companyId', async () => {
    const companyA = newCompany();
    const companyB = newCompany();
    const [invA] = await uploadInvoices(companyA, [{ fileName: 'invoice-a.pdf' }]);
    await uploadInvoices(companyB, [{ fileName: 'invoice-b.pdf' }]);

    await InvoiceModel.updateOne(
      { _id: invA.invoiceId, companyId: companyA },
      { $set: { vendorName: 'Acme Cloud Pvt Ltd', invoiceNumber: 'ACM-9001', grandTotal: 45000 } },
    );

    const searchInB = await searchInvoices(companyB, { vendorName: 'Acme' });
    expect(searchInB).toHaveLength(0);

    const searchInA = await searchInvoices(companyA, { vendorName: 'Acme' });
    expect(searchInA).toHaveLength(1);

    const approval = await createApprovalRecord({
      companyId: companyA,
      invoiceId: invA.invoiceId,
      invoiceNumber: 'ACM-9001',
      vendorName: 'Acme Cloud Pvt Ltd',
      amountPaise: 4500000,
      currency: 'INR',
      reason: 'Above threshold',
      assignedRole: 'manager',
      requestedBy: 'user-a',
      workflowExecutionId: 'exec-a',
    });

    await expect(getApprovalById(companyB, approval.approvalId)).rejects.toThrow(NotFoundError);
    await expect(
      updateApprovalDecision(companyB, approval.approvalId, { status: 'approved', decidedBy: 'user-b' }),
    ).rejects.toThrow();

    await appendAudit(companyA, {
      actorType: 'user',
      actorId: 'user-a',
      action: 'test.tenant_a_event',
      resourceType: 'invoice',
      resourceId: invA.invoiceId,
    });
    expect(await listAuditLogs(companyB, { action: 'test.tenant_a_event' })).toHaveLength(0);
    expect(await listAuditLogs(companyA, { action: 'test.tenant_a_event' })).toHaveLength(1);
  });

  it('enforces tenant isolation across HTTP workflow and agent endpoints', async () => {
    const companyA = newCompany();
    const companyB = newCompany();
    const [invA] = await uploadInvoices(companyA, [{ fileName: 'invoice-a.pdf' }]);

    // Company B attempting to process Company A's invoiceId must fail
    const res = await request(app)
      .post('/api/v1/workflows/invoice-processing?wait=true')
      .set(auth())
      .send({ companyId: companyB, userId: 'attacker-1', invoiceIds: [invA.invoiceId] });

    expect(res.status).toBeGreaterThanOrEqual(400);
  });
});
