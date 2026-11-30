import type { ServiceWorkflowDefinition, ServiceStepContext, ServiceStepResult } from '../types.js';
import { classifyTicket, matchKnowledge, parseKnowledgeBase, planResolution, type KnowledgeArticle, type KnowledgeMatch } from '../helpers/kb.js';

/**
 * SERVICE 6 — CUSTOMER SUPPORT
 * Customer Query → Ticket Creation → Classification → Customer Context →
 * Knowledge Retrieval → Resolution Agent → Action Execution → Escalation if
 * Necessary → Response → Ticket Closure → Feedback.
 *
 * Auto-resolution only happens with strong deterministic knowledge matches;
 * billing and urgent tickets ALWAYS escalate to humans.
 */

interface CustomerContext {
  customerId?: string | null;
  clientCompanyId?: string | null;
  openServiceRequests?: number;
  activeSubscriptions?: string[];
  recentTickets?: Array<{ ticketId: string; subject: string; status: string }>;
  accountStatus?: string | null;
}

function customerContext(ctx: ServiceStepContext): CustomerContext {
  return (ctx.input.customerContext && typeof ctx.input.customerContext === 'object' ? ctx.input.customerContext : {}) as CustomerContext;
}

function kbArticles(ctx: ServiceStepContext): KnowledgeArticle[] {
  const payload = parseKnowledgeBase(ctx.input.knowledgeBase);
  const fromConfig = parseKnowledgeBase(ctx.config.knowledgeBase);
  const seen = new Set<string>();
  return [...payload, ...fromConfig].filter((a) => {
    if (seen.has(a.articleId)) return false;
    seen.add(a.articleId);
    return true;
  });
}

