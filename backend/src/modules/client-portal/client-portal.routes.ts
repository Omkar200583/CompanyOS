import { Router } from 'express';
import type { Request, Response, NextFunction } from 'express';
import bcrypt from 'bcrypt';
import multer from 'multer';
import { createHash, randomUUID } from 'node:crypto';
import { z } from 'zod';
import { requireAuth, requireCompany, type AuthedRequest } from '../../middleware/auth.middleware.js';
import { requireRole } from '../../middleware/role.middleware.js';
import { UserModel, type IUser } from '../../models/user.model.js';
import { CompanyModel } from '../../models/company.model.js';
import { ServiceCatalogModel, type ServiceDomain } from '../../models/service-catalog.model.js';
import { ClientSubscriptionModel } from '../../models/client-subscription.model.js';
import { ServiceRequestModel } from '../../models/service-request.model.js';
import { DeliverableReportModel } from '../../models/deliverable-report.model.js';
import { ClientNotificationModel } from '../../models/client-notification.model.js';
import { emitNotification, runSlaAndDocumentScan } from '../../services/notification.service.js';
import { buildSignedOffDeliverablePdf } from '../../services/deliverable-pdf.service.js';
import { parseDocumentCsv } from '../../services/csv-intake.service.js';
import { serviceTypeForDomain, runServiceWorkflowForRequest, markFailed as markServiceWorkflowFailed, fetchServiceExecutionDetail, decideServiceExecution, type ServiceExecutionDetail } from '../../services/service-execution.service.js';
import {
  createSubscriptionLedgerEntry,
  formatBillingLedgerCsv,
  listBillingLedger,
} from '../../services/billing-ledger.service.js';
import {
  getSchedulerStatus,
  runSchedulerTickOnce,
} from '../../services/scheduler.service.js';
import { SubscriptionBillingLedgerModel } from '../../models/subscription-billing-ledger.model.js';
import { FirmPaymentEventModel } from '../firm-ops/firm-payment-event.model.js';
import { verifyHmacHex } from '../../utils/payment-crypto.js';
import { writeAudit } from '../../models/audit-log.model.js';
import { saveServiceRequestDocument, readFile, verifyUploadContent } from '../../services/storage.service.js';
import { aiEngine } from '../../services/ai-engine.service.js';
import { applyJobTransition, displayStatus, REVIEW_QUEUE_STATUSES, type JobActor } from '../../services/service-job.service.js';
import { resolveFirmForSelfRegistration } from '../../services/firm-resolution.service.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { notifyServiceRequestConfirmation, notifyMissingDocuments } from '../../services/email/email-hooks.js';
import { signToken } from '../../utils/jwt.js';
import { BadGatewayError, BadRequestError, ConflictError, ForbiddenError, NotFoundError } from '../../utils/errors.js';

export const clientPortalRouter = Router();

const DEFAULT_CATALOG_SERVICES: Array<{
  name: string;
  slug: string;
  description: string;
  serviceDomain: ServiceDomain;
  requiredDocumentTypes: string[];
  slaHours: number;
  pricingTier: 'starter' | 'growth' | 'enterprise';
  monthlyPricePaise: number;
  annualPricePaise: number;
  assignedWorkflowGraph: string;
  configMetadata: Record<string, unknown>;
}> = [
  {
    name: 'Accounting & Double-Entry Bookkeeping',
    slug: 'accounting-bookkeeping',
    description: 'Automated ledger posting, bank statement reconciliation, trial balance, and P&L preparation with CPA/CA sign-off.',
    serviceDomain: 'ACCOUNTING',
    requiredDocumentTypes: ['bank_statement', 'sales_register', 'purchase_invoices'],
    slaHours: 24,
    pricingTier: 'growth',
    monthlyPricePaise: 1499900,
    annualPricePaise: 14999000,
    assignedWorkflowGraph: 'companyos_default',
    configMetadata: { requiresExpertSignOff: true, defaultAgent: 'finance' },
  },
  {
    name: 'GST & Tax Compliance (GSTR-1 / 2B / 3B)',
    slug: 'gst-tax-compliance',
    description: 'GSTR-2B input tax credit reconciliation, CGST/SGST/IGST liability computation, and CA-authorized return workpapers.',
    serviceDomain: 'TAX_GST',
    requiredDocumentTypes: ['gstr_2b', 'purchase_register', 'sales_invoices'],
    slaHours: 48,
    pricingTier: 'growth',
    monthlyPricePaise: 1999900,
    annualPricePaise: 19999000,
    assignedWorkflowGraph: 'companyos_default',
    configMetadata: { requiresExpertSignOff: true, defaultAgent: 'compliance' },
  },
  {
    name: 'Payroll & Statutory HR Operations',
    slug: 'payroll-hr-operations',
    description: 'Deterministic monthly payroll runs with PF, ESI, Professional Tax, TDS calculation, payslips, and bank payout files.',
    serviceDomain: 'PAYROLL',
    requiredDocumentTypes: ['attendance_sheet', 'employee_master'],
    slaHours: 24,
    pricingTier: 'growth',
    monthlyPricePaise: 1299900,
    annualPricePaise: 12999000,
    assignedWorkflowGraph: 'companyos_default',
    configMetadata: { requiresExpertSignOff: true, defaultAgent: 'finance' },
  },
  {
    name: 'Insurance Claims Assessment',
    slug: 'insurance-claims-assessment',
    description: 'Policy coverage verification, exclusion screening, fraud indicator checks, and structured settlement recommendations.',
    serviceDomain: 'INSURANCE',
    requiredDocumentTypes: ['policy_document', 'claim_form', 'supporting_bills'],
    slaHours: 36,
    pricingTier: 'enterprise',
    monthlyPricePaise: 2499900,
    annualPricePaise: 24999000,
    assignedWorkflowGraph: 'companyos_default',
    configMetadata: { requiresExpertSignOff: true, defaultAgent: 'verification' },
  },
  {
    name: 'Recruitment & Talent Evaluation',
    slug: 'recruitment-hiring',
    description: 'Job-criteria resume parsing, structured skill matrix scoring, interview scheduling packs, and human-authorized offer drafts.',
    serviceDomain: 'RECRUITMENT',
    requiredDocumentTypes: ['job_description', 'candidate_resumes'],
    slaHours: 24,
    pricingTier: 'starter',
    monthlyPricePaise: 999900,
    annualPricePaise: 9999000,
    assignedWorkflowGraph: 'companyos_default',
    configMetadata: { requiresExpertSignOff: true, defaultAgent: 'document' },
  },
  {
    name: 'Customer Support & SLA Desk',
    slug: 'customer-support-desk',
    description: 'Automated ticket triage, knowledge-grounded response drafts, SLA escalation, and policy-gated refund reviews.',
    serviceDomain: 'CUSTOMER_SUPPORT',
    requiredDocumentTypes: ['support_export'],
    slaHours: 12,
    pricingTier: 'starter',
    monthlyPricePaise: 799900,
    annualPricePaise: 7999000,
    assignedWorkflowGraph: 'companyos_default',
    configMetadata: { requiresExpertSignOff: false, defaultAgent: 'reporting' },
  },
  {
    name: 'Client Success & SLA Intelligence',
    slug: 'client-success-sla',
    description: 'Proactive missing-document alerts, SLA deadline monitoring, and monthly executive client value reports.',
    serviceDomain: 'CLIENT_SUCCESS',
    requiredDocumentTypes: [],
    slaHours: 12,
    pricingTier: 'growth',
    monthlyPricePaise: 899900,
    annualPricePaise: 8999000,
    assignedWorkflowGraph: 'companyos_default',
    configMetadata: { requiresExpertSignOff: false, defaultAgent: 'client_success' },
  },
  {
    name: 'Automated Invoice & AP Processing',
    slug: 'invoice-ap-processing',
    description: 'OCR extraction, integer-paise arithmetic verification, duplicate detection, policy screening, and human approval routing.',
    serviceDomain: 'INVOICE_PROCESSING',
    requiredDocumentTypes: ['vendor_invoices'],
    slaHours: 12,
    pricingTier: 'starter',
    monthlyPricePaise: 699900,
    annualPricePaise: 6999000,
    assignedWorkflowGraph: 'companyos_default',
    configMetadata: { requiresExpertSignOff: false, defaultAgent: 'document' },
  },
  {
    name: 'Financial Reporting',
    slug: 'financial-reporting',
    description: 'Deterministic, traceable financial reports (invoice summary, expenses, vendor summary, monthly, trial balance) built from your tenant-scoped records or a supplied dataset, with exports.',
    serviceDomain: 'FINANCIAL_REPORTING',
    requiredDocumentTypes: [],
    slaHours: 12,
    pricingTier: 'growth',
    monthlyPricePaise: 899900,
    annualPricePaise: 8999000,
    assignedWorkflowGraph: 'companyos_default',
    configMetadata: { requiresExpertSignOff: false, defaultAgent: 'reporting' },
  },
  {
    name: 'Legal & Document Services',
    slug: 'legal-document-services',
    description: 'Contract drafting and review, legal document preparation, compliance drafting, and expert legal sign-off on prepared documentation.',
    serviceDomain: 'LEGAL_DOCUMENTS',
    requiredDocumentTypes: ['legal_documents'],
    slaHours: 24,
    pricingTier: 'growth',
    monthlyPricePaise: 1299900,
    annualPricePaise: 12999000,
    assignedWorkflowGraph: 'companyos_default',
    configMetadata: { requiresExpertSignOff: true, defaultAgent: 'document' },
  },
  {
    name: 'Compliance Management',
    slug: 'compliance-management',
    description: 'Regulatory obligation tracking, compliance calendar management, periodic filing preparation, and policy-gated compliance attestations.',
    serviceDomain: 'COMPLIANCE',
    requiredDocumentTypes: ['compliance_records'],
    slaHours: 24,
    pricingTier: 'growth',
    monthlyPricePaise: 1199900,
    annualPricePaise: 11999000,
    assignedWorkflowGraph: 'companyos_default',
    configMetadata: { requiresExpertSignOff: true, defaultAgent: 'compliance' },
  },
];


async function ensureCatalogSeeded(): Promise<void> {
  // Insert any default service whose slug is missing (never overwrites admin edits),
  // so databases created before a service was added still receive it.
  const existing = await ServiceCatalogModel.find({}, { slug: 1 }).lean();
  const have = new Set(existing.map((svc) => svc.slug));
  const missing = DEFAULT_CATALOG_SERVICES.filter((svc) => !have.has(svc.slug));
  if (missing.length) await ServiceCatalogModel.insertMany(missing);
}

interface TenantScope {
  firmId: string;
  clientCompanyId: string | null;
  isClientUser: boolean;}

function resolveTenantScope(user: IUser, opts: { allowVendor?: boolean } = {}): TenantScope {
  // Vendors are outside the customer portal: they fulfill work orders through
  // the vendor portal and must never read or create customer data here.
  if (user.role === 'VENDOR' && !opts.allowVendor) {
    throw new ForbiddenError('Vendor accounts cannot access the customer portal');
  }
  if (user.role === 'CLIENT_ADMIN' || user.role === 'CLIENT_USER') {
    if (!user.companyId || !user.firmId) {
      throw new ForbiddenError('Client account is not bound to a valid firm and client organization');
    }
    return {
      firmId: user.firmId,
      clientCompanyId: user.companyId,
      isClientUser: true,
    };
  }
  if (!user.companyId) {
    throw new ForbiddenError('Firm membership is required');
  }
  return {
    firmId: user.firmId || user.companyId,
    clientCompanyId: null,
    isClientUser: false,
  };
}

