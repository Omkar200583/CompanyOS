import { env } from '../../config/env.js';
import { logger } from '../../utils/logger.js';
import { sendEmail, sendEmailSafe, isValidEmail } from './email.service.js';

/**
 * Domain-level email helpers. These are the ONLY functions business modules
 * should call — they map domain events to branded templates, build links from
 * FRONTEND_URL, and guarantee that a failing email never breaks the business
 * operation (notification emails are fire-and-forget; auth-critical emails
 * are awaited and their outcome surfaced).
 */

function frontendUrl(path: string): string {
  return `${env.FRONTEND_URL.replace(/\/+$/, '')}${path.startsWith('/') ? path : `/${path}`}`;
}

export function emailVerificationUrl(token: string): string {
  return frontendUrl(`/verify-email?token=${encodeURIComponent(token)}`);
}

export function passwordResetUrl(token: string): string {
  return frontendUrl(`/reset-password?token=${encodeURIComponent(token)}`);
}

export function invitationUrl(token: string): string {
  return frontendUrl(`/accept-invitation?token=${encodeURIComponent(token)}`);
}

// --- Authentication-critical emails (awaited; result checked by callers) ----

export async function sendVerificationEmail(input: {
  to: string;
  name: string;
  token: string;
  expiresInMinutes: number;
  userId?: string | null;
  firmId?: string | null;
}): Promise<{ outcome: string; error?: string }> {
  const result = await sendEmail({
    to: input.to,
    toName: input.name,
    template: 'VERIFY_EMAIL',
    props: {
      name: input.name,
      verifyUrl: emailVerificationUrl(input.token),
      expiresInMinutes: input.expiresInMinutes,
    },
    context: { userId: input.userId ?? null, firmId: input.firmId ?? null, notificationType: 'EMAIL_VERIFICATION' },
    idempotencyKey: `verify:${input.userId ?? input.to}:${Math.floor(Date.now() / 60000)}`,
  });
  return { outcome: result.outcome, error: result.error };
}

export async function sendPasswordResetEmail(input: {
  to: string;
  name: string;
  token: string;
  expiresInMinutes: number;
  userId?: string | null;
  firmId?: string | null;
}): Promise<{ outcome: string; error?: string }> {
  const result = await sendEmail({
    to: input.to,
    toName: input.name,
    template: 'PASSWORD_RESET',
    props: {
      name: input.name,
      resetUrl: passwordResetUrl(input.token),
      expiresInMinutes: input.expiresInMinutes,
    },
    context: { userId: input.userId ?? null, firmId: input.firmId ?? null, notificationType: 'PASSWORD_RESET' },
  });
  return { outcome: result.outcome, error: result.error };
}

export async function sendPasswordChangedEmail(input: { to: string; name: string; userId?: string | null; firmId?: string | null }): Promise<{ outcome: string }> {
  const result = await sendEmail({
    to: input.to,
    toName: input.name,
    template: 'PASSWORD_CHANGED',
    props: { name: input.name, resetUrl: frontendUrl('/forgot-password') },
    context: { userId: input.userId ?? null, firmId: input.firmId ?? null, notificationType: 'PASSWORD_CHANGED' },
  });
  return { outcome: result.outcome };
}

export async function sendWelcomeEmail(input: { to: string; name: string; userId?: string | null; firmId?: string | null; loginPath?: string }): Promise<{ outcome: string }> {
  const result = await sendEmail({
    to: input.to,
    toName: input.name,
    template: 'WELCOME',
    props: { name: input.name, loginUrl: frontendUrl(input.loginPath ?? '/') },
    context: { userId: input.userId ?? null, firmId: input.firmId ?? null, notificationType: 'WELCOME' },
    idempotencyKey: `welcome:${input.userId ?? input.to}`,
  });
  return { outcome: result.outcome };
}

export async function sendAccessApprovedEmail(input: { to: string; name: string; firmName: string; roleLabel: string; userId?: string | null; firmId?: string | null }): Promise<{ outcome: string }> {
  const result = await sendEmail({
    to: input.to,
    toName: input.name,
    template: 'ACCESS_APPROVED',
    props: { name: input.name, firmName: input.firmName, roleLabel: input.roleLabel, loginUrl: frontendUrl('/') },
    context: { userId: input.userId ?? null, firmId: input.firmId ?? null, notificationType: 'ACCESS_APPROVED' },
    idempotencyKey: `access-approved:${input.userId ?? input.to}`,
  });
  return { outcome: result.outcome };
}

