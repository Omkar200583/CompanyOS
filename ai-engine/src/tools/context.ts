import { logger } from '../utils/logger.js';

/**
 * Per-execution tool context. Tools are created via factories bound to a
 * tenant (companyId), an actor (userId) and an execution — company-level
 * authorization is enforced inside every tool.
 */
export interface ToolContext {
  companyId: string;
  userId: string;
  executionId: string | null;
}

/** Uniform structured error envelope for tools; never throws across the graph. */
export function toolError(toolName: string, error: unknown): { ok: false; error: { code: string; message: string } } {
  const message = error instanceof Error ? error.message : String(error);
  logger.warn({ tool: toolName, error: message }, 'Tool execution failed');
  return { ok: false, error: { code: 'TOOL_ERROR', message } };
}
