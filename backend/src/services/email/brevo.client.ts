import axios, { AxiosError } from 'axios';
import { env } from '../../config/env.js';
import { logger } from '../../utils/logger.js';

/**
 * Thin server-side client for the Brevo v3 transactional email API
 * (POST {base}/smtp/email). The API key never leaves the backend process:
 * the browser only ever talks to this Express server, which relays to Brevo.
 */

export interface BrevoEmailAddress {
  email: string;
  name?: string;
}

export interface BrevoSendPayload {
  sender: BrevoEmailAddress;
  to: BrevoEmailAddress[];
  subject: string;
  htmlContent: string;
  textContent: string;
  replyTo?: BrevoEmailAddress;
  headers?: Record<string, string>;
  tags?: string[];
}

export interface BrevoSendResult {
  /** Brevo's message id — the correlation id used by transactional webhooks. */
  messageId: string;
  statusCode: number;
}

/** Classification used to decide whether a failed send may be retried. */
export type BrevoErrorKind = 'RETRYABLE' | 'NON_RETRYABLE' | 'NETWORK';

export class BrevoApiError extends Error {
  readonly kind: BrevoErrorKind;
  readonly statusCode: number | null;
  readonly providerCode: string | null;

  constructor(message: string, kind: BrevoErrorKind, statusCode: number | null, providerCode: string | null = null) {
    super(message);
    this.name = 'BrevoApiError';
    this.kind = kind;
    this.statusCode = statusCode;
    this.providerCode = providerCode;
  }
}

export function isBrevoConfigured(): boolean {
  return Boolean(env.BREVO_API_KEY && env.BREVO_SENDER_EMAIL);
}

/** Configuration problems reported to the operator (never includes the key value). */
export function brevoConfigProblems(): string[] {
  const problems: string[] = [];
  if (!env.BREVO_API_KEY) problems.push('BREVO_API_KEY is not set');
  if (!env.BREVO_SENDER_EMAIL) problems.push('BREVO_SENDER_EMAIL is not set');
  return problems;
}

/**
 * Sends one transactional email through the Brevo API.
 * Retriable failures (network errors, 429 rate limiting, 5xx) are classified
 * RETRYABLE so the caller can schedule a bounded backoff; 4xx validation /
 * auth errors are NON_RETRYABLE.
 */
export async function sendViaBrevo(payload: BrevoSendPayload): Promise<BrevoSendResult> {
  const url = `${env.BREVO_API_BASE_URL.replace(/\/+$/, '')}/smtp/email`;

  let response;
  try {
    response = await axios.post(url, payload, {
      headers: {
        'api-key': env.BREVO_API_KEY,
        'content-type': 'application/json',
        accept: 'application/json',
      },
      timeout: env.BREVO_TIMEOUT_MS,
      validateStatus: () => true, // classify non-2xx ourselves
    });
  } catch (error) {
    // axios throws only for transport-level failures here (timeout, DNS, ECONNREFUSED)
    const err = error as AxiosError;
    const reason = err.code || err.message || 'network error';
    logger.warn({ reason, url }, 'Brevo API request failed at transport level');
    throw new BrevoApiError(`Brevo API unreachable: ${reason}`, 'NETWORK', null);
  }

  if (response.status >= 200 && response.status < 300) {
    const messageId =
      // Brevo returns { "messageId": "<...>" } on 201
      (typeof response.data?.messageId === 'string' ? response.data.messageId : null) ??
      `brevo-${response.status}-${Date.now()}`;
    return { messageId, statusCode: response.status };
  }

  const body = response.data as { message?: string; code?: string } | string | undefined;
  const message = typeof body === 'string' ? body : body?.message || JSON.stringify(body ?? {});
  const providerCode = typeof body === 'object' && body && 'code' in body ? String((body as { code?: string }).code) : null;
  const retryable = response.status === 429 || response.status >= 500;
  const kind: BrevoErrorKind = retryable ? 'RETRYABLE' : 'NON_RETRYABLE';
  logger.warn({ statusCode: response.status, providerCode, kind }, 'Brevo API rejected an email');
  throw new BrevoApiError(`Brevo API error ${response.status}: ${message}`, kind, response.status, providerCode);
}