// --- Invitations -------------------------------------------------------------

export type InvitationRoleLabel = string;

export async function sendInvitationEmail(input: {
  to: string;
  name: string;
  firmName: string;
  roleLabel: InvitationRoleLabel;
  template: 'MANAGER_INVITATION' | 'EMPLOYEE_INVITATION' | 'VENDOR_INVITATION' | 'CUSTOMER_INVITATION' | 'FIRM_INVITATION';
  token: string;
  expiresInMinutes: number;
  inviterName?: string | null;
  userId?: string | null;
  firmId?: string | null;
}): Promise<{ outcome: string; error?: string }> {
  const result = await sendEmail({
    to: input.to,
    toName: input.name,
    template: input.template,
    props: {
      name: input.name,
      firmName: input.firmName,
      roleLabel: input.roleLabel,
      inviterName: input.inviterName ?? 'Your firm administrator',
      inviteUrl: invitationUrl(input.token),
      expiresInMinutes: input.expiresInMinutes,
    },
    context: { userId: input.userId ?? null, firmId: input.firmId ?? null, notificationType: 'INVITATION' },
  });
  return { outcome: result.outcome, error: result.error };
}

// --- Business notification emails (fire-and-forget: never block the flow) ----

function notify(input: Parameters<typeof sendEmailSafe>[0]): void {
  void sendEmailSafe(input);
}

export function notifyServiceRequestConfirmation(input: {
  to: string;
  name?: string;
  requestTitle: string;
  requestRef: string;
  serviceName?: string;
  firmName?: string;
  serviceRequestId?: string | null;
  firmId?: string | null;
  userId?: string | null;
}): void {
  if (!isValidEmail(input.to)) return;
  notify({
    to: input.to,
    toName: input.name ?? null,
    template: 'SERVICE_REQUEST_CONFIRMATION',
    props: {
      requestTitle: input.requestTitle,
      requestRef: input.requestRef,
      serviceName: input.serviceName,
      firmName: input.firmName,
      requestUrl: frontendUrl('/user/requests'),
    },
    context: { serviceRequestId: input.serviceRequestId ?? null, firmId: input.firmId ?? null, userId: input.userId ?? null, notificationType: 'SERVICE_REQUEST_CONFIRMATION' },
    idempotencyKey: `sr-confirm:${input.serviceRequestId ?? input.requestRef}`,
  });
}

export function notifyRequestStatusUpdate(input: {
  to: string;
  name?: string;
  requestTitle: string;
  requestRef: string;
  status: string;
  note?: string;
  serviceRequestId?: string | null;
  firmId?: string | null;
  userId?: string | null;
}): void {
  if (!isValidEmail(input.to)) return;
  const dedupe = `sr-status:${input.serviceRequestId ?? input.requestRef}:${input.status}`;
  notify({
    to: input.to,
    toName: input.name ?? null,
    template: 'SERVICE_REQUEST_STATUS_UPDATE',
    props: {
      requestTitle: input.requestTitle,
      requestRef: input.requestRef,
      status: input.status,
      note: input.note,
      requestUrl: frontendUrl('/user/requests'),
    },
    context: { serviceRequestId: input.serviceRequestId ?? null, firmId: input.firmId ?? null, userId: input.userId ?? null, notificationType: 'SERVICE_REQUEST_STATUS' },
    idempotencyKey: dedupe,
  });
}

export function notifyMissingDocuments(input: {
  to: string;
  name?: string;
  requestTitle: string;
  requestRef: string;
  missingDocs: string[];
  serviceRequestId?: string | null;
  firmId?: string | null;
  userId?: string | null;
}): void {
  if (!isValidEmail(input.to)) return;
  notify({
    to: input.to,
    toName: input.name ?? null,
    template: 'MISSING_DOCUMENT_REQUEST',
    props: {
      requestTitle: input.requestTitle,
      requestRef: input.requestRef,
      missingDocs: input.missingDocs.join(', '),
      requestUrl: frontendUrl('/user/requests'),
    },
    context: { serviceRequestId: input.serviceRequestId ?? null, firmId: input.firmId ?? null, userId: input.userId ?? null, notificationType: 'MISSING_DOCUMENTS' },
    idempotencyKey: `missing-docs:${input.serviceRequestId ?? input.requestRef}:${input.missingDocs.slice().sort().join('|')}`,
  });
}