async function resolveValidatedClientCompanyId(
  scope: TenantScope,
  requestedClientCompanyId?: string,
): Promise<string> {
  if (scope.isClientUser) {
    if (requestedClientCompanyId && requestedClientCompanyId !== scope.clientCompanyId) {
      throw new ForbiddenError('Cross-tenant client access is denied');
    }
    return scope.clientCompanyId!;
  }
  const targetId = requestedClientCompanyId || scope.firmId;
  const targetCompany = await CompanyModel.findById(targetId).lean();
  if (!targetCompany) {
    throw new NotFoundError('Target client organization not found');
  }
  const belongsToFirm =
    String(targetCompany._id) === scope.firmId || targetCompany.firmId === scope.firmId;
  if (!belongsToFirm) {
    throw new ForbiddenError('Client organization does not belong to your firm');
  }
  return String(targetCompany._id);
}

const onboardClientSchema = z.object({
  clientName: z.string().trim().min(2).max(160),
  gstin: z.string().trim().max(20).optional().nullable(),
  address: z.string().trim().max(300).optional().nullable(),
  currency: z.string().trim().length(3).optional(),
  adminName: z.string().trim().min(2).max(120),
  adminEmail: z.string().trim().email().max(180),
  adminPassword: z.string().min(8).max(128),
  teamMembers: z
    .array(
      z.object({
        name: z.string().trim().min(2).max(120),
        email: z.string().trim().email().max(180),
        password: z.string().min(8).max(128),
        role: z.enum(['CLIENT_ADMIN', 'CLIENT_USER']).default('CLIENT_USER'),
      }),
    )
    .max(20)
    .optional(),
});

const registerClientSchema = z.object({
  name: z.string().trim().min(2).max(120),
  email: z.string().trim().email().max(180),
  password: z.string().min(8).max(128),
  businessName: z.string().trim().min(2).max(160),
  gstin: z.string().trim().max(20).optional().nullable(),
  firmId: z.string().trim().optional(),
  /** Firm slug or exact firm name — required once more than one firm exists. */
  firm: z.string().trim().max(160).optional(),
});

// POST /api/clients/register — PUBLIC customer sign-up. Creates a client
// organization under a firm plus its CLIENT_ADMIN user, and signs them in.
clientPortalRouter.post(
  '/clients/register',
  asyncHandler(async (req: Request, res: Response) => {
    const body = registerClientSchema.parse(req.body);
    const email = body.email.toLowerCase();
    if (await UserModel.findOne({ email }).lean()) {
      throw new ConflictError('An account with this email already exists');
    }
    const firm = await resolveFirmForSelfRegistration(body.firm || body.firmId || null);
    const firmId = String(firm._id);
    const clientCompany = await CompanyModel.create({
      name: body.businessName,
      gstin: body.gstin || null,
      createdBy: 'self-registration',
      firmId,
      tenantType: 'client',
    });
    const user = await UserModel.create({
      name: body.name,
      email,
      passwordHash: await bcrypt.hash(body.password, 12),
      role: 'CLIENT_ADMIN',
      companyId: String(clientCompany._id),
      firmId,
      isActive: true,
    });
    await writeAudit({
      companyId: firmId,
      actor: { userId: String(user._id), email: user.email, role: user.role },
      action: 'client.self_registered',
      resourceType: 'company',
      resourceId: String(clientCompany._id),
      metadata: { firmId, clientName: clientCompany.name },
      ip: req.ip ?? null,
    });
    const token = signToken({ sub: String(user._id), companyId: user.companyId, role: user.role });
    res.status(201).json({
      ok: true,
      token,
      user: { id: String(user._id), name: user.name, email: user.email, role: user.role, companyId: user.companyId, firmId, isActive: true },
    });
  }),
);

// POST /api/clients/onboard (and /api/v1/clients/onboard)
clientPortalRouter.post(
  '/clients/onboard',
  requireAuth,
  requireCompany,
  requireRole('admin', 'manager'),
  asyncHandler(async (req: Request, res: Response) => {
    const user = (req as AuthedRequest).user;
    const scope = resolveTenantScope(user);
    const body = onboardClientSchema.parse(req.body);

    const normalizedAdminEmail = body.adminEmail.toLowerCase();
    const existingAdmin = await UserModel.findOne({ email: normalizedAdminEmail }).lean();
    if (existingAdmin) {
      throw new ConflictError(`User with email ${normalizedAdminEmail} already exists`);
    }

    const clientCompany = await CompanyModel.create({
      name: body.clientName,
      gstin: body.gstin ?? null,
      address: body.address ?? null,
      currency: (body.currency ?? 'INR').toUpperCase(),
      createdBy: String(user._id),
      firmId: scope.firmId,
      tenantType: 'client',
    });

    const clientCompanyId = String(clientCompany._id);
    const adminPasswordHash = await bcrypt.hash(body.adminPassword, 12);
    const clientAdmin = await UserModel.create({
      name: body.adminName,
      email: normalizedAdminEmail,
      passwordHash: adminPasswordHash,
      role: 'CLIENT_ADMIN',
      companyId: clientCompanyId,
      firmId: scope.firmId,
      isActive: true,
    });

    const createdMembers: Array<{ id: string; name: string; email: string; role: string }> = [
      {
        id: String(clientAdmin._id),
        name: clientAdmin.name,
        email: clientAdmin.email,
        role: clientAdmin.role,
      },
    ];

    for (const member of body.teamMembers ?? []) {
      const email = member.email.toLowerCase();
      const exists = await UserModel.findOne({ email }).lean();
      if (exists) {
        throw new ConflictError(`User with email ${email} already exists`);
      }
      const hash = await bcrypt.hash(member.password, 12);
      const created = await UserModel.create({
        name: member.name,
        email,
        passwordHash: hash,
        role: member.role,
        companyId: clientCompanyId,
        firmId: scope.firmId,
        isActive: true,
      });
      createdMembers.push({
        id: String(created._id),
        name: created.name,
        email: created.email,
        role: created.role,
      });
    }

    await writeAudit({
      companyId: scope.firmId,
      actor: { userId: String(user._id), email: user.email, role: user.role },
      action: 'client.onboarded',
      resourceType: 'company',
      resourceId: clientCompanyId,
      metadata: {
        firmId: scope.firmId,
        clientCompanyId,
        clientName: clientCompany.name,
        memberCount: createdMembers.length,
      },
      ip: req.ip ?? null,
    });

    res.status(201).json({
      ok: true,
      clientCompany: {
        id: clientCompanyId,
        name: clientCompany.name,
        gstin: clientCompany.gstin,
        currency: clientCompany.currency,
        firmId: clientCompany.firmId,
        tenantType: clientCompany.tenantType,
      },
      users: createdMembers,
    });
  }),
);

// GET /api/clients — list client organizations belonging to the authenticated firm (or self for client users)
clientPortalRouter.get(
  '/clients',
  requireAuth,
  requireCompany,
  asyncHandler(async (req: Request, res: Response) => {
    const user = (req as AuthedRequest).user;
    const scope = resolveTenantScope(user);
    const filter = scope.isClientUser
      ? { _id: scope.clientCompanyId }
      : { $or: [{ firmId: scope.firmId }, { _id: scope.firmId }] };
    const companies = await CompanyModel.find(filter).sort({ createdAt: -1 }).lean();
    res.json({
      ok: true,
      clients: companies.map((c) => ({
        id: String(c._id),
        name: c.name,
        gstin: c.gstin,
        currency: c.currency,
        firmId: c.firmId,
        tenantType: c.tenantType ?? 'firm',
        createdAt: c.createdAt,
      })),
    });
  }),
);

// GET /api/services/catalog (and /api/v1/services/catalog)
clientPortalRouter.get(
  '/services/catalog',
  requireAuth,
  asyncHandler(async (req: Request, res: Response) => {
    await ensureCatalogSeeded();
    const domainFilter = typeof req.query.domain === 'string' ? req.query.domain.toUpperCase() : null;
    const query: Record<string, unknown> = { active: true };
    if (domainFilter) query.serviceDomain = domainFilter;
    const services = await ServiceCatalogModel.find(query).sort({ monthlyPricePaise: 1, name: 1 }).lean();
    res.json({
      ok: true,
      services: services.map((s) => ({
        id: String(s._id),
        name: s.name,
        slug: s.slug,
        description: s.description,
        serviceDomain: s.serviceDomain,
        requiredDocumentTypes: s.requiredDocumentTypes,
        slaHours: s.slaHours,
        pricingTier: s.pricingTier,
        monthlyPricePaise: s.monthlyPricePaise,
        annualPricePaise: s.annualPricePaise,
        active: s.active,
        assignedWorkflowGraph: s.assignedWorkflowGraph,
        configMetadata: s.configMetadata,
      })),
    });
  }),
);

const createSubscriptionSchema = z.object({
  serviceId: z.string().trim().min(1),
  clientCompanyId: z.string().trim().optional(),
  subscriptionPlan: z.string().trim().min(1).max(60).optional(),
  billingCycle: z.enum(['monthly', 'quarterly', 'annual']).default('monthly'),
  monthlyRequestsLimit: z.number().int().min(1).max(100000).optional(),
  monthlyDocumentsLimit: z.number().int().min(1).max(1000000).optional(),
});

// POST /api/subscriptions
clientPortalRouter.post(
  '/subscriptions',
  requireAuth,
  requireCompany,
  requireRole('admin', 'manager', 'CLIENT_ADMIN'),
  asyncHandler(async (req: Request, res: Response) => {
    const user = (req as AuthedRequest).user;
    const scope = resolveTenantScope(user);
    const body = createSubscriptionSchema.parse(req.body);

    const clientCompanyId = await resolveValidatedClientCompanyId(scope, body.clientCompanyId);
    const service = await ServiceCatalogModel.findById(body.serviceId).lean();
    if (!service || !service.active) {
      throw new NotFoundError('Active service catalog item not found');
    }

    // Idempotent subscribe: a client that already has an active (or trialing)
    // plan for this service keeps exactly that subscription — no duplicate
    // plans and no duplicate invoices from repeated subscribe clicks.
    const existingSub = await ClientSubscriptionModel.findOne({
      firmId: scope.firmId,
      clientCompanyId,
      serviceId: String(service._id),
      status: { $in: ['active', 'trialing'] },
    });
    if (existingSub) {
      res.status(200).json({
        ok: true,
        alreadyActive: true,
        subscription: {
          id: String(existingSub._id),
          firmId: existingSub.firmId,
          clientCompanyId: existingSub.clientCompanyId,
          serviceId: existingSub.serviceId,
          serviceName: service.name,
          serviceDomain: service.serviceDomain,
          subscriptionPlan: existingSub.subscriptionPlan,
          billingCycle: existingSub.billingCycle,
          status: existingSub.status,
          usageQuotas: existingSub.usageQuotas,
          renewalDate: existingSub.renewalDate,
        },
      });
      return;
    }

    const now = new Date();
    const daysToAdd = body.billingCycle === 'annual' ? 365 : body.billingCycle === 'quarterly' ? 90 : 30;
    const renewalDate = new Date(now.getTime() + daysToAdd * 24 * 60 * 60 * 1000);

    const subscription = await ClientSubscriptionModel.create({
      firmId: scope.firmId,
      clientCompanyId,
      serviceId: String(service._id),
      subscriptionPlan: body.subscriptionPlan ?? service.pricingTier,
      billingCycle: body.billingCycle,
      status: 'active',
      usageQuotas: {
        monthlyRequestsLimit: body.monthlyRequestsLimit ?? 50,
        monthlyRequestsUsed: 0,
        monthlyDocumentsLimit: body.monthlyDocumentsLimit ?? 500,
        monthlyDocumentsUsed: 0,
      },
      renewalDate,
      createdBy: String(user._id),
    });

    await createSubscriptionLedgerEntry({
      firmId: scope.firmId,
      clientCompanyId,
      subscriptionId: String(subscription._id),
      serviceId: String(service._id),
      serviceName: service.name,
      billingCycle: body.billingCycle,
      billingReason: 'initial_subscription',
      periodStart: now,
      dueDate: now,
      invoiceKeySuffix: 'INIT-' + String(subscription._id).slice(-6),
    });
    await writeAudit({
      companyId: scope.firmId,
      actor: { userId: String(user._id), email: user.email, role: user.role },
      action: 'subscription.created',
      resourceType: 'client_subscription',
      resourceId: String(subscription._id),
      metadata: {
        firmId: scope.firmId,
        clientCompanyId,
        serviceId: String(service._id),
        serviceName: service.name,
        billingCycle: subscription.billingCycle,
      },
      ip: req.ip ?? null,
    });

    res.status(201).json({
      ok: true,
      subscription: {
        id: String(subscription._id),
        firmId: subscription.firmId,
        clientCompanyId: subscription.clientCompanyId,
        serviceId: subscription.serviceId,
        serviceName: service.name,
        serviceDomain: service.serviceDomain,
        subscriptionPlan: subscription.subscriptionPlan,
        billingCycle: subscription.billingCycle,
        status: subscription.status,
        usageQuotas: subscription.usageQuotas,
        renewalDate: subscription.renewalDate,
      },
    });
  }),
);

