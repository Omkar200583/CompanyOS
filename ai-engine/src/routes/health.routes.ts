import { Router } from 'express';
import type { Request, Response } from 'express';
import { env, isLLMConfigured } from '../config/env.js';
import { isDatabaseReady } from '../services/database.service.js';
import { AGENT_NODE_DESCRIPTIONS } from '../graph/graph.nodes.js';
import { TOOL_NAMES } from '../tools/index.js';

/** GET /health — unauthenticated liveness/readiness probe. */
export const healthRouter = Router();

healthRouter.get('/health', (_req: Request, res: Response) => {
  res.json({
    status: 'ok',
    service: 'companyos-ai-engine',
    version: '1.0.0',
    env: env.NODE_ENV,
    uptimeSeconds: Math.round(process.uptime()),
    dependencies: {
      mongodb: isDatabaseReady() ? 'connected' : 'disconnected',
      groqLLM: isLLMConfigured() ? 'configured' : 'not-configured (deterministic fallbacks active)',
      checkpointBackend: isDatabaseReady() ? 'mongodb-checkpoint' : 'in-memory',
    },
    agents: AGENT_NODE_DESCRIPTIONS.length,
    tools: TOOL_NAMES.length,
  });
});