export function notifyWorkflowCompletion(input: {
  to: string;
  name?: string;
  requestTitle: string;
  requestRef: string;
  serviceName?: string;
  serviceRequestId?: string | null;
  workflowExecutionId?: string | null;
  firmId?: string | null;
  userId?: string | null;
}): void {
  if (!isValidEmail(input.to)) return;
  notify({
    to: input.to,
    toName: input.name ?? null,
    template: 'WORKFLOW_COMPLETION',
    props: {
      requestTitle: input.requestTitle,
      requestRef: input.requestRef,
      serviceName: input.serviceName,
      requestUrl: frontendUrl('/user/requests'),
    },
    context: { serviceRequestId: input.serviceRequestId ?? null, workflowExecutionId: input.workflowExecutionId ?? null, firmId: input.firmId ?? null, userId: input.userId ?? null, notificationType: 'WORKFLOW_COMPLETION' },
    idempotencyKey: `wf-complete:${input.serviceRequestId ?? input.workflowExecutionId ?? input.requestRef}`,
  });
}

export function notifyWorkflowFailure(input: {
  to: string;
  name?: string;
  requestTitle: string;
  requestRef?: string;
  stage: string;
  reason?: string;
  serviceRequestId?: string | null;
  firmId?: string | null;
}): void {
  if (!isValidEmail(input.to)) return;
  notify({
    to: input.to,
    toName: input.name ?? null,
    template: 'WORKFLOW_FAILURE',
    props: { requestTitle: input.requestTitle, stage: input.stage, reason: input.reason, requestUrl: frontendUrl('/user/requests') },
    context: { serviceRequestId: input.serviceRequestId ?? null, firmId: input.firmId ?? null, notificationType: 'WORKFLOW_FAILURE' },
    idempotencyKey: `wf-fail:${input.serviceRequestId ?? input.requestRef}:${input.stage}`,
  });
}

export function notifyDeliverableReady(input: {
  to: string;
  name?: string;
  deliverableTitle: string;
  requestTitle: string;
  deliverableId?: string | null;
  serviceRequestId?: string | null;
  firmId?: string | null;
  userId?: string | null;
}): void {
  if (!isValidEmail(input.to)) return;
  notify({
    to: input.to,
    toName: input.name ?? null,
    template: 'DELIVERABLE_READY',
    props: {
      deliverableTitle: input.deliverableTitle,
      requestTitle: input.requestTitle,
      deliverableUrl: frontendUrl('/user/reports'),
    },
    context: { serviceRequestId: input.serviceRequestId ?? null, firmId: input.firmId ?? null, userId: input.userId ?? null, notificationType: 'DELIVERABLE_READY' },
    idempotencyKey: `deliverable:${input.deliverableId ?? input.serviceRequestId ?? input.deliverableTitle}`,
  });
}

export function notifyInvoiceIssued(input: {
  to: string;
  name?: string;
  invoiceNumber: string;
  amount: string;
  dueDate?: string;
  invoiceId?: string | null;
  firmId?: string | null;
  userId?: string | null;
}): void {
  if (!isValidEmail(input.to)) return;
  notify({
    to: input.to,
    toName: input.name ?? null,
    template: 'INVOICE_ISSUED',
    props: {
      invoiceNumber: input.invoiceNumber,
      amount: input.amount,
      dueDate: input.dueDate,
      firmName: env.BREVO_SENDER_NAME,
      invoiceUrl: frontendUrl('/user/invoices'),
    },
    context: { invoiceId: input.invoiceId ?? null, firmId: input.firmId ?? null, userId: input.userId ?? null, notificationType: 'INVOICE_ISSUED' },
    idempotencyKey: `invoice:${input.invoiceId ?? input.invoiceNumber}`,
  });
}

