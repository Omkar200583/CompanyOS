import { Router, type Request, type Response } from 'express';
import crypto from 'node:crypto';
import axios from 'axios';
import { requireAuth, requireCompany, type AuthedRequest } from '../../middleware/auth.middleware.js';
import { requireRole } from '../../middleware/role.middleware.js';
import { FirmPaymentEventModel, type IFirmPaymentEvent } from '../firm-ops/firm-payment-event.model.js';
import { SubscriptionBillingLedgerModel } from '../../models/subscription-billing-ledger.model.js';
import { buildSignedOffDeliverablePdf } from '../../services/deliverable-pdf.service.js';
import { writeAudit } from '../../models/audit-log.model.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { verifyHmacHex } from '../../utils/payment-crypto.js';
import { BadRequestError, NotFoundError } from '../../utils/errors.js';
import { UserModel } from '../../models/user.model.js';
import { notifyPaymentConfirmation, notifyPaymentFailed } from '../../services/email/email-hooks.js';
import { ServiceCatalogModel } from '../../models/service-catalog.model.js';
import {
  activateSubscriptionForPurchase,
  expectedServicePricePaise,
} from '../../services/subscription-activation.service.js';

export const paymentsRouter = Router();

/** Extract the paying firm + ledger entry from the order notes we attached at order creation. */
function webhookScope(event: Record<string, any>): { firmId: string; billingLedgerEntryId: string | null } {
  const entity = event?.payload?.payment?.entity ?? {};
  const notes = entity.notes ?? {};
  return {
    firmId: String(notes.firmId || entity.firmId || 'UNSCOPED'),
    billingLedgerEntryId: typeof notes.billingLedgerEntryId === 'string' ? notes.billingLedgerEntryId : null,
  };
}

/**
 * POST /api/v1/payments/webhook — Razorpay server-to-server events.
 * Unauthenticated by design; secured by verifying the x-razorpay-signature
 * HMAC-SHA256 of the RAW request body against RAZORPAY_WEBHOOK_SECRET.
 * Duplicate deliveries are ignored via the unique eventKey
 * ("webhook:<eventId>"), so replaying the same webhook never double-credits.
 */
