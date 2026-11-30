import { isSpecialistDomain } from './domain-specialist.agent.js';
import { appendAudit } from '../services/invoice.service.js';
import { invokeStructured } from '../services/llm.service.js';
import { MANAGER_SYSTEM_PROMPT, buildManagerUserPrompt, MANAGER_FALLBACK_KEYWORDS } from '../prompts/manager.prompt.js';
import { workflowPlanSchema, type WorkflowPlan, type AgentName } from '../schemas/agent.schema.js';
import type { CompanyOSState, CompanyOSUpdate } from '../state/graph.state.js';

/**
 * AGENT 1 — MANAGER AGENT
 * Understands the request, produces a workflow plan, coordinates the
 * specialized agents and aggregates results. Uses the LLM for free-form
 * requests when configured; otherwise a deterministic keyword parser.
 */

function planForInvoiceProcessing(): WorkflowPlan {
  return {
    requestType: 'invoice_processing',
    steps: ['document', 'verification', 'finance', 'compliance', 'reporting'],
    description: 'Extract, verify, compute finances, screen compliance and report for the submitted invoices.',
    reasoning: 'Structured invoice-processing request',
  };
}

function planForMonthlyReport(): WorkflowPlan {
  return {
    requestType: 'monthly_report',
    steps: ['finance', 'reporting'],
    description: 'Compute financial summaries and generate the requested report.',
    reasoning: 'Monthly report request',
  };
}

function planForServiceEngagement(state: CompanyOSState): WorkflowPlan {
  const domain = state.serviceDomain ?? 'CLIENT_SUCCESS';
  return {
    requestType: 'service_engagement',
    steps: ['client_success', 'reporting'],
    description: `Orchestrate client service engagement for domain ${domain}.`,
    reasoning: `Typed serviceDomain routing (${domain})`,
  };
}

function fallbackPlan(request: string): WorkflowPlan {
  for (const { pattern, agent } of MANAGER_FALLBACK_KEYWORDS) {
    if (pattern.test(request)) {
      return {
        requestType: 'single_agent',
        steps: [agent as AgentName],
        description: `Routed to ${agent} agent via deterministic intent matching`,
        reasoning: `Keyword pattern matched: ${pattern}`,
      };
    }
  }
  return {
    requestType: 'freeform',
    steps: ['reporting'],
    description: 'Request could not be mapped to a specific agent; produced a reporting summary',
    reasoning: 'No keyword matched',
  };
}

export async function managerNode(state: CompanyOSState): Promise<CompanyOSUpdate> {
  let plan: WorkflowPlan;

  if (state.workflowType === 'invoice_processing') {
    plan = planForInvoiceProcessing();
  } else if (state.workflowType === 'monthly_report') {
    plan = planForMonthlyReport();
  } else if (state.serviceDomain || state.requestedAgent === 'client_success') {
    plan = planForServiceEngagement(state);
  } else if (state.requestedAgent) {
    plan = {
      requestType: 'single_agent',
      steps: [state.requestedAgent as AgentName, 'reporting'],
      description: `Explicit agent request: ${state.requestedAgent}`,
      reasoning: 'Requested agent specified by caller',
    };
  } else {
    const llmPlan = await invokeStructured<WorkflowPlan>(
      MANAGER_SYSTEM_PROMPT,
      buildManagerUserPrompt(state.userRequest, state.invoiceIds),
      workflowPlanSchema,
    );
    plan = llmPlan ? { ...llmPlan, reasoning: llmPlan.reasoning ?? '' } : fallbackPlan(state.userRequest);
    if (!plan.steps.length) plan = fallbackPlan(state.userRequest);
  }

  await appendAudit(state.companyId, {
    actorType: 'agent',
    actorId: state.userId,
    agent: 'manager',
    action: 'workflow.plan_created',
    resourceType: 'workflow',
    resourceId: state.executionId,
    executionId: state.executionId,
    metadata: {
      requestType: plan.requestType,
      steps: plan.steps,
      description: plan.description,
      serviceDomain: state.serviceDomain ?? null,
      serviceRequestId: state.serviceRequestId ?? null,
    },
  });

  return {
    plan,
    history: [
      {
        node: 'manager',
        agent: 'manager',
        at: new Date().toISOString(),
        summary: `Plan: ${plan.requestType} -> [${plan.steps.join(', ')}]`,
        toolsUsed: [],
      },
    ],
  };
}