// GET /api/subscriptions
clientPortalRouter.get(
  '/subscriptions',
  requireAuth,
  requireCompany,
  asyncHandler(async (req: Request, res: Response) => {
    const user = (req as AuthedRequest).user;
    const scope = resolveTenantScope(user);
    const query: Record<string, unknown> = { firmId: scope.firmId };
    if (scope.isClientUser) {
      query.clientCompanyId = scope.clientCompanyId;
    } else if (typeof req.query.clientCompanyId === 'string' && req.query.clientCompanyId) {
      query.clientCompanyId = await resolveValidatedClientCompanyId(scope, req.query.clientCompanyId);
    }

    const subs = await ClientSubscriptionModel.find(query).sort({ createdAt: -1 }).lean();
    const serviceIds = [...new Set(subs.map((s) => s.serviceId))];
    const services = await ServiceCatalogModel.find({ _id: { $in: serviceIds } }).lean();
    const serviceMap = new Map(services.map((s) => [String(s._id), s]));

    res.json({
      ok: true,
      subscriptions: subs.map((s) => {
        const svc = serviceMap.get(s.serviceId);
        return {
          id: String(s._id),
          firmId: s.firmId,
          clientCompanyId: s.clientCompanyId,
          serviceId: s.serviceId,
          serviceName: svc?.name ?? 'Unknown Service',
          serviceDomain: svc?.serviceDomain ?? null,
          subscriptionPlan: s.subscriptionPlan,
          billingCycle: s.billingCycle,
          status: s.status,
          usageQuotas: s.usageQuotas,
          renewalDate: s.renewalDate,
          createdAt: s.createdAt,
        };
      }),
    });
  }),
);

const createServiceRequestSchema = z.object({
  serviceId: z.string().trim().min(1),
  clientCompanyId: z.string().trim().optional(),
  title: z.string().trim().min(3).max(200),
  description: z.string().trim().max(4000).optional().nullable(),
  requestMetadata: z.record(z.unknown()).optional(),
  autoSubmit: z.boolean().optional(),
});

async function executeServiceRequestWorkflow(
  requestDoc: InstanceType<typeof ServiceRequestModel>,
  service: {
    name: string;
    serviceDomain: ServiceDomain;
    assignedWorkflowGraph: string;
    configMetadata?: Record<string, unknown>;
  },
  actor: IUser,
): Promise<{
  request: InstanceType<typeof ServiceRequestModel>;
  deliverable: InstanceType<typeof DeliverableReportModel> | null;
  execution: ServiceExecutionDetail | null;
  engineStatus: string;
}> {
  const isRetry = requestDoc.processingStatus === 'FAILED';

  // A2 service-specific autonomous workflow (preferred path): the catalog
  // domain maps to a dedicated multi-step engine workflow with real
  // execution logic, approvals, persistence and deliverables. The job
  // lifecycle is driven from the engine outcome via safeTransition paths.
  const mappedServiceType = serviceTypeForDomain(service.serviceDomain);
  if (mappedServiceType) {
    try {
      const outcome = await runServiceWorkflowForRequest(requestDoc, service, actor, mappedServiceType);
      return {
        request: outcome.request,
        deliverable: outcome.deliverable,
        execution: outcome.execution,
        engineStatus: outcome.engineStatus,
      };
    } catch (err) {
      const reason = err instanceof Error ? err.message : 'AI Engine unavailable';
      await markServiceWorkflowFailed(requestDoc, service, reason, actor);
      throw new BadGatewayError(`The AI workflow could not run (${reason}). The request is marked FAILED — please retry shortly.`);
    }
  }

  // Legacy single-agent orchestration path (PAYROLL / CLIENT_SUCCESS).
  requestDoc = await applyJobTransition(requestDoc, 'AI_PROCESSING', jobActor(actor), {
    reason: isRetry ? `Retry #${(requestDoc.retryCount ?? 0) + 1} after failure` : 'AI workflow started',
    isRetry,
    set: { failureReason: null },
  });

  let executionId: string | null = null;
  let domainAssessment: Record<string, any> | null = null;
  let aiSummary = `Executed ${service.name} workflow across ${requestDoc.inputDocuments.length} document(s).`;
  let aiOutput: Record<string, unknown> = {
    domain: service.serviceDomain,
    graph: service.assignedWorkflowGraph,
    documentCount: requestDoc.inputDocuments.length,
    mode: 'deterministic_orchestration',
  };

  try {
    const domainPayload =
      requestDoc.requestMetadata && typeof requestDoc.requestMetadata === 'object'
        ? (requestDoc.requestMetadata as Record<string, unknown>)
        : {};
    const specialistDomains = new Set(['ACCOUNTING', 'TAX_GST', 'PAYROLL', 'INSURANCE', 'RECRUITMENT']);
    const defaultAgent = specialistDomains.has(service.serviceDomain)
      ? 'domain_specialist'
      : typeof service.configMetadata?.defaultAgent === 'string'
        ? service.configMetadata.defaultAgent
        : 'client_success';
    const exec = await aiEngine.executeAgent(requestDoc.firmId, String(actor._id), {
      request: `Process service request "${requestDoc.title}" (${service.serviceDomain}) for client ${requestDoc.clientCompanyId} with ${requestDoc.inputDocuments.length} uploaded document(s).`,
      agent: defaultAgent,
      serviceRequestId: String(requestDoc._id),
      clientCompanyId: requestDoc.clientCompanyId,
      serviceDomain: service.serviceDomain,
      domainPayload,
    });
    executionId = exec.executionId;
    aiOutput = {
      ...aiOutput,
      executionId: exec.executionId,
      engineStatus: exec.status,
      result: exec.result,
      history: exec.history,
    };
    if (exec.result && typeof exec.result === 'object') {
      const resObj = exec.result as Record<string, any>;
      if (resObj.domainAssessment && typeof resObj.domainAssessment === 'object') {
        domainAssessment = resObj.domainAssessment as Record<string, any>;
        aiSummary = typeof domainAssessment.summary === 'string' && domainAssessment.summary
          ? `${domainAssessment.summary} [execution ${exec.executionId}]`
          : `AI Engine (${defaultAgent}) completed orchestration for ${service.name} [execution ${exec.executionId}].`;
      } else {
        aiSummary = `AI Engine (${defaultAgent}) completed orchestration for ${service.name} [execution ${exec.executionId}].`;
      }
    }
  } catch (err) {
    // Never fake success: if the AI Engine did not run, the job FAILS and the
    // customer can retry (POST /service-requests/:id/submit again). No
    // deliverable is built and nothing is marked completed.
    const reason = err instanceof Error ? err.message : 'AI Engine unavailable';
    requestDoc = await applyJobTransition(requestDoc, 'FAILED', jobActor(actor), {
      reason: `AI workflow failure: ${reason}`.slice(0, 2000),
      set: { failureReason: reason.slice(0, 1000) },
      systemActor: true,
    });
    await emitNotification({
      firmId: requestDoc.firmId,
      clientCompanyId: requestDoc.clientCompanyId,
      recipientScope: 'client',
      type: 'SERVICE_REQUEST_FAILED',
      severity: 'critical',
      title: `Processing Failed: ${requestDoc.title}`,
      message: `We could not process your ${service.name} request (reason: ${reason.slice(0, 200)}). The request is marked FAILED — you can retry from your portal.`,
      serviceRequestId: String(requestDoc._id),
      dedupeKey: `failed:${String(requestDoc._id)}:${requestDoc.retryCount ?? 0}`,
      metadata: { serviceDomain: service.serviceDomain, failureReason: reason.slice(0, 500) },
    });
    throw new BadGatewayError(`The AI workflow could not run (${reason}). The request is marked FAILED — please retry shortly.`);
  }
  requestDoc.failureReason = null;

  const requiresExpert = Boolean(service.configMetadata?.requiresExpertSignOff) || Boolean(domainAssessment?.requiresHumanSignOff);
  const reportPayload = {
    serviceRequestId: String(requestDoc._id),
    firmId: requestDoc.firmId,
    clientCompanyId: requestDoc.clientCompanyId,
    serviceName: service.name,
    domain: service.serviceDomain,
    title: requestDoc.title,
    summary: aiSummary,
    documents: requestDoc.inputDocuments.map((d) => ({
      documentId: d.documentId,
      fileName: d.originalName,
      documentType: d.documentType,
      checksum: d.checksum,
      sizeBytes: d.sizeBytes,
    })),
    metadata: requestDoc.requestMetadata,
    orchestration: aiOutput,
    generatedAt: new Date().toISOString(),
  };

  const jsonString = JSON.stringify(reportPayload, null, 2);
  const csvLines = [
    'serviceRequestId,clientCompanyId,domain,title,documentCount,status,generatedAt',
    `"${String(requestDoc._id)}","${requestDoc.clientCompanyId}","${service.serviceDomain}","${requestDoc.title.replace(/"/g, '""')}",${requestDoc.inputDocuments.length},"${requiresExpert ? 'AWAITING_EXPERT' : 'COMPLETED'}","${reportPayload.generatedAt}"`,
  ].join('\n');

  const auditHash = createHash('sha256').update(jsonString).digest('hex');

  const deliverable = await DeliverableReportModel.findOneAndUpdate(
    { serviceRequestId: String(requestDoc._id) },
    {
      serviceRequestId: String(requestDoc._id),
      firmId: requestDoc.firmId,
      clientCompanyId: requestDoc.clientCompanyId,
      title: `${service.name} — Deliverable Report`,
      summary: aiSummary,
      artifacts: [
        {
          artifactId: randomUUID(),
          format: 'JSON',
          fileName: `deliverable-${String(requestDoc._id)}.json`,
          mimeType: 'application/json',
          sizeBytes: Buffer.byteLength(jsonString, 'utf8'),
          checksum: auditHash,
          content: reportPayload,
        },
        {
          artifactId: randomUUID(),
          format: 'CSV',
          fileName: `deliverable-${String(requestDoc._id)}.csv`,
          mimeType: 'text/csv',
          sizeBytes: Buffer.byteLength(csvLines, 'utf8'),
          checksum: createHash('sha256').update(csvLines).digest('hex'),
          content: csvLines,
        },
      ],
      jsonMetadata: { generated: true, sizeBytes: Buffer.byteLength(jsonString, 'utf8') },
      csvMetadata: { generated: true, rows: 1 },
      domainAssessment,
      pdfMetadata: { available: false, format: 'structured_json_csv' },
      auditHash,
      expertSignOff: {
        signedOffBy: null,
        signedOffRole: null,
        signedOffAt: null,
        notes: null,
        status: requiresExpert ? 'pending' : 'approved',
      },
      completedAt: requiresExpert ? null : new Date(),
      deliveryStatus: requiresExpert ? 'AWAITING_SIGNOFF' : 'DELIVERED',
    },
    { upsert: true, new: true },
  );

  requestDoc.workflowExecutionId = executionId;
  requestDoc.deliverableId = String(deliverable._id);
  if (requiresExpert) {
    requestDoc = await applyJobTransition(requestDoc, 'HUMAN_REVIEW', jobActor(actor), {
      reason: 'AI output queued for expert sign-off',
      set: { workflowExecutionId: executionId, deliverableId: String(deliverable._id) },
      systemActor: true,
    });
    await emitNotification({
      firmId: requestDoc.firmId,
      clientCompanyId: requestDoc.clientCompanyId,
      recipientScope: 'firm',
      type: 'EXPERT_SIGNOFF_REQUIRED',
      severity: 'info',
      title: `Expert Sign-Off Required: ${requestDoc.title}`,
      message: `AI workflow completed for ${service.name}. Deliverable is queued in the Expert Workbench for human authorization.`,
      serviceRequestId: String(requestDoc._id),
      deliverableId: String(deliverable._id),
      dedupeKey: `signoff-req:${String(requestDoc._id)}:${String(deliverable._id)}`,
      metadata: { serviceDomain: service.serviceDomain, auditHash },
    });
  } else {
    // Auto path (no expert sign-off required): generate the deliverable PDF
    // immediately so customer PDF download works without the workbench step.
    // The sign-off block records the automated quality gate, not a human expert.
    const autoPdf = buildSignedOffDeliverablePdf({
      id: String(deliverable._id),
      serviceRequestId: String(deliverable.serviceRequestId),
      firmId: deliverable.firmId,
      clientCompanyId: deliverable.clientCompanyId,
      title: deliverable.title,
      summary: deliverable.summary,
      auditHash: deliverable.auditHash,
      deliveryStatus: 'DELIVERED',
      completedAt: deliverable.completedAt,
      domainAssessment: deliverable.domainAssessment ?? null,
      expertSignOff: {
        signedOffBy: null,
        signedOffRole: null,
        signedOffAt: null,
        notes: 'Auto-approved by the quality gate (expert sign-off not required for this service)',
        status: 'approved',
      },
    });
    deliverable.artifacts = [
      ...deliverable.artifacts.filter((a) => a.format !== 'PDF'),
      {
        artifactId: randomUUID(),
        format: 'PDF',
        fileName: autoPdf.fileName,
        mimeType: autoPdf.mimeType,
        sizeBytes: autoPdf.sizeBytes,
        checksum: autoPdf.checksum,
        content: autoPdf.buffer.toString('base64'),
      },
    ];
    deliverable.pdfMetadata = {
      available: true,
      fileName: autoPdf.fileName,
      sizeBytes: autoPdf.sizeBytes,
      checksum: autoPdf.checksum,
      generatedAt: autoPdf.generatedAt,
    };
    await deliverable.save();

    requestDoc = await applyJobTransition(requestDoc, 'QUALITY_CHECK', jobActor(actor), {
      reason: 'Automated quality check: JSON/CSV artifacts generated with verified checksums',
      set: {
        workflowExecutionId: executionId,
        deliverableId: String(deliverable._id),
        qualityCheck: {
          checkedBy: String(actor._id),
          checkedByRole: actor.role,
          checkedAt: new Date(),
          passed: true,
          notes: 'Auto quality check passed: deliverable artifacts complete, checksums verified, sign-off not required',
        },
      },
      systemActor: true,
    });
    requestDoc = await applyJobTransition(requestDoc, 'DELIVERABLE_READY', jobActor(actor), {
      reason: 'Quality check passed; deliverable report attached',
      systemActor: true,
    });
    requestDoc = await applyJobTransition(requestDoc, 'COMPLETED', jobActor(actor), {
      reason: 'Deliverable delivered to customer portal',
      systemActor: true,
    });
    await emitNotification({
      firmId: requestDoc.firmId,
      clientCompanyId: requestDoc.clientCompanyId,
      recipientScope: 'client',
      type: 'DELIVERABLE_APPROVED',
      severity: 'info',
      title: `Deliverable Ready: ${requestDoc.title}`,
      message: `${service.name} deliverable report has been generated and delivered to your portal.`,
      serviceRequestId: String(requestDoc._id),
      deliverableId: String(deliverable._id),
      dedupeKey: `delivered:${String(requestDoc._id)}:${String(deliverable._id)}`,
      metadata: { serviceDomain: service.serviceDomain, auditHash },
    });
  }
  return { request: requestDoc, deliverable, execution: null, engineStatus: 'completed' };
}