paymentsRouter.post(
  '/payments/webhook',
  asyncHandler(async (req: Request, res: Response) => {
    const secret = process.env.RAZORPAY_WEBHOOK_SECRET;
    const signature = String(req.headers['x-razorpay-signature'] || '');
    const raw = (req as Request & { rawBody?: Buffer }).rawBody?.toString('utf8');

    if (!secret) {
      res.status(503).json({ error: { code: 'PAYMENT_UNCONFIGURED', message: 'RAZORPAY_WEBHOOK_SECRET is not configured on the backend.' } });
      return;
    }
    if (!raw || !signature || !verifyHmacHex(raw, secret, signature)) {
      res.status(400).json({ error: { code: 'INVALID_WEBHOOK_SIGNATURE', message: 'Webhook signature verification failed' } });
      return;
    }

    const event = (req.body ?? {}) as Record<string, any>;
    const entity = event?.payload?.payment?.entity ?? {};
    const paymentId = String(entity.id || '');
    const orderId = String(entity.order_id || '');
    const { firmId, billingLedgerEntryId } = webhookScope(event);
    const eventId = String(event.id || `${event.event}:${paymentId}:${event.created_at ?? ''}`);
    const eventKey = `webhook:${eventId}`;

    // Idempotency: the unique index makes replays a no-op.
    const duplicate = await FirmPaymentEventModel.findOne({ eventKey }).lean<IFirmPaymentEvent | null>();
    if (duplicate) {
      res.json({ ok: true, duplicate: true, eventKey });
      return;
    }

    const amountPaise = Math.max(0, Math.round(Number(entity.amount) || 0));

    if (event.event === 'payment.captured' || event.event === 'order.paid' || event.event === 'payment.success') {
      const record = await FirmPaymentEventModel.create({
        firmId,
        eventKey,
        eventType: String(event.event),
        orderId,
        paymentId,
        amountPaise,
        status: 'VERIFIED',
        verifiedByWebhook: true,
      });
      let ledgerEntry = null;
      if (billingLedgerEntryId) {
        ledgerEntry = await SubscriptionBillingLedgerModel.findOneAndUpdate(
          { _id: billingLedgerEntryId, firmId },
          { $set: { status: 'paid', paidAt: new Date(), providerPaymentId: paymentId } },
          { new: true },
        );
      }
      // Brevo payment confirmation to the client company's administrator
      // (fire-and-forget; the payment itself is already persisted and audited).
      try {
        const targetCompanyId = ledgerEntry?.clientCompanyId ?? (firmId !== 'UNSCOPED' ? firmId : null);
        if (targetCompanyId) {
          const recipient = await UserModel.findOne({ companyId: targetCompanyId, isActive: true }).sort({ createdAt: 1 }).lean();
          if (recipient) {
            notifyPaymentConfirmation({
              to: recipient.email,
              name: recipient.name,
              amount: `₹${(amountPaise / 100).toFixed(2)}`,
              invoiceNumber: ledgerEntry?.invoiceNumber,
              method: 'Razorpay',
              paymentId: String(record._id),
              firmId: firmId !== 'UNSCOPED' ? firmId : null,
              userId: String(recipient._id),
            });
          }
        }
      } catch {
        // never fail the webhook because of an email problem
      }
      await writeAudit({
        companyId: firmId === 'UNSCOPED' ? null : firmId,
        actor: { userId: 'razorpay-webhook', email: 'webhook@razorpay', role: 'system' },
        action: 'payment.webhook_captured',
        resourceType: 'payment',
        resourceId: paymentId || eventKey,
        metadata: { orderId, amountPaise, eventId },
        ip: req.ip ?? null,
      });
      res.json({ ok: true, paymentId: String(record._id), status: record.status });
      return;
    }

    if (event.event === 'payment.failed') {
      const record = await FirmPaymentEventModel.create({
        firmId,
        eventKey,
        eventType: 'payment.failed',
        orderId,
        paymentId,
        amountPaise,
        status: 'FAILED',
        verifiedByWebhook: true,
        failureReason: String(entity.error_description || entity.error_reason || 'Payment failed at provider').slice(0, 1000),
      });
      // Brevo payment-failure notification (fire-and-forget).
      try {
        const targetCompanyId = firmId !== 'UNSCOPED' ? firmId : null;
        if (targetCompanyId) {
          const recipient = await UserModel.findOne({ companyId: targetCompanyId, isActive: true }).sort({ createdAt: 1 }).lean();
          if (recipient) {
            notifyPaymentFailed({
              to: recipient.email,
              name: recipient.name,
              reason: record.failureReason ?? undefined,
              paymentId: String(record._id),
              firmId,
            });
          }
        }
      } catch {
        // never fail the webhook because of an email problem
      }
      await writeAudit({
        companyId: firmId === 'UNSCOPED' ? null : firmId,
        actor: { userId: 'razorpay-webhook', email: 'webhook@razorpay', role: 'system' },
        action: 'payment.webhook_failed',
        resourceType: 'payment',
        resourceId: paymentId || eventKey,
        metadata: { orderId, reason: record.failureReason, eventId },
        ip: req.ip ?? null,
      });
      res.json({ ok: true, paymentId: String(record._id), status: record.status });
      return;
    }

    if (event.event === 'refund.processed') {
      const record = await FirmPaymentEventModel.create({
        firmId,
        eventKey,
        eventType: 'refund.processed',
        orderId,
        paymentId,
        amountPaise,
        status: 'REFUNDED',
        verifiedByWebhook: true,
      });
      await FirmPaymentEventModel.updateMany(
        { paymentId, firmId, status: { $in: ['VERIFIED', 'CAPTURED'] }, eventKey: { $ne: eventKey } },
        { $set: { status: 'REFUNDED' } },
      );
      await writeAudit({
        companyId: firmId === 'UNSCOPED' ? null : firmId,
        actor: { userId: 'razorpay-webhook', email: 'webhook@razorpay', role: 'system' },
        action: 'payment.webhook_refunded',
        resourceType: 'payment',
        resourceId: paymentId || eventKey,
        metadata: { orderId, amountPaise, eventId },
        ip: req.ip ?? null,
      });
      res.json({ ok: true, paymentId: String(record._id), status: record.status });
      return;
    }

    // Unknown event types are acknowledged so the provider stops retrying.
    res.json({ ok: true, ignored: String(event.event ?? 'unknown') });
  }),
);

