import { randomUUID } from 'node:crypto';
import { MongoClient } from 'mongodb';
import { Command } from '@langchain/langgraph';
import type { BaseCheckpointSaver } from '@langchain/langgraph-checkpoint';
import { MongoDBSaver } from '@langchain/langgraph-checkpoint-mongodb';
import { buildCompanyOSGraph } from '../graph/companyos.graph.js';
import type { CompanyOSState } from '../state/graph.state.js';
import { aggregateResult } from '../agents/reporting.agent.js';
import { env } from '../config/env.js';
import { logger, executionLogger } from '../utils/logger.js';
import { isDatabaseReady } from './database.service.js';
import {
  WorkflowExecutionModel,
  type IWorkflowExecution,
} from '../models/workflow-execution.model.js';
import { createInvoiceFromPayload, attachExecutionToInvoice, getInvoicesByIds } from './invoice.service.js';
import { NotFoundError, WorkflowStateError, BadRequestError, ConflictError } from '../utils/errors.js';
import type {
  InvoiceProcessingRequest,
  MonthlyReportRequest,
  ExecuteAgentRequest,
  ResumeRequest,
  ServiceWorkflowRequest,
} from '../schemas/workflow.schema.js';
import type { HumanReviewInterrupt, HumanApprovalInterrupt } from '../state/graph.types.js';
import { getServiceWorkflow } from '../service-workflows/registry.js';
import {
  getServiceWorkflowGraph,
  aggregateServiceResult,
  ServiceStepError,
} from '../service-workflows/runner.js';
import { ServiceExecutionModel } from '../service-workflows/service-execution.model.js';
import type { ServiceWorkflowState } from '../service-workflows/runner.js';

type CompiledGraph = ReturnType<typeof buildCompanyOSGraph>;

let compiledGraph: CompiledGraph | null = null;
let graphInitPromise: Promise<CompiledGraph> | null = null;
let mongoClient: MongoClient | null = null;
let checkpointerRef: BaseCheckpointSaver | undefined;
let checkpointerReady: Promise<BaseCheckpointSaver | undefined> | null = null;

/** Shared MongoDB checkpoint saver used by the CompanyOS graph and the service workflow graphs. */
async function getCheckpointSaver(): Promise<BaseCheckpointSaver | undefined> {
  if (!isDatabaseReady()) return undefined;
  if (checkpointerRef) return checkpointerRef;
  if (!checkpointerReady) {
    checkpointerReady = (async () => {
      let client: MongoClient | null = null;
      try {
        client = new MongoClient(env.MONGO_URI, { serverSelectionTimeoutMS: 8000 });
        await client.connect();
        const dbName = parseDbName(env.MONGO_URI);
        const saver = new MongoDBSaver({ client: client as never, dbName });
        await (saver as unknown as { setup?: () => Promise<void> }).setup?.();
        checkpointerRef = saver;
        mongoClient = client;
        logger.info({ dbName }, 'LangGraph MongoDB checkpointer ready (persistent workflow state)');
        return saver;
      } catch (error) {
        await client?.close().catch(() => undefined);
        logger.warn({ error }, 'MongoDB checkpointer unavailable; falling back to in-memory checkpoints');
        checkpointerReady = null;
        return undefined;
      }
    })();
  }
  return checkpointerReady;
}

export async function getCompanyOSGraph(): Promise<CompiledGraph> {
  if (compiledGraph) return compiledGraph;
  if (graphInitPromise) return graphInitPromise;

  graphInitPromise = (async () => {
    const checkpointer = await getCheckpointSaver();
    compiledGraph = buildCompanyOSGraph(checkpointer);
    return compiledGraph;
  })().finally(() => {
    graphInitPromise = null;
  });

  return graphInitPromise;
}