// POST /api/service-requests
clientPortalRouter.post(
  '/service-requests',
  requireAuth,
  requireCompany,
  asyncHandler(async (req: Request, res: Response) => {
    const user = (req as AuthedRequest).user;
    const scope = resolveTenantScope(user);
    const body = createServiceRequestSchema.parse(req.body);

    const clientCompanyId = await resolveValidatedClientCompanyId(scope, body.clientCompanyId);
    const service = await ServiceCatalogModel.findById(body.serviceId).lean();
    if (!service || !service.active) {
      throw new NotFoundError('Service catalog entry not found');
    }

    const activeSub = await ClientSubscriptionModel.findOne({
      firmId: scope.firmId,
      clientCompanyId,
      serviceId: String(service._id),
      status: { $in: ['active', 'trialing'] },
    });

    if (!activeSub && scope.isClientUser) {
      throw new ForbiddenError('An active subscription for this service is required before creating a service request');
    }

    if (activeSub) {
      if (activeSub.usageQuotas.monthlyRequestsUsed >= activeSub.usageQuotas.monthlyRequestsLimit) {
        throw new ForbiddenError('Monthly service request quota exceeded for this subscription');
      }
      activeSub.usageQuotas.monthlyRequestsUsed += 1;
      await activeSub.save();
    }

    const slaDueAt = new Date(Date.now() + service.slaHours * 60 * 60 * 1000);
    const initialStatus = service.requiredDocumentTypes.length > 0 ? 'DOCUMENT_PENDING' : 'SUBMITTED';

    let serviceRequest = await ServiceRequestModel.create({
      firmId: scope.firmId,
      clientCompanyId,
      serviceId: String(service._id),
      subscriptionId: activeSub ? String(activeSub._id) : null,
      requestedDomain: service.serviceDomain,
      title: body.title,
      description: body.description ?? null,
      inputDocuments: [],
      requestMetadata: body.requestMetadata ?? {},
      processingStatus: initialStatus,
      slaDueAt,
      createdBy: String(user._id),
      statusHistory: [{
        from: 'NEW',
        to: initialStatus,
        by: String(user._id),
        byRole: user.role,
        byName: user.name,
        reason: 'Service request created',
        at: new Date(),
      }],
    });

    if (service.requiredDocumentTypes.length > 0 && !body.autoSubmit) {
      await emitNotification({
        firmId: scope.firmId,
        clientCompanyId,
        recipientScope: 'client',
        type: 'MISSING_DOCUMENTS',
        severity: 'warning',
        title: `Documents Required: ${body.title}`,
        message: `Please upload required documents (${service.requiredDocumentTypes.join(', ')}) to start ${service.name}.`,
        serviceRequestId: String(serviceRequest._id),
        dedupeKey: `missing-docs:${String(serviceRequest._id)}:${[...service.requiredDocumentTypes].sort().join(',')}`,
        metadata: { requiredDocumentTypes: service.requiredDocumentTypes },
      });
    }

    // Brevo confirmation email to the requesting customer (fire-and-forget).
    const firmDoc = await CompanyModel.findById(scope.firmId).lean();
    notifyServiceRequestConfirmation({
      to: user.email,
      name: user.name,
      requestTitle: body.title,
      requestRef: String(serviceRequest._id),
      serviceName: service.name,
      firmName: firmDoc?.name,
      serviceRequestId: String(serviceRequest._id),
      firmId: scope.firmId,
      userId: String(user._id),
    });
    if (service.requiredDocumentTypes.length > 0 && !body.autoSubmit) {
      notifyMissingDocuments({
        to: user.email,
        name: user.name,
        requestTitle: body.title,
        requestRef: String(serviceRequest._id),
        missingDocs: [...service.requiredDocumentTypes],
        serviceRequestId: String(serviceRequest._id),
        firmId: scope.firmId,
        userId: String(user._id),
      });
    }

    if (body.autoSubmit) {
      const executed = await executeServiceRequestWorkflow(serviceRequest, service, user);
      serviceRequest = executed.request;
    }

    await writeAudit({
      companyId: scope.firmId,
      actor: { userId: String(user._id), email: user.email, role: user.role },
      action: 'service_request.created',
      resourceType: 'service_request',
      resourceId: String(serviceRequest._id),
      metadata: {
        firmId: scope.firmId,
        clientCompanyId,
        serviceId: String(service._id),
        domain: service.serviceDomain,
        status: serviceRequest.processingStatus,
      },
      ip: req.ip ?? null,
    });

    res.status(201).json({
      ok: true,
      serviceRequest: serializeServiceRequest(serviceRequest, service.name),
    });
  }),
);

const vaultUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024, files: 10 },
});

