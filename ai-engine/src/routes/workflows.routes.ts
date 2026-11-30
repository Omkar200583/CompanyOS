import { Router } from 'express';
import type { Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import {
  invoiceProcessingRequestSchema,
  monthlyReportRequestSchema,
  resumeRequestSchema,
  invoicePayloadSchema,
  serviceWorkflowRequestSchema,
} from '../schemas/workflow.schema.js';
import {
  startInvoiceProcessing,
  startMonthlyReport,
  startServiceWorkflow,
  resumeWorkflow,
  getExecution,
  listExecutions,
  getServiceExecutionDetail,
} from '../services/workflow.service.js';
import { createInvoiceFromPayload } from '../services/invoice.service.js';
import { listServiceWorkflows } from '../service-workflows/registry.js';
import { BadRequestError } from '../utils/errors.js';

/**
 * Workflow endpoints (all require the service secret):
 *  POST /api/v1/workflows/invoice-processing
 *  POST /api/v1/workflows/monthly-report
 *  GET  /api/v1/workflows                  - list executions
 *  GET  /api/v1/workflows/:executionId     - status / result / interrupt
 *  POST /api/v1/workflows/:executionId/resume
 */
export const workflowsRouter = Router();

const MAX_BASE64_BYTES = 12 * 1024 * 1024; // ~12MB per file

const listQuerySchema = z.object({
  status: z.string().optional(),
  workflowType: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(200).optional(),
});

function executionDTO(execution: {
  executionId: string;
  status: string;
  workflowType: string;
  companyId: string;
  userId: string;
  invoiceIds: string[];
  interrupt: unknown;
  result: unknown;
  error: unknown;
  history: unknown;
  createdAt: Date;
  updatedAt: Date;
}) {
  return {
    executionId: execution.executionId,
    status: execution.status,
    workflowType: execution.workflowType,
    companyId: execution.companyId,
    userId: execution.userId,
    invoiceIds: execution.invoiceIds,
    interrupt: execution.interrupt ?? null,
    result: execution.result ?? null,
    error: execution.error ?? null,
    history: execution.history ?? [],
    createdAt: execution.createdAt?.toISOString?.() ?? null,
    updatedAt: execution.updatedAt?.toISOString?.() ?? null,
  };
}

workflowsRouter.post('/workflows/invoice-processing', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const input = invoiceProcessingRequestSchema.parse(req.body);
    for (const payload of input.invoices ?? []) {
      if (payload.contentBase64.length > MAX_BASE64_BYTES) {
        throw new BadRequestError(`Invoice file ${payload.fileName} exceeds ${Math.floor(MAX_BASE64_BYTES / (1024 * 1024))}MB`);
      }
    }
    const wait = req.query.wait === 'true' || (req.body as { wait?: boolean }).wait === true;
    const started = await startInvoiceProcessing(input, { wait });
    res.status(started.status === 'completed' ? 200 : 202).json(executionDTO(started.execution!));
  } catch (error) {
    next(error);
  }
});

workflowsRouter.post('/workflows/monthly-report', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const input = monthlyReportRequestSchema.parse(req.body);
    const wait = req.query.wait === 'true' || (req.body as { wait?: boolean }).wait === true;
    const started = await startMonthlyReport(input, { wait });
    res.status(started.status === 'completed' ? 200 : 202).json(executionDTO(started.execution!));
  } catch (error) {
    next(error);
  }
});

/**
 * A2 service-specific autonomous workflows:
 *  GET  /api/v1/workflows/services             - catalog of service workflow definitions
 *  POST /api/v1/workflows/service              - start a service workflow
 *  GET  /api/v1/workflows/service/:executionId - full step-by-step execution detail
 */
workflowsRouter.get('/workflows/services', (_req: Request, res: Response) => {
  res.json({ ok: true, services: listServiceWorkflows() });
});

workflowsRouter.post('/workflows/service', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const input = serviceWorkflowRequestSchema.parse(req.body);
    const wait = req.query.wait === 'true' || (req.body as { wait?: boolean }).wait === true;
    const started = await startServiceWorkflow(input, { wait });
    res.status(started.status === 'completed' ? 200 : 202).json(executionDTO(started.execution!));
  } catch (error) {
    next(error);
  }
});