function parseDbName(uri: string): string {
  try {
    const withoutScheme = uri.replace(/^mongodb(\+srv)?:\/\//, '');
    const path = withoutScheme.split('/')[1] ?? '';
    return (path.split('?')[0] || 'companyos-ai').trim();
  } catch {
    return 'companyos-ai';
  }
}

export async function shutdownWorkflowService(): Promise<void> {
  compiledGraph = null;
  graphInitPromise = null;
  checkpointerRef = undefined;
  checkpointerReady = null;
  if (mongoClient) {
    await mongoClient.close().catch(() => undefined);
    mongoClient = null;
  }
}

async function invokeWithTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => reject(new Error(`Workflow timed out after ${timeoutMs}ms`)), timeoutMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/* ------------------------------------------------------------------ */
/* Interrupt detection                                                 */
/* ------------------------------------------------------------------ */

interface DetectedInterrupt {
  type: string;
  value: unknown;
}

async function detectInterrupt(
  graph: {
    getState(config: { configurable: { thread_id: string } }): Promise<unknown>;
  },
  threadId: string,
): Promise<DetectedInterrupt | null> {
  const config = { configurable: { thread_id: threadId } };
  const snapshot = (await graph.getState(config)) as {
    tasks?: Array<{ interrupts?: Array<{ value?: unknown }> }>;
    values?: { __interrupt__?: Array<{ value?: unknown }> };
  };
  const tasks = (snapshot.tasks ?? []) as Array<{ interrupts?: Array<{ value?: unknown }> }>;
  for (const task of tasks) {
    const interrupt = task.interrupts?.[0];
    if (interrupt && interrupt.value && typeof interrupt.value === 'object') {
      return { type: (interrupt.value as { type?: string }).type ?? 'unknown', value: interrupt.value };
    }
    if (interrupt) return { type: 'unknown', value: interrupt.value };
  }
  const values = snapshot.values as { __interrupt__?: Array<{ value?: unknown }> } | undefined;
  const fromValues = values?.__interrupt__?.[0]?.value;
  if (fromValues && typeof fromValues === 'object') {
    return { type: (fromValues as { type?: string }).type ?? 'unknown', value: fromValues };
  }
  return null;
}

function interruptValue(value: unknown): HumanReviewInterrupt | HumanApprovalInterrupt | ServiceDecisionInterrupt | null {
  if (!value || typeof value !== 'object') return null;
  const type = (value as { type?: string }).type;
  if (type === 'human_review' || type === 'human_approval') return value as HumanReviewInterrupt | HumanApprovalInterrupt;
  if (type === 'service_decision') return value as ServiceDecisionInterrupt;
  return null;
}

export interface ServiceDecisionInterrupt {
  type: 'service_decision';
  executionId: string;
  serviceType: string;
  decisionId: string;
  stepId: string;
  code: 'approval' | 'clarification';
  title: string;
  message: string;
  items: Array<Record<string, unknown>>;
  escalateTo: string | null;
}

/* ------------------------------------------------------------------ */
/* Start / resume / status                                             */
/* ------------------------------------------------------------------ */

async function createExecutionRecord(input: {
  companyId: string;
  userId: string;
  workflowType: string;
  invoiceIds: string[];
  graphKind?: 'companyos' | 'service';
  serviceType?: string | null;
}): Promise<IWorkflowExecution> {
  const executionId = randomUUID();
  return WorkflowExecutionModel.create({
    executionId,
    threadId: executionId,
    companyId: input.companyId,
    userId: input.userId,
    workflowType: input.workflowType,
    graphKind: input.graphKind ?? 'companyos',
    serviceType: input.serviceType ?? null,
    status: 'queued',
    invoiceIds: input.invoiceIds,
    interrupt: null,
    result: null,
    error: null,
    history: [],
    startedAt: null,
    completedAt: null,
  });
}

async function runWorkflow(
  record: IWorkflowExecution,
  initialState: Partial<CompanyOSState>,
  config: { configurable: { thread_id: string } },
): Promise<void> {
  const log = executionLogger(record.executionId, record.companyId);
  try {
    const graph = await getCompanyOSGraph();
    record.status = 'running';
    record.startedAt = new Date();
    await WorkflowExecutionModel.updateOne(
      { executionId: record.executionId, companyId: record.companyId },
      { $set: { status: 'running', startedAt: record.startedAt } },
    );

    const resultState = (await invokeWithTimeout(
      graph.invoke(initialState as never, config),
      env.WORKFLOW_TIMEOUT_MS,
    )) as unknown as CompanyOSState & { __interrupt__?: unknown[] };

    const pendingInterrupt = await detectInterrupt(graph, record.executionId);
    if (pendingInterrupt) {
      const interrupt = interruptValue(pendingInterrupt.value);
      record.status = 'waiting_for_input';
      record.interrupt = (interrupt ?? { type: 'unknown', message: 'Workflow paused', payload: pendingInterrupt.value }) as Record<string, unknown>;
      await persistProgress(record, resultState);
      log.warn({ type: record.interrupt?.type }, 'Workflow paused for human input');
      return;
    }

    record.status = 'completed';
    record.completedAt = new Date();
    record.interrupt = null;
    record.result = aggregateResult(resultState, 'completed') as unknown as Record<string, unknown>;
    await persistProgress(record, resultState);
    log.info('Workflow completed');
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const timedOut = message.includes('timed out');
    record.status = timedOut ? 'timeout' : 'failed';
    record.completedAt = new Date();
    record.error = { message, at: new Date().toISOString() };
    await WorkflowExecutionModel.updateOne(
      { executionId: record.executionId, companyId: record.companyId },
      {
        $set: {
          status: record.status,
          completedAt: record.completedAt,
          error: record.error,
        },
      },
    ).catch((dbErr) => log.error({ dbErr }, 'Failed to persist workflow failure state'));
    log.error({ error: message }, 'Workflow failed');
  }
}

async function persistProgress(record: IWorkflowExecution, state: CompanyOSState): Promise<void> {
  await WorkflowExecutionModel.updateOne(
    { executionId: record.executionId, companyId: record.companyId },
    {
      $set: {
        status: record.status,
        interrupt: record.interrupt ?? null,
        result: record.result ?? null,
        error: record.error ?? null,
        history: state.history ?? [],
        completedAt: record.completedAt ?? null,
        invoiceIds: state.invoiceIds ?? record.invoiceIds,
      },
    },
  );
}

async function assertNoActiveExecution(companyId: string, invoiceIds: string[]): Promise<void> {
  if (!invoiceIds.length) return;
  const active = await WorkflowExecutionModel.findOne({
    companyId,
    invoiceIds: { $in: invoiceIds },
    status: { $in: ['queued', 'running', 'waiting_for_input'] },
    workflowType: 'invoice_processing',
  });
  if (active) {
    throw new ConflictError(
      `Invoices are already part of an active execution (${active.executionId}, status ${active.status}). Resume or wait for it to finish.`,
    );
  }
}

export interface StartWorkflowResult {
  executionId: string;
  status: IWorkflowExecution['status'];
}

export async function startInvoiceProcessing(
  input: InvoiceProcessingRequest,
  options: { wait?: boolean } = {},
): Promise<StartWorkflowResult & { execution?: IWorkflowExecution }> {
  let invoiceIds = input.invoiceIds ?? [];
  if (input.invoices?.length) {
    const created = await Promise.all(
      input.invoices.map((payload) =>
        createInvoiceFromPayload(input.companyId, payload, { uploadedBy: input.userId }),
      ),
    );
    invoiceIds = [...invoiceIds, ...created.map((doc) => String(doc._id))];
  }

  if (invoiceIds.length) {
    const found = await getInvoicesByIds(input.companyId, invoiceIds);
    if (found.length !== invoiceIds.length) {
      throw new BadRequestError('One or more invoice ids do not exist for this company');
    }
  }

  await assertNoActiveExecution(input.companyId, invoiceIds);

  const record = await createExecutionRecord({
    companyId: input.companyId,
    userId: input.userId,
    workflowType: 'invoice_processing',
    invoiceIds,
  });
  for (const invoiceId of invoiceIds) {
    await attachExecutionToInvoice(input.companyId, invoiceId, record.executionId);
  }

  const initialState: Partial<CompanyOSState> = {
    executionId: record.executionId,
    companyId: input.companyId,
    userId: input.userId,
    workflowType: 'invoice_processing',
    userRequest: 'Process submitted invoices end-to-end',
    invoiceIds,
  };
  const config = { configurable: { thread_id: record.executionId } };

  if (options.wait) {
    await runWorkflow(record, initialState, config);
    const fresh = await WorkflowExecutionModel.findOne({ executionId: record.executionId, companyId: input.companyId });
    return { executionId: record.executionId, status: fresh?.status ?? record.status, execution: fresh ?? record };
  }

  void runWorkflow(record, initialState, config);
  return { executionId: record.executionId, status: record.status, execution: record };
}

export async function startMonthlyReport(
  input: MonthlyReportRequest,
  options: { wait?: boolean } = {},
): Promise<StartWorkflowResult & { execution?: IWorkflowExecution }> {
  const record = await createExecutionRecord({
    companyId: input.companyId,
    userId: input.userId,
    workflowType: 'monthly_report',
    invoiceIds: [],
  });

  const initialState: Partial<CompanyOSState> = {
    executionId: record.executionId,
    companyId: input.companyId,
    userId: input.userId,
    workflowType: 'monthly_report',
    userRequest: `Generate financial report${input.month ? ` for ${input.month}` : ''}`,
    month: input.month ?? null,
  };
  const config = { configurable: { thread_id: record.executionId } };

  if (options.wait) {
    await runWorkflow(record, initialState, config);
    const fresh = await WorkflowExecutionModel.findOne({ executionId: record.executionId, companyId: input.companyId });
    return { executionId: record.executionId, status: fresh?.status ?? record.status, execution: fresh ?? record };
  }
  void runWorkflow(record, initialState, config);
  return { executionId: record.executionId, status: record.status, execution: record };
}

export async function startAgentTask(
  input: ExecuteAgentRequest,
  options: { wait?: boolean } = {},
): Promise<StartWorkflowResult & { execution?: IWorkflowExecution }> {  const record = await createExecutionRecord({
    companyId: input.companyId,
    userId: input.userId,
    workflowType: 'agent_task',
    invoiceIds: input.invoiceIds ?? [],
  });

  const initialState: Partial<CompanyOSState> = {
    executionId: record.executionId,
    companyId: input.companyId,
    userId: input.userId,
    workflowType: 'agent_task',
    userRequest: input.request,
    requestedAgent: input.agent ?? null,
    invoiceIds: input.invoiceIds ?? [],
    serviceRequestId: input.serviceRequestId ?? null,
    clientCompanyId: input.clientCompanyId ?? null,
    serviceDomain: input.serviceDomain ?? null,
    domainPayload: input.domainPayload ?? {},
  };
  const config = { configurable: { thread_id: record.executionId } };

  if (options.wait ?? true) {
    await runWorkflow(record, initialState, config);
    const fresh = await WorkflowExecutionModel.findOne({ executionId: record.executionId, companyId: input.companyId });
    return { executionId: record.executionId, status: fresh?.status ?? record.status, execution: fresh ?? record };
  }
  void runWorkflow(record, initialState, config);
  return { executionId: record.executionId, status: record.status, execution: record };
}

/* ------------------------------------------------------------------ */
/* A2 service-specific workflows                                       */
/* ------------------------------------------------------------------ */

async function runServiceWorkflowGraph(
  record: IWorkflowExecution,
  initialState: Record<string, unknown>,
  resumePayload?: Record<string, unknown>,
): Promise<void> {
  const log = executionLogger(record.executionId, record.companyId);
  try {
    const definition = getServiceWorkflow(record.serviceType ?? '');
    if (!definition) throw new BadRequestError(`Unknown serviceType ${record.serviceType}`);

    // invoice_processing delegates to the dedicated invoice pipeline.
    if (record.serviceType === 'invoice_processing') {
      const invoiceResult = await startInvoiceProcessing(
        {
          companyId: record.companyId,
          userId: record.userId,
          invoiceIds: (initialState.input as { invoiceIds?: string[] })?.invoiceIds ?? [],
        },
        { wait: true },
      );
      await WorkflowExecutionModel.updateOne(
        { executionId: record.executionId, companyId: record.companyId },
        { $set: { status: 'completed', completedAt: new Date(), result: { delegated: 'invoice_processing', executionId: invoiceResult.executionId, status: invoiceResult.status } } },
      );
      await ServiceExecutionModel.updateOne(
        { executionId: record.executionId, firmId: record.companyId },
        { $set: { status: 'completed', completedAt: new Date(), result: { delegated: 'invoice_processing', executionId: invoiceResult.executionId } } },
      );
      return;
    }

    const graph = await getServiceWorkflowGraph(record.serviceType ?? '', definition, isDatabaseReady() ? await getCheckpointSaver() : undefined);
    const config = { configurable: { thread_id: record.executionId } };

    await WorkflowExecutionModel.updateOne(
      { executionId: record.executionId, companyId: record.companyId },
      { $set: { status: 'running', startedAt: record.startedAt ?? new Date() } },
    );

    const invokeArg = resumePayload
      ? (new Command({ resume: resumePayload }) as unknown as Record<string, unknown>)
      : initialState;
    const resultState = (await invokeWithTimeout(
      graph.invoke(invokeArg as never, config),
      env.WORKFLOW_TIMEOUT_MS,
    )) as unknown as ServiceWorkflowState & { __interrupt__?: unknown[] };

    const pendingInterrupt = await detectInterrupt(graph, record.executionId);
    if (pendingInterrupt) {
      const interrupt = interruptValue(pendingInterrupt.value);
      record.status = 'waiting_for_input';
      record.interrupt = (interrupt ?? { type: 'service_decision', message: 'Workflow paused for a human decision', payload: pendingInterrupt.value }) as Record<string, unknown>;
      await persistProgress(record, resultState as unknown as CompanyOSState);
      await syncServiceExecutionStatus(record.executionId, record.companyId, 'awaiting_decision');
      log.warn({ type: record.interrupt?.type }, 'Service workflow paused for human decision');
      return;
    }

    const serviceRecord = await ServiceExecutionModel.findOne({ executionId: record.executionId, firmId: record.companyId });
    const serviceStatus = serviceRecord?.status === 'verification_failed' ? 'verification_failed' : 'completed';
    record.status = serviceStatus === 'completed' ? 'completed' : 'failed';
    record.completedAt = new Date();
    record.interrupt = null;
    record.result = aggregateServiceResult(
      resultState,
      serviceRecord ?? { status: serviceStatus, decisions: [], deliverables: [] },
      definition,
    );
    if (serviceStatus === 'verification_failed') {
      record.error = { message: 'Deterministic verification failed; no deliverables were generated.', at: new Date().toISOString() };
    }
    // Finalize the detailed service-execution record (status + aggregate result).
    await ServiceExecutionModel.updateOne(
      { executionId: record.executionId, firmId: record.companyId },
      { $set: { status: serviceStatus === 'completed' ? 'completed' : 'verification_failed', completedAt: new Date(), result: record.result } },
    );
    await persistProgress(record, resultState as unknown as CompanyOSState);
    log.info({ status: serviceStatus }, 'Service workflow finished');
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const stepError = error instanceof ServiceStepError ? error : null;
    const timedOut = message.includes('timed out');
    record.status = timedOut ? 'timeout' : 'failed';
    record.completedAt = new Date();
    record.error = {
      message,
      at: new Date().toISOString(),
      ...(stepError ? { stepId: stepError.stepId } : {}),
    };
    await WorkflowExecutionModel.updateOne(
      { executionId: record.executionId, companyId: record.companyId },
      { $set: { status: record.status, completedAt: record.completedAt, error: record.error } },
    ).catch((dbErr) => log.error({ dbErr }, 'Failed to persist service workflow failure state'));
    await syncServiceExecutionStatus(
      record.executionId,
      record.companyId,
      timedOut ? 'timeout' : 'failed',
      message,
    );
    log.error({ error: message }, 'Service workflow failed');
  }
}

async function syncServiceExecutionStatus(
  executionId: string,
  firmId: string,
  status: 'awaiting_decision' | 'completed' | 'failed' | 'timeout',
  errorMessage?: string,
): Promise<void> {
  try {
    if (errorMessage) {
      await ServiceExecutionModel.updateOne(
        { executionId, firmId },
        {
          $set: { status, completedAt: new Date() },
          $push: { errors: { stepId: null, message: String(errorMessage).slice(0, 2000), at: new Date().toISOString() } },
        },
      );
    } else {
      await ServiceExecutionModel.updateOne(
        { executionId, firmId },
        { $set: { status, ...(status === 'completed' || status === 'failed' || status === 'timeout' ? { completedAt: new Date() } : {}) } },
      );
    }
  } catch (error) {
    logger.warn({ error }, 'Failed to sync service execution status');
  }
}

async function resumeServiceWorkflowGraph(
  record: IWorkflowExecution,
  resumePayload: Record<string, unknown>,
): Promise<StartWorkflowResult & { execution?: IWorkflowExecution }> {
  const initialState: Record<string, unknown> = {
    input: {},
  };
  await runServiceWorkflowGraph(record, initialState, resumePayload);
  const fresh = await WorkflowExecutionModel.findOne({ executionId: record.executionId, companyId: record.companyId });
  return { executionId: record.executionId, status: fresh?.status ?? record.status, execution: fresh ?? record };
}

export async function startServiceWorkflow(
  input: ServiceWorkflowRequest,
  options: { wait?: boolean } = {},
): Promise<StartWorkflowResult & { execution?: IWorkflowExecution }> {
  const definition = getServiceWorkflow(input.serviceType);
  if (!definition) throw new BadRequestError(`Unknown serviceType ${input.serviceType}`);

  const record = await createExecutionRecord({
    companyId: input.companyId,
    userId: input.userId,
    workflowType: 'service_workflow',
    invoiceIds: Array.isArray(input.input?.invoiceIds) ? (input.input.invoiceIds as string[]).map(String) : [],
    graphKind: 'service',
    serviceType: input.serviceType,
  });

  await ServiceExecutionModel.create({
    executionId: record.executionId,
    firmId: input.companyId,
    clientCompanyId: input.clientCompanyId ?? null,
    userId: input.userId,
    serviceRequestId: input.serviceRequestId ?? null,
    serviceType: input.serviceType,
    status: 'queued',
    plan: definition.steps.map((s) => ({ stepId: s.id, label: s.label, description: s.description, agent: s.agent })),
    steps: [],
    decisions: [],
    deliverables: [],
    verification: null,
    errors: [],
    result: null,
    retryCount: 0,
    startedAt: null,
    completedAt: null,
  });

  const initialState = {
    executionId: record.executionId,
    companyId: input.companyId,
    userId: input.userId,
    serviceType: input.serviceType,
    serviceRequestId: input.serviceRequestId ?? null,
    clientCompanyId: input.clientCompanyId ?? null,
    input: input.input ?? {},
    documents: input.documents ?? [],
    config: input.config ?? {},
  };

  if (options.wait) {
    await runServiceWorkflowGraph(record, initialState);
    const fresh = await WorkflowExecutionModel.findOne({ executionId: record.executionId, companyId: input.companyId });
    return { executionId: record.executionId, status: fresh?.status ?? record.status, execution: fresh ?? record };
  }
  void runServiceWorkflowGraph(record, initialState);
  return { executionId: record.executionId, status: record.status, execution: record };
}

export async function getServiceExecutionDetail(executionId: string, companyId: string) {
  const record = await ServiceExecutionModel.findOne({ executionId, firmId: companyId });
  if (!record) throw new NotFoundError(`Service execution ${executionId} not found for this company`);
  return record;
}

export async function resumeWorkflow(
  executionId: string,
  companyId: string,
  resume: ResumeRequest,
): Promise<StartWorkflowResult & { execution?: IWorkflowExecution }> {
  const record = await WorkflowExecutionModel.findOne({ executionId, companyId });
  if (!record) throw new NotFoundError(`Workflow execution ${executionId} not found for this company`);
  if (record.status !== 'waiting_for_input') {
    throw new WorkflowStateError(
      `Execution ${executionId} is not waiting for input (status: ${record.status})`,
    );
  }
  const currentInterrupt = interruptValue(record.interrupt);
  if (!currentInterrupt) {
    throw new WorkflowStateError('Execution has no resumable interrupt payload');
  }
  if (currentInterrupt.type !== resume.type) {
    throw new WorkflowStateError(
      `Execution is waiting for "${currentInterrupt.type}" input but received "${resume.type}"`,
    );
  }

  if (record.graphKind === 'service') {
    return resumeServiceWorkflowGraph(record, resume as unknown as Record<string, unknown>);
  }

  const graph = await getCompanyOSGraph();
  const config = { configurable: { thread_id: record.executionId } };
  record.status = 'running';
  await WorkflowExecutionModel.updateOne({ executionId: record.executionId, companyId }, { $set: { status: 'running' } });

  try {
    const resultState = (await invokeWithTimeout(
      graph.invoke(new Command({ resume: resume as unknown as Record<string, unknown> }), config),
      env.WORKFLOW_TIMEOUT_MS,
    )) as unknown as CompanyOSState & { __interrupt__?: unknown[] };

    const pendingInterrupt = await detectInterrupt(graph, record.executionId);
    if (pendingInterrupt) {
      const interrupt = interruptValue(pendingInterrupt.value);
      record.status = 'waiting_for_input';
      record.interrupt = (interrupt ?? { type: 'unknown', payload: pendingInterrupt.value }) as Record<string, unknown>;
      await persistProgress(record, resultState);
    } else {
      record.status = 'completed';
      record.completedAt = new Date();
      record.interrupt = null;
      record.result = aggregateResult(resultState, 'completed') as unknown as Record<string, unknown>;
      await persistProgress(record, resultState);
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    record.status = message.includes('timed out') ? 'timeout' : 'failed';
    record.completedAt = new Date();
    record.error = { message, at: new Date().toISOString() };
    await WorkflowExecutionModel.updateOne(
      { executionId: record.executionId, companyId },
      { $set: { status: record.status, completedAt: record.completedAt, error: record.error } },
    );
  }

  const fresh = await WorkflowExecutionModel.findOne({ executionId: record.executionId, companyId });
  return { executionId: record.executionId, status: fresh?.status ?? record.status, execution: fresh ?? record };
}

export async function getExecution(
  executionId: string,
  companyId: string,
): Promise<IWorkflowExecution> {
  const record = await WorkflowExecutionModel.findOne({ executionId, companyId });
  if (!record) throw new NotFoundError(`Workflow execution ${executionId} not found for this company`);
  return record;
}

export async function listExecutions(companyId: string, filter: { status?: string; workflowType?: string; limit?: number } = {}): Promise<IWorkflowExecution[]> {
  const query: Record<string, unknown> = { companyId };
  if (filter.status) query.status = filter.status;
  if (filter.workflowType) query.workflowType = filter.workflowType;
  return WorkflowExecutionModel.find(query).sort({ createdAt: -1 }).limit(Math.min(filter.limit ?? 50, 200));
}

export async function checkpointerHealth(): Promise<{ persistent: boolean; backend: string }> {
  return {
    persistent: isDatabaseReady(),
    backend: isDatabaseReady() ? 'mongodb-checkpoint' : 'in-memory',
  };
}

