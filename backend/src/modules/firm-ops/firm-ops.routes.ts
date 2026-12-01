import { Router, Request, Response } from 'express';
import crypto from 'crypto';
import axios from 'axios';
import mongoose from 'mongoose';
import { requireAuth, requireCompany, type AuthedRequest } from '../../middleware/auth.middleware.js';
import { FirmWorkItemModel, ServiceDepartmentCode } from './firm-work-item.model.js';
import { FirmPaymentEventModel } from './firm-payment-event.model.js';
import { VendorModel } from '../../models/vendor.model.js';
import { aiEngine } from '../../services/ai-engine.service.js';

export const firmOpsRouter = Router();

const DEPARTMENTS: Array<{ code: ServiceDepartmentCode; name: string; highRisk: boolean }> = [
  { code: 'ACCOUNTING', name: 'Accounting & Bookkeeping', highRisk: false },
  { code: 'TAX_PREPARATION', name: 'Tax Preparation & Filing', highRisk: true },
  { code: 'GST_COMPLIANCE', name: 'GST & Compliance', highRisk: true },
  { code: 'PAYROLL_HR', name: 'Payroll & HR', highRisk: true },
  { code: 'INSURANCE_CLAIMS', name: 'Insurance Claims', highRisk: true },
  { code: 'RECRUITMENT', name: 'Recruitment & Hiring', highRisk: false },
  { code: 'CUSTOMER_SUPPORT', name: 'Customer Support', highRisk: false },
  { code: 'VENDOR_MANAGEMENT', name: 'Vendor Management', highRisk: true },
  { code: 'FINANCIAL_ADVISORY', name: 'Financial Advisory & Reporting', highRisk: false },
  { code: 'CLIENT_MANAGEMENT', name: 'Client Management', highRisk: false },
];

function getTenantContext(req: Request) {
  const user = (req as Partial<AuthedRequest>).user;
  const roleRaw = String(user?.role || 'ADMIN').toUpperCase();
  const isClient = roleRaw === 'CLIENT_ADMIN' || roleRaw === 'CLIENT_USER';
  return {
    userId: user ? String(user._id) : 'system',
    role: roleRaw,
    firmId: user?.firmId || user?.companyId || 'default-firm',
    clientCompanyId: isClient ? user?.companyId || undefined : undefined,
    vendorId: user?.vendorId || undefined,
  };
}

async function writeFirmAuditLog(entry: {
  firmId: string;
  actorId: string;
  action: string;
  resourceType: string;
  resourceId: string;
  metadata?: Record<string, unknown>;
}) {
  try {
    if (mongoose.connection.readyState === 1 && mongoose.connection.db) {
      await mongoose.connection.db.collection('auditlogs').insertOne({
        firmId: entry.firmId,
        actorId: entry.actorId,
        action: entry.action,
        resourceType: entry.resourceType,
        resourceId: entry.resourceId,
        metadata: entry.metadata || {},
        createdAt: new Date(),
      });
    }
  } catch {
    // Keep primary business flow resilient if audit collection schema differs
  }
}

