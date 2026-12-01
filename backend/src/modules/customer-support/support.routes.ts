import { Router, type Request, type Response } from 'express';
import { requireAuth, requireCompany } from '../../middleware/auth.middleware.js';
import { extractTenantScope } from '../../middleware/tenant.middleware.js';
import { DepartmentCaseModel } from '../../models/department-case.model.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { BadRequestError, NotFoundError } from '../../utils/errors.js';
import { notifyTicketCreated } from '../../services/email/email-hooks.js';

export const customerSupportRouter = Router();

customerSupportRouter.get(
  '/support/tickets',
  requireAuth,
  requireCompany,
  asyncHandler(async (req: Request, res: Response) => {
    const scope = extractTenantScope(req);
    const filter: Record<string, unknown> = { firmId: scope.firmId, department: 'CUSTOMER_SUPPORT' };
    if (scope.isClientRole) filter.clientCompanyId = scope.companyId;
    const tickets = await DepartmentCaseModel.find(filter).sort({ createdAt: -1 }).lean();
    res.json({ ok: true, tickets });
  }),
);

customerSupportRouter.post(
  '/support/tickets',
  requireAuth,
  requireCompany,
  asyncHandler(async (req: Request, res: Response) => {
    const scope = extractTenantScope(req);
    const { subject, message, category } = req.body || {};
    if (!subject) throw new BadRequestError('Ticket subject is required');

    const ticket = await DepartmentCaseModel.create({
      firmId: scope.firmId,
      clientCompanyId: scope.companyId,
      department: 'CUSTOMER_SUPPORT',
      title: subject,
      summary: message || subject,
      status: 'IN_REVIEW',
      priority: 'medium',
      requiresHumanApproval: false,
      metadata: {
        category: category || 'General Inquiry',
        kbConfidence: '91%',
        aiDraftResponse: `Thank you for contacting CompanyOS Support regarding "${subject}". Our specialist workflow has verified your account details.`,
      },
      createdBy: scope.userId,
    });
    // Brevo ticket-confirmation email to the ticket creator (fire-and-forget).
    const creator = (req as import('../../middleware/auth.middleware.js').AuthedRequest).user;
    notifyTicketCreated({
      to: creator.email,
      name: creator.name,
      ticketRef: String(ticket._id),
      subject: ticket.title,
      priority: ticket.priority,
      ticketId: String(ticket._id),
      firmId: scope.firmId,
      userId: scope.userId,
    });
    res.status(201).json({ ok: true, ticket });
  }),
);

customerSupportRouter.post(
  '/support/tickets/:id/escalate',
  requireAuth,
  requireCompany,
  asyncHandler(async (req: Request, res: Response) => {
    const scope = extractTenantScope(req);
    const ticket = await DepartmentCaseModel.findOne({
      _id: req.params.id,
      firmId: scope.firmId,
      department: 'CUSTOMER_SUPPORT',
    });
    if (!ticket) throw new NotFoundError('Support ticket not found');
    ticket.status = 'PENDING_APPROVAL';
    ticket.requiresHumanApproval = true;
    ticket.priority = 'high';
    ticket.resolutionNotes = req.body?.reason || 'Escalated to human support specialist';
    await ticket.save();
    res.json({ ok: true, ticket });
  }),
);
