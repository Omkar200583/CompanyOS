import express, { type Express } from 'express';
import http from 'node:http';
import { randomUUID } from 'node:crypto';

/**
 * In-process mock of the AI Engine HTTP API for backend integration tests.
 * It mirrors the real engine's routes and DTO shapes (see
 * ai-engine/src/routes/*.routes.ts) and enforces the same service-secret
 * authentication. Tests manipulate `mockEngineState` to simulate workflow
 * progression (queued -> running -> waiting_for_input -> completed/failed).
 */

export interface MockExecution {
  executionId: string;
  status: 'queued' | 'running' | 'waiting_for_input' | 'completed' | 'failed' | 'timeout';
  workflowType: string;
  companyId: string;
  userId: string;
  invoiceIds: string[];
  interrupt: Record<string, unknown> | null;
  result: Record<string, unknown> | null;
  error: Record<string, unknown> | null;
  history: Array<Record<string, unknown>>;
  createdAt: string;
  updatedAt: string;
}

export const mockEngineState = {
  executions: new Map<string, MockExecution>(),
  invoiceCounter: 0,
  /** When set, POST /workflows/invoice-processing responds with this status. */
  failNextSubmit: false,
  /** When set, POST /workflows/:id/resume returns this error status. */
  failResumeStatus: 0,
  resumeCount: 0,
  /** Service-workflow simulation controls. */
  serviceFailSubmit: false,
  /** Simulated pause: the started service execution returns waiting_for_input with this decision. */
  servicePauseDecision: null as Record<string, unknown> | null,
  /** Recorded service decisions (decisionId -> action). */
  serviceDecisions: new Map<string, string>(),
  serviceResumeCount: 0,
};

export function resetMockEngine(): void {
  mockEngineState.executions.clear();
  mockEngineState.invoiceCounter = 0;
  mockEngineState.failNextSubmit = false;
  mockEngineState.failResumeStatus = 0;
  mockEngineState.resumeCount = 0;
  mockEngineState.serviceFailSubmit = false;
  mockEngineState.servicePauseDecision = null;
  mockEngineState.serviceDecisions.clear();
  mockEngineState.serviceResumeCount = 0;
}

function nowIso(): string {
  return new Date().toISOString();
}

function createExecution(input: {
  companyId: string;
  userId: string;
  invoiceIds?: string[];
  workflowType?: string;
  status?: MockExecution['status'];
}): MockExecution {
  const execution: MockExecution = {
    executionId: `exec-${randomUUID()}`,
    status: input.status ?? 'queued',
    workflowType: input.workflowType ?? 'invoice_processing',
    companyId: input.companyId,
    userId: input.userId,
    invoiceIds: input.invoiceIds ?? [],
    interrupt: null,
    result: null,
    error: null,
    history: [{ node: 'manager', at: nowIso(), event: 'workflow_started' }],
    createdAt: nowIso(),
    updatedAt: nowIso(),
  };
  mockEngineState.executions.set(execution.executionId, execution);
  return execution;
}

