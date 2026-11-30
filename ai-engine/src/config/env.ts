import { z } from 'zod';
import 'dotenv/config';

/**
 * Zod-validated environment configuration for the AI Engine.
 * Secrets are NEVER hard-coded; they come from process.env (.env locally).
 */
const envSchema = z.object({
  PORT: z.coerce.number().int().positive().default(8000),
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  GROQ_API_KEY: z.string().default(''),
  GROQ_MODEL: z.string().min(1).default('llama-3.3-70b-versatile'),
  MONGO_URI: z.string().min(1).default('mongodb://127.0.0.1:27017/companyos-ai'),
  AI_ENGINE_SECRET: z.string().default(''),
  BACKEND_URL: z.string().url().default('http://localhost:5000'),
  DATA_DIR: z.string().default('./data'),
  WORKFLOW_TIMEOUT_MS: z.coerce.number().int().positive().default(120_000),
  LLM_REQUEST_TIMEOUT_MS: z.coerce.number().int().positive().default(30_000),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace']).default('info'),
});

const parsed = envSchema.safeParse(process.env);
if (!parsed.success) {
  // Fail fast with a readable message before anything else starts.
  console.error('Invalid AI Engine environment configuration:', parsed.error.flatten().fieldErrors);
  process.exit(1);
}

export const env = parsed.data;

/**
 * In development/test a missing service secret falls back to a warning-level
 * default so the stack can boot; production refuses to start without one.
 */
export const serviceSecret =
  env.AI_ENGINE_SECRET ||
  (env.NODE_ENV === 'production' ? '' : 'dev-ai-engine-secret-change-me');

export function assertProductionSecret(): void {
  if (env.NODE_ENV === 'production' && !env.AI_ENGINE_SECRET) {
      console.error('AI_ENGINE_SECRET must be set when NODE_ENV=production');
    process.exit(1);
  }
}

/** True when a Groq API key is configured. Without it the engine still works via deterministic fallbacks. */
export function isLLMConfigured(): boolean {
  return env.GROQ_API_KEY.length > 0;
}

export type AppEnv = typeof env;
