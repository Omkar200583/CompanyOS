import { ChatGroq } from '@langchain/groq';
import { SystemMessage, HumanMessage } from '@langchain/core/messages';
import type { BaseLanguageModelInput } from '@langchain/core/language_models/base';
import type { z } from 'zod';
import { env, isLLMConfigured } from '../config/env.js';
import { logger } from '../utils/logger.js';

/**
 * Central Groq LLM access.
 *
 * The AI Engine is designed to degrade gracefully: when GROQ_API_KEY is not
 * configured, every caller must fall back to deterministic implementations
 * (rule-based extraction / keyword intent parsing). The LLM is an
 * enhancement, never a hard dependency.
 */

export class LLMNotConfiguredError extends Error {
  constructor() {
    super('GROQ_API_KEY is not configured; set it in ai-engine/.env to enable LLM features');
    this.name = 'LLMNotConfiguredError';
  }
}

let cachedModel: ChatGroq | null = null;

export function getChatModel(options: { temperature?: number } = {}): ChatGroq {
  if (!isLLMConfigured()) throw new LLMNotConfiguredError();
  if (!cachedModel) {
    cachedModel = new ChatGroq({
      apiKey: env.GROQ_API_KEY,
      model: env.GROQ_MODEL,
      temperature: options.temperature ?? 0,
      maxRetries: 2,
      timeout: env.LLM_REQUEST_TIMEOUT_MS,
    });
  }
  return cachedModel;
}

/**
 * Invoke the LLM and enforce a Zod schema on the output.
 * Returns null on any failure (unconfigured, timeout, malformed output) so
 * callers can use their deterministic fallback.
 */
export async function invokeStructured<T>(
  systemPrompt: string,
  userPrompt: string,
  schema: z.ZodType<T, z.ZodTypeDef, unknown>,
): Promise<T | null> {
  if (!isLLMConfigured()) return null;
  try {
    const model = getChatModel();
    const structured = model.withStructuredOutput(schema);
    const input: BaseLanguageModelInput = [
      new SystemMessage({ content: systemPrompt }),
      new HumanMessage({ content: userPrompt }),
    ];
    const result = await structured.invoke(input);
    return result as T;
  } catch (error) {
    logger.warn({ error }, 'LLM structured invocation failed; falling back to deterministic logic');
    return null;
  }
}

/** Optional free-text completion (used for analyst notes when configured). */
export async function invokeText(systemPrompt: string, userPrompt: string): Promise<string | null> {
  if (!isLLMConfigured()) return null;
  try {
    const model = getChatModel({ temperature: 0.2 });
    const input: BaseLanguageModelInput = [
      new SystemMessage({ content: systemPrompt }),
      new HumanMessage({ content: userPrompt }),
    ];
    const result = await model.invoke(input);
    const content = result.content;
    return typeof content === 'string' ? content : content.map((c) => (`text` in c ? c.text : '')).join('');
  } catch (error) {
    logger.warn({ error }, 'LLM text invocation failed');
    return null;
  }
}