/**
 * GET /api/v1/payments/reconcile — internal consistency report (admin/manager):
 *  - ledger entries marked paid with no verified payment event behind them;
 *  - verified payment events whose ledger entry is still unpaid;
 *  - duplicate payment records for one provider payment id.
 * Does NOT change any state — reconciliation is report-only; discrepancies
 * must be resolved deliberately (refund or ledger correction).
 */
paymentsRouter.get(
  '/payments/reconcile',
  requireAuth,
  requireCompany,
  requireRole('admin', 'manager'),
  asyncHandler(async (req: Request, res: Response) => {
    const user = (req as AuthedRequest).user;
    const firmId = user.firmId || user.companyId!;

    const [events, ledger] = await Promise.all([
      FirmPaymentEventModel.find({ firmId, status: { $in: ['VERIFIED', 'CAPTURED'] } }).lean<IFirmPaymentEvent[]>(),
      SubscriptionBillingLedgerModel.find({ firmId }).lean<Record<string, any>[]>(),
    ]);

    // Exact link: ledger.providerPaymentId is only written after server-side
    // signature verification (checkout verify or webhook).
    const verifiedPaymentIds = new Set(events.map((ev) => ev.paymentId).filter(Boolean) as string[]);
    const ledgerPaidNoEvent = ledger
      .filter((l) => l.status === 'paid' && l.providerPaymentId && !verifiedPaymentIds.has(String(l.providerPaymentId)))
      .map((l) => ({ ledgerEntryId: String(l._id), invoiceNumber: l.invoiceNumber, providerPaymentId: l.providerPaymentId, clientCompanyId: l.clientCompanyId }));
    // Paid without any server-verified provider reference — must never exist.
    const ledgerPaidMissingProof = ledger
      .filter((l) => l.status === 'paid' && !l.providerPaymentId)
      .map((l) => ({ ledgerEntryId: String(l._id), invoiceNumber: l.invoiceNumber, clientCompanyId: l.clientCompanyId }));
    // Verified provider payment whose ledger entry was never settled.
    const ledgerByPaymentId = new Map(ledger.filter((l) => l.providerPaymentId).map((l) => [String(l.providerPaymentId), l]));
    const eventWithoutPaidLedger: Array<{ paymentId: string; ledgerEntryId: string | null }> = [];
    for (const pid of verifiedPaymentIds) {
      const entry = ledgerByPaymentId.get(pid);
      if (entry && entry.status !== 'paid') {
        eventWithoutPaidLedger.push({ paymentId: pid, ledgerEntryId: String(entry._id) });
      }
    }
    // Amount discrepancies between the provider event and the settled ledger entry.
    const amountMismatches: Array<{ paymentId: string; eventPaise: number; ledgerPaise: number }> = [];
    for (const ev of events) {
      const entry = ev.paymentId ? ledgerByPaymentId.get(ev.paymentId) : undefined;
      if (entry && Number(entry.totalAmountRupees) * 100 !== ev.amountPaise) {
        amountMismatches.push({ paymentId: ev.paymentId!, eventPaise: ev.amountPaise, ledgerPaise: Number(entry.totalAmountRupees) * 100 });
      }
    }

    res.json({
      ok: true,
      summary: {
        verifiedEvents: events.length,
        paidLedgerEntries: ledger.filter((l) => l.status === 'paid').length,
        paidNoEventCount: ledgerPaidNoEvent.length,
        paidMissingProofCount: ledgerPaidMissingProof.length,
        eventWithoutPaidLedgerCount: eventWithoutPaidLedger.length,
        amountMismatchCount: amountMismatches.length,
        consistent: ledgerPaidNoEvent.length === 0 && ledgerPaidMissingProof.length === 0 && eventWithoutPaidLedger.length === 0 && amountMismatches.length === 0,
      },
      paidNoEvent: ledgerPaidNoEvent.slice(0, 100),
      paidMissingProof: ledgerPaidMissingProof.slice(0, 100),
      eventWithoutPaidLedger: eventWithoutPaidLedger.slice(0, 100),
      amountMismatches: amountMismatches.slice(0, 100),
    });
  }),
);