// POST /api/service-requests/:id/documents — upload documents into isolated /{firmId}/{clientCompanyId}/{serviceRequestId}/ vault
clientPortalRouter.post(
  '/service-requests/:id/documents',
  requireAuth,
  requireCompany,
  vaultUpload.array('documents', 10),
  asyncHandler(async (req: Request, res: Response) => {
    const user = (req as AuthedRequest).user;
    const scope = resolveTenantScope(user);
    const sr = await loadAuthorizedServiceRequest(req.params.id, scope);
    const files = (req.files as Express.Multer.File[]) ?? [];
    if (!files.length) {
      throw new BadRequestError('At least one document file is required');
    }

    const docType = typeof req.body?.documentType === 'string' && req.body.documentType.trim()
      ? req.body.documentType.trim()
      : 'supporting_document';

    // Validate EVERY file before storing any, so one bad file cannot leave a
    // half-saved batch; name the offending file in the 400 message.
    for (const file of files) {
      // Browsers on some systems label .csv files with a generic type; the
      // content check below still has to confirm that the bytes are text.
      if (
        /\.csv$/i.test(file.originalname) &&
        ['application/octet-stream', 'application/csv', 'text/x-csv', 'text/plain'].includes(file.mimetype)
      ) {
        file.mimetype = 'text/csv';
      }
      let verified: string;
      try {
        verified = verifyUploadContent(file.mimetype, file.buffer);
      } catch (err) {
        throw new BadRequestError(`"${file.originalname}": ${(err as Error).message} Nothing was uploaded.`);
      }
      if (verified === 'text/csv') {
        const { errors } = parseDocumentCsv(file.buffer.toString('utf8'), docType, sr.requestedDomain);
        if (errors.length) {
          throw new BadRequestError(`"${file.originalname}": ${errors.slice(0, 5).join('; ')}. Nothing was uploaded.`);
        }
      }
    }

    for (const file of files) {
      const stored = saveServiceRequestDocument({
        firmId: sr.firmId,
        clientCompanyId: sr.clientCompanyId,
        serviceRequestId: String(sr._id),
        originalName: file.originalname,
        mimeType: file.mimetype,
        buffer: file.buffer,
      });
      sr.inputDocuments.push({
        documentId: randomUUID(),
        originalName: stored.originalName,
        storedName: stored.storedName,
        storagePath: stored.path,
        mimeType: stored.mimeType,
        sizeBytes: stored.sizeBytes,
        checksum: stored.checksum,
        documentType: docType,
        uploadedAt: new Date(),
        uploadedBy: String(user._id),
      });
    }

    await sr.save(); // persist the uploaded documents first
    if (['DOCS_PENDING', 'DOCUMENT_PENDING', 'REQUEST_CHANGES'].includes(sr.processingStatus)) {
      const advanced = await applyJobTransition(sr, 'DOCUMENT_REVIEW', jobActor(user), {
        reason: `${files.length} document(s) uploaded`,
      });
      // Sync transition results (status + history) onto the in-memory doc for the response.
      sr.processingStatus = advanced.processingStatus;
      sr.statusHistory = advanced.statusHistory;
    }

    await writeAudit({
      companyId: sr.firmId,
      actor: { userId: String(user._id), email: user.email, role: user.role },
      action: 'service_request.documents_uploaded',
      resourceType: 'service_request',
      resourceId: String(sr._id),
      metadata: { count: files.length, documentType: docType },
      ip: req.ip ?? null,
    });

    res.status(201).json({
      ok: true,
      serviceRequest: serializeServiceRequest(sr),
    });
  }),
);

// GET /api/service-requests/:id/documents/:documentId/download — authorized document download.
// Tenant + client scoping comes from loadAuthorizedServiceRequest; the storage
// service enforces upload-root containment, so guessing identifiers or paths
// cannot leak another tenant's documents.
clientPortalRouter.get(
  '/service-requests/:id/documents/:documentId/download',
  requireAuth,
  requireCompany,
  asyncHandler(async (req: Request, res: Response) => {
    const user = (req as AuthedRequest).user;
    const scope = resolveTenantScope(user);
    const sr = await loadAuthorizedServiceRequest(req.params.id, scope);
    const doc = (sr.inputDocuments ?? []).find((d) => d.documentId === req.params.documentId);
    if (!doc) {
      throw new NotFoundError('Document not found for this service request');
    }

    const buffer = readFile(doc.storagePath);

    await writeAudit({
      companyId: sr.firmId,
      actor: { userId: String(user._id), email: user.email, role: user.role },
      action: 'document.downloaded',
      resourceType: 'service_request_document',
      resourceId: doc.documentId,
      metadata: {
        serviceRequestId: String(sr._id),
        clientCompanyId: sr.clientCompanyId,
        originalName: doc.originalName,
        checksum: doc.checksum,
      },
      ip: req.ip ?? null,
    });

    res.setHeader('Content-Type', doc.mimeType);
    res.setHeader('Content-Disposition', `attachment; filename="${encodeURIComponent(doc.originalName)}"`);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.status(200).send(buffer);
  }),
);

const SUBMITTABLE_STATUSES = [
  'SUBMITTED', 'DOCUMENT_PENDING', 'DOCUMENT_REVIEW', 'REQUEST_CHANGES', 'FAILED', 'DRAFT', 'DOCS_PENDING',
];

// POST /api/service-requests/:id/submit — trigger AI workflow execution and deliverable generation
clientPortalRouter.post(
  '/service-requests/:id/submit',
  requireAuth,
  requireCompany,
  asyncHandler(async (req: Request, res: Response) => {
    const user = (req as AuthedRequest).user;
    const scope = resolveTenantScope(user);
    const sr = await loadAuthorizedServiceRequest(req.params.id, scope);
    const service = await ServiceCatalogModel.findById(sr.serviceId).lean();
    if (!service) {
      throw new NotFoundError('Associated service catalog entry not found');
    }

    // Re-submitting a job that is processing, under review or finished would
    // start a second execution and overwrite the deliverable under review.
    if (!SUBMITTABLE_STATUSES.includes(sr.processingStatus)) {
      throw new ConflictError(`A request in status ${sr.processingStatus} cannot be submitted again`);
    }

    const { request: updated, deliverable, execution, engineStatus } = await executeServiceRequestWorkflow(sr, service, user);

    await writeAudit({
      companyId: sr.firmId,
      actor: { userId: String(user._id), email: user.email, role: user.role },
      action: 'service_request.submitted',
      resourceType: 'service_request',
      resourceId: String(updated._id),
      metadata: {
        workflowExecutionId: updated.workflowExecutionId,
        deliverableId: deliverable ? String(deliverable._id) : null,
        processingStatus: updated.processingStatus,
        engineStatus,
      },
      ip: req.ip ?? null,
    });

    res.json({
      ok: true,
      serviceRequest: serializeServiceRequest(updated, service.name),
      deliverable: deliverable
        ? {
            id: String(deliverable._id),
            title: deliverable.title,
            deliveryStatus: deliverable.deliveryStatus,
            auditHash: deliverable.auditHash,
          }
        : null,
      execution: execution ? summarizeExecution(execution) : null,
    });
  }),
);

function jobActor(user: IUser): JobActor {
  return { id: String(user._id), role: user.role, name: user.name };
}

async function loadAuthorizedServiceRequest(id: string, scope: TenantScope) {
  const sr = await ServiceRequestModel.findById(id);
  if (!sr) {
    throw new NotFoundError('Service request not found');
  }
  if (sr.firmId !== scope.firmId) {
    throw new ForbiddenError('Cross-firm access denied');
  }
  if (scope.isClientUser && sr.clientCompanyId !== scope.clientCompanyId) {
    throw new ForbiddenError('Cross-client access denied');
  }
  return sr;
}

function summarizeExecution(execution: ServiceExecutionDetail | null) {
  if (!execution) return null;
  return {
    executionId: execution.executionId,
    serviceType: execution.serviceType,
    status: execution.status,
    engineStatus: execution.status,
    plan: execution.plan,
    steps: execution.steps.map((s) => ({
      stepId: (s as { stepId?: string }).stepId,
      label: (s as { label?: string }).label,
      agent: (s as { agent?: string }).agent,
      status: (s as { status?: string }).status,
      summary: (s as { summary?: string }).summary,
      warnings: (s as { warnings?: string[] }).warnings ?? [],
      startedAt: (s as { startedAt?: string }).startedAt ?? null,
      completedAt: (s as { completedAt?: string }).completedAt ?? null,
    })),
    decisions: execution.decisions,
    pendingDecision: execution.pendingDecision,
    deliverables: execution.deliverables,
    verification: execution.verification,
    errors: execution.errors,
    startedAt: execution.startedAt,
    completedAt: execution.completedAt,
  };
}

function serializeServiceRequest(
  sr: InstanceType<typeof ServiceRequestModel> | Record<string, any>,
  serviceName?: string,
) {
  return {
    id: String(sr._id),
    firmId: sr.firmId,
    clientCompanyId: sr.clientCompanyId,
    serviceId: sr.serviceId,
    serviceName: serviceName ?? null,
    subscriptionId: sr.subscriptionId ?? null,
    requestedDomain: sr.requestedDomain,
    title: sr.title,
    description: sr.description ?? null,
    workflowExecutionId: sr.workflowExecutionId ?? null,
    inputDocuments: (sr.inputDocuments ?? []).map((d: any) => ({
      documentId: d.documentId,
      originalName: d.originalName,
      mimeType: d.mimeType,
      sizeBytes: d.sizeBytes,
      checksum: d.checksum,
      documentType: d.documentType,
      uploadedAt: d.uploadedAt,
    })),
    requestMetadata: sr.requestMetadata ?? {},
    processingStatus: sr.processingStatus,
    status: displayStatus(sr),
    failureReason: sr.failureReason ?? null,
    rejectionReason: sr.rejectionReason ?? null,
    changeRequestReason: sr.changeRequestReason ?? null,
    cancelReason: sr.cancelReason ?? null,
    retryCount: sr.retryCount ?? 0,
    assignedEmployeeId: sr.assignedEmployeeId ?? null,
    assignedManagerId: sr.assignedManagerId ?? null,
    qualityCheck: sr.qualityCheck ?? null,
    statusHistory: (sr.statusHistory ?? []).slice(-20),
    deliverableId: sr.deliverableId ?? null,
    slaDueAt: sr.slaDueAt ?? null,
    createdAt: sr.createdAt,
    updatedAt: sr.updatedAt,
  };
}

// GET /api/service-requests/:id/execution — full AI service-workflow execution detail
// (step-by-step progress, decisions, deliverables). Tenant isolation enforced.
clientPortalRouter.get(
  '/service-requests/:id/execution',
  requireAuth,
  requireCompany,
  asyncHandler(async (req: Request, res: Response) => {
    const user = (req as AuthedRequest).user;
    const scope = resolveTenantScope(user);
    const sr = await loadAuthorizedServiceRequest(req.params.id, scope);
    if (!sr.workflowExecutionId) {
      // Not an error: the job simply has not been submitted to the AI engine yet.
      // A 404 here made the portal log a failure on every poll.
      res.json({
        ok: true,
        pending: true,
        execution: null,
        processingStatus: sr.processingStatus,
        message: 'No execution started yet — submit the request once its documents are uploaded.',
      });
      return;
    }
    const detail = await fetchServiceExecutionDetail(sr.firmId, sr.workflowExecutionId);
    res.json({ ok: true, execution: summarizeExecution(detail) });
  }),
);

// POST /api/service-requests/:id/decisions/:decisionId — record a human decision
// (approve/reject for staff on approval requests; provide/skip for the client on
// clarifications), resume the engine workflow and sync the job lifecycle.
clientPortalRouter.post(
  '/service-requests/:id/decisions/:decisionId',
  requireAuth,
  requireCompany,
  asyncHandler(async (req: Request, res: Response) => {
    const user = (req as AuthedRequest).user;
    const scope = resolveTenantScope(user);
    const sr = await loadAuthorizedServiceRequest(req.params.id, scope);
    const service = await ServiceCatalogModel.findById(sr.serviceId).lean();
    if (!service) throw new NotFoundError('Associated service catalog entry not found');
    const serviceType = serviceTypeForDomain(service.serviceDomain);
    if (!serviceType) throw new BadRequestError('This service does not use service-specific workflow decisions');

    const action = String(req.body?.action ?? '') as 'approve' | 'reject' | 'provide' | 'skip';
    if (!['approve', 'reject', 'provide', 'skip'].includes(action)) {
      throw new BadRequestError('action must be approve, reject, provide or skip');
    }
    const comment = typeof req.body?.comment === 'string' ? req.body.comment.slice(0, 2000) : null;
    const data = (req.body?.data && typeof req.body.data === 'object' ? req.body.data : null) as Record<string, unknown> | null;

    const outcome = await decideServiceExecution(sr, service, user, req.params.decisionId, serviceType, action, comment, data);

    res.json({
      ok: true,
      serviceRequest: serializeServiceRequest(outcome.request, service.name),
      deliverable: outcome.deliverable
        ? {
            id: String(outcome.deliverable._id),
            title: outcome.deliverable.title,
            deliveryStatus: outcome.deliverable.deliveryStatus,
            auditHash: outcome.deliverable.auditHash,
          }
        : null,
      execution: summarizeExecution(outcome.execution),
      engineStatus: outcome.engineStatus,
    });
  }),
);

