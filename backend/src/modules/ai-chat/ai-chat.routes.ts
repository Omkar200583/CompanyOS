import { Router, type Request, type Response } from 'express';
import { requireAuth, requireCompany, type AuthedRequest } from '../../middleware/auth.middleware.js';
import { aiEngine } from '../../services/ai-engine.service.js';
import { InvoiceModel } from '../../models/invoice.model.js';
import { ApprovalModel } from '../../models/approval.model.js';
import { ServiceRequestModel } from '../../models/service-request.model.js';
import { asyncHandler } from '../../utils/asyncHandler.js';

export const aiChatRouter = Router();

async function resolveAssistantReply(user: AuthedRequest['user'], message: string, context: Record<string, unknown>) {
  const companyId = user.companyId!;
  const firmId = user.firmId || companyId;

  try {
    const exec = await aiEngine.executeAgent(firmId, String(user._id), {
      request: `Role (${user.role}) inquiry: ${message}`,
      agent: 'client_success',
      clientCompanyId: companyId,
      serviceDomain: 'CLIENT_SUCCESS',
      domainPayload: { message, context, role: user.role },
    });
    const resObj = (exec.result || {}) as Record<string, any>;
    const summary =
      resObj.report?.summary ||
      resObj.clientSuccess?.summary ||
      resObj.domainAssessment?.summary ||
      (Array.isArray(exec.history) && exec.history.length
        ? String((exec.history[exec.history.length - 1] as Record<string, unknown>).summary || '')
        : '');
    if (summary) return String(summary);
  } catch {
    // Fall back to live tenant database synthesis when AI Engine is offline
  }

  const [invoiceCount, pendingApprovals, openRequests] = await Promise.all([
    InvoiceModel.countDocuments({ companyId }),
    ApprovalModel.countDocuments({ companyId, status: 'pending' }),
    ServiceRequestModel.countDocuments({ firmId, processingStatus: { $nin: ['COMPLETED', 'REJECTED'] } }),
  ]);

  return `CompanyOS Assistant (${user.role}): Your workspace currently tracks ${invoiceCount} invoice(s), ${pendingApprovals} pending human approval(s), and ${openRequests} active service request(s). Query received: "${message}".`;
}

aiChatRouter.post(
  ['/ai/chat', '/assistant/chat'],
  requireAuth,
  requireCompany,
  asyncHandler(async (req: Request, res: Response) => {
    const user = (req as AuthedRequest).user;
    const message = String(req.body?.message || '').trim();
    if (!message || message === '__probe__') {
      res.status(400).json({
        error: { code: 'BAD_REQUEST', message: 'Non-empty message is required' },
      });
      return;
    }
    const reply = await resolveAssistantReply(user, message, req.body?.context || {});
    res.json({
      ok: true,
      reply,
      conversationId: req.body?.conversationId || `conv_${Date.now()}`,
    });
  }),
);

aiChatRouter.post(
  '/ai/chat/stream',
  requireAuth,
  requireCompany,
  asyncHandler(async (req: Request, res: Response) => {
    const user = (req as AuthedRequest).user;
    const message = String(req.body?.message || '').trim();
    const conversationId = req.body?.conversationId || `conv_${Date.now()}`;
    const reply = await resolveAssistantReply(user, message || 'status', req.body?.context || {});

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');

    const words = reply.split(' ');
    for (let i = 0; i < words.length; i += 4) {
      const delta = words.slice(i, i + 4).join(' ') + (i + 4 < words.length ? ' ' : '');
      res.write(`data: ${JSON.stringify({ delta, conversationId })}\n\n`);
    }
    res.write('data: [DONE]\n\n');
    res.end();
  }),
);