export function notifyPaymentConfirmation(input: {
  to: string;
  name?: string;
  amount: string;
  invoiceNumber?: string;
  method?: string;
  paymentId?: string | null;
  firmId?: string | null;
  userId?: string | null;
}): void {
  if (!isValidEmail(input.to)) return;
  notify({
    to: input.to,
    toName: input.name ?? null,
    template: 'PAYMENT_CONFIRMATION',
    props: { amount: input.amount, invoiceNumber: input.invoiceNumber, method: input.method, paymentUrl: frontendUrl('/user/payments') },
    context: { paymentId: input.paymentId ?? null, invoiceId: null, firmId: input.firmId ?? null, userId: input.userId ?? null, notificationType: 'PAYMENT_CONFIRMATION' },
    idempotencyKey: `payment-ok:${input.paymentId ?? `${input.invoiceNumber}:${input.amount}`}`,
  });
}

export function notifyPaymentFailed(input: {
  to: string;
  name?: string;
  invoiceNumber?: string;
  reason?: string;
  paymentId?: string | null;
  firmId?: string | null;
  userId?: string | null;
}): void {
  if (!isValidEmail(input.to)) return;
  notify({
    to: input.to,
    toName: input.name ?? null,
    template: 'PAYMENT_FAILED',
    props: { invoiceNumber: input.invoiceNumber, reason: input.reason, paymentUrl: frontendUrl('/user/payments') },
    context: { paymentId: input.paymentId ?? null, firmId: input.firmId ?? null, userId: input.userId ?? null, notificationType: 'PAYMENT_FAILED' },
  });
}

export function notifyApprovalRequest(input: {
  to: string;
  name?: string;
  title: string;
  approvalType?: string;
  approvalId?: string | null;
  firmId?: string | null;
  userId?: string | null;
}): void {
  if (!isValidEmail(input.to)) return;
  notify({
    to: input.to,
    toName: input.name ?? null,
    template: 'APPROVAL_REQUEST',
    props: { title: input.title, approvalType: input.approvalType, approvalUrl: frontendUrl('/manager/approvals') },
    context: { firmId: input.firmId ?? null, userId: input.userId ?? null, notificationType: 'APPROVAL_REQUEST' },
    idempotencyKey: `approval-req:${input.approvalId ?? input.title}`,
  });
}

export function notifyApprovalDecision(input: {
  to: string;
  name?: string;
  title: string;
  decision: string;
  reviewerName?: string;
  reason?: string;
  approvalId?: string | null;
  serviceRequestId?: string | null;
  firmId?: string | null;
  userId?: string | null;
}): void {
  if (!isValidEmail(input.to)) return;
  notify({
    to: input.to,
    toName: input.name ?? null,
    template: 'APPROVAL_DECISION',
    props: { title: input.title, decision: input.decision, reviewerName: input.reviewerName, reason: input.reason, requestUrl: frontendUrl('/user/requests') },
    context: { serviceRequestId: input.serviceRequestId ?? null, firmId: input.firmId ?? null, userId: input.userId ?? null, notificationType: 'APPROVAL_DECISION' },
    idempotencyKey: `approval-decision:${input.approvalId ?? input.title}`,
  });
}

export function notifyTaskAssignment(input: {
  to: string;
  name?: string;
  taskTitle: string;
  assignerName?: string;
  dueDate?: string;
  taskId?: string | null;
  firmId?: string | null;
  userId?: string | null;
}): void {
  if (!isValidEmail(input.to)) return;
  notify({
    to: input.to,
    toName: input.name ?? null,
    template: 'TASK_ASSIGNMENT',
    props: { taskTitle: input.taskTitle, assignerName: input.assignerName, dueDate: input.dueDate, taskUrl: frontendUrl('/employee/tasks') },
    context: { firmId: input.firmId ?? null, userId: input.userId ?? null, notificationType: 'TASK_ASSIGNMENT' },
    idempotencyKey: `task:${input.taskId ?? input.taskTitle}`,
  });
}

export function notifyTicketCreated(input: {
  to: string;
  name?: string;
  ticketRef: string;
  subject: string;
  priority?: string;
  ticketId?: string | null;
  firmId?: string | null;
  userId?: string | null;
}): void {
  if (!isValidEmail(input.to)) return;
  notify({
    to: input.to,
    toName: input.name ?? null,
    template: 'TICKET_CREATED',
    props: { ticketRef: input.ticketRef, subject: input.subject, priority: input.priority, ticketUrl: frontendUrl('/user/support') },
    context: { ticketId: input.ticketId ?? null, firmId: input.firmId ?? null, userId: input.userId ?? null, notificationType: 'TICKET_CREATED' },
    idempotencyKey: `ticket-created:${input.ticketId ?? input.ticketRef}`,
  });
}