workflowsRouter.get('/workflows/service/:executionId', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const companyId = requiredCompany(req);
    const detail = await getServiceExecutionDetail(req.params.executionId, companyId);
    res.json({
      ok: true,
      execution: {
        executionId: detail.executionId,
        firmId: detail.firmId,
        clientCompanyId: detail.clientCompanyId,
        userId: detail.userId,
        serviceRequestId: detail.serviceRequestId,
        serviceType: detail.serviceType,
        status: detail.status,
        plan: detail.plan,
        steps: detail.steps,
        decisions: detail.decisions,
        deliverables: detail.deliverables.map((d) => ({
          deliverableId: d.deliverableId,
          kind: d.kind,
          name: d.name,
          contentType: d.contentType,
          auditHash: d.auditHash,
          generatedAt: d.generatedAt,
        })),
        deliverablePayloads: detail.deliverables.map((d) => ({ deliverableId: d.deliverableId, payload: d.payload })),
        verification: detail.verification,
        errors: detail.errors,
        result: detail.result,
        retryCount: detail.retryCount,
        startedAt: detail.startedAt,
        completedAt: detail.completedAt,
        createdAt: detail.createdAt,
        updatedAt: detail.updatedAt,
      },
    });
  } catch (error) {
    next(error);
  }
});

workflowsRouter.get('/workflows', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const query = listQuerySchema.parse(req.query);
    const companyId = requiredCompany(req);
    const executions = await listExecutions(companyId, query);
    res.json({ ok: true, count: executions.length, executions: executions.map(executionDTO) });
  } catch (error) {
    next(error);
  }
});

function requiredCompany(req: Request): string {
  const companyId = (req.query.companyId as string) ?? (req.body?.companyId as string);
  if (!companyId) throw new BadRequestError('companyId query parameter is required');
  return companyId;
}

workflowsRouter.get('/workflows/:executionId', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const companyId = requiredCompany(req);
    const execution = await getExecution(req.params.executionId, companyId);
    res.json(executionDTO(execution));
  } catch (error) {
    next(error);
  }
});

workflowsRouter.post('/workflows/:executionId/resume', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const resume = resumeRequestSchema.parse(req.body);
    const companyId = (req.body as { companyId?: string }).companyId ?? (req.query.companyId as string);
    if (!companyId) throw new BadRequestError('companyId is required in body or query');
    const started = await resumeWorkflow(req.params.executionId, companyId, resume);
    res.json(executionDTO(started.execution!));
  } catch (error) {
    next(error);
  }
});

/**
 * POST /api/v1/invoices — store invoice documents (untrusted data: validated,
 * size-capped). Used by the backend to push uploads before processing.
 */
const createInvoicesSchema = z.object({
  companyId: z.string().min(1),
  userId: z.string().min(1),
  invoices: z.array(invoicePayloadSchema).min(1).max(50),
  externalRefs: z.array(z.string()).optional(),
});

workflowsRouter.post('/invoices', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const input = createInvoicesSchema.parse(req.body);
    for (const payload of input.invoices) {
      if (payload.contentBase64.length > MAX_BASE64_BYTES) {
        throw new BadRequestError(`Invoice file ${payload.fileName} exceeds ${Math.floor(MAX_BASE64_BYTES / (1024 * 1024))}MB`);
      }
    }
    const created = [];
    for (let i = 0; i < input.invoices.length; i += 1) {
      const doc = await createInvoiceFromPayload(input.companyId, input.invoices[i], {
        uploadedBy: input.userId,
        externalRef: input.externalRefs?.[i],
      });
      created.push({
        invoiceId: String(doc._id),
        fileName: doc.file.fileName,
        mimeType: doc.file.mimeType,
        sizeBytes: doc.file.sizeBytes,
        checksum: doc.file.checksum,
        status: doc.status,
        externalRef: doc.externalRef ?? null,
      });
    }
    res.status(201).json({ ok: true, count: created.length, invoices: created });
  } catch (error) {
    next(error);
  }
});
