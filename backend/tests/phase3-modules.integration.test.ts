import { describe, it, expect } from 'vitest';
import request from 'supertest';
import { bootstrapCompany, makePdfBuffer } from './helpers.js';

describe('Phase 3: All 7 Operational & Client Success Modules', () => {
  it('verifies client value, SLA tracking, document collection, recurring schedules, retention, business insights, escalations, and tenant isolation', async () => {
    const firmA = await bootstrapCompany('p3-firm-a');
    const firmB = await bootstrapCompany('p3-firm-b');

    // Onboard Client 1 under Firm A
    const onboard1 = await request(firmA.app)
      .post('/api/clients/onboard')
      .set('Authorization', `Bearer ${firmA.adminToken}`)
      .send({
        clientName: 'Sahyadri Manufacturing Pvt Ltd',
        gstin: '27AAACS1234F1Z9',
        adminName: 'Aarav Deshmukh',
        adminEmail: 'aarav@sahyadrimfg.test',
        adminPassword: 'ClientPass!123',
      });
    expect(onboard1.status).toBe(201);
    const clientA1Id = onboard1.body.clientCompany.id as string;

    const clientA1Login = await request(firmA.app).post('/api/v1/auth/login').send({
      email: 'aarav@sahyadrimfg.test',
      password: 'ClientPass!123',
    });
    expect(clientA1Login.status).toBe(200);
    const clientA1Token = clientA1Login.body.token as string;

    // Catalog + Subscription + Service Request (missing required docs initially)
    const catalogRes = await request(firmA.app)
      .get('/api/services/catalog')
      .set('Authorization', `Bearer ${clientA1Token}`);
    expect(catalogRes.status).toBe(200);
    const taxService = catalogRes.body.services.find((s: any) => s.serviceDomain === 'TAX_GST') ?? catalogRes.body.services[0];
    expect(taxService).toBeDefined();

    const subRes = await request(firmA.app)
      .post('/api/subscriptions')
      .set('Authorization', `Bearer ${clientA1Token}`)
      .send({
        clientCompanyId: clientA1Id,
        serviceId: taxService.id,
        billingCycle: 'monthly',
      });
    expect(subRes.status).toBe(201);

    const srRes = await request(firmA.app)
      .post('/api/service-requests')
      .set('Authorization', `Bearer ${clientA1Token}`)
      .send({
        clientCompanyId: clientA1Id,
        serviceId: taxService.id,
        title: 'Monthly GST Return & ITC Check',
        description: 'Requires statutory filing documents',
      });
    expect(srRes.status).toBe(201);
    const srId = srRes.body.serviceRequest.id as string;

    // Module 1: Client Value & Health Report
    const cvSummaryRes = await request(firmA.app)
      .get('/api/v1/client-value/summary')
      .set('Authorization', `Bearer ${firmA.adminToken}`);
    expect(cvSummaryRes.status).toBe(200);
    expect(Array.isArray(cvSummaryRes.body.clients)).toBe(true);
    expect(cvSummaryRes.body.clients.some((c: any) => c.clientCompanyId === clientA1Id)).toBe(true);

    const cvDetailRes = await request(firmA.app)
      .get(`/api/v1/client-value/${clientA1Id}`)
      .set('Authorization', `Bearer ${firmA.adminToken}`);
    expect(cvDetailRes.status).toBe(200);
    expect(cvDetailRes.body.clientValue.clientCompanyId).toBe(clientA1Id);
    expect(typeof cvDetailRes.body.clientValue.healthScore).toBe('number');

    // Module 2: SLA Policies, Compliance & Evaluation
    const createPolicyRes = await request(firmA.app)
      .post('/api/v1/sla/policies')
      .set('Authorization', `Bearer ${firmA.adminToken}`)
      .send({
        serviceDomain: 'TAX_GST',
        policyName: 'GST Standard 24h SLA',
        targetTurnaroundHours: 24,
        warningThresholdHours: 4,
        escalationLevel: 2,
      });
    expect(createPolicyRes.status).toBe(201);

    const policiesRes = await request(firmA.app)
      .get('/api/v1/sla/policies')
      .set('Authorization', `Bearer ${firmA.adminToken}`);
    expect(policiesRes.status).toBe(200);
    expect(policiesRes.body.policies.length).toBeGreaterThanOrEqual(1);

    const slaComplianceRes = await request(firmA.app)
      .get(`/api/v1/sla/compliance?clientCompanyId=${clientA1Id}`)
      .set('Authorization', `Bearer ${firmA.adminToken}`);
    expect(slaComplianceRes.status).toBe(200);
    expect(typeof slaComplianceRes.body.sla.slaCompliancePercent).toBe('number');

    const slaEvalRes = await request(firmA.app)
      .post('/api/v1/sla/evaluate')
      .set('Authorization', `Bearer ${firmA.adminToken}`)
      .send({ clientCompanyId: clientA1Id });
    expect(slaEvalRes.status).toBe(200);
    expect(typeof slaEvalRes.body.emittedAlerts).toBe('number');

    // Module 3: Document Collection Status & Reminders
    const docStatusRes = await request(firmA.app)
      .get(`/api/v1/doc-collection/status?clientCompanyId=${clientA1Id}`)
      .set('Authorization', `Bearer ${firmA.adminToken}`);
    expect(docStatusRes.status).toBe(200);
    expect(docStatusRes.body.docCollection.totalOpenRequests).toBeGreaterThanOrEqual(1);

    const docRemindRes = await request(firmA.app)
      .post('/api/v1/doc-collection/remind')
      .set('Authorization', `Bearer ${firmA.adminToken}`)
      .send({ clientCompanyId: clientA1Id });
    expect(docRemindRes.status).toBe(200);
    expect(typeof docRemindRes.body.remindersSent).toBe('number');

    // Upload a document and confirm completeness updates
    await request(firmA.app)
      .post(`/api/service-requests/${srId}/documents`)
      .set('Authorization', `Bearer ${clientA1Token}`)
      .field('documentType', taxService.requiredDocumentTypes?.[0] ?? 'gst_return')
      .attach('documents', makePdfBuffer('GST Workpaper'), {
        filename: 'gst-workpaper.pdf',
        contentType: 'application/pdf',
      });

    // Module 4: Recurring Operational Schedules & Execution
    const pastRunDate = new Date(Date.now() - 60 * 60 * 1000).toISOString();
    const createSchedRes = await request(firmA.app)
      .post('/api/v1/operations/schedules')
      .set('Authorization', `Bearer ${firmA.adminToken}`)
      .send({
        clientCompanyId: clientA1Id,
        serviceId: taxService.id,
        serviceDomain: taxService.serviceDomain,
        taskName: 'Monthly GSTR-1 & 3B Prep',
        cadence: 'monthly',
        slaHours: 48,
        nextRunAt: pastRunDate,
      });
    expect(createSchedRes.status).toBe(201);
    const scheduleId = createSchedRes.body.schedule._id as string;

    const listSchedRes = await request(firmA.app)
      .get(`/api/v1/operations/schedules?clientCompanyId=${clientA1Id}`)
      .set('Authorization', `Bearer ${firmA.adminToken}`);
    expect(listSchedRes.status).toBe(200);
    expect(listSchedRes.body.schedules.some((s: any) => String(s._id) === scheduleId)).toBe(true);

    const runSchedRes = await request(firmA.app)
      .post(`/api/v1/operations/schedules/${scheduleId}/run`)
      .set('Authorization', `Bearer ${firmA.adminToken}`);
    expect(runSchedRes.status).toBe(200);
    expect(runSchedRes.body.createdServiceRequestId).toBeTruthy();

    // Create another overdue schedule and trigger run-due
    await request(firmA.app)
      .post('/api/v1/operations/schedules')
      .set('Authorization', `Bearer ${firmA.adminToken}`)
      .send({
        clientCompanyId: clientA1Id,
        serviceId: taxService.id,
        serviceDomain: taxService.serviceDomain,
        taskName: 'Weekly Ledger Reconciliation',
        cadence: 'weekly',
        slaHours: 24,
        nextRunAt: pastRunDate,
      });

    const runDueRes = await request(firmA.app)
      .post('/api/v1/operations/run-due')
      .set('Authorization', `Bearer ${firmA.adminToken}`);
    expect(runDueRes.status).toBe(200);
    expect(runDueRes.body.executedCount).toBeGreaterThanOrEqual(1);

    // Module 5: Renewal & Client Retention
    const retentionRes = await request(firmA.app)
      .get(`/api/v1/retention/renewals?clientCompanyId=${clientA1Id}&windowDays=45`)
      .set('Authorization', `Bearer ${firmA.adminToken}`);
    expect(retentionRes.status).toBe(200);
    expect(retentionRes.body.retention.totalActiveSubscriptions).toBeGreaterThanOrEqual(1);

    const retentionNotifyRes = await request(firmA.app)
      .post('/api/v1/retention/notify')
      .set('Authorization', `Bearer ${firmA.adminToken}`)
      .send({ clientCompanyId: clientA1Id, windowDays: 45 });
    expect(retentionNotifyRes.status).toBe(200);
    expect(typeof retentionNotifyRes.body.notificationsSent).toBe('number');

    // Module 6: Cross-Client Business Insights
    const insightsRes = await request(firmA.app)
      .get('/api/v1/insights/summary')
      .set('Authorization', `Bearer ${firmA.adminToken}`);
    expect(insightsRes.status).toBe(200);
    expect(insightsRes.body.insights.portfolio.totalClients).toBeGreaterThanOrEqual(1);
    expect(typeof insightsRes.body.insights.operations.slaCompliancePercent).toBe('number');

    // Module 7: Escalation Create, List & Resolve
    const createEscRes = await request(firmA.app)
      .post('/api/v1/escalations')
      .set('Authorization', `Bearer ${clientA1Token}`)
      .send({
        clientCompanyId: clientA1Id,
        serviceRequestId: srId,
        category: 'COMPLIANCE_ALERT',
        severity: 'high',
        title: 'ITC Mismatch Escalation',
        description: 'Vendor invoice missing in supplier GSTR-1 filing.',
      });
    expect(createEscRes.status).toBe(201);
    const escalationId = createEscRes.body.escalation._id as string;
    expect(createEscRes.body.escalation.status).toBe('OPEN');

    const listEscRes = await request(firmA.app)
      .get(`/api/v1/escalations?clientCompanyId=${clientA1Id}`)
      .set('Authorization', `Bearer ${firmA.adminToken}`);
    expect(listEscRes.status).toBe(200);
    expect(listEscRes.body.escalations.some((e: any) => String(e._id) === escalationId)).toBe(true);

    const resolveEscRes = await request(firmA.app)
      .patch(`/api/v1/escalations/${escalationId}/resolve`)
      .set('Authorization', `Bearer ${firmA.adminToken}`)
      .send({
        resolutionNotes: 'Confirmed vendor filing cycle and adjusted reconciliation workpaper.',
      });
    expect(resolveEscRes.status).toBe(200);
    expect(resolveEscRes.body.escalation.status).toBe('RESOLVED');

    // Cross-Tenant Isolation: Firm B & Client 2 under Firm A cannot read Client A1's client-value detail
    const crossFirmCv = await request(firmB.app)
      .get(`/api/v1/client-value/${clientA1Id}`)
      .set('Authorization', `Bearer ${firmB.adminToken}`);
    expect([403, 404]).toContain(crossFirmCv.status);

    const onboard2 = await request(firmA.app)
      .post('/api/clients/onboard')
      .set('Authorization', `Bearer ${firmA.adminToken}`)
      .send({
        clientName: 'Indrayani Traders Ltd',
        adminName: 'Meera Joshi',
        adminEmail: 'meera@indrayani.test',
        adminPassword: 'ClientPass!123',
      });
    expect(onboard2.status).toBe(201);

    const clientA2Login = await request(firmA.app).post('/api/v1/auth/login').send({
      email: 'meera@indrayani.test',
      password: 'ClientPass!123',
    });
    const clientA2Token = clientA2Login.body.token as string;

    const crossClientCv = await request(firmA.app)
      .get(`/api/v1/client-value/${clientA1Id}`)
      .set('Authorization', `Bearer ${clientA2Token}`);
    expect(crossClientCv.status).toBe(403);
  });
});