export function notifyTicketResponse(input: {
  to: string;
  name?: string;
  ticketRef: string;
  responderName?: string;
  responsePreview?: string;
  ticketId?: string | null;
  firmId?: string | null;
  userId?: string | null;
}): void {
  if (!isValidEmail(input.to)) return;
  notify({
    to: input.to,
    toName: input.name ?? null,
    template: 'TICKET_RESPONSE',
    props: { ticketRef: input.ticketRef, responderName: input.responderName, responsePreview: input.responsePreview, ticketUrl: frontendUrl('/user/support') },
    context: { ticketId: input.ticketId ?? null, firmId: input.firmId ?? null, userId: input.userId ?? null, notificationType: 'TICKET_RESPONSE' },
  });
}

export function notifyTicketStatus(input: {
  to: string;
  name?: string;
  ticketRef: string;
  subject: string;
  status: string;
  ticketId?: string | null;
  firmId?: string | null;
  userId?: string | null;
}): void {
  if (!isValidEmail(input.to)) return;
  notify({
    to: input.to,
    toName: input.name ?? null,
    template: 'TICKET_STATUS',
    props: { ticketRef: input.ticketRef, subject: input.subject, status: input.status, ticketUrl: frontendUrl('/user/support') },
    context: { ticketId: input.ticketId ?? null, firmId: input.firmId ?? null, userId: input.userId ?? null, notificationType: 'TICKET_STATUS' },
    idempotencyKey: `ticket-status:${input.ticketId ?? input.ticketRef}:${input.status}`,
  });
}

export function notifyEscalation(input: {
  to: string;
  name?: string;
  title: string;
  reason?: string;
  caseId?: string | null;
  firmId?: string | null;
  userId?: string | null;
}): void {
  if (!isValidEmail(input.to)) return;
  notify({
    to: input.to,
    toName: input.name ?? null,
    template: 'ESCALATION_ALERT',
    props: { title: input.title, reason: input.reason, escalationUrl: frontendUrl('/manager/escalations') },
    context: { firmId: input.firmId ?? null, userId: input.userId ?? null, notificationType: 'ESCALATION' },
    idempotencyKey: `escalation:${input.caseId ?? input.title}`,
  });
}

export function notifyComplianceReminder(input: {
  to: string;
  name?: string;
  title: string;
  message?: string;
  dueDate?: string;
  firmId?: string | null;
  userId?: string | null;
}): void {
  if (!isValidEmail(input.to)) return;
  notify({
    to: input.to,
    toName: input.name ?? null,
    template: 'COMPLIANCE_REMINDER',
    props: { title: input.title, message: input.message, dueDate: input.dueDate, complianceUrl: frontendUrl('/compliance') },
    context: { firmId: input.firmId ?? null, userId: input.userId ?? null, notificationType: 'COMPLIANCE_REMINDER' },
    idempotencyKey: `compliance-reminder:${input.title}:${input.dueDate ?? ''}`,
  });
}

export function notifyDeadlineReminder(input: {
  to: string;
  name?: string;
  title: string;
  message?: string;
  dueDate?: string;
  firmId?: string | null;
  userId?: string | null;
}): void {
  if (!isValidEmail(input.to)) return;
  notify({
    to: input.to,
    toName: input.name ?? null,
    template: 'DEADLINE_REMINDER',
    props: { title: input.title, message: input.message, dueDate: input.dueDate, itemUrl: frontendUrl('/user/requests') },
    context: { firmId: input.firmId ?? null, userId: input.userId ?? null, notificationType: 'DEADLINE_REMINDER' },
    idempotencyKey: `deadline-reminder:${input.title}:${input.dueDate ?? ''}`,
  });
}

export function notifyLoginSecurityAlert(input: { to: string; name: string; ip?: string | null; when?: string; userId?: string | null; firmId?: string | null }): void {
  if (!isValidEmail(input.to)) return;
  notify({
    to: input.to,
    toName: input.name,
    template: 'SECURITY_LOGIN_ALERT',
    props: { name: input.name, ip: input.ip ?? 'unknown', when: input.when, extra: 'If this was you, you can ignore this email.' },
    context: { userId: input.userId ?? null, firmId: input.firmId ?? null, notificationType: 'SECURITY_LOGIN_ALERT' },
  });
}