// GET /api/service-requests
clientPortalRouter.get(
  '/service-requests',
  requireAuth,
  requireCompany,
  asyncHandler(async (req: Request, res: Response) => {
    const user = (req as AuthedRequest).user;
    const scope = resolveTenantScope(user);
    const query: Record<string, unknown> = { firmId: scope.firmId };
    if (scope.isClientUser) {
      query.clientCompanyId = scope.clientCompanyId;
    } else if (typeof req.query.clientCompanyId === 'string' && req.query.clientCompanyId) {
      query.clientCompanyId = await resolveValidatedClientCompanyId(scope, req.query.clientCompanyId);
    }
    if (typeof req.query.status === 'string' && req.query.status) {
      query.processingStatus = req.query.status;
    }

    const items = await ServiceRequestModel.find(query).sort({ createdAt: -1 }).limit(200).lean();
    const serviceIds = [...new Set(items.map((i) => i.serviceId))];
    const services = await ServiceCatalogModel.find({ _id: { $in: serviceIds } }).lean();
    const serviceMap = new Map(services.map((s) => [String(s._id), s.name]));

    res.json({
      ok: true,
      serviceRequests: items.map((sr) => serializeServiceRequest(sr, serviceMap.get(sr.serviceId))),
    });
  }),
);

// GET /api/service-requests/:id
clientPortalRouter.get(
  '/service-requests/:id',
  requireAuth,
  requireCompany,
  asyncHandler(async (req: Request, res: Response) => {
    const user = (req as AuthedRequest).user;
    const scope = resolveTenantScope(user);
    const sr = await loadAuthorizedServiceRequest(req.params.id, scope);
    const service = await ServiceCatalogModel.findById(sr.serviceId).lean();
    res.json({
      ok: true,
      serviceRequest: serializeServiceRequest(sr, service?.name),
    });
  }),
);

// GET /api/service-requests/:id/status
clientPortalRouter.get(
  '/service-requests/:id/status',
  requireAuth,
  requireCompany,
  asyncHandler(async (req: Request, res: Response) => {
    const user = (req as AuthedRequest).user;
    const scope = resolveTenantScope(user);
    const sr = await loadAuthorizedServiceRequest(req.params.id, scope);

    const stages = [
      { key: 'SUBMITTED', label: 'Request Created', done: true },
      {
        key: 'DOCUMENTS',
        label: 'Documents Uploaded',
        done: !['DOCUMENT_PENDING', 'DOCS_PENDING', 'REQUEST_CHANGES', 'SUBMITTED', 'DRAFT'].includes(sr.processingStatus),
      },
      {
        key: 'AI_PROCESSING',
        label: 'AI Agent Execution',
        done: ['AI_PROCESSING', 'IN_PROGRESS', 'HUMAN_REVIEW', 'AWAITING_EXPERT', 'APPROVAL_PENDING', 'QUALITY_CHECK', 'DELIVERABLE_READY', 'COMPLETED'].includes(sr.processingStatus),
      },
      {
        key: 'HUMAN_REVIEW',
        label: 'Human Expert Sign-Off',
        done: ['COMPLETED'].includes(sr.processingStatus),
      },
      {
        key: 'COMPLETED',
        label: 'Deliverable Ready',
        done: sr.processingStatus === 'COMPLETED',
      },
    ];

    res.json({
      ok: true,
      serviceRequestId: String(sr._id),
      processingStatus: sr.processingStatus,
      status: displayStatus(sr),
      workflowExecutionId: sr.workflowExecutionId,
      deliverableId: sr.deliverableId,
      slaDueAt: sr.slaDueAt,
      retryCount: sr.retryCount ?? 0,
      failureReason: sr.failureReason ?? null,
      changeRequestReason: sr.changeRequestReason ?? null,
      stages,
    });
  }),
);

// GET /api/service-requests/:id/deliverable
clientPortalRouter.get(
  '/service-requests/:id/deliverable',
  requireAuth,
  requireCompany,
  asyncHandler(async (req: Request, res: Response) => {
    const user = (req as AuthedRequest).user;
    const scope = resolveTenantScope(user);
    const sr = await loadAuthorizedServiceRequest(req.params.id, scope);

    const deliverable = await DeliverableReportModel.findOne({ serviceRequestId: String(sr._id) });
    // Customers receive a deliverable only once it is approved; staff can read
    // the draft in order to review it.
    const withheld = scope.isClientUser && deliverable?.expertSignOff?.status !== 'approved';
    if (!deliverable || withheld) {
      // Pending, not missing: nothing has been generated/approved yet.
      res.json({
        ok: true,
        pending: true,
        deliverable: null,
        processingStatus: sr.processingStatus,
        message: 'No deliverable available yet.',
      });
      return;
    }

    if (deliverable.deliveryStatus === 'DELIVERED') {
      deliverable.deliveryStatus = 'DOWNLOADED';
      await deliverable.save();
    }

    await writeAudit({
      companyId: sr.firmId,
      actor: { userId: String(user._id), email: user.email, role: user.role },
      action: 'deliverable.accessed',
      resourceType: 'deliverable_report',
      resourceId: String(deliverable._id),
      metadata: { serviceRequestId: String(sr._id), deliveryStatus: deliverable.deliveryStatus },
      ip: req.ip ?? null,
    });

    res.json({
      ok: true,
      deliverable: {
        id: String(deliverable._id),
        serviceRequestId: deliverable.serviceRequestId,
        clientCompanyId: deliverable.clientCompanyId,
        title: deliverable.title,
        summary: deliverable.summary,
        artifacts: deliverable.artifacts,
        pdfMetadata: deliverable.pdfMetadata,
        jsonMetadata: deliverable.jsonMetadata,
        csvMetadata: deliverable.csvMetadata,
        auditHash: deliverable.auditHash,
        domainAssessment: deliverable.domainAssessment ?? null,
        expertSignOff: deliverable.expertSignOff,
        completedAt: deliverable.completedAt,
        deliveryStatus: deliverable.deliveryStatus,
      },
    });
  }),
);

// GET /api/service-requests/:id/deliverable/pdf — stream the signed-off PDF artifact.
// Uses the same tenant authorization as the JSON deliverable route; the PDF itself
// is only generated at expert approval, so earlier requests get a clear 404.
clientPortalRouter.get(
  '/service-requests/:id/deliverable/pdf',
  requireAuth,
  requireCompany,
  asyncHandler(async (req: Request, res: Response) => {
    const user = (req as AuthedRequest).user;
    const scope = resolveTenantScope(user);
    const sr = await loadAuthorizedServiceRequest(req.params.id, scope);

    const deliverable = await DeliverableReportModel.findOne({ serviceRequestId: String(sr._id) });
    const pdfArtifact = deliverable?.artifacts.find((a) => a.format === 'PDF');
    if (!deliverable || !pdfArtifact || typeof pdfArtifact.content !== 'string') {
      throw new NotFoundError(
        'The deliverable PDF is generated when the expert approves the result; it is not available yet',
      );
    }

    await writeAudit({
      companyId: sr.firmId,
      actor: { userId: String(user._id), email: user.email, role: user.role },
      action: 'deliverable.pdf_downloaded',
      resourceType: 'deliverable_report',
      resourceId: String(deliverable._id),
      metadata: {
        serviceRequestId: String(sr._id),
        fileName: pdfArtifact.fileName,
        checksum: pdfArtifact.checksum,
      },
      ip: req.ip ?? null,
    });

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${encodeURIComponent(pdfArtifact.fileName)}"`);
    res.send(Buffer.from(pdfArtifact.content, 'base64'));
  }),
);



// ============================================================================
// EXPERT REVIEWER WORKBENCH (HUMAN SIGN-OFF ON CLIENT DELIVERABLES)
// ============================================================================

// GET /api/workbench/queue — list deliverables awaiting or reviewed by firm experts
clientPortalRouter.get(
  '/workbench/queue',
  requireAuth,
  requireCompany,
  // The EXPERT REVIEWER WORKBENCH serves the firm's professional staff: the
  // employee application's review queue is the accountant's/expert's own
  // worklist (admin/manager always). Tenant-scoped below via resolveTenantScope.
  requireRole('admin', 'manager', 'accountant', 'EXPERT_REVIEWER'),
  asyncHandler(async (req: Request, res: Response) => {
    const user = (req as AuthedRequest).user;
    const scope = resolveTenantScope(user);
    const statusFilter =
      typeof req.query.status === 'string' && req.query.status
        ? req.query.status
        : 'AWAITING_EXPERT';

    const srQuery: Record<string, unknown> = { firmId: scope.firmId };
    if (statusFilter === 'AWAITING_EXPERT') {
      // "Awaiting sign-off" covers the current statuses and the legacy one.
      srQuery.processingStatus = { $in: REVIEW_QUEUE_STATUSES };
    } else if (statusFilter === 'DOCS_PENDING') {
      srQuery.processingStatus = { $in: ['DOCS_PENDING', 'REQUEST_CHANGES'] };
    } else if (statusFilter !== 'ALL') {
      srQuery.processingStatus = statusFilter;
    } else {
      srQuery.processingStatus = { $in: ['AWAITING_EXPERT', 'HUMAN_REVIEW', 'APPROVAL_PENDING', 'QUALITY_CHECK', 'COMPLETED', 'REJECTED', 'DOCS_PENDING', 'REQUEST_CHANGES'] };
    }

    const requests = await ServiceRequestModel.find(srQuery).sort({ slaDueAt: 1, createdAt: -1 }).limit(100).lean();
    const srIds = requests.map((r) => String(r._id));
    const serviceIds = [...new Set(requests.map((r) => r.serviceId))];
    const clientIds = [...new Set(requests.map((r) => r.clientCompanyId))];

    const [deliverables, services, clients] = await Promise.all([
      DeliverableReportModel.find({ firmId: scope.firmId, serviceRequestId: { $in: srIds } }).lean(),
      ServiceCatalogModel.find({ _id: { $in: serviceIds } }).lean(),
      CompanyModel.find({ _id: { $in: clientIds } }).lean(),
    ]);

    const delMap = new Map(deliverables.map((d) => [d.serviceRequestId, d]));
    const svcMap = new Map(services.map((s) => [String(s._id), s]));
    const clientMap = new Map(clients.map((c) => [String(c._id), c]));

    const items = requests.map((sr) => {
      const srId = String(sr._id);
      const del = delMap.get(srId);
      const svc = svcMap.get(sr.serviceId);
      const client = clientMap.get(sr.clientCompanyId);
      return {
        serviceRequest: serializeServiceRequest(sr, svc?.name),
        clientCompany: client
          ? { id: String(client._id), name: client.name, gstin: client.gstin ?? null }
          : { id: sr.clientCompanyId, name: sr.clientCompanyId, gstin: null },
        requiredDocumentTypes: svc?.requiredDocumentTypes ?? [],
        deliverable: del
          ? {
              id: String(del._id),
              title: del.title,
              summary: del.summary,
              artifacts: del.artifacts,
              auditHash: del.auditHash,
              domainAssessment: del.domainAssessment ?? null,
              expertSignOff: del.expertSignOff,
              deliveryStatus: del.deliveryStatus,
              completedAt: del.completedAt,
            }
          : null,
      };
    });

    res.json({ ok: true, items });
  }),
);