function verifyHmacHex(rawBody: string, secret: string, providedHex: string): boolean {
  if (!secret || !providedHex) return false;
  const expectedHex = crypto.createHmac('sha256', secret).update(rawBody).digest('hex');
  const a = Buffer.from(expectedHex, 'utf8');
  const b = Buffer.from(providedHex.trim(), 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

firmOpsRouter.get('/overview', requireAuth, requireCompany, async (req: Request, res: Response) => {
  try {
    const ctx = getTenantContext(req);
    const filter: Record<string, unknown> = { firmId: ctx.firmId };
    if (ctx.clientCompanyId) filter.clientCompanyId = ctx.clientCompanyId;
    // A vendor only ever sees its own work; a vendor with no vendor link sees nothing.
    if (ctx.role === 'VENDOR') filter.vendorId = ctx.vendorId ?? '__no_vendor_link__';

    const items = await FirmWorkItemModel.find(filter).sort({ createdAt: -1 }).limit(100).lean();
    const pendingApprovals = items.filter((i) => i.status === 'PENDING_APPROVAL').length;
    const completed = items.filter((i) => i.status === 'COMPLETED').length;
    const totalVolumePaise = items.reduce((sum, i) => sum + (Number(i.amountPaise) || 0), 0);

    res.json({
      ok: true,
      role: ctx.role,
      departments: DEPARTMENTS,
      metrics: {
        totalItems: items.length,
        pendingApprovals,
        completed,
        totalVolumePaise,
      },
      items,
    });
  } catch (err) {
    res.status(500).json({ ok: false, message: (err as Error).message });
  }
});

firmOpsRouter.post('/work-items', requireAuth, requireCompany, async (req: Request, res: Response) => {
  try {
    const ctx = getTenantContext(req);
    if (ctx.role === 'VENDOR') {
      return res.status(403).json({ ok: false, message: 'Vendor accounts cannot create firm work items.' });
    }
    const { department, title, description, priority, amountPaise, clientCompanyId, vendorId } = req.body;
    if (vendorId) {
      const vendorInFirm = mongoose.isValidObjectId(vendorId)
        ? await VendorModel.exists({ _id: vendorId, companyId: ctx.firmId })
        : null;
      if (!vendorInFirm) {
        return res.status(400).json({ ok: false, message: 'vendorId does not belong to this firm.' });
      }
    }
    const deptMeta = DEPARTMENTS.find((d) => d.code === department);
    if (!deptMeta || !title) {
      return res.status(400).json({ ok: false, message: 'Valid department (1 of 10) and title are required.' });
    }

    const numericPaise = Math.max(0, Math.round(Number(amountPaise) || 0));
    const requiresApproval = deptMeta.highRisk || numericPaise >= 2500000;

    const item = await FirmWorkItemModel.create({
      firmId: ctx.firmId,
      clientCompanyId: ctx.clientCompanyId || clientCompanyId,
      vendorId: ctx.vendorId || vendorId,
      department,
      title,
      description: description || '',
      priority: priority || 'medium',
      amountPaise: numericPaise,
      status: 'AI_PROCESSING',
      requiresHumanApproval: requiresApproval,
      externalActionBlocked: true,
    });

    // Use the real, authenticated backend-to-engine client. The former
    // /api/v1/workflows/execute URL does not exist in the AI engine and was
    // silently swallowed, after which this route incorrectly marked work
    // COMPLETED. Never infer success from an HTTP request attempt.
    const serviceTypeByDepartment: Partial<Record<ServiceDepartmentCode, string>> = {
      ACCOUNTING: 'bookkeeping',
      TAX_PREPARATION: 'tax_preparation',
      GST_COMPLIANCE: 'tax_preparation',
      INSURANCE_CLAIMS: 'insurance_claims',
      RECRUITMENT: 'recruitment',
      CUSTOMER_SUPPORT: 'customer_support',
      FINANCIAL_ADVISORY: 'financial_reporting',
    };

    const engineInput = { title: String(title), description: String(description || ''), amountPaise: numericPaise };
    try {
      let engineResult;
      if (department === 'PAYROLL_HR') {
        // Payroll is currently exposed through the typed domain-specialist agent,
        // not the eight service-workflow registry.
        engineResult = await aiEngine.executeAgent(ctx.firmId, ctx.userId, {
          request: `${String(title)}\n${String(description || '')}`,
          serviceDomain: 'PAYROLL',
          domainPayload: engineInput,
        });
      } else {
        const serviceType = serviceTypeByDepartment[deptMeta.code];
        if (!serviceType) {
          item.status = 'NEW';
          item.aiSummary = 'No automated AI workflow is mapped to this department. Manual staff processing is required.';
          await item.save();
          return res.status(201).json({ ok: true, item, automation: 'manual_required' });
        }
        engineResult = await aiEngine.submitServiceWorkflow(ctx.firmId, ctx.userId, {
          serviceType,
          serviceRequestId: String(item._id),
          clientCompanyId: ctx.clientCompanyId,
          input: engineInput,
          config: { source: 'firm_ops', department },
        });
      }

      item.aiWorkflowRunId = engineResult.executionId;
      item.aiSummary =
        engineResult.status === 'completed'
          ? 'AI workflow completed. Human approval is still required when policy requires it.'
          : engineResult.status === 'waiting_for_input'
            ? 'AI workflow is waiting for required human input or clarification.'
            : engineResult.status === 'failed' || engineResult.status === 'timeout'
              ? String((engineResult.error as { message?: string } | null)?.message || 'AI workflow failed.')
              : `AI workflow status: ${engineResult.status}.`;

      if (engineResult.status === 'failed' || engineResult.status === 'timeout') {
        item.status = 'FAILED';
      } else if (engineResult.status === 'waiting_for_input') {
        item.status = 'WAITING_FOR_INPUT';
      } else if (engineResult.status === 'completed') {
        item.status = requiresApproval ? 'PENDING_APPROVAL' : 'COMPLETED';
      } else {
        item.status = 'AI_PROCESSING';
      }
      await item.save();

      if (item.status === 'FAILED') {
        return res.status(502).json({ ok: false, item, message: item.aiSummary });
      }
    } catch (error) {
      item.status = 'FAILED';
      item.aiSummary = error instanceof Error ? error.message : 'AI workflow failed unexpectedly.';
      await item.save();
      return res.status(502).json({ ok: false, item, message: item.aiSummary });
    }

    await writeFirmAuditLog({
      firmId: ctx.firmId,
      actorId: ctx.userId,
      action: 'firm_ops.work_item.created',
      resourceType: 'firm_work_item',
      resourceId: String(item._id),
      metadata: { department, status: item.status, amountPaise: numericPaise },
    });

    res.status(201).json({ ok: true, item });
  } catch (err) {
    res.status(500).json({ ok: false, message: (err as Error).message });
  }
});

firmOpsRouter.patch('/work-items/:id/approve', requireAuth, requireCompany, async (req: Request, res: Response) => {
  try {
    const ctx = getTenantContext(req);
    if (!['ADMIN', 'MANAGER', 'OWNER'].includes(ctx.role)) {
      return res.status(403).json({ ok: false, message: 'Only Admin or Manager can authorize high-risk actions.' });
    }
    const { decision } = req.body;
    const item = await FirmWorkItemModel.findOne({ _id: req.params.id, firmId: ctx.firmId });
    if (!item) return res.status(404).json({ ok: false, message: 'Work item not found.' });

    const normalizedDecision = decision === 'REJECTED' ? 'REJECTED' : 'APPROVED';
    item.status = normalizedDecision;
    item.approvedBy = ctx.userId;
    item.externalActionBlocked = normalizedDecision !== 'APPROVED';
    await item.save();

    await writeFirmAuditLog({
      firmId: ctx.firmId,
      actorId: ctx.userId,
      action: `firm_ops.work_item.${normalizedDecision.toLowerCase()}`,
      resourceType: 'firm_work_item',
      resourceId: String(item._id),
      metadata: { decision: normalizedDecision, externalActionBlocked: item.externalActionBlocked },
    });

    res.json({ ok: true, item });
  } catch (err) {
    res.status(500).json({ ok: false, message: (err as Error).message });
  }
});

firmOpsRouter.post('/payments/razorpay/order', requireAuth, requireCompany, async (req: Request, res: Response) => {
  const ctx = getTenantContext(req);
  const keyId = process.env.RAZORPAY_KEY_ID;
  const keySecret = process.env.RAZORPAY_KEY_SECRET;
  const amountPaise = Math.max(100, Math.round(Number(req.body.amountPaise) || 0));
  if (!keyId || !keySecret) {
    return res.status(503).json({
      ok: false,
      blockedByCredentials: true,
      message: 'RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET must be configured in backend/.env',
    });
  }
  const auth = Buffer.from(`${keyId}:${keySecret}`).toString('base64');
  let orderRes;
  try {
    orderRes = await axios.post(
      'https://api.razorpay.com/v1/orders',
      { amount: amountPaise, currency: 'INR', receipt: `cos_${Date.now()}` },
      { headers: { Authorization: `Basic ${auth}` }, timeout: 15000 }
    );
  } catch (err) {
    // Express 4 does not catch async rejections: without this the request hangs.
    return res.status(502).json({ ok: false, message: `Razorpay order creation failed: ${(err as Error).message}` });
  }

  await writeFirmAuditLog({
    firmId: ctx.firmId,
    actorId: ctx.userId,
    action: 'firm_ops.razorpay.order_created',
    resourceType: 'payment_order',
    resourceId: String(orderRes.data?.id || 'unknown'),
    metadata: { amountPaise },
  });

  res.json({ ok: true, keyId, order: orderRes.data });
});

firmOpsRouter.post('/payments/razorpay/verify', requireAuth, requireCompany, async (req: Request, res: Response) => {
  const ctx = getTenantContext(req);
  const keySecret = process.env.RAZORPAY_KEY_SECRET;
  if (!keySecret) {
    return res.status(503).json({ ok: false, blockedByCredentials: true, message: 'RAZORPAY_KEY_SECRET missing' });
  }
  const { razorpay_order_id, razorpay_payment_id, razorpay_signature, amountPaise } = req.body;
  if (!razorpay_order_id || !razorpay_payment_id || !razorpay_signature) {
    return res.status(400).json({ ok: false, message: 'Missing Razorpay verification fields' });
  }

  const valid = verifyHmacHex(
    `${razorpay_order_id}|${razorpay_payment_id}`,
    keySecret,
    String(razorpay_signature)
  );
  if (!valid) {
    return res.status(400).json({ ok: false, message: 'Invalid Razorpay signature' });
  }

  const eventKey = `verify:${razorpay_payment_id}`;
  const existing = await FirmPaymentEventModel.findOne({ eventKey }).lean();
  if (existing) {
    return res.json({
      ok: true,
      verified: true,
      duplicate: true,
      paymentId: razorpay_payment_id,
      orderId: razorpay_order_id,
    });
  }

  await FirmPaymentEventModel.create({
    firmId: ctx.firmId,
    eventKey,
    eventType: 'payment.verify',
    orderId: String(razorpay_order_id),
    paymentId: String(razorpay_payment_id),
    amountPaise: Math.max(0, Math.round(Number(amountPaise) || 0)),
    status: 'VERIFIED',
    verifiedByWebhook: false,
  });

  await writeFirmAuditLog({
    firmId: ctx.firmId,
    actorId: ctx.userId,
    action: 'firm_ops.razorpay.payment_verified',
    resourceType: 'payment',
    resourceId: String(razorpay_payment_id),
    metadata: { orderId: razorpay_order_id },
  });

  res.json({ ok: true, verified: true, duplicate: false, paymentId: razorpay_payment_id });
});

firmOpsRouter.post('/payments/razorpay/webhook', async (req: Request, res: Response) => {
  const webhookSecret = process.env.RAZORPAY_WEBHOOK_SECRET;
  if (!webhookSecret) {
    return res.status(503).json({
      ok: false,
      blockedByCredentials: true,
      message: 'RAZORPAY_WEBHOOK_SECRET missing',
    });
  }

  const signature = String(req.headers['x-razorpay-signature'] || '');
  const rawBody =
    (req as Request & { rawBody?: string }).rawBody || JSON.stringify(req.body || {});

  if (!verifyHmacHex(rawBody, webhookSecret, signature)) {
    return res.status(400).json({ ok: false, message: 'Invalid webhook signature' });
  }

  const eventType = String(req.body?.event || 'payment.event');
  const paymentEntity = req.body?.payload?.payment?.entity || {};
  const paymentId = paymentEntity.id ? String(paymentEntity.id) : undefined;
  const orderId = paymentEntity.order_id ? String(paymentEntity.order_id) : undefined;
  const amountPaise = Math.max(0, Math.round(Number(paymentEntity.amount) || 0));
  const eventKey = `webhook:${paymentId || orderId || crypto.createHash('sha256').update(rawBody).digest('hex')}:${eventType}`;

  const existing = await FirmPaymentEventModel.findOne({ eventKey }).lean();
  if (existing) {
    return res.json({ ok: true, duplicate: true, eventType, eventKey });
  }

  const firmId = String(paymentEntity.notes?.firmId || 'default-firm');
  const mappedStatus =
    eventType.includes('refund')
      ? 'REFUNDED'
      : eventType.includes('failed')
        ? 'FAILED'
        : 'CAPTURED';

  await FirmPaymentEventModel.create({
    firmId,
    eventKey,
    eventType,
    orderId,
    paymentId,
    amountPaise,
    status: mappedStatus,
    verifiedByWebhook: true,
  });

  await writeFirmAuditLog({
    firmId,
    actorId: 'razorpay_webhook',
    action: `firm_ops.razorpay.webhook.${eventType}`,
    resourceType: 'payment_webhook',
    resourceId: paymentId || orderId || eventKey,
    metadata: { eventType, amountPaise, status: mappedStatus },
  });

  res.json({ ok: true, duplicate: false, eventType, status: mappedStatus });
});