paymentsRouter.post(
  '/payments/order',
  requireAuth,
  requireCompany,
  asyncHandler(async (req: Request, res: Response) => {
    const user = (req as AuthedRequest).user;
    const firmId = user.firmId || user.companyId!;
    const keyId = process.env.RAZORPAY_KEY_ID;
    const keySecret = process.env.RAZORPAY_KEY_SECRET;
    let amountPaise = Math.max(100, Math.round(Number(req.body?.amountPaise) || 0));

    // Service purchases MUST be priced server-side from the catalog. The
    // catalog id is the source of truth for the amount, so a tampered client
    // amount can never buy a subscription for less than its price. Validated
    // before the provider-key check so a mispriced order is rejected (400)
    // even when payments are not configured (503).
    const serviceId =
      typeof req.body?.serviceId === 'string' && req.body.serviceId.trim()
        ? req.body.serviceId.trim()
        : null;
    const billingCycle = req.body?.billingCycle === 'annual' ? 'annual' : 'monthly';
    if (serviceId) {
      const service = await ServiceCatalogModel.findById(serviceId).lean();
      if (!service || !service.active) {
        throw new NotFoundError('Service catalog entry not found or inactive');
      }
      const expectedPaise = expectedServicePricePaise(service, billingCycle);
      if (amountPaise !== expectedPaise) {
        throw new BadRequestError(
          `Order amount for ${service.name} (${billingCycle}) must be ${expectedPaise} paise per the catalog price (received ${amountPaise})`,
        );
      }
    }

    if (!keyId || !keySecret) {
      res.status(503).json({
        error: { code: 'PAYMENT_UNCONFIGURED', message: 'RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET are not configured on the backend.' },
      });
      return;
    }

    const auth = Buffer.from(`${keyId}:${keySecret}`).toString('base64');
    const orderRes = await axios.post(
      'https://api.razorpay.com/v1/orders',
      {
        amount: amountPaise,
        currency: 'INR',
        receipt: `cos_${Date.now()}`,
        notes: {
          ...(req.body?.notes || {}),
          ...(serviceId ? { serviceId, billingCycle } : {}),
          // Server-bound fields come AFTER the client notes spread so client
          // input can never overwrite the tenant/scope the webhook and the
          // verify-activation logic rely on (cross-tenant hardening).
          firmId,
          clientCompanyId: user.companyId,
          purpose: req.body?.purpose || 'SERVICE_PURCHASE',
        },
      },
      { headers: { Authorization: `Basic ${auth}` } },
    );

    await writeAudit({
      companyId: firmId,
      actor: { userId: String(user._id), email: user.email, role: user.role },
      action: 'payment.order_created',
      resourceType: 'payment_order',
      resourceId: String(orderRes.data?.id || 'unknown'),
      metadata: { amountPaise, purpose: req.body?.purpose },
      ip: req.ip ?? null,
    });

    res.json({ ok: true, keyId, order: orderRes.data });
  }),
);