const expertDecisionSchema = z.object({
  decision: z.enum(['approve', 'request_revision', 'reject']),
  notes: z.string().trim().min(2).max(2000),
});

// POST /api/workbench/deliverables/:serviceRequestId/decision — human expert sign-off
clientPortalRouter.post(
  '/workbench/deliverables/:serviceRequestId/decision',
  requireAuth,
  requireCompany,
  // The catalog's CA/CPA sign-off services name the firm's qualified
  // professionals (accountant / EXPERT_REVIEWER) as the authorized signers,
  // with manager/admin as the escalation path. Client roles can never sign off.
  requireRole('admin', 'manager', 'accountant', 'EXPERT_REVIEWER'),
  asyncHandler(async (req: Request, res: Response) => {
    const user = (req as AuthedRequest).user;
    const scope = resolveTenantScope(user);
    const body = expertDecisionSchema.parse(req.body);
    let sr = await loadAuthorizedServiceRequest(req.params.serviceRequestId, scope);

    const deliverable = await DeliverableReportModel.findOne({
      firmId: scope.firmId,
      serviceRequestId: String(sr._id),
    });
    if (!deliverable) {
      throw new NotFoundError('No generated deliverable found for this service request');
    }

    const now = new Date();
    if (body.decision === 'approve') {
      deliverable.expertSignOff = {
        signedOffBy: String(user._id),
        signedOffRole: user.role,
        signedOffAt: now,
        notes: body.notes,
        status: 'approved',
      };
      deliverable.deliveryStatus = 'DELIVERED';
      deliverable.completedAt = now;
      const pdf = buildSignedOffDeliverablePdf({
        id: String(deliverable._id),
        serviceRequestId: String(sr._id),
        firmId: sr.firmId,
        clientCompanyId: sr.clientCompanyId,
        title: deliverable.title,
        summary: deliverable.summary,
        auditHash: deliverable.auditHash,
        deliveryStatus: 'DELIVERED',
        completedAt: now,
        domainAssessment: deliverable.domainAssessment ?? null,
        expertSignOff: {
          signedOffBy: String(user._id),
          signedOffRole: user.role,
          signedOffAt: now,
          notes: body.notes,
          status: 'approved',
        },
      });
      deliverable.artifacts = [
        ...deliverable.artifacts.filter((a) => a.format !== 'PDF'),
        {
          artifactId: randomUUID(),
          format: 'PDF',
          fileName: pdf.fileName,
          mimeType: pdf.mimeType,
          sizeBytes: pdf.sizeBytes,
          checksum: pdf.checksum,
          content: pdf.buffer.toString('base64'),
        },
      ];
      deliverable.pdfMetadata = {
        available: true,
        fileName: pdf.fileName,
        sizeBytes: pdf.sizeBytes,
        checksum: pdf.checksum,
        generatedAt: pdf.generatedAt,
      };
      // Authoritative lifecycle: HUMAN_REVIEW → APPROVAL_PENDING → QUALITY_CHECK → DELIVERABLE_READY → COMPLETED
      let job = await applyJobTransition(sr, 'APPROVAL_PENDING', jobActor(user), {
        reason: `Expert ${user.name} approved the AI output; awaiting final authorization`,
      });
      job = await applyJobTransition(job, 'QUALITY_CHECK', jobActor(user), {
        reason: 'Quality check: signed deliverable PDF generated with verified checksum and sign-off recorded',
        set: {
          qualityCheck: {
            checkedBy: String(user._id),
            checkedByRole: user.role,
            checkedAt: now,
            passed: true,
            notes: body.notes,
          },
        },
      });
      job = await applyJobTransition(job, 'DELIVERABLE_READY', jobActor(user), {
        reason: 'Signed-off deliverable ready for the customer',
      });
      sr = await applyJobTransition(job, 'COMPLETED', jobActor(user), {
        reason: `Deliverable signed off by ${user.role} ${user.name}`,
        set: { rejectionReason: null, changeRequestReason: null },
      });

      await emitNotification({
        firmId: sr.firmId,
        clientCompanyId: sr.clientCompanyId,
        recipientScope: 'client',
        type: 'DELIVERABLE_APPROVED',
        severity: 'info',
        title: `Deliverable Signed Off & Ready: ${sr.title}`,
        message: `Authorized firm reviewer (${user.name}) approved your deliverable. Notes: ${body.notes}`,
        serviceRequestId: String(sr._id),
        deliverableId: String(deliverable._id),
        metadata: { signedOffBy: String(user._id), signedOffRole: user.role },
      });
    } else if (body.decision === 'request_revision') {
      deliverable.expertSignOff = {
        signedOffBy: String(user._id),
        signedOffRole: user.role,
        signedOffAt: now,
        notes: body.notes,
        status: 'pending',
      };
      deliverable.deliveryStatus = 'AWAITING_SIGNOFF';
      sr = await applyJobTransition(sr, 'REQUEST_CHANGES', jobActor(user), {
        reason: body.notes,
        set: { changeRequestReason: body.notes.slice(0, 2000) },
      });

      await emitNotification({
        firmId: sr.firmId,
        clientCompanyId: sr.clientCompanyId,
        recipientScope: 'client',
        type: 'MISSING_DOCUMENTS',
        severity: 'warning',
        title: `Action Required — Additional Info Requested: ${sr.title}`,
        message: `Reviewer ${user.name} requested updated inputs before sign-off: ${body.notes}`,
        serviceRequestId: String(sr._id),
        deliverableId: String(deliverable._id),
        metadata: { requestedBy: String(user._id) },
      });
    } else {
      deliverable.expertSignOff = {
        signedOffBy: String(user._id),
        signedOffRole: user.role,
        signedOffAt: now,
        notes: body.notes,
        status: 'rejected',
      };
      deliverable.deliveryStatus = 'REVOKED';
      sr = await applyJobTransition(sr, 'REJECTED', jobActor(user), {
        reason: body.notes,
        set: { rejectionReason: body.notes.slice(0, 2000) },
      });

      await emitNotification({
        firmId: sr.firmId,
        clientCompanyId: sr.clientCompanyId,
        recipientScope: 'client',
        type: 'DELIVERABLE_REJECTED',
        severity: 'critical',
        title: `Service Request Rejected: ${sr.title}`,
        message: `Reviewer ${user.name} rejected the submission: ${body.notes}`,
        serviceRequestId: String(sr._id),
        deliverableId: String(deliverable._id),
        metadata: { rejectedBy: String(user._id) },
      });
    }

    await Promise.all([deliverable.save(), sr.save()]);

    await writeAudit({
      companyId: sr.firmId,
      actor: { userId: String(user._id), email: user.email, role: user.role },
      action: `deliverable.expert_${body.decision}`,
      resourceType: 'deliverable_report',
      resourceId: String(deliverable._id),
      metadata: {
        serviceRequestId: String(sr._id),
        clientCompanyId: sr.clientCompanyId,
        decision: body.decision,
        notes: body.notes,
        deliveryStatus: deliverable.deliveryStatus,
      },
      ip: req.ip ?? null,
    });

    res.json({
      ok: true,
      serviceRequest: serializeServiceRequest(sr),
      deliverable: {
        id: String(deliverable._id),
        serviceRequestId: deliverable.serviceRequestId,
        title: deliverable.title,
        deliveryStatus: deliverable.deliveryStatus,
        expertSignOff: deliverable.expertSignOff,
        completedAt: deliverable.completedAt,
        auditHash: deliverable.auditHash,
      },
    });
  }),
);

const cancelRequestSchema = z.object({
  reason: z.string().trim().min(3).max(1000),
});

// POST /api/service-requests/:id/cancel — cancel a job before completion.
// Customers may cancel only their own early-stage jobs; staff may cancel any
// non-terminal job. Terminal states (COMPLETED/CANCELLED) are rejected by the
// transition graph itself.
clientPortalRouter.post(
  '/service-requests/:id/cancel',
  requireAuth,
  requireCompany,
  asyncHandler(async (req: Request, res: Response) => {
    const user = (req as AuthedRequest).user;
    const scope = resolveTenantScope(user);
    const body = cancelRequestSchema.parse(req.body);
    const sr = await loadAuthorizedServiceRequest(req.params.id, scope);

    const isCustomer = scope.isClientUser;
    const staffCancellable = ['SUBMITTED', 'DOCUMENT_PENDING', 'DOCUMENT_REVIEW', 'AI_PROCESSING', 'DRAFT', 'DOCS_PENDING', 'REQUEST_CHANGES', 'FAILED', 'REJECTED'];
    if (isCustomer && !['SUBMITTED', 'DOCUMENT_PENDING', 'DOCUMENT_REVIEW', 'DRAFT', 'DOCS_PENDING', 'REQUEST_CHANGES', 'FAILED'].includes(sr.processingStatus)) {
      throw new ForbiddenError('This job can no longer be cancelled by the requester');
    }
    if (!isCustomer && !staffCancellable.includes(sr.processingStatus)) {
      throw new ConflictError(`A job in status ${sr.processingStatus} cannot be cancelled`);
    }

    const cancelled = await applyJobTransition(sr, 'CANCELLED', jobActor(user), {
      reason: body.reason,
      set: { cancelReason: body.reason.slice(0, 1000) },
    });

    await emitNotification({
      firmId: sr.firmId,
      clientCompanyId: sr.clientCompanyId,
      recipientScope: isCustomer ? 'firm' : 'client',
      type: 'SERVICE_REQUEST_CANCELLED',
      severity: 'warning',
      title: `Service Request Cancelled: ${sr.title}`,
      message: `${user.name} cancelled this job. Reason: ${body.reason}`,
      serviceRequestId: String(sr._id),
      dedupeKey: `cancelled:${String(sr._id)}:${Date.now()}`,
      metadata: { cancelledBy: String(user._id), reason: body.reason },
    });

    await writeAudit({
      companyId: sr.firmId,
      actor: { userId: String(user._id), email: user.email, role: user.role },
      action: 'service_request.cancelled',
      resourceType: 'service_request',
      resourceId: String(sr._id),
      metadata: { reason: body.reason, previousStatus: sr.processingStatus },
      ip: req.ip ?? null,
    });

    res.json({ ok: true, serviceRequest: serializeServiceRequest(cancelled, undefined) });
  }),
);

// ============================================================================
// AUTOMATED NOTIFICATION ENGINE ENDPOINTS
// ============================================================================

// GET /api/notifications — list tenant-isolated notifications & unread count
clientPortalRouter.get(
  '/notifications',
  requireAuth,
  requireCompany,
  asyncHandler(async (req: Request, res: Response) => {
    const user = (req as AuthedRequest).user;
    const scope = resolveTenantScope(user, { allowVendor: true });
    const userId = String(user._id);

    const query: Record<string, unknown> = { firmId: scope.firmId };
    if (scope.isClientUser) {
      query.clientCompanyId = scope.clientCompanyId;
      query.recipientScope = { $in: ['client', 'all'] };
    } else {
      query.recipientScope = { $in: ['firm', 'all'] };
    }

    const items = await ClientNotificationModel.find(query).sort({ createdAt: -1 }).limit(100).lean();
    const serialized = items.map((n) => ({
      id: String(n._id),
      firmId: n.firmId,
      clientCompanyId: n.clientCompanyId,
      recipientScope: n.recipientScope,
      type: n.type,
      severity: n.severity,
      title: n.title,
      message: n.message,
      serviceRequestId: n.serviceRequestId,
      deliverableId: n.deliverableId,
      read: (n.readBy ?? []).includes(userId),
      metadata: n.metadata ?? {},
      createdAt: n.createdAt,
    }));

    const unreadCount = serialized.filter((n) => !n.read).length;
    res.json({ ok: true, unreadCount, notifications: serialized });
  }),
);

