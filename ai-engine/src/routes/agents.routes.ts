import { Router } from 'express';
import type { Request, Response, NextFunction } from 'express';
import { executeAgentRequestSchema, agentTestRequestSchema } from '../schemas/workflow.schema.js';
import { startAgentTask } from '../services/workflow.service.js';
import { AGENT_NODE_DESCRIPTIONS } from '../graph/graph.nodes.js';
import { TOOL_NAMES } from '../tools/index.js';
import { isLLMConfigured } from '../config/env.js';
import { BadRequestError } from '../utils/errors.js';
import type { AgentName } from '../schemas/agent.schema.js';

/**
 * AI agent endpoints (all require the service secret).
 *  POST /api/v1/agents/execute  - run a task through the Manager Agent
 *  GET  /api/v1/agents/status   - registry of agents/tools/LLM state
 *  POST /api/v1/agents/test     - run one agent with a synthetic input
 */
export const agentsRouter = Router();

function executionDTO(execution: {
  executionId: string;
  status: string;
  workflowType: string;
  companyId: string;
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
    interrupt: execution.interrupt ?? null,
    result: execution.result ?? null,
    error: execution.error ?? null,
    history: execution.history ?? [],
    createdAt: execution.createdAt?.toISOString?.() ?? null,
    updatedAt: execution.updatedAt?.toISOString?.() ?? null,
  };
}

agentsRouter.post('/agents/execute', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const input = executeAgentRequestSchema.parse(req.body);
    const started = await startAgentTask(input, { wait: true });
    if (!started.execution) {
      return next(new BadRequestError('Execution failed to start'));
    }
    res.json(executionDTO(started.execution));
  } catch (error) {
    next(error);
  }
});

agentsRouter.get('/agents/status', (_req: Request, res: Response) => {
  res.json({
    ok: true,
    agents: AGENT_NODE_DESCRIPTIONS,
    tools: TOOL_NAMES,
    llm: {
      configured: isLLMConfigured(),
      note: isLLMConfigured() ? 'Groq LLM active' : 'Deterministic fallbacks active (GROQ_API_KEY not set)',
    },
  });
});

agentsRouter.post('/agents/test', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const input = agentTestRequestSchema.parse(req.body);
    if (input.agent === 'manager' && input.invoiceIds.length) {
      throw new BadRequestError('Manager agent tests do not take invoiceIds');
    }
    const started = await startAgentTask(
      {
        companyId: input.companyId,
        userId: input.userId,
        request: input.input ? `Test ${input.agent} agent with input: ${JSON.stringify(input.input)}` : `Test ${input.agent} agent`,
        agent: input.agent as AgentName,
        invoiceIds: input.invoiceIds,
      },
      { wait: true },
    );
    if (!started.execution) return next(new BadRequestError('Test execution failed to start'));
    res.json(executionDTO(started.execution));
  } catch (error) {
    next(error);
  }
});