paymentsRouter.post(
  '/payments/verify',
  requireAuth,
  requireCompany,
  asyncHandler(async (req: Request, res: Response) => {
    const user = (req as AuthedRequest).user;
    const firmId = user.firmId || user.companyId!;
    const keySecret = process.env.RAZORPAY_KEY_SECRET;
    if (!keySecret) {
      res.status(503).json({ error: { code: 'PAYMENT_UNCONFIGURED', message: 'RAZORPAY_KEY_SECRET missing' } });
      return;
    }

    const { razorpay_order_id, razorpay_payment_id, razorpay_signature, amountPaise, billingLedgerEntryId } = req.body || {};
    if (!razorpay_order_id || !razorpay_payment_id || !razorpay_signature) {
      throw new BadRequestError('Missing Razorpay verification fields');
    }

    const valid = verifyHmacHex(`${razorpay_order_id}|${razorpay_payment_id}`, keySecret, String(razorpay_signature));
    if (!valid) {
      throw new BadRequestError('Invalid Razorpay signature');
    }

    const eventKey = `verify:${razorpay_payment_id}`;
    let record = await FirmPaymentEventModel.findOne({ eventKey });
    if (!record) {
      record = await FirmPaymentEventModel.create({
        firmId,
        eventKey,
        eventType: 'payment.verify',
        orderId: String(razorpay_order_id),
        paymentId: String(razorpay_payment_id),
        amountPaise: Math.max(0, Math.round(Number(amountPaise) || 0)),
        status: 'VERIFIED',
        verifiedByWebhook: false,
      });
    }

    if (billingLedgerEntryId) {
      await SubscriptionBillingLedgerModel.updateOne(
        { _id: billingLedgerEntryId, firmId },
        { $set: { status: 'paid', paidAt: new Date(), providerPaymentId: String(razorpay_payment_id) } },
      );
    }

    // Complete the purchase lifecycle: a verified payment for a catalog
    // service activates (or extends) the client's subscription for THAT
    // service. The service binding comes from the SERVER-CREATED order
    // (fetched back from the provider), never from client input, so a
    // verified payment cannot activate a service it did not pay for.
    let subscriptionActivated: { id: string; serviceId: string; status: string; renewalDate: Date } | null = null;
    let activationWarning: string | null = null;
    try {
      const basicAuth = Buffer.from(`${process.env.RAZORPAY_KEY_ID}:${keySecret}`).toString('base64');
      const orderRes = await axios.get(
        `https://api.razorpay.com/v1/orders/${encodeURIComponent(String(razorpay_order_id))}`,
        { headers: { Authorization: `Basic ${basicAuth}` }, timeout: 10000 },
      );
      const notes = ((orderRes.data as Record<string, any>)?.notes ?? {}) as Record<string, string | undefined>;
      if (notes.purpose === 'SERVICE_PURCHASE' && notes.serviceId) {
        const scopeClientCompanyId =
          user.role === 'CLIENT_ADMIN' || user.role === 'CLIENT_USER'
            ? user.companyId!
            : (notes.clientCompanyId || user.companyId!);
        const activated = await activateSubscriptionForPurchase({
          firmId,
          clientCompanyId: scopeClientCompanyId,
          serviceId: notes.serviceId,
          billingCycle: notes.billingCycle === 'annual' ? 'annual' : 'monthly',
          paymentId: String(razorpay_payment_id),
          actorId: String(user._id),
          actorEmail: user.email,
          actorRole: user.role,
        });
        subscriptionActivated = {
          id: String(activated.subscription._id),
          serviceId: notes.serviceId,
          status: String(activated.subscription.status),
          renewalDate: activated.subscription.renewalDate,
        };
      }
    } catch (err) {
      // The payment itself is already verified and persisted — activation
      // failures are surfaced to the caller and visible in reconciliation
      // instead of silently dropping the purchased subscription.
      activationWarning = `Payment verified, but the subscription could not be activated: ${
        err instanceof Error ? err.message : String(err)
      }`.slice(0, 300);
      console.warn(`[payments] ${activationWarning}`);
    }

    await writeAudit({
      companyId: firmId,
      actor: { userId: String(user._id), email: user.email, role: user.role },
      action: 'payment.verified',
      resourceType: 'payment',
      resourceId: String(razorpay_payment_id),
      metadata: { orderId: razorpay_order_id, subscriptionActivated: subscriptionActivated?.id ?? null },
      ip: req.ip ?? null,
    });

    res.json({
      ok: true,
      verified: true,
      payment: record,
      ...(subscriptionActivated ? { subscriptionActivated } : {}),
      ...(activationWarning ? { activationWarning } : {}),
    });
  }),
);