function buildApp(): Express {
  const app = express();
  app.use(express.json({ limit: '32mb' }));

  // Service-to-service authentication, same contract as the real engine.
  app.use('/api/v1', (req, res, next) => {
    if (req.header('x-service-secret') !== process.env.AI_ENGINE_SECRET) {
      res.status(401).json({ error: { code: 'UNAUTHORIZED', message: 'Invalid service secret' } });
      return;
    }
    next();
  });

  app.get('/health', (_req, res) => {
    res.json({ ok: true, service: 'companyos-ai-engine', mode: 'mock' });
  });

  /** POST /api/v1/invoices — store invoice payloads. */
  app.post('/api/v1/invoices', (req, res) => {
    const invoices = (req.body.invoices ?? []) as Array<{ fileName?: string; contentBase64?: string }>;
    if (!invoices.length) {
      res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'invoices[] required' } });
      return;
    }
    const created = invoices.map((inv) => {
      mockEngineState.invoiceCounter += 1;
      return { invoiceId: `eng-inv-${mockEngineState.invoiceCounter}`, checksum: `sha-${mockEngineState.invoiceCounter}` };
    });
    res.status(201).json({ ok: true, count: created.length, invoices: created });
  });

  /** POST /api/v1/workflows/invoice-processing — job-based start. */
  app.post('/api/v1/workflows/invoice-processing', (req, res) => {
    if (mockEngineState.failNextSubmit) {
      mockEngineState.failNextSubmit = false;
      res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: 'Mock engine submit failure' } });
      return;
    }
    const execution = createExecution({
      companyId: req.body.companyId,
      userId: req.body.userId,
      invoiceIds: req.body.invoiceIds ?? [],
    });
    res.status(202).json(dto(execution));
  });

  /** POST /api/v1/workflows/monthly-report — synchronous (wait=true). */
  app.post('/api/v1/workflows/monthly-report', (req, res) => {
    const execution = createExecution({
      companyId: req.body.companyId,
      userId: req.body.userId,
      workflowType: 'monthly_report',
      status: 'completed',
    });
    execution.result = { report: { month: req.body.month ?? null, generated: true } };
    res.json(dto(execution));
  });

  /** GET /api/v1/workflows/:executionId */
  app.get('/api/v1/workflows/:executionId', (req, res) => {
    const execution = mockEngineState.executions.get(req.params.executionId);
    if (!execution || execution.companyId !== String(req.query.companyId)) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Execution not found' } });
      return;
    }
    res.json(dto(execution));
  });

  /** POST /api/v1/workflows/:executionId/resume */
  app.post('/api/v1/workflows/:executionId/resume', (req, res) => {
    if (mockEngineState.failResumeStatus) {
      res.status(mockEngineState.failResumeStatus).json({ error: { code: 'WORKFLOW_STATE', message: 'Mock resume failure' } });
      return;
    }
    mockEngineState.resumeCount += 1;
    const execution = mockEngineState.executions.get(req.params.executionId);
    if (!execution || execution.companyId !== req.body.companyId) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Execution not found' } });
      return;
    }
    const decisions = (req.body.decisions ?? []) as Array<{ approvalId: string; decision: string; decidedBy?: string }>;
    const reviewAction = req.body.action as string | undefined;

    if (req.body.type === 'human_approval' && decisions.length) {
      execution.status = 'completed';
      execution.interrupt = null;
      execution.history.push({ node: 'approval', at: nowIso(), event: 'human_decision_applied' });
      execution.result = {
        reviewDecision: null,
        approvals: decisions.map((d) => ({ approvalId: d.approvalId, status: d.decision, decidedBy: d.decidedBy ?? null })),
        report: {
          data: {
            invoices: execution.invoiceIds.map((invoiceId) => ({
              invoiceId,
              status: decisions[0].decision === 'approved' ? 'approved' : 'rejected',
              invoiceNumber: `INV-${invoiceId}`,
              vendorName: `Vendor of ${invoiceId}`,
              vendorGstin: '27AAAPZ1234C1ZV',
              invoiceDate: '2026-11-01',
              dueDate: '2026-12-01',
              grandTotal: 1500.5,
              currency: 'INR',
            })),
          },
        },
      };
    } else if (req.body.type === 'service_decision') {
      // A2 service workflow decision: apply and complete (or re-pause when a
      // new pause decision has been armed for multi-round scenarios).
      mockEngineState.serviceResumeCount += 1;
      mockEngineState.serviceDecisions.set(String(req.body.decisionId ?? 'mock-decision-1'), String(req.body.action));
      if (mockEngineState.servicePauseDecision && mockEngineState.servicePauseDecision.multiRound === true) {
        execution.status = 'waiting_for_input';
        execution.interrupt = {
          type: 'service_decision',
          decisionId: 'mock-decision-2',
          stepId: 'deterministic_step',
          code: mockEngineState.servicePauseDecision.code ?? 'approval',
          title: mockEngineState.servicePauseDecision.title ?? 'Second mock decision',
          message: mockEngineState.servicePauseDecision.message ?? 'Second mock pause',
          items: mockEngineState.servicePauseDecision.items ?? [],
          escalateTo: 'manager',
        };
        execution.result = null;
      } else {
        execution.status = 'completed';
        execution.interrupt = null;
        const serviceType = execution.workflowType.replace('service_workflow:', '') || 'bookkeeping';
        execution.result = {
          serviceType,
          humanSignOffRequired: false,
          stepOutcomes: serviceSteps(serviceType),
          deliverables: serviceDeliverables(serviceType, execution.executionId),
        };
      }
      execution.history.push({ node: 'decision', at: nowIso(), event: 'service_decision_applied', action: req.body.action });
    } else if (req.body.type === 'human_review') {
      execution.status = 'completed';
      execution.interrupt = null;
      execution.history.push({ node: 'verification', at: nowIso(), event: 'human_review_applied' });
      execution.result = {
        reviewDecision: { action: reviewAction ?? 'exclude', invoiceIds: req.body.invoiceIds ?? execution.invoiceIds },
        approvals: [],
        report: {
          data: {
            invoices: execution.invoiceIds.map((invoiceId) => ({
              invoiceId,
              status: reviewAction === 'process' ? 'valid' : 'excluded',
            })),
          },
        },
      };
    } else {
      execution.status = 'running';
      execution.history.push({ node: 'manager', at: nowIso(), event: 'resumed' });
    }
    execution.updatedAt = nowIso();
    res.json(dto(execution));
  });

  /** POST /api/v1/agents/execute — synchronous single-agent task. */
  app.post('/api/v1/agents/execute', (req, res) => {
    const execution = createExecution({
      companyId: req.body.companyId,
      userId: req.body.userId,
      workflowType: `agent:${req.body.agent ?? 'manager'}`,
      status: 'completed',
    });
    execution.result = {
      agent: req.body.agent ?? 'manager',
      response: `Mock agent result for: ${String(req.body.request).slice(0, 80)}`,
    };
    res.json(dto(execution));
  });

  /* ------------------------------------------------------------------ */
  /* A2 service-specific workflow endpoints                              */
  /* ------------------------------------------------------------------ */

  const serviceSteps = (serviceType: string) => {
    const generic = [
      { stepId: 'intake_step', label: 'Intake & Validation', agent: 'client_success', status: 'completed', summary: 'Inputs validated.' },
      { stepId: 'deterministic_step', label: 'Deterministic Processing', agent: 'domain_specialist', status: 'completed', summary: 'Deterministic computation completed.' },
    ];
    if (serviceType === 'tax_preparation') {
      return [
        ...generic,
        { stepId: 'tax_package', label: 'Preparation Package', agent: 'reporting', status: 'completed', summary: 'Tax preparation package assembled; filing status NOT_FILED.' },
      ];
    }
    if (serviceType === 'bookkeeping') {
      return [
        ...generic,
        { stepId: 'bookkeeping_report', label: 'Bookkeeping Report', agent: 'reporting', status: 'completed', summary: 'Bookkeeping report compiled.' },
      ];
    }
    return [...generic, { stepId: 'report_step', label: 'Report', agent: 'reporting', status: 'completed', summary: 'Service report generated.' }];
  };

  const serviceDeliverables = (serviceType: string, executionId: string) => {
    const payload = {
      serviceType,
      executionId,
      generatedAt: nowIso(),
      engineStatus: 'mock',
      disclaimer: 'Mock engine artifact for backend integration tests.',
    };
    return [
      { deliverableId: `del-${executionId.slice(0, 8)}-json`, kind: 'report', name: `${serviceType}-report.json`, contentType: 'application/json', auditHash: `hash-${executionId.slice(0, 8)}` },
      { deliverableId: `del-${executionId.slice(0, 8)}-csv`, kind: 'export', name: `${serviceType}-export.csv`, contentType: 'text/csv', auditHash: `hash-csv-${executionId.slice(0, 8)}` },
    ];
  };

  const servicePayloads = (serviceType: string, executionId: string) => {
    const jsonPayload = { serviceType, executionId, mock: true, rows: [{ item: 'sample', amountRupees: 100 }] };
    const csvPayload = 'item,amountRupees\n"sample",100\n';
    const dels = serviceDeliverables(serviceType, executionId);
    return [
      { deliverableId: dels[0].deliverableId, payload: jsonPayload },
      { deliverableId: dels[1].deliverableId, payload: csvPayload },
    ];
  };

  const serviceExecutionDetail = (execution: MockExecution) => {
    const serviceType = execution.workflowType.replace('service_workflow:', '') || 'bookkeeping';
    return {
      executionId: execution.executionId,
      firmId: execution.companyId,
      clientCompanyId: null,
      userId: execution.userId,
      serviceRequestId: (execution.result as { serviceRequestId?: string } | null)?.serviceRequestId ?? null,
      serviceType,
      status: execution.status === 'waiting_for_input' ? 'awaiting_decision' : execution.status,
      plan: serviceSteps(serviceType).map((s) => ({ stepId: s.stepId, label: s.label, description: s.summary, agent: s.agent })),
      steps: serviceSteps(serviceType),
      decisions: [
        // The pending decision (from a live interrupt) must appear with action=null.
        ...(execution.status === 'waiting_for_input' &&
        (execution.interrupt as { type?: string; decisionId?: string } | null)?.type === 'service_decision'
          ? [
              {
                decisionId: (execution.interrupt as { decisionId: string }).decisionId,
                stepId: (execution.interrupt as { stepId?: string }).stepId ?? 'intake_step',
                code: (execution.interrupt as { code?: string }).code ?? 'approval',
                title: (execution.interrupt as { title?: string }).title ?? 'Mock decision required',
                message: (execution.interrupt as { message?: string }).message ?? 'Mock pause',
                items: (execution.interrupt as { items?: unknown[] }).items ?? [],
                requestedAt: nowIso(),
                action: null,
                decidedBy: null,
                decidedAt: null,
              },
            ]
          : []),
        ...[...mockEngineState.serviceDecisions.entries()].map(([decisionId, action]) => ({
          decisionId,
          stepId: 'intake_step',
          code: 'approval',
          title: 'Mock decision',
          message: 'Mock decision record',
          requestedAt: nowIso(),
          action,
          decidedBy: 'mock-reviewer',
          decidedAt: nowIso(),
        })),
      ],
      deliverables: execution.status === 'completed' ? serviceDeliverables(serviceType, execution.executionId) : [],
      deliverablePayloads: execution.status === 'completed' ? servicePayloads(serviceType, execution.executionId) : [],
      verification: execution.status === 'completed' ? { passed: true, checks: [{ check: 'mock_check', passed: true, details: 'Mock verification passed.' }] } : null,
      errors: execution.error ? [execution.error] : [],
      result: execution.result,
      retryCount: 0,
      startedAt: execution.createdAt,
      completedAt: execution.status === 'completed' ? execution.updatedAt : null,
      createdAt: execution.createdAt,
      updatedAt: execution.updatedAt,
    };
  };

  app.get('/api/v1/workflows/services', (_req, res) => {
    res.json({
      ok: true,
      services: ['bookkeeping', 'tax_preparation', 'compliance', 'insurance_claims', 'recruitment', 'customer_support', 'financial_reporting', 'invoice_processing'].map((serviceType) => ({
        serviceType,
        label: serviceType,
        description: `Mock ${serviceType} workflow`,
        steps: serviceSteps(serviceType).map((s) => ({ id: s.stepId, label: s.label, agent: s.agent, description: s.summary })),
        requiresHumanSignOff: false,
      })),
    });
  });

  app.post('/api/v1/workflows/service', (req, res) => {
    if (mockEngineState.serviceFailSubmit) {
      mockEngineState.serviceFailSubmit = false;
      res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: 'Mock engine service submit failure' } });
      return;
    }
    const execution = createExecution({
      companyId: req.body.companyId,
      userId: req.body.userId,
      workflowType: `service_workflow:${req.body.serviceType ?? 'bookkeeping'}`,
    });
    execution.result = {
      serviceType: req.body.serviceType ?? 'bookkeeping',
      serviceRequestId: req.body.serviceRequestId ?? null,
      humanSignOffRequired: false,
      stepOutcomes: serviceSteps(String(req.body.serviceType ?? 'bookkeeping')),
    };
    if (mockEngineState.servicePauseDecision) {
      execution.status = 'waiting_for_input';
      execution.interrupt = {
        type: 'service_decision',
        decisionId: 'mock-decision-1',
        stepId: 'intake_step',
        code: mockEngineState.servicePauseDecision.code ?? 'approval',
        title: mockEngineState.servicePauseDecision.title ?? 'Mock decision required',
        message: mockEngineState.servicePauseDecision.message ?? 'Mock pause',
        items: mockEngineState.servicePauseDecision.items ?? [],
        escalateTo: 'manager',
      };
      execution.result = null;
    } else {
      execution.status = 'completed';
      execution.result = { ...execution.result, deliverables: serviceDeliverables(String(req.body.serviceType ?? 'bookkeeping'), execution.executionId) };
    }
    execution.updatedAt = nowIso();
    res.status(execution.status === 'completed' ? 200 : 202).json(dto(execution));
  });

  app.get('/api/v1/workflows/service/:executionId', (req, res) => {
    const execution = mockEngineState.executions.get(req.params.executionId);
    if (!execution || execution.companyId !== String(req.query.companyId)) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Service execution not found' } });
      return;
    }
    res.json({ ok: true, execution: serviceExecutionDetail(execution) });
  });

  /** GET /api/v1/agents/status */
  app.get('/api/v1/agents/status', (_req, res) => {
    res.json({
      ok: true,
      agents: ['manager', 'document', 'verification', 'finance', 'compliance', 'approval', 'reporting'],
      tools: ['search_invoices', 'get_invoice_details', 'extract_invoice_data', 'verify_invoice', 'check_duplicate_invoice'],
      llm: { configured: false, mode: 'deterministic-fallback' },
    });
  });

  return app;
}

function dto(execution: MockExecution): Record<string, unknown> {
  return { ...execution };
}

let server: http.Server | null = null;

/** Starts the mock engine once and returns its base URL. */
export function startMockEngine(): Promise<string> {
  if (server) {
    return Promise.resolve(getMockEngineUrl());
  }
  return new Promise((resolve, reject) => {
    server = http.createServer(buildApp());
    server.listen(0, '127.0.0.1', () => {
      const address = server!.address() as { port: number };
      resolve(`http://127.0.0.1:${address.port}`);
    });
    server.on('error', reject);
  });
}

export function getMockEngineUrl(): string {
  const address = server?.address() as { port: number };
  return `http://127.0.0.1:${address.port}`;
}

/** Test helper: set an execution's status/interrupt/result directly. */
export function setExecution(executionId: string, patch: Partial<MockExecution>): MockExecution | undefined {
  const execution = mockEngineState.executions.get(executionId);
  if (!execution) return undefined;
  Object.assign(execution, patch, { updatedAt: nowIso() });
  return execution;
}
