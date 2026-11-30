/**
 * CompanyOS branded, responsive email templates.
 *
 * Every template renders through one shared, table-based layout that works in
 * Gmail / Outlook / mobile clients: single column, fluid width (max 600px),
 * inline styles only, plain-text fallback generated from the same content.
 * All dynamic values are HTML-escaped — user-provided data (names, titles,
 * firm names) can never inject markup into an email.
 *
 * Emails deliberately carry only what the recipient needs: no API keys, no
 * tokens besides the single action link, no full financial details.
 */

export interface EmailTemplateContent {
  subject: string;
  heading: string;
  intro?: string;
  bodyLines?: string[];
  infoRows?: Array<{ label: string; value: string }>;
  cta?: { label: string; url: string } | null;
  footerNote?: string;
}

export interface RenderedEmail {
  subject: string;
  html: string;
  text: string;
}

export function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const BRAND = {
  name: 'CompanyOS',
  primary: '#4f46e5',
  primaryDark: '#3730a3',
  background: '#f4f5fb',
  card: '#ffffff',
  text: '#1f2937',
  muted: '#6b7280',
  border: '#e5e7eb',
};

function layout(content: EmailTemplateContent): { html: string; text: string } {
  const rows: string[] = [];
  const textParts: string[] = [content.heading];

  if (content.intro) {
    rows.push(
      `<tr><td style="padding:0 32px 16px;font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.6;color:${BRAND.muted};">${escapeHtml(content.intro)}</td></tr>`,
    );
    textParts.push('', content.intro);
  }
  for (const line of content.bodyLines ?? []) {
    rows.push(
      `<tr><td style="padding:0 32px 12px;font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.6;color:${BRAND.text};">${escapeHtml(line)}</td></tr>`,
    );
    textParts.push(line);
  }
  if (content.infoRows?.length) {
    const cells = content.infoRows
      .map(
        (row) =>
          `<tr><td style="padding:8px 0;border-bottom:1px solid ${BRAND.border};font-family:Arial,Helvetica,sans-serif;font-size:14px;color:${BRAND.text};"><span style="color:${BRAND.muted};">${escapeHtml(row.label)}:</span> <strong>${escapeHtml(row.value)}</strong></td></tr>`,
      )
      .join('');
    rows.push(
      `<tr><td style="padding:8px 32px 16px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f9fafb;border:1px solid ${BRAND.border};border-radius:8px;padding:12px 16px;">${cells}</table></td></tr>`,
    );
    textParts.push('');
    for (const row of content.infoRows) textParts.push(`${row.label}: ${row.value}`);
  }
  if (content.cta) {
    rows.push(
      `<tr><td style="padding:12px 32px 24px;"><a href="${escapeHtml(content.cta.url)}" style="display:inline-block;background:${BRAND.primary};color:#ffffff;text-decoration:none;font-family:Arial,Helvetica,sans-serif;font-size:15px;font-weight:bold;padding:12px 28px;border-radius:8px;">${escapeHtml(content.cta.label)}</a></td></tr>`,
      `<tr><td style="padding:0 32px 16px;font-family:Arial,Helvetica,sans-serif;font-size:12px;line-height:1.5;color:${BRAND.muted};word-break:break-all;">If the button does not work, copy this link into your browser:<br/>${escapeHtml(content.cta.url)}</td></tr>`,
    );
    textParts.push('', `${content.cta.label}: ${content.cta.url}`);
  }

  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"/><meta name="viewport" content="width=device-width,initial-scale=1"/><meta name="x-apple-disable-message-reformatting"/><title>${escapeHtml(content.subject)}</title></head>
<body style="margin:0;padding:0;background:${BRAND.background};">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${BRAND.background};padding:24px 12px;">
<tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;background:${BRAND.card};border-radius:12px;border:1px solid ${BRAND.border};overflow:hidden;">
<tr><td style="background:${BRAND.primary};padding:20px 32px;"><span style="font-family:Arial,Helvetica,sans-serif;font-size:20px;font-weight:bold;color:#ffffff;">${BRAND.name}</span></td></tr>
<tr><td style="padding:28px 32px 0;font-family:Arial,Helvetica,sans-serif;font-size:21px;font-weight:bold;color:${BRAND.text};">${escapeHtml(content.heading)}</td></tr>
${rows.join('\n')}
<tr><td style="padding:8px 32px 28px;font-family:Arial,Helvetica,sans-serif;font-size:12px;line-height:1.5;color:${BRAND.muted};border-top:1px solid ${BRAND.border};margin-top:12px;">
${escapeHtml(content.footerNote ?? `This is an automated message from ${BRAND.name}. If you were not expecting it, you can safely ignore this email — no changes were made to your account.`)}
</td></tr>
</table>
</td></tr></table>
</body></html>`;

  return { html, text: textParts.join('\n') };
}

export type EmailTemplateBuilder = (props: Record<string, unknown>) => EmailTemplateContent;

function str(props: Record<string, unknown>, key: string, fallback = ''): string {
  const value = props[key];
  return value === undefined || value === null || value === '' ? fallback : String(value);
}

function num(props: Record<string, unknown>, key: string, fallback: number): number {
  const value = Number(props[key]);
  return Number.isFinite(value) ? value : fallback;
}

/**
 * The template registry. Keys are stable identifiers persisted on every
 * EmailNotification record and referenced by email-hooks.ts.
 */
export const TEMPLATES: Record<string, EmailTemplateBuilder> = {
  WELCOME: (p) => ({
    subject: `Welcome to ${BRAND.name}, ${str(p, 'name')}!`,
    heading: `Welcome aboard, ${str(p, 'name')}!`,
    intro: `Your ${BRAND.name} account is ready. You now have access to your workspace dashboard, services and notifications.`,
    bodyLines: [str(p, 'extraLine', 'Sign in any time to track your requests, documents and deliverables.')],
    cta: { label: 'Open your dashboard', url: str(p, 'loginUrl') },
    footerNote: str(p, 'footerNote'),
  }),

  VERIFY_EMAIL: (p) => ({
    subject: `Verify your email — ${BRAND.name}`,
    heading: 'Confirm your email address',
    intro: `Welcome to ${BRAND.name}! One quick step to finish setting up your account: confirm this email address belongs to you.`,
    bodyLines: [
      `This verification link expires in ${num(p, 'expiresInMinutes', 24 * 60)} minutes and can only be used once.`,
      'If you did not create an account with our platform, you can safely ignore this email.',
    ],
    cta: { label: 'Verify my email', url: str(p, 'verifyUrl') },
    footerNote: 'Verification links are single-use. Never share this email with anyone.',
  }),

  REGISTRATION_CONFIRMATION: (p) => ({
    subject: `Registration received — ${BRAND.name}`,
    heading: 'Thanks for registering!',
    intro: `We have received the registration for ${str(p, 'name')} (${str(p, 'email')}).`,
    bodyLines: [str(p, 'nextStep', 'Follow the steps in your registration flow to activate your account.')],
    footerNote: str(p, 'footerNote'),
  }),

  PASSWORD_RESET: (p) => ({
    subject: `Reset your ${BRAND.name} password`,
    heading: 'Password reset requested',
    intro: `Hi ${str(p, 'name')}, we received a request to reset the password for your account.`,
    bodyLines: [
      `This reset link is valid for ${num(p, 'expiresInMinutes', 30)} minutes and can only be used once.`,
      'If you did not request a reset, ignore this email — your password stays unchanged and no one else can use this link without access to your inbox.',
    ],
    cta: { label: 'Choose a new password', url: str(p, 'resetUrl') },
    footerNote: 'Reset links are single-use and expire automatically. Never share this email.',
  }),

  PASSWORD_CHANGED: (p) => ({
    subject: `Your ${BRAND.name} password was changed`,
    heading: 'Password changed',
    intro: 'The password for your account was just changed successfully.',
    bodyLines: [
      'All previous sessions were signed out. If this was you, no action is needed.',
      'If you did NOT change your password, reset it immediately using the link below and contact your firm administrator.',
    ],
    cta: { label: 'Secure my account', url: str(p, 'resetUrl') },
    footerNote: str(p, 'footerNote'),
  }),

  SECURITY_LOGIN_ALERT: (p) => ({
    subject: `New sign-in to your ${BRAND.name} account`,
    heading: 'New sign-in detected',
    intro: `A new sign-in to your account was recorded from IP ${str(p, 'ip', 'unknown')}.`,
    bodyLines: [str(p, 'when', ''), str(p, 'extra', 'If this was you, you can ignore this email.')],
    footerNote: str(p, 'footerNote'),
  }),

  // --- Invitations -----------------------------------------------------------
  INVITATION: (p) => ({
    subject: `You are invited to join ${str(p, 'firmName')} on ${BRAND.name}`,
    heading: `Join ${str(p, 'firmName')} on ${BRAND.name}`,
    intro: `Hi ${str(p, 'name')}, ${str(p, 'inviterName', 'Your firm administrator')} invited you to join ${str(p, 'firmName')} as ${str(p, 'roleLabel')}.`,
    bodyLines: [
      'Use the button below to set your password and activate your account.',
      'This invitation link is personal, single-use and expires when noted below — please do not forward it.',
    ],
    infoRows: [
      { label: 'Your role', value: str(p, 'roleLabel') },
      { label: 'Firm', value: str(p, 'firmName') },
      { label: 'Link expires in', value: `${num(p, 'expiresInMinutes', 24 * 60 * 7)} minutes` },
    ],
    cta: { label: 'Accept invitation', url: str(p, 'inviteUrl') },
    footerNote: 'If you were not expecting this invitation, you can safely ignore this email — the link expires without any action.',
  }),
  // Named aliases per recipient type (same secure invitation layout).
  MANAGER_INVITATION: (p) => TEMPLATES.INVITATION({ ...p, roleLabel: str(p, 'roleLabel', 'Manager') }),
  EMPLOYEE_INVITATION: (p) => TEMPLATES.INVITATION({ ...p, roleLabel: str(p, 'roleLabel', 'Employee') }),
  VENDOR_INVITATION: (p) => TEMPLATES.INVITATION({ ...p, roleLabel: str(p, 'roleLabel', 'Vendor') }),
  CUSTOMER_INVITATION: (p) => TEMPLATES.INVITATION({ ...p, roleLabel: str(p, 'roleLabel', 'Customer') }),
  FIRM_INVITATION: (p) => TEMPLATES.INVITATION({ ...p, roleLabel: str(p, 'roleLabel', 'Firm administrator') }),

  ACCESS_APPROVED: (p) => ({
    subject: `Your ${str(p, 'firmName')} account was approved`,
    heading: 'Access approved',
    intro: `Hi ${str(p, 'name')}, your ${str(p, 'roleLabel')} account for ${str(p, 'firmName')} has been approved by a firm administrator.`,
    bodyLines: ['You can now sign in with the password you chose during registration.'],
    cta: { label: 'Sign in', url: str(p, 'loginUrl') },
    footerNote: str(p, 'footerNote'),
  }),

  // --- Service workflows ------------------------------------------------------
  SERVICE_REQUEST_CONFIRMATION: (p) => ({
    subject: `Request received: ${str(p, 'requestTitle')} [#${str(p, 'requestRef')}]`,
    heading: 'We received your service request',
    intro: `Your request "${str(p, 'requestTitle')}" has been logged and assigned to the ${str(p, 'serviceName', 'selected')} workflow.`,
    infoRows: [
      { label: 'Request', value: str(p, 'requestTitle') },
      { label: 'Reference', value: `#${str(p, 'requestRef')}` },
      { label: 'Firm', value: str(p, 'firmName') },
    ],
    bodyLines: ['You will be notified as the request progresses through execution, review and delivery.'],
    cta: { label: 'View request status', url: str(p, 'requestUrl') },
    footerNote: str(p, 'footerNote'),
  }),

  MISSING_DOCUMENT_REQUEST: (p) => ({
    subject: `Documents required: ${str(p, 'requestTitle')}`,
    heading: 'Action needed: upload missing documents',
    intro: `Your request "${str(p, 'requestTitle')}" cannot proceed until the following document(s) are uploaded.`,
    bodyLines: [`Missing: ${str(p, 'missingDocs')}`],
    cta: { label: 'Upload documents', url: str(p, 'requestUrl') },
    footerNote: str(p, 'footerNote'),
  }),

  SERVICE_REQUEST_STATUS_UPDATE: (p) => ({
    subject: `Update: ${str(p, 'requestTitle')} is now ${str(p, 'status')}`,
    heading: 'Request status update',
    intro: `Your request "${str(p, 'requestTitle')}" moved to a new stage.`,
    infoRows: [
      { label: 'New status', value: str(p, 'status') },
      { label: 'Reference', value: `#${str(p, 'requestRef')}` },
    ],
    bodyLines: [str(p, 'note', 'Open your dashboard for the full timeline.')],
    cta: { label: 'View request', url: str(p, 'requestUrl') },
    footerNote: str(p, 'footerNote'),
  }),

  TASK_ASSIGNMENT: (p) => ({
    subject: `New task assigned: ${str(p, 'taskTitle')}`,
    heading: 'A task was assigned to you',
    intro: `${str(p, 'assignerName', 'A colleague')} assigned you a new task in ${str(p, 'firmName')}.`,
    infoRows: [
      { label: 'Task', value: str(p, 'taskTitle') },
      ...(str(p, 'dueDate') ? [{ label: 'Due', value: str(p, 'dueDate') }] : []),
    ],
    bodyLines: [str(p, 'note', 'Open your workspace to review the details and start work.')],
    cta: { label: 'Open task', url: str(p, 'taskUrl') },
    footerNote: str(p, 'footerNote'),
  }),

  APPROVAL_REQUEST: (p) => ({
    subject: `Approval needed: ${str(p, 'title')}`,
    heading: 'Your approval is requested',
    intro: `A stage in ${str(p, 'context', 'a workflow')} is waiting for your review.`,
    infoRows: [
      { label: 'Item', value: str(p, 'title') },
      { label: 'Type', value: str(p, 'approvalType', 'Review') },
    ],
    bodyLines: [str(p, 'note', 'Open the approvals queue to approve or request changes.')],
    cta: { label: 'Review approval', url: str(p, 'approvalUrl') },
    footerNote: str(p, 'footerNote'),
  }),

  APPROVAL_DECISION: (p) => ({
    subject: `Approval ${str(p, 'decision')}: ${str(p, 'title')}`,
    heading: `Approval ${str(p, 'decision').toUpperCase()}`,
    intro: `The review for "${str(p, 'title')}" has a decision.`,
    infoRows: [
      { label: 'Decision', value: str(p, 'decision') },
      { label: 'Reviewer', value: str(p, 'reviewerName', 'Reviewer') },
      ...(str(p, 'reason') ? [{ label: 'Reason', value: str(p, 'reason') }] : []),
    ],
    cta: { label: 'Open request', url: str(p, 'requestUrl') },
    footerNote: str(p, 'footerNote'),
  }),

  WORKFLOW_COMPLETION: (p) => ({
    subject: `Workflow completed: ${str(p, 'requestTitle')}`,
    heading: 'Workflow completed',
    intro: `The ${str(p, 'serviceName', 'service')} workflow for "${str(p, 'requestTitle')}" finished all stages successfully.`,
    infoRows: [{ label: 'Reference', value: `#${str(p, 'requestRef')}` }],
    bodyLines: [str(p, 'note', 'Your deliverable is ready in your dashboard.')],
    cta: { label: 'View deliverables', url: str(p, 'requestUrl') },
    footerNote: str(p, 'footerNote'),
  }),

  DELIVERABLE_READY: (p) => ({
    subject: `Your deliverable is ready: ${str(p, 'deliverableTitle')}`,
    heading: 'Deliverable ready',
    intro: `"${str(p, 'deliverableTitle')}" has been generated and published to your workspace.`,
    infoRows: [
      { label: 'Deliverable', value: str(p, 'deliverableTitle') },
      { label: 'Request', value: str(p, 'requestTitle') },
    ],
    cta: { label: 'Download deliverable', url: str(p, 'deliverableUrl') },
    footerNote: str(p, 'footerNote'),
  }),

  WORKFLOW_FAILURE: (p) => ({
    subject: `Action required: ${str(p, 'requestTitle')} needs attention`,
    heading: 'Workflow needs attention',
    intro: `The workflow for "${str(p, 'requestTitle')}" could not proceed automatically and was escalated.`,
    infoRows: [{ label: 'Stage', value: str(p, 'stage', 'unknown') }],
    bodyLines: [str(p, 'reason', 'A reviewer will pick it up shortly.')],
    cta: { label: 'View request', url: str(p, 'requestUrl') },
    footerNote: str(p, 'footerNote'),
  }),

  ESCALATION_ALERT: (p) => ({
    subject: `Escalation: ${str(p, 'title')}`,
    heading: 'Escalation raised',
    intro: str(p, 'reason', 'An item was escalated to your queue for immediate attention.'),
    infoRows: [{ label: 'Item', value: str(p, 'title') }],
    cta: { label: 'Open escalation', url: str(p, 'escalationUrl') },
    footerNote: str(p, 'footerNote'),
  }),

  COMPLIANCE_REMINDER: (p) => ({
    subject: `Compliance reminder: ${str(p, 'title')}`,
    heading: 'Compliance action due',
    intro: str(p, 'message', 'A compliance obligation for your firm is approaching its due date.'),
    infoRows: [
      { label: 'Obligation', value: str(p, 'title') },
      ...(str(p, 'dueDate') ? [{ label: 'Due', value: str(p, 'dueDate') }] : []),
    ],
    cta: { label: 'Open compliance', url: str(p, 'complianceUrl') },
    footerNote: str(p, 'footerNote'),
  }),

  DEADLINE_REMINDER: (p) => ({
    subject: `Deadline approaching: ${str(p, 'title')}`,
    heading: 'Deadline reminder',
    intro: str(p, 'message', 'An item you are involved in is approaching its deadline.'),
    infoRows: [{ label: 'Item', value: str(p, 'title') }, ...(str(p, 'dueDate') ? [{ label: 'Due', value: str(p, 'dueDate') }] : [])],
    cta: { label: 'Open item', url: str(p, 'itemUrl') },
    footerNote: str(p, 'footerNote'),
  }),

  // --- Billing ----------------------------------------------------------------
  INVOICE_ISSUED: (p) => ({
    subject: `Invoice #${str(p, 'invoiceNumber')} from ${str(p, 'firmName')}`,
    heading: 'New invoice available',
    intro: `An invoice was issued to you by ${str(p, 'firmName')}.`,
    infoRows: [
      { label: 'Invoice number', value: str(p, 'invoiceNumber') },
      { label: 'Amount', value: str(p, 'amount') },
      { label: 'Due date', value: str(p, 'dueDate', 'On receipt') },
    ],
    bodyLines: ['Open your billing workspace to view the full invoice and payment options.'],
    cta: { label: 'View invoice', url: str(p, 'invoiceUrl') },
    footerNote: str(p, 'footerNote'),
  }),

  PAYMENT_CONFIRMATION: (p) => ({
    subject: `Payment received — ${str(p, 'amount')}`,
    heading: 'Payment confirmed',
    intro: 'We are happy to confirm that your payment was received successfully.',
    infoRows: [
      { label: 'Amount', value: str(p, 'amount') },
      { label: 'Invoice', value: str(p, 'invoiceNumber', str(p, 'reference')) },
      { label: 'Method', value: str(p, 'method', 'Online payment') },
    ],
    bodyLines: ['A receipt is available in your billing workspace.'],
    cta: { label: 'View receipt', url: str(p, 'paymentUrl') },
    footerNote: str(p, 'footerNote'),
  }),

  PAYMENT_FAILED: (p) => ({
    subject: `Payment issue — action required`,
    heading: 'Payment could not be completed',
    intro: 'A recent payment attempt could not be completed.',
    infoRows: [
      { label: 'Invoice', value: str(p, 'invoiceNumber', str(p, 'reference')) },
      { label: 'Reason', value: str(p, 'reason', 'Declined by the payment provider') },
    ],
    bodyLines: ['No charges were made. You can retry the payment from your billing workspace.'],
    cta: { label: 'Retry payment', url: str(p, 'paymentUrl') },
    footerNote: str(p, 'footerNote'),
  }),

  // --- Support ----------------------------------------------------------------
  TICKET_CREATED: (p) => ({
    subject: `Ticket #${str(p, 'ticketRef')} created`,
    heading: 'Support ticket received',
    intro: `Your support request has been logged and our team will respond shortly.`,
    infoRows: [
      { label: 'Ticket', value: `#${str(p, 'ticketRef')}` },
      { label: 'Subject', value: str(p, 'subject') },
      { label: 'Priority', value: str(p, 'priority', 'Normal') },
    ],
    cta: { label: 'View ticket', url: str(p, 'ticketUrl') },
    footerNote: str(p, 'footerNote'),
  }),

  TICKET_RESPONSE: (p) => ({
    subject: `Reply on ticket #${str(p, 'ticketRef')}`,
    heading: 'New response on your ticket',
    intro: `${str(p, 'responderName', 'The support team')} replied to your ticket.`,
    infoRows: [{ label: 'Ticket', value: `#${str(p, 'ticketRef')}` }],
    bodyLines: [str(p, 'responsePreview', 'Open the ticket to read the full response.')],
    cta: { label: 'View ticket', url: str(p, 'ticketUrl') },
    footerNote: str(p, 'footerNote'),
  }),

  TICKET_STATUS: (p) => ({
    subject: `Ticket #${str(p, 'ticketRef')} is now ${str(p, 'status')}`,
    heading: 'Ticket status update',
    intro: `Your support ticket "${str(p, 'subject')}" changed status.`,
    infoRows: [
      { label: 'New status', value: str(p, 'status') },
      { label: 'Ticket', value: `#${str(p, 'ticketRef')}` },
    ],
    cta: { label: 'View ticket', url: str(p, 'ticketUrl') },
    footerNote: str(p, 'footerNote'),
  }),
};

/** Templates that require a URL prop — validated by the email service before sending. */
export function renderTemplate(template: string, props: Record<string, unknown>): RenderedEmail {
  const builder = TEMPLATES[template];
  if (!builder) {
    throw new Error(`Unknown email template: ${template}`);
  }
  const content = builder(props);
  const { html, text } = layout(content);
  return { subject: content.subject, html, text };
}