export const customerSupportWorkflow: ServiceWorkflowDefinition = {
  serviceType: 'customer_support',
  domain: 'CUSTOMER_SUPPORT',
  label: 'Customer Support',
  description: 'Customer support: ticket intake, classification, context & knowledge retrieval, deterministic resolution, escalation and closure with SLA tracking.',
  requiredInputFields: ['subject'],
  requiredDocumentTypes: [],
  requiresHumanSignOff: false,

  steps: [
    {
      id: 'ticket_creation',
      label: 'Ticket Creation & Customer Identification',
      agent: 'client_success',
      description: 'Create the support record and identify the customer and firm context.',
      async run(ctx): Promise<ServiceStepResult> {
        const subject = typeof ctx.input.subject === 'string' ? ctx.input.subject.trim() : '';
        if (!subject && !ctx.decisions.ticket_creation) {
          return {
            status: 'awaiting_decision',
            summary: 'Ticket subject missing — clarification requested.',
            output: {},
            decision: {
              code: 'clarification',
              title: 'Ticket subject required',
              message: 'A ticket subject (input.subject) is required to create the support record.',
              items: [{ field: 'subject', source: 'input' }],
              blocking: true,
            },
          };
        }
        const context = customerContext(ctx);
        const ticketId = `tkt_${ctx.executionId.slice(0, 8)}_${ctx.now.getTime()}`;
        return {
          status: 'completed',
          summary: `Ticket ${ticketId} created for customer ${context.customerId ?? ctx.clientCompanyId ?? 'unknown'} (account status: ${context.accountStatus ?? 'unknown'}).`,
          output: {
            ticketId,
            subject,
            customerId: context.customerId ?? null,
            clientCompanyId: context.clientCompanyId ?? ctx.clientCompanyId,
            accountStatus: context.accountStatus ?? null,
            openServiceRequests: context.openServiceRequests ?? null,
          },
        };
      },
    },
    {
      id: 'ticket_classification',
      label: 'Classification & Priority',
      agent: 'domain_specialist',
      description: 'Deterministic category and priority classification from subject + message text.',
      async run(ctx): Promise<ServiceStepResult> {
        const subject = typeof ctx.input.subject === 'string' ? ctx.input.subject : '';
        const message = typeof ctx.input.message === 'string' ? ctx.input.message : '';
        const classification = classifyTicket(subject, message);
        return {
          status: 'completed',
          summary: `Classified as ${classification.category} / ${classification.priority} (confidence ${(classification.confidence * 100).toFixed(0)}%, patterns: ${classification.matchedPatterns.join(', ') || 'general'}).`,
          output: { classification },
        };
      },
    },
    {
      id: 'context_retrieval',
      label: 'Customer Context Retrieval',
      agent: 'client_success',
      description: 'Retrieve authorized customer context (subscriptions, open requests, recent tickets).',
      async run(ctx): Promise<ServiceStepResult> {
        const context = customerContext(ctx);
        const recent = context.recentTickets ?? [];
        return {
          status: 'completed',
          summary: `Context retrieved: ${context.activeSubscriptions?.length ?? 0} active subscription(s), ${context.openServiceRequests ?? 0} open service request(s), ${recent.length} recent ticket(s).`,
          output: {
            context: {
              activeSubscriptions: context.activeSubscriptions ?? [],
              openServiceRequests: context.openServiceRequests ?? 0,
              recentTickets: recent.slice(-5),
            },
            authorizationNote: 'Context is limited to the customer own record within the requesting firm (tenant isolation enforced by the backend).',
          },
        };
      },
    },
    {
      id: 'knowledge_retrieval',
      label: 'Knowledge Retrieval',
      agent: 'domain_specialist',
      description: 'Match the query against the configured knowledge base with transparent keyword scoring.',
      async run(ctx): Promise<ServiceStepResult> {
        const articles = kbArticles(ctx);
        const cls = (ctx.stepOutputs.ticket_classification?.output as { classification?: { category: string } } | undefined)?.classification;
        const subject = typeof ctx.input.subject === 'string' ? ctx.input.subject : '';
        const message = typeof ctx.input.message === 'string' ? ctx.input.message : '';
        const matches = matchKnowledge(subject, message, cls?.category ?? 'general', articles);
        return {
          status: 'completed',
          summary: `${articles.length} knowledge article(s) available; ${matches.length} match(es), best score ${matches[0]?.score ?? 0}.`,
          output: { matches, knowledgeBaseSize: articles.length },
        };
      },
    },
    {
      id: 'resolution',
      label: 'Resolution Agent',
      agent: 'domain_specialist',
      description: 'Deterministic resolution plan: auto-resolve, provide information, or escalate to a human.',
      async run(ctx): Promise<ServiceStepResult> {
        const cls = (ctx.stepOutputs.ticket_classification?.output as { classification?: { category: string; priority: string; confidence: number } } | undefined)?.classification;
        const kbOut = ctx.stepOutputs.knowledge_retrieval?.output as { matches?: Array<{ articleId: string }> } | undefined;
        const articles = kbArticles(ctx);
        const matches = (kbOut?.matches ?? []) as unknown as KnowledgeMatch[];
        if (!cls) return { status: 'failed', summary: 'Classification output missing; cannot plan resolution.', output: {} };
        const plan = planResolution({ category: cls.category, priority: cls.priority as 'low' | 'medium' | 'high' | 'urgent', matchedPatterns: [], confidence: cls.confidence }, matches, articles, ctx.now);
        return {
          status: 'completed',
          summary: `Resolution plan: ${plan.action} (confidence ${(plan.confidence * 100).toFixed(0)}%). ${plan.rationale}`,
          output: { plan },
        };
      },
    },
    {
      id: 'action_execution',
      label: 'Action Execution',
      agent: 'client_success',
      description: 'Execute the permitted support actions and record them on the ticket.',
      async run(ctx): Promise<ServiceStepResult> {
        const planOut = ctx.stepOutputs.resolution?.output as {
          plan?: { action?: string; executedActions?: Array<{ action: string; detail: string; at: string }>; resolutionText?: string; followUps?: string[] };
        } | undefined;
        const plan = planOut?.plan;
        if (!plan) return { status: 'failed', summary: 'Resolution plan missing; no actions executed.', output: {} };
        const executed = plan.executedActions ?? [];
        return {
          status: 'completed',
          summary: `${executed.length} action(s) executed: ${executed.map((a) => a.action).join(', ') || 'none'}.`,
          output: { executedActions: executed, resolutionText: plan.resolutionText ?? '', permittedScope: 'read-only customer context + knowledge response; no payments or account mutations executed by AI' },
        };
      },
    },
    {
      id: 'escalation',
      label: 'Escalation Handling',
      agent: 'approval',
      description: 'Escalate unresolved or sensitive tickets to human agents; pause for the assignment decision.',
      async run(ctx): Promise<ServiceStepResult> {
        const planOut = ctx.stepOutputs.resolution?.output as { plan?: { action?: string; rationale?: string; followUps?: string[] } } | undefined;
        const action = planOut?.plan?.action;
        const decision = ctx.decisions.escalation;

        if (action === 'escalate_human' && !decision) {
          return {
            status: 'awaiting_decision',
            summary: 'Ticket requires a human support agent — escalation decision requested.',
            output: { escalationReason: planOut?.plan?.rationale ?? null, followUps: planOut?.plan?.followUps ?? [] },
            decision: {
              code: 'approval',
              title: 'Support ticket needs human handling',
              message: `${planOut?.plan?.rationale ?? 'The ticket could not be resolved automatically.'} Assign a human support agent to handle this ticket (approve) or reject to close it as unanswered-by-AI with a follow-up task.`,
              items: [{ escalationReason: planOut?.plan?.rationale ?? null }],
              escalateTo: 'support_staff',
              blocking: true,
            },
          };
        }
        const rejected = decision?.action === 'reject';
        return {
          status: rejected ? 'rejected' : 'completed',
          summary: rejected
            ? 'Escalation rejected — ticket closed with a follow-up task for human follow-through.'
            : action === 'escalate_human'
              ? 'Escalation approved — ticket assigned to the human support queue.'
              : 'No escalation required: ticket handled by the AI resolution path.',
          output: { escalated: action === 'escalate_human', decisionApplied: decision?.action ?? null, followUps: planOut?.plan?.followUps ?? [] },
        };
      },
    },
    {
      id: 'response_delivery',
      label: 'Response Delivery & SLA Tracking',
      agent: 'reporting',
      description: 'Deliver the response, compute SLA status from the configured target hours.',
      async run(ctx): Promise<ServiceStepResult> {
        const slaHours = Math.max(1, Number(ctx.config.slaHours ?? ctx.input.slaHours ?? 24));
        const dueAt = new Date(ctx.now.getTime() + slaHours * 60 * 60 * 1000).toISOString();
        const actionOut = ctx.stepOutputs.action_execution?.output as { executedActions?: Array<{ action: string; detail: string }> } | undefined;
        const escalatedOut = ctx.stepOutputs.escalation?.output as { escalated?: boolean } | undefined;
        const response = {
          deliveredAt: ctx.now.toISOString(),
          slaDueAt: dueAt,
          slaHours,
          responseChannel: typeof ctx.input.responseChannel === 'string' ? ctx.input.responseChannel : 'portal',
          actionsTaken: actionOut?.executedActions ?? [],
          escalated: escalatedOut?.escalated === true,
        };
        return {
          status: 'completed',
          summary: `Response delivered via ${response.responseChannel}; SLA due ${dueAt} (${slaHours}h target).`,
          output: { response },
        };
      },
    },
    {
      id: 'ticket_closure',
      label: 'Ticket Closure & Feedback',
      agent: 'reporting',
      description: 'Close or park the ticket and generate the support summary with a feedback request.',
      async run(ctx): Promise<ServiceStepResult> {
        const escalatedOut = ctx.stepOutputs.escalation?.output as { escalated?: boolean; decisionApplied?: string | null } | undefined;
        const closed = !escalatedOut?.escalated || escalatedOut.decisionApplied === 'approve' ? 'resolved' : 'escalated_open';
        const ticketOut = ctx.stepOutputs.ticket_creation?.output as { ticketId?: string } | undefined;
        const summary = {
          serviceType: 'customer_support' as const,
          generatedAt: ctx.now.toISOString(),
          ticketId: ticketOut?.ticketId ?? null,
          closureStatus: closed,
          feedbackRequested: true,
          feedbackPrompt: 'How did we do? Rate this resolution (1-5) — feedback trains our support quality monitoring.',
          classification: (ctx.stepOutputs.ticket_classification?.output as { classification?: Record<string, unknown> } | undefined)?.classification ?? null,
          knowledgeMatches: (ctx.stepOutputs.knowledge_retrieval?.output as { matches?: unknown[] } | undefined)?.matches ?? [],
          resolutionAction: (ctx.stepOutputs.resolution?.output as { plan?: { action?: string } } | undefined)?.plan?.action ?? null,
        };
        return {
          status: 'completed',
          summary: `Ticket ${ticketOut?.ticketId ?? ''} ${closed === 'resolved' ? 'resolved and closed' : 'parked in the human queue'}; feedback requested.`,
          output: { supportSummary: summary },
          artifacts: [{ kind: 'report', name: 'support-summary.json', payload: summary as unknown as Record<string, unknown> }],
        };
      },
    },
  ],

  verify(ctx) {
    const cls = (ctx.stepOutputs.ticket_classification?.output as { classification?: { category?: string; priority?: string } } | undefined)?.classification;
    const closure = (ctx.stepOutputs.ticket_closure?.output as { supportSummary?: { closureStatus?: string } } | undefined)?.supportSummary;
    const planAction = (ctx.stepOutputs.resolution?.output as { plan?: { action?: string } } | undefined)?.plan?.action;
    const checks = [
      {
        check: 'billing_never_auto_resolved',
        passed: !(cls?.category === 'billing' && planAction === 'auto_resolve'),
        details: `Category=${cls?.category}, resolution=${planAction} — billing tickets always escalate.`,
      },
      {
        check: 'closure_status_valid',
        passed: closure?.closureStatus === 'resolved' || closure?.closureStatus === 'escalated_open',
        details: `closureStatus=${closure?.closureStatus}`,
      },
      {
        check: 'classification_present',
        passed: Boolean(cls?.category),
        details: 'Ticket classification completed deterministically.',
      },
    ];
    return { passed: checks.every((c) => c.passed), checks, verifiedAt: ctx.now.toISOString() };
  },

  async buildDeliverables(ctx) {
    const summary = (ctx.stepOutputs.ticket_closure?.output as { supportSummary?: Record<string, unknown> } | undefined)?.supportSummary ?? {};
    return [{ kind: 'report', name: 'support-summary.json', contentType: 'application/json' as const, payload: summary }];
  },
};
