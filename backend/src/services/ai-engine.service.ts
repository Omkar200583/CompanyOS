import axios, { AxiosError } from 'axios';
import { env, aiEngineSecret } from '../config/env.js';
import { logger } from '../utils/logger.js';
import { BadGatewayError, NotFoundError } from '../utils/errors.js';

/**
 * Service-to-service client for the AI Engine.
 * Every request carries the shared secret; the AI Engine is never exposed
 * to public clients. Includes timeouts + bounded retries on transient errors.
 */
const client = axios.create({
  baseURL: env.AI_ENGINE_URL,
  headers: { 'x-service-secret': aiEngineSecret },
  timeout: env.AI_ENGINE_TIMEOUT_MS,
  validateStatus: undefined,
});

async function request<T>(config: {
  method: 'get' | 'post';
  url: string;
  data?: unknown;
  timeoutMs?: number;
  retries?: number;
}): Promise<T> {
  const retries = config.retries ?? 2;
  let lastError: unknown = null;
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    try {
      const response = await client.request({
        method: config.method,
        url: config.url,
        data: config.data,
        timeout: config.timeoutMs,
      });
      if (response.status >= 200 && response.status < 300) {
        return response.data as T;
      }
      // Structured engine errors: map known statuses.
      const engineMessage = (response.data as { error?: { code?: string; message?: string } })?.error;
      if (response.status === 404) {
        throw new NotFoundError(engineMessage?.message ?? 'AI Engine resource not found');
      }
      if (response.status === 401) {
        throw new BadGatewayError('AI Engine rejected the service secret');
      }
      if (response.status === 409) {
        const error = new Error(engineMessage?.message ?? 'Conflict in AI Engine') as Error & { status?: number; details?: unknown };
        error.status = 409;
        throw error;
      }
      if (response.status === 400 || response.status === 422) {
        const error = new Error(engineMessage?.message ?? 'AI Engine rejected the request') as Error & { status?: number; details?: unknown };
        error.status = response.status;
        error.details = engineMessage;
        throw error;
      }
      throw new BadGatewayError(engineMessage?.message ?? `AI Engine error (HTTP ${response.status})`);
    } catch (error) {
      const axiosErr = error as AxiosError;
      const transient =
        (axiosErr.code === 'ECONNREFUSED' || axiosErr.code === 'ETIMEDOUT' || axiosErr.code === 'ECONNRESET') ||
        (axiosErr.response?.status !== undefined && axiosErr.response.status >= 500);
      if (transient && attempt < retries) {
        const delay = 300 * 2 ** attempt;
        logger.warn({ url: config.url, attempt, delay }, 'AI Engine transient failure; retrying');
        await new Promise((r) => setTimeout(r, delay));
        continue;
      }
      if (axiosErr.code === 'ECONNREFUSED') {
        throw new BadGatewayError('AI Engine is unreachable');
      }
      throw error;
    }
    lastError = null;
  }
  throw lastError ?? new BadGatewayError('AI Engine request failed');
}

export interface EngineExecutionDTO {
  executionId: string;
  status: string;
  workflowType: string;
  companyId: string;
  invoiceIds: string[];
  interrupt: Record<string, unknown> | null;
  result: Record<string, unknown> | null;
  error: Record<string, unknown> | null;
  history: Array<Record<string, unknown>>;
  createdAt: string | null;
  updatedAt: string | null;
}