// POST /api/notifications/scan — run automated SLA & missing-document scan
clientPortalRouter.post(
  '/notifications/scan',
  requireAuth,
  requireCompany,
  asyncHandler(async (req: Request, res: Response) => {
    const user = (req as AuthedRequest).user;
    const scope = resolveTenantScope(user, { allowVendor: true });
    const warningMinutes =
      typeof req.body?.warningMinutes === 'number' && req.body.warningMinutes > 0
        ? req.body.warningMinutes
        : 240;

    const summary = await runSlaAndDocumentScan(
      scope.firmId,
      scope.isClientUser ? scope.clientCompanyId : null,
      warningMinutes * 60 * 1000,
    );

    await writeAudit({
      companyId: scope.firmId,
      actor: { userId: String(user._id), email: user.email, role: user.role },
      action: 'notifications.sla_scan_executed',
      resourceType: 'notification_engine',
      resourceId: scope.firmId,
      metadata: summary as unknown as Record<string, unknown>,
      ip: req.ip ?? null,
    });

    res.json({ ok: true, summary });
  }),
);

// POST /api/notifications/:id/read — mark single notification as read
clientPortalRouter.post(
  '/notifications/:id/read',
  requireAuth,
  requireCompany,
  asyncHandler(async (req: Request, res: Response) => {
    const user = (req as AuthedRequest).user;
    const scope = resolveTenantScope(user, { allowVendor: true });
    const notification = await ClientNotificationModel.findById(req.params.id);
    if (!notification) {
      throw new NotFoundError('Notification not found');
    }
    if (notification.firmId !== scope.firmId) {
      throw new ForbiddenError('Cross-firm notification access denied');
    }
    if (scope.isClientUser && notification.clientCompanyId !== scope.clientCompanyId) {
      throw new ForbiddenError('Cross-client notification access denied');
    }

    const userId = String(user._id);
    if (!notification.readBy.includes(userId)) {
      notification.readBy.push(userId);
      await notification.save();
    }
    res.json({ ok: true, id: String(notification._id), read: true });
  }),
);

// POST /api/notifications/read-all — mark all visible tenant notifications as read
clientPortalRouter.post(
  '/notifications/read-all',
  requireAuth,
  requireCompany,
  asyncHandler(async (req: Request, res: Response) => {
    const user = (req as AuthedRequest).user;
    const scope = resolveTenantScope(user, { allowVendor: true });
    const userId = String(user._id);

    const query: Record<string, unknown> = { firmId: scope.firmId };
    if (scope.isClientUser) {
      query.clientCompanyId = scope.clientCompanyId;
      query.recipientScope = { $in: ['client', 'all'] };
    } else {
      query.recipientScope = { $in: ['firm', 'all'] };
    }

    await ClientNotificationModel.updateMany(query, { $addToSet: { readBy: userId } });
    res.json({ ok: true });
  }),
);







// GET /api/billing/ledger/export.csv — download tenant-scoped subscription billing history as CSV
clientPortalRouter.get(
  '/billing/ledger/export.csv',
  requireAuth,
  requireCompany,
  asyncHandler(async (req: Request, res: Response) => {
    const user = (req as AuthedRequest).user;
    const scope = resolveTenantScope(user);
    const clientCompanyId = scope.isClientUser
      ? scope.clientCompanyId
      : typeof req.query.clientCompanyId === 'string' && req.query.clientCompanyId.trim()
        ? req.query.clientCompanyId.trim()
        : null;

    const statusParam = typeof req.query.status === 'string' ? req.query.status.trim() : undefined;
    const validStatuses = ['issued', 'paid', 'overdue', 'void'];
    const status = statusParam && validStatuses.includes(statusParam) ? (statusParam as any) : undefined;

    const { entries } = await listBillingLedger({
      firmId: scope.firmId,
      clientCompanyId,
      status,
      limit: 500,
    });

    const csv = formatBillingLedgerCsv(entries as Array<Record<string, any>>);

    await writeAudit({
      companyId: scope.firmId,
      actor: { userId: String(user._id), email: user.email, role: user.role },
      action: 'billing_ledger.exported_csv',
      resourceType: 'subscription_billing_ledger',
      resourceId: clientCompanyId ?? scope.firmId,
      metadata: { rowCount: entries.length, status: status ?? 'all' },
      ip: req.ip ?? null,
    });

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="subscription-billing-ledger.csv"');
    res.status(200).send(csv);
  }),
);

// GET /api/billing/ledger — client/firm subscription invoice history & billing summary
clientPortalRouter.get(
  '/billing/ledger',
  requireAuth,
  requireCompany,
  asyncHandler(async (req: Request, res: Response) => {
    const user = (req as AuthedRequest).user;
    const scope = resolveTenantScope(user);
    const clientCompanyId = scope.isClientUser
      ? scope.clientCompanyId
      : typeof req.query.clientCompanyId === 'string' && req.query.clientCompanyId.trim()
        ? req.query.clientCompanyId.trim()
        : null;

    const statusParam = typeof req.query.status === 'string' ? req.query.status.trim() : undefined;
    const validStatuses = ['issued', 'paid', 'overdue', 'void'];
    const status = statusParam && validStatuses.includes(statusParam) ? (statusParam as any) : undefined;
    const subscriptionId =
      typeof req.query.subscriptionId === 'string' && req.query.subscriptionId.trim()
        ? req.query.subscriptionId.trim()
        : undefined;

    const result = await listBillingLedger({
      firmId: scope.firmId,
      clientCompanyId,
      status,
      subscriptionId,
    });

    res.json({ ok: true, ...result });
  }),
);

// POST /api/billing/ledger/:id/pay — settle a subscription invoice.
// SECURITY: a ledger entry is only marked paid after the backend verifies the
// Razorpay signature server-side (checkout response), or by an explicit admin
// adjustment which is audit-logged with a reason. A frontend "success"
// message alone can never settle an invoice.
clientPortalRouter.post(
  '/billing/ledger/:id/pay',
  requireAuth,
  requireCompany,
  asyncHandler(async (req: Request, res: Response) => {
    const user = (req as AuthedRequest).user;
    const scope = resolveTenantScope(user);
    const entry = await SubscriptionBillingLedgerModel.findOne({
      _id: req.params.id,
      firmId: scope.firmId,
    });
    if (!entry) {
      throw new NotFoundError('Billing ledger entry not found');
    }
    if (scope.isClientUser && entry.clientCompanyId !== scope.clientCompanyId) {
      throw new ForbiddenError('Cannot pay a billing ledger entry belonging to another client organization');
    }

    const { razorpay_order_id, razorpay_payment_id, razorpay_signature, reason } = req.body || {};
    const keySecret = process.env.RAZORPAY_KEY_SECRET;

    if (razorpay_order_id && razorpay_payment_id && razorpay_signature) {
      if (!keySecret) {
        throw new BadRequestError('Razorpay is not configured on the backend; cannot verify this payment');
      }
      const valid = verifyHmacHex(`${razorpay_order_id}|${razorpay_payment_id}`, keySecret, String(razorpay_signature));
      if (!valid) {
        throw new BadRequestError('Invalid Razorpay signature — the invoice stays unpaid');
      }
      const eventKey = `verify:${razorpay_payment_id}`;
      const existing = await FirmPaymentEventModel.findOne({ eventKey }).lean();
      if (!existing) {
        await FirmPaymentEventModel.create({
          firmId: scope.firmId,
          eventKey,
          eventType: 'payment.verify',
          orderId: String(razorpay_order_id),
          paymentId: String(razorpay_payment_id),
          amountPaise: Math.round(Number(entry.totalAmountRupees) * 100),
          status: 'VERIFIED',
          verifiedByWebhook: false,
        });
      }
      entry.status = 'paid';
      entry.paidAt = new Date();
      entry.providerPaymentId = String(razorpay_payment_id);
      await entry.save();
      await writeAudit({
        companyId: scope.firmId,
        actor: { userId: String(user._id), email: user.email, role: user.role },
        action: 'billing_ledger.paid',
        resourceType: 'subscription_billing_ledger',
        resourceId: String(entry._id),
        metadata: {
          invoiceNumber: entry.invoiceNumber,
          totalAmountRupees: entry.totalAmountRupees,
          providerPaymentId: entry.providerPaymentId,
          clientCompanyId: entry.clientCompanyId,
        },
        ip: req.ip ?? null,
      });
      res.json({ ok: true, entry });
      return;
    }

    // Manual adjustment path: admins only, must state a reason, fully audited.
    if (user.role === 'admin' && typeof reason === 'string' && reason.trim().length >= 3) {
      entry.status = 'paid';
      entry.paidAt = new Date();
      await entry.save();
      await writeAudit({
        companyId: scope.firmId,
        actor: { userId: String(user._id), email: user.email, role: user.role },
        action: 'billing_ledger.manual_adjustment',
        resourceType: 'subscription_billing_ledger',
        resourceId: String(entry._id),
        metadata: { invoiceNumber: entry.invoiceNumber, reason: reason.trim() },
        ip: req.ip ?? null,
      });
      res.json({ ok: true, entry, mode: 'manual_adjustment' });
      return;
    }

    throw new BadRequestError(
      'A verified Razorpay payment (order_id, payment_id, signature) is required to settle an invoice. Admins may use a manual adjustment with a reason.',
    );
  }),
);

// GET /api/scheduler/status — inspect background renewal & SLA scheduler state
clientPortalRouter.get(
  '/scheduler/status',
  requireAuth,
  requireCompany,
  requireRole('admin', 'manager'),
  asyncHandler(async (_req: Request, res: Response) => {
    res.json({ ok: true, scheduler: getSchedulerStatus() });
  }),
);

// POST /api/scheduler/run-once — trigger renewal & SLA scan + renewal ledger generation immediately
clientPortalRouter.post(
  '/scheduler/run-once',
  requireAuth,
  requireCompany,
  requireRole('admin', 'manager'),
  asyncHandler(async (req: Request, res: Response) => {
    const user = (req as AuthedRequest).user;
    const scope = resolveTenantScope(user);
    const warningMinutes = Number(req.body?.warningMinutes ?? 240);
    const renewalWindowDays = Number(req.body?.renewalWindowDays ?? 7);

    const report = await runSchedulerTickOnce({
      firmId: scope.firmId,
      warningWindowMs: Math.max(1, warningMinutes) * 60 * 1000,
      renewalWindowDays: Math.max(1, renewalWindowDays),
    });

    res.json({ ok: true, report });
  }),
);





// GET /api/v1/documents — tenant-scoped list of uploaded service request documents
clientPortalRouter.get(
  '/documents',
  requireAuth,
  requireCompany,
  asyncHandler(async (req: Request, res: Response) => {
    const user = (req as AuthedRequest).user;
    const scope = resolveTenantScope(user);
    const filter: Record<string, unknown> = { firmId: scope.firmId };
    if (scope.isClientUser) {
      filter.clientCompanyId = scope.clientCompanyId;
    }
    const requests = await ServiceRequestModel.find(filter).sort({ createdAt: -1 }).limit(100).lean();
    const documents = requests.flatMap((sr) =>
      (sr.inputDocuments || []).map((doc) => ({
        ...doc,
        serviceRequestId: String(sr._id),
        serviceRequestTitle: sr.title,
        requestedDomain: sr.requestedDomain,
        clientCompanyId: sr.clientCompanyId,
      })),
    );
    res.json({ ok: true, count: documents.length, documents });
  }),
);
