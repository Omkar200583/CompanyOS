import { z } from 'zod';
import 'dotenv/config';

/**
 * Zod-validated environment configuration for the Node.js backend.
 */
const envSchema = z.object({
  PORT: z.coerce.number().int().positive().default(5000),
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  MONGO_URI: z.string().min(1).default('mongodb://127.0.0.1:27017/companyos-backend'),
  DEMO_DATA_MONGO_URI: z.string().min(1).default('mongodb://127.0.0.1:27017/companyos'),
  JWT_SECRET: z.string().default(''),
  AI_ENGINE_URL: z.string().url().default('http://localhost:8000'),
  AI_ENGINE_SECRET: z.string().default(''),
  FRONTEND_URL: z.string().url().default('http://localhost:5173'),
  DATA_DIR: z.string().default('./data'),
  JWT_EXPIRES_IN: z.string().default('1d'),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace']).default('info'),
  AI_ENGINE_TIMEOUT_MS: z.coerce.number().int().positive().default(180_000),

  // --- Brevo transactional email -------------------------------------------
  /** Brevo v3 API key (x-keys-...). Empty = email service unavailable (business flows keep working). */
  BREVO_API_KEY: z.string().default(''),
  /** Verified sender address in the Brevo account (required to send). */
  BREVO_SENDER_EMAIL: z.string().default(''),
  /** Display name used for outgoing emails. */
  BREVO_SENDER_NAME: z.string().default('CompanyOS'),
  /** Override only for tests / self-hosted mocks; default is the official v3 endpoint. */
  BREVO_API_BASE_URL: z.string().url().default('https://api.brevo.com/v3'),
  /** Per-request timeout towards the Brevo API. */
  BREVO_TIMEOUT_MS: z.coerce.number().int().positive().default(15_000),
  /** Shared secret used to authenticate Brevo transactional webhooks (HMAC-SHA256 over the raw body, or ?token= in the webhook URL). */
  BREVO_WEBHOOK_SECRET: z.string().default(''),
  /** Max delivery attempts per notification before it is marked FAILED. */
  EMAIL_MAX_ATTEMPTS: z.coerce.number().int().min(1).max(10).default(3),
  /** Base delay for the exponential retry backoff (2s, 4s, 8s ...). */
  EMAIL_RETRY_BASE_DELAY_MS: z.coerce.number().int().min(0).default(2_000),

  // --- Email verification ---------------------------------------------------
  /** When true, accounts that have not verified their email cannot log in (403 EMAIL_NOT_VERIFIED). */
  EMAIL_VERIFICATION_REQUIRED: z
    .enum(['true', 'false'])
    .default('false')
    .transform((v) => v === 'true'),
  /** Verification-link lifetime in minutes. */
  EMAIL_VERIFICATION_TOKEN_TTL_MINUTES: z.coerce.number().int().positive().default(24 * 60),
  /** Minimum minutes between two verification emails for the same account. */
  EMAIL_VERIFICATION_RESEND_COOLDOWN_MINUTES: z.coerce.number().int().min(0).default(10),
});

const parsed = envSchema.safeParse(process.env);
if (!parsed.success) {
  console.error('Invalid backend environment configuration:', parsed.error.flatten().fieldErrors);
  process.exit(1);
}

export const env = parsed.data;

/** Dev/test fallback secret so the stack can boot locally; production refuses. */
export const jwtSecret = env.JWT_SECRET || (env.NODE_ENV === 'production' ? '' : 'dev-backend-jwt-secret-change-me');
export const aiEngineSecret =
  env.AI_ENGINE_SECRET || (env.NODE_ENV === 'production' ? '' : 'dev-ai-engine-secret-change-me');

export function assertProductionSecret(): void {
  const problems: string[] = [];
  if (env.NODE_ENV === 'production') {
    if (!env.JWT_SECRET || env.JWT_SECRET.length < 32) {
      problems.push('JWT_SECRET (must be at least 32 characters)');
    }
    if (!env.AI_ENGINE_SECRET || env.AI_ENGINE_SECRET.length < 32) {
      problems.push('AI_ENGINE_SECRET (must be at least 32 characters)');
    }
  }
  if (problems.length) {
    console.error(`Missing or weak required environment variables in production: ${problems.join(', ')}`);
    process.exit(1);
  }
}

export const isTest = env.NODE_ENV === 'test';
