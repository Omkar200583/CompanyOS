import {
  EscalationCaseModel,
  type EscalationCategory,
  type EscalationSeverity,
  type IEscalationCase,
} from '../models/escalation-case.model.js';
import { emitNotification } from './notification.service.js';
import { notifyEscalation } from './email/email-hooks.js';
import { UserModel } from '../models/user.model.js';
import { NotFoundError } from '../utils/errors.js';

/** Brevo escalation alert to the assigned staff member (fire-and-forget). */
function sendEscalationEmail(escalation: IEscalationCase): void {
  void (async () => {
    try {
      const targetId = escalation.assignedTo ?? escalation.createdBy;
      const recipient = await UserModel.findById(targetId).lean();
      if (!recipient?.email) return;
      notifyEscalation({
        to: recipient.email,
        name: recipient.name,
        title: escalation.title,
        reason: escalation.description,
        caseId: String(escalation._id),
        firmId: escalation.firmId,
        userId: String(recipient._id),
      });
    } catch {
      // Email must never break escalation handling.
    }
  })();
}

export async function createEscalationCase(params: {
  firmId: string;
  clientCompanyId: string;
  serviceRequestId?: string | null;
  category: EscalationCategory;
  severity?: EscalationSeverity;
  title: string;
  description: string;
  assignedTo?: string | null;
  createdBy: string;
}): Promise<IEscalationCase> {
  const escalation = await EscalationCaseModel.create({
    firmId: params.firmId,
    clientCompanyId: params.clientCompanyId,
    serviceRequestId: params.serviceRequestId ?? null,
    category: params.category,
    severity: params.severity ?? 'high',
    status: 'OPEN',
    title: params.title,
    description: params.description,
    assignedTo: params.assignedTo ?? null,
    createdBy: params.createdBy,
  });

  await emitNotification({
    firmId: params.firmId,
    clientCompanyId: params.clientCompanyId,
    recipientScope: 'firm',
    type: 'SLA_BREACH',
    severity: params.severity === 'medium' ? 'warning' : 'critical',
    title: `[Escalation: ${params.category}] ${params.title}`,
    message: params.description,
    serviceRequestId: params.serviceRequestId ?? null,
    dedupeKey: `escalation:${String(escalation._id)}`,
    metadata: {
      escalationId: String(escalation._id),
      category: params.category,
      severity: params.severity ?? 'high',
    },
  });

  // Brevo escalation alert (fire-and-forget).
  sendEscalationEmail(escalation);

  return escalation;
}

export async function resolveEscalationCase(params: {
  firmId: string;
  escalationId: string;
  resolvedBy: string;
  resolutionNotes: string;
}): Promise<IEscalationCase> {
  const escalation = await EscalationCaseModel.findOne({
    _id: params.escalationId,
    firmId: params.firmId,
  });
  if (!escalation) {
    throw new NotFoundError('Escalation case not found.');
  }

  escalation.status = 'RESOLVED';
  escalation.resolvedBy = params.resolvedBy;
  escalation.resolvedAt = new Date();
  escalation.resolutionNotes = params.resolutionNotes;
  await escalation.save();

  return escalation;
}