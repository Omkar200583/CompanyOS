import { Annotation, END, START, StateGraph, interrupt } from '@langchain/langgraph';
import type { BaseCheckpointSaver } from '@langchain/langgraph-checkpoint';
import { randomUUID } from 'node:crypto';
import { createHash } from 'node:crypto';
import type {
  DecisionRequest,
  DeliverableArtifact,
  ServiceDecisionRecord,
  ServiceDocumentRef,
  ServiceStepContext,
  ServiceWorkflowDefinition,
  StepOutcome,
  VerificationCheck,
} from './types.js';
import { ServiceExecutionModel } from './service-execution.model.js';
import { appendAudit } from '../services/invoice.service.js';
import { logger } from '../utils/logger.js';
import type { AgentStep, GraphError } from '../state/graph.types.js';
import type { IServiceExecution } from './types.js';

/**
 * LANGGRAPH RUNNER for A2 service workflows.
 *
 * Every service definition is compiled into a dedicated LangGraph graph:
 *
 *   START → intake → step_0 → step_1 → … → step_n → verify → deliver → END
 *                        │             ▲
 *                        └─ decision ──┘   (interrupt() — human approval or
 *                                           client clarification, persisted
 *                                           and resumable via the checkpointer)
 *
 * Step outcomes are persisted to MongoDB inside each node (durable progress),
 * graph state carries the same data for aggregation. `verify` recomputes
 * deterministic checks; a failed verification routes to `fail` (no fake
 * success, no deliverables). `deliver` generates the final artifacts.
 */

export const ServiceWorkflowStateAnnotation = Annotation.Root({
  executionId: Annotation<string>,
  companyId: Annotation<string>,
  userId: Annotation<string>,
  serviceType: Annotation<string>,
  serviceRequestId: Annotation<string | null>({ reducer: (_c, n) => n ?? null, default: () => null }),
  clientCompanyId: Annotation<string | null>({ reducer: (_c, n) => n ?? null, default: () => null }),
  input: Annotation<Record<string, unknown>>({
    reducer: (current, next) => ({ ...current, ...(next ?? {}) }),
    default: () => ({}),
  }),
  documents: Annotation<ServiceDocumentRef[]>({ reducer: (_c, n) => n ?? [], default: () => [] }),
  config: Annotation<Record<string, unknown>>({ reducer: (_c, n) => n ?? {}, default: () => ({}) }),
  pendingDecision: Annotation<DecisionRequest | null>({ reducer: (_c, n) => (n !== undefined ? n : null), default: () => null }),
  resumeStepId: Annotation<string | null>({ reducer: (_c, n) => (n !== undefined ? n : null), default: () => null }),
  stepOutputs: Annotation<Record<string, StepOutcome>>({
    reducer: (current, next) => ({ ...current, ...(next ?? {}) }),
    default: () => ({}),
  }),
  verification: Annotation<{ passed: boolean; checks: VerificationCheck[] } | null>({
    reducer: (_c, n) => (n !== undefined ? n : null),
    default: () => null,
  }),
  deliverables: Annotation<Array<Omit<DeliverableArtifact, 'deliverableId' | 'auditHash' | 'generatedAt'>>>({
    reducer: (current, next) => [...current, ...(next ?? [])],
    default: () => [],
  }),
  history: Annotation<AgentStep[]>({ reducer: (c, n) => [...c, ...(n ?? [])], default: () => [] }),
  errors: Annotation<GraphError[]>({ reducer: (c, n) => [...c, ...(n ?? [])], default: () => [] }),
});

export type ServiceWorkflowState = typeof ServiceWorkflowStateAnnotation.State;
export type ServiceWorkflowUpdate = Partial<ServiceWorkflowState>;

export class ServiceStepError extends Error {
  constructor(
    message: string,
    readonly stepId: string,
    readonly stepLabel: string,
  ) {
    super(message);
    this.name = 'ServiceStepError';
  }
}

/* ------------------------------------------------------------------ */
/* Persistence helpers                                                 */
/* ------------------------------------------------------------------ */

async function loadExecution(executionId: string, companyId: string): Promise<IServiceExecution> {
  const record = await ServiceExecutionModel.findOne({ executionId, firmId: companyId });
  if (!record) {
    throw new ServiceStepError(`Service execution ${executionId} not found`, 'load', 'load');
  }
  return record;
}

async function upsertStepOutcome(executionId: string, outcome: StepOutcome): Promise<void> {
  const record = await ServiceExecutionModel.findOne({ executionId });
  if (!record) return;
  const idx = record.steps.findIndex((s) => s.stepId === outcome.stepId);
  if (idx >= 0) (record.steps as unknown as StepOutcome[]).splice(idx, 1, outcome);
  else record.steps.push(outcome);
  await record.save();
}

async function recordError(executionId: string, stepId: string | null, message: string): Promise<void> {
  await ServiceExecutionModel.updateOne(
    { executionId },
    { $push: { errors: { stepId, message: message.slice(0, 2000), at: new Date().toISOString() } } },
  );
}

function buildContext(
  state: ServiceWorkflowState,
  record: IServiceExecution,
): ServiceStepContext {
  const stepOutputs: Record<string, StepOutcome> = {};
  for (const s of record.steps) stepOutputs[s.stepId] = s as StepOutcome;
  const decisions: Record<string, ServiceDecisionRecord> = {};
  for (const d of record.decisions) decisions[d.stepId] = d as ServiceDecisionRecord;
  return {
    executionId: state.executionId,
    companyId: state.companyId,
    clientCompanyId: state.clientCompanyId ?? record.clientCompanyId ?? null,
    userId: state.userId,
    serviceRequestId: state.serviceRequestId ?? record.serviceRequestId ?? null,
    input: { ...state.input },
    documents: state.documents,
    config: { ...state.config },
    stepOutputs,
    decisions,
    now: new Date(),
  };
}

function toOutcome(
  step: { id: string; label: string; agent: string },
  result: { status: StepOutcome['status']; summary: string; output: Record<string, unknown>; artifacts?: Array<{ kind: string; name: string; payload: Record<string, unknown> }>; warnings?: string[] },
  startedAt: Date,
): StepOutcome {
  const completedAt = new Date();
  return {
    stepId: step.id,
    label: step.label,
    agent: step.agent,
    status: result.status,
    summary: result.summary,
    output: result.output ?? {},
    artifacts: result.artifacts ?? [],
    warnings: result.warnings ?? [],
    startedAt: startedAt.toISOString(),
    completedAt: result.status === 'awaiting_decision' ? null : completedAt.toISOString(),
    durationMs: completedAt.getTime() - startedAt.getTime(),
  };
}

async function auditStep(
  companyId: string,
  executionId: string,
  userId: string,
  action: string,
  metadata: Record<string, unknown>,
): Promise<void> {
  try {
    await appendAudit(companyId, {
      actorType: 'agent',
      actorId: userId,
      agent: 'service_workflow',
      action,
      resourceType: 'service_execution',
      resourceId: executionId,
      executionId,
      metadata,
    });
  } catch (error) {
    logger.warn({ error }, 'Service workflow audit write failed (non-fatal)');
  }
}

/* ------------------------------------------------------------------ */
/* Graph builder                                                       */
/* ------------------------------------------------------------------ */

type ServiceGraph = ReturnType<typeof buildServiceWorkflowGraph>;
const compiledGraphs = new Map<string, ServiceGraph>();

export function buildServiceWorkflowGraph(
  definition: ServiceWorkflowDefinition,
  checkpointer?: BaseCheckpointSaver,
) {
  const stepNodeName = (stepId: string) => `step_${stepId}`;

  // Dynamic per-service graph: node names are generated from the step registry,
  // so the builder is intentionally untyped (the static CompanyOS graph keeps full typing).
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const builder: any = new StateGraph(ServiceWorkflowStateAnnotation);

  builder.addNode('intake', async (state: ServiceWorkflowState): Promise<ServiceWorkflowUpdate> => {
    await ServiceExecutionModel.updateOne(
      { executionId: state.executionId, firmId: state.companyId },
      {
        $set: {
          status: 'running',
          startedAt: new Date(),
          plan: definition.steps.map((s) => ({ stepId: s.id, label: s.label, description: s.description, agent: s.agent })),
        },
      },
    );
    await auditStep(state.companyId, state.executionId, state.userId, 'service_workflow.started', {
      serviceType: definition.serviceType,
      steps: definition.steps.map((s) => s.id),
    });
    return {
      history: [
        {
          node: 'intake',
          agent: 'manager',
          at: new Date().toISOString(),
          summary: `${definition.label} workflow started: ${definition.steps.length} planned step(s)`,
          toolsUsed: [],
        },
      ],
    };
  });

  definition.steps.forEach((step, index) => {
    builder.addNode(stepNodeName(step.id), async (state: ServiceWorkflowState): Promise<ServiceWorkflowUpdate> => {
      const record = await loadExecution(state.executionId, state.companyId);
      const existing = record.steps.find((s) => s.stepId === step.id && s.status !== 'awaiting_decision');
      const ctx = buildContext(state, record);
      const startedAt = new Date();

      try {
        const result = await step.run(ctx);
        const outcome = toOutcome(step, result, startedAt);
        await upsertStepOutcome(state.executionId, outcome);
        await auditStep(state.companyId, state.executionId, state.userId, 'service_workflow.step_completed', {
          stepId: step.id,
          status: outcome.status,
          summary: outcome.summary,
        });

        if (result.decision) {
          const decisionRecord: ServiceDecisionRecord = {
            decisionId: `dec_${randomUUID().slice(0, 12)}`,
            stepId: step.id,
            code: result.decision.code,
            title: result.decision.title,
            message: result.decision.message,
            items: result.decision.items,
            requestedAt: new Date().toISOString(),
            action: null,
            decidedBy: null,
            comment: null,
            data: null,
            decidedAt: null,
          };
          await ServiceExecutionModel.updateOne(
            { executionId: state.executionId, firmId: state.companyId },
            { $push: { decisions: decisionRecord }, $set: { status: 'awaiting_decision' } },
          );
          return {
            stepOutputs: { [step.id]: outcome },
            pendingDecision: result.decision,
            resumeStepId: step.id,
            history: [
              {
                node: stepNodeName(step.id),
                agent: step.agent,
                at: new Date().toISOString(),
                summary: `${step.label}: ${result.summary} → human ${result.decision.code} requested`,
                toolsUsed: [],
              },
            ],
          };
        }

        return {
          stepOutputs: { [step.id]: outcome },
          history: [
            {
              node: stepNodeName(step.id),
              agent: step.agent,
              at: new Date().toISOString(),
              summary: `${step.label}: ${result.summary}`,
              toolsUsed: [],
            },
          ],
        };
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        const outcome = toOutcome(
          step,
          { status: 'failed', summary: `Step failed: ${message}`, output: {} },
          startedAt,
        );
        await upsertStepOutcome(state.executionId, outcome);
        await recordError(state.executionId, step.id, message);
        await auditStep(state.companyId, state.executionId, state.userId, 'service_workflow.step_failed', {
          stepId: step.id,
          error: message,
        });
        throw new ServiceStepError(message, step.id, step.label);
      }
    });
  });

  builder.addNode('decision', async (state: ServiceWorkflowState): Promise<ServiceWorkflowUpdate> => {
    const pending = state.pendingDecision;
    const resumeStepId = state.resumeStepId;
    if (!pending || !resumeStepId) return {};

    const record = await loadExecution(state.executionId, state.companyId);
    const decisionRecord = record.decisions.find((d) => d.stepId === resumeStepId && d.action === null);
    if (!decisionRecord) {
      // Decision already applied (double resume guard).
      return { pendingDecision: null };
    }

    interface ServiceDecisionResume {
      type: 'service_decision';
      action: 'approve' | 'reject' | 'provide' | 'skip';
      decidedBy: string;
      comment?: string;
      data?: Record<string, unknown>;
    }
    const resumeValue = interrupt({
      type: 'service_decision',
      executionId: state.executionId,
      serviceType: definition.serviceType,
      decisionId: decisionRecord.decisionId,
      stepId: resumeStepId,
      code: pending.code,
      title: pending.title,
      message: pending.message,
      items: pending.items,
      escalateTo: pending.escalateTo ?? null,
    }) as unknown as ServiceDecisionResume;

    if (!resumeValue || typeof resumeValue !== 'object' || !resumeValue.action || !resumeValue.decidedBy) {
      throw new ServiceStepError('Invalid service decision resume payload (action and decidedBy are required)', resumeStepId, 'decision');
    }
    const validActions: ServiceDecisionResume['action'][] = ['approve', 'reject', 'provide', 'skip'];
    if (!validActions.includes(resumeValue.action)) {
      throw new ServiceStepError(`Invalid decision action "${String(resumeValue.action)}"`, resumeStepId, 'decision');
    }
    if (pending.code === 'approval' && !['approve', 'reject'].includes(resumeValue.action)) {
      throw new ServiceStepError(`Approval decision requires action approve|reject (got "${resumeValue.action}")`, resumeStepId, 'decision');
    }
    if (pending.code === 'clarification' && !['provide', 'skip'].includes(resumeValue.action)) {
      throw new ServiceStepError(`Clarification decision requires action provide|skip (got "${resumeValue.action}")`, resumeStepId, 'decision');
    }

    // Persist the decision.
    await ServiceExecutionModel.updateOne(
      { executionId: state.executionId, firmId: state.companyId, 'decisions.decisionId': decisionRecord.decisionId },
      {
        $set: {
          'decisions.$.action': resumeValue.action,
          'decisions.$.decidedBy': resumeValue.decidedBy,
          'decisions.$.comment': resumeValue.comment ?? null,
          'decisions.$.data': resumeValue.data ?? null,
          'decisions.$.decidedAt': new Date().toISOString(),
        },
      },
    );
    await auditStep(state.companyId, state.executionId, resumeValue.decidedBy, `service_workflow.decision_${resumeValue.action}`, {
      decisionId: decisionRecord.decisionId,
      stepId: resumeStepId,
      code: pending.code,
      comment: resumeValue.comment ?? null,
    });

    const updates: ServiceWorkflowUpdate = {
      pendingDecision: null,
      history: [
        {
          node: 'decision',
          agent: 'approval',
          at: new Date().toISOString(),
          summary: `Human ${pending.code} (${resumeValue.action}) by ${resumeValue.decidedBy} for step ${resumeStepId}`,
          toolsUsed: [],
        },
      ],
    };

    if (resumeValue.action === 'provide' && resumeValue.data && typeof resumeValue.data === 'object') {
      // Clarification data merges into the workflow input; the requesting step
      // re-runs with the enriched payload. (Already persisted with the decision.)
      updates.input = resumeValue.data;
    }
    return updates;
  });

  builder.addNode('verify', async (state: ServiceWorkflowState): Promise<ServiceWorkflowUpdate> => {
    const record = await loadExecution(state.executionId, state.companyId);
    const ctx = buildContext(state, record);
    const verification = await definition.verify(ctx);
    await ServiceExecutionModel.updateOne(
      { executionId: state.executionId, firmId: state.companyId },
      { $set: { verification: { ...verification, verifiedAt: verification.verifiedAt ?? new Date().toISOString() } } },
    );
    await auditStep(state.companyId, state.executionId, state.userId, 'service_workflow.verified', {
      passed: verification.passed,
      checks: verification.checks.map((c) => ({ check: c.check, passed: c.passed })),
    });
    return {
      verification,
      history: [
        {
          node: 'verify',
          agent: 'verification',
          at: new Date().toISOString(),
          summary: `Verification ${verification.passed ? 'PASSED' : 'FAILED'}: ${verification.checks.map((c) => `${c.check}=${c.passed ? 'ok' : 'FAILED'}`).join(', ')}`,
          toolsUsed: [],
        },
      ],
    };
  });

  builder.addNode('deliver', async (state: ServiceWorkflowState): Promise<ServiceWorkflowUpdate> => {
    const record = await loadExecution(state.executionId, state.companyId);
    const ctx = buildContext(state, record);
    const specs = await definition.buildDeliverables(ctx);
    const generatedAt = new Date().toISOString();
    const deliverables: DeliverableArtifact[] = specs.map((spec) => ({
      deliverableId: `del_${randomUUID().slice(0, 12)}`,
      ...spec,
      auditHash: createHash('sha256').update(typeof spec.payload === 'string' ? spec.payload : JSON.stringify(spec.payload)).digest('hex'),
      generatedAt,
    }));
    await ServiceExecutionModel.updateOne(
      { executionId: state.executionId, firmId: state.companyId },
      { $push: { deliverables: { $each: deliverables } } },
    );
    await auditStep(state.companyId, state.executionId, state.userId, 'service_workflow.deliverables_generated', {
      deliverables: deliverables.map((d) => ({ id: d.deliverableId, name: d.name, hash: d.auditHash.slice(0, 12) })),
    });
    return {
      deliverables,
      history: [
        {
          node: 'deliver',
          agent: 'reporting',
          at: generatedAt,
          summary: `Generated ${deliverables.length} deliverable(s): ${deliverables.map((d) => d.name).join(', ')}`,
          toolsUsed: [],
        },
      ],
    };
  });

  builder.addNode('fail', async (state: ServiceWorkflowState): Promise<ServiceWorkflowUpdate> => {
    const failedChecks = (state.verification?.checks ?? []).filter((c) => !c.passed);
    await ServiceExecutionModel.updateOne(
      { executionId: state.executionId, firmId: state.companyId },
      {
        $set: { status: 'verification_failed', completedAt: new Date() },
        $push: {
          errors: {
            stepId: null,
            message: `Verification failed: ${failedChecks.map((c) => `${c.check} (${c.details})`).join('; ') || 'unknown'}`,
            at: new Date().toISOString(),
          },
        },
      },
    );
    return {
      errors: [
        {
          node: 'verify',
          agent: 'verification',
          message: failedChecks.map((c) => `${c.check}: ${c.details}`).join('; ') || 'Verification failed',
          at: new Date().toISOString(),
        },
      ],
      history: [
        {
          node: 'fail',
          agent: 'verification',
          at: new Date().toISOString(),
          summary: 'Verification failed — no deliverables generated (no fake success).',
          toolsUsed: [],
        },
      ],
    };
  });

  // Edges
  builder.addEdge(START, 'intake');
  const firstStep = definition.steps[0];
  if (firstStep) {
    builder.addEdge('intake', stepNodeName(firstStep.id));
    definition.steps.forEach((step, index) => {
      const next = definition.steps[index + 1];
      const target = next ? stepNodeName(next.id) : 'verify';
      builder.addConditionalEdges(stepNodeName(step.id), (state: ServiceWorkflowState) => (state.pendingDecision ? 'decision' : target), {
        decision: 'decision',
        [target]: target,
      });
    });
  } else {
    builder.addEdge('intake', 'verify');
  }
  builder.addConditionalEdges('decision', (state: ServiceWorkflowState) => (state.resumeStepId ? stepNodeName(state.resumeStepId) : 'verify'), {
    verify: 'verify',
    ...Object.fromEntries(definition.steps.map((s) => [stepNodeName(s.id), stepNodeName(s.id)])),
  });
  builder.addConditionalEdges('verify', (state: ServiceWorkflowState) => (state.verification?.passed ? 'deliver' : 'fail'), {
    deliver: 'deliver',
    fail: 'fail',
  });
  builder.addEdge('deliver', END);
  builder.addEdge('fail', END);

  return builder.compile({ checkpointer });
}

export async function getServiceWorkflowGraph(
  serviceType: string,
  definition: ServiceWorkflowDefinition,
  checkpointer?: BaseCheckpointSaver,
): Promise<ServiceGraph> {
  const cacheKey = `${serviceType}:${checkpointer ? 'mongo' : 'memory'}`;
  const cached = compiledGraphs.get(cacheKey);
  if (cached) return cached;
  const graph = buildServiceWorkflowGraph(definition, checkpointer);
  compiledGraphs.set(cacheKey, graph);
  return graph;
}

export function clearServiceWorkflowGraphCache(): void {
  compiledGraphs.clear();
}

/* ------------------------------------------------------------------ */
/* Result aggregation                                                  */
/* ------------------------------------------------------------------ */

export function aggregateServiceResult(
  state: ServiceWorkflowState,
  serviceExecution: { status: string; decisions: Array<{ decisionId: string; stepId: string; code: string; action: string | null; decidedBy: string | null }>; deliverables: Array<{ deliverableId: string; name: string; kind: string; auditHash: string }> },
  definition: ServiceWorkflowDefinition,
): Record<string, unknown> {
  const outcomes = Object.values(state.stepOutputs);
  const stepsCompleted = outcomes.filter((s) => s.status === 'completed' || s.status === 'skipped').length;
  return {
    workflowType: 'service_workflow',
    serviceType: definition.serviceType,
    serviceLabel: definition.label,
    executionId: state.executionId,
    companyId: state.companyId,
    clientCompanyId: state.clientCompanyId ?? null,
    serviceRequestId: state.serviceRequestId ?? null,
    status: serviceExecution.status,
    plan: definition.steps.map((s) => ({ stepId: s.id, label: s.label, agent: s.agent })),
    stepsCompleted,
    stepsTotal: definition.steps.length,
    stepOutcomes: outcomes.map((s) => ({ stepId: s.stepId, label: s.label, status: s.status, summary: s.summary, warnings: s.warnings })),
    decisions: serviceExecution.decisions,
    deliverables: serviceExecution.deliverables.map((d) => ({ deliverableId: d.deliverableId, name: d.name, kind: d.kind, auditHash: d.auditHash })),
    verification: state.verification,
    errors: state.errors,
    humanSignOffRequired: definition.requiresHumanSignOff,
    completedAt: new Date().toISOString(),
  };
}