paymentsRouter.get(
  '/payments',
  requireAuth,
  requireCompany,
  asyncHandler(async (req: Request, res: Response) => {
    const user = (req as AuthedRequest).user;
    const firmId = user.firmId || user.companyId!;
    // 'subscription.activation' records are idempotency markers for the
    // purchase lifecycle, not customer-facing payments — keep them out of the
    // payment history list (reconciliation still sees everything).
    const filter: Record<string, unknown> = { firmId, eventType: { $ne: 'subscription.activation' } };
    if (typeof req.query.status === 'string' && req.query.status) {
      filter.status = req.query.status.toUpperCase();
    }
    const limit = Math.min(200, Math.max(1, Number(req.query.limit) || 50));
    const payments = await FirmPaymentEventModel.find(filter).sort({ createdAt: -1 }).limit(limit).lean<IFirmPaymentEvent[]>();
    res.json({
      ok: true,
      payments: payments.map((p) => ({
        id: String(p._id),
        paymentId: p.paymentId || String(p._id),
        orderId: p.orderId,
        amountPaise: p.amountPaise,
        status: p.status,
        eventType: p.eventType,
        createdAt: p.createdAt,
      })),
    });
  }),
);

paymentsRouter.get(
  '/payments/:paymentId',
  requireAuth,
  requireCompany,
  asyncHandler(async (req: Request, res: Response) => {
    const user = (req as AuthedRequest).user;
    const firmId = user.firmId || user.companyId!;
    const payment = await FirmPaymentEventModel.findOne({
      firmId,
      $or: [{ paymentId: req.params.paymentId }, { orderId: req.params.paymentId }],
    }).lean<IFirmPaymentEvent | null>();
    if (!payment) throw new NotFoundError('Payment record not found');
    res.json({ ok: true, payment });
  }),
);

paymentsRouter.post(
  '/payments/:paymentId/refund',
  requireAuth,
  requireCompany,
  asyncHandler(async (req: Request, res: Response) => {
    const user = (req as AuthedRequest).user;
    const firmId = user.firmId || user.companyId!;
    const payment = await FirmPaymentEventModel.findOne({
      firmId,
      $or: [{ paymentId: req.params.paymentId }, { orderId: req.params.paymentId }],
    });
    if (!payment) throw new NotFoundError('Payment record not found');
    payment.status = 'REFUNDED';
    await payment.save();
    res.json({ ok: true, payment });
  }),
);

paymentsRouter.get(
  '/payments/:paymentId/invoice.pdf',
  requireAuth,
  requireCompany,
  asyncHandler(async (req: Request, res: Response) => {
    const user = (req as AuthedRequest).user;
    const firmId = user.firmId || user.companyId!;
    const payment = await FirmPaymentEventModel.findOne({
      firmId,
      $or: [{ paymentId: req.params.paymentId }, { orderId: req.params.paymentId }],
    }).lean<IFirmPaymentEvent | null>();
    if (!payment) throw new NotFoundError('Payment record not found');

    const pdf = buildSignedOffDeliverablePdf({
      id: String(payment._id),
      serviceRequestId: payment.orderId || req.params.paymentId,
      firmId,
      clientCompanyId: user.companyId!,
      title: `Payment Receipt - ${payment.paymentId || req.params.paymentId}`,
      summary: `Verified payment of INR ${(payment.amountPaise / 100).toFixed(2)} for Order ${payment.orderId || 'N/A'} (${payment.status}).`,
      auditHash: crypto.createHash('sha256').update(JSON.stringify(payment)).digest('hex'),
      deliveryStatus: 'DELIVERED',
      completedAt: payment.createdAt,
    });

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="companyos-invoice-${req.params.paymentId}.pdf"`);
    res.send(pdf.buffer);
  }),
);