export const aiEngine = {
  async health(): Promise<Record<string, unknown>> {
    const data = await axios.get(`${env.AI_ENGINE_URL}/health`, { timeout: 8000, validateStatus: undefined });
    return data.data as Record<string, unknown>;
  },

  async createInvoices(
    companyId: string,
    userId: string,
    invoices: Array<{ fileName: string; mimeType: string; contentBase64: string; sizeBytes?: number }>,
    externalRefs?: string[],
  ): Promise<Array<{ invoiceId: string; checksum: string }>> {
    const data = await request<{ invoices: Array<{ invoiceId: string; checksum: string }> }>({
      method: 'post',
      url: '/api/v1/invoices',
      data: { companyId, userId, invoices, externalRefs },
      timeoutMs: 60_000,
    });
    return data.invoices;
  },

  async submitInvoiceProcessing(companyId: string, userId: string, invoiceIds: string[]): Promise<EngineExecutionDTO> {
    // Job-based: returns immediately (202) with the execution id.
    return request<EngineExecutionDTO>({
      method: 'post',
      url: '/api/v1/workflows/invoice-processing',
      data: { companyId, userId, invoiceIds },
      timeoutMs: 30_000,
    });
  },

  async executeAgent(
    companyId: string,
    userId: string,
    payload: {
      request: string;
      agent?: string;
      invoiceIds?: string[];
      serviceRequestId?: string;
      clientCompanyId?: string;
      serviceDomain?: string;
      domainPayload?: Record<string, unknown>;
    },
  ): Promise<EngineExecutionDTO> {
    return request<EngineExecutionDTO>({
      method: 'post',
      url: '/api/v1/agents/execute',
      data: { companyId, userId, ...payload },
    });
  },

  async monthlyReport(companyId: string, userId: string, month?: string): Promise<EngineExecutionDTO> {
    return request<EngineExecutionDTO>({
      method: 'post',
      url: '/api/v1/workflows/monthly-report?wait=true',
      data: { companyId, userId, month },
    });
  },

  /**
   * A2 service-specific autonomous workflow. Runs synchronously (wait=true)
   * so the caller can map the engine status onto the job lifecycle.
   */
  async submitServiceWorkflow(
    companyId: string,
    userId: string,
    payload: {
      serviceType: string;
      serviceRequestId?: string;
      clientCompanyId?: string;
      input?: Record<string, unknown>;
      documents?: Array<Record<string, unknown>>;
      config?: Record<string, unknown>;
    },
  ): Promise<EngineExecutionDTO> {
    return request<EngineExecutionDTO>({
      method: 'post',
      url: '/api/v1/workflows/service?wait=true',
      data: { companyId, userId, ...payload },
      timeoutMs: 120_000,
    });
  },

  async listEngineExecutions(
    companyId: string,
    filter: { status?: string; workflowType?: string; limit?: number } = {},
  ): Promise<{ ok: boolean; count: number; executions: EngineExecutionDTO[] }> {
    const params = new URLSearchParams({ companyId });
    if (filter.status) params.set('status', filter.status);
    if (filter.workflowType) params.set('workflowType', filter.workflowType);
    if (filter.limit) params.set('limit', String(filter.limit));
    return request<{ ok: boolean; count: number; executions: EngineExecutionDTO[] }>({
      method: 'get',
      url: `/api/v1/workflows?${params.toString()}`,
    });
  },

  async getServiceExecution(companyId: string, executionId: string): Promise<{ ok: boolean; execution: Record<string, unknown> }> {
    return request<{ ok: boolean; execution: Record<string, unknown> }>({
      method: 'get',
      url: `/api/v1/workflows/service/${encodeURIComponent(executionId)}?companyId=${encodeURIComponent(companyId)}`,
    });
  },

  async listServiceWorkflows(): Promise<{ ok: boolean; services: Array<Record<string, unknown>> }> {
    return request<{ ok: boolean; services: Array<Record<string, unknown>> }>({
      method: 'get',
      url: '/api/v1/workflows/services',
    });
  },

  async getExecution(companyId: string, executionId: string): Promise<EngineExecutionDTO> {
    return request<EngineExecutionDTO>({
      method: 'get',
      url: `/api/v1/workflows/${encodeURIComponent(executionId)}?companyId=${encodeURIComponent(companyId)}`,
    });
  },

  async resumeExecution(
    companyId: string,
    executionId: string,
    body: Record<string, unknown>,
  ): Promise<EngineExecutionDTO> {
    return request<EngineExecutionDTO>({
      method: 'post',
      url: `/api/v1/workflows/${encodeURIComponent(executionId)}/resume`,
      data: { companyId, ...body },
    });
  },

  async status(): Promise<Record<string, unknown>> {
    return request<Record<string, unknown>>({ method: 'get', url: '/api/v1/agents/status' });
  },
};

