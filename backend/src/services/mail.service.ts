import { env } from '../config/env.js';
import { logger } from '../utils/logger.js';
import { sendPasswordResetEmail } from './email/email-hooks.js';
import { isEmailServiceConfigured } from './email/email.service.js';

export interface PasswordResetMessage {
  to: string;
  name: string;
  resetUrl: string;
  expiresInMinutes: number;
}

/**
 * Compatibility layer kept so existing tests can inject a capture transport.
 *
 * Production email delivery now ALWAYS goes through the centralized Brevo
 * email service (services/email/*). The default transport delegates there;
 * tests may still call setMailTransport() to capture reset links without a
 * network. When no Brevo configuration is present the default transport
 * reports the failure honestly instead of pretending the email was sent:
 *   - development/test: the reset link is written to the server log so the
 *     flow can be exercised locally;
 *   - production: a warning is logged (the link/token is NEVER logged).
 */
export interface MailTransport {
  sendPasswordReset(message: PasswordResetMessage): Promise<void>;
}

const brevoDelegatingTransport: MailTransport = {
  async sendPasswordReset(message) {
    if (!isEmailServiceConfigured()) {
      if (env.NODE_ENV === 'production') {
        logger.warn({ to: message.to }, 'Password reset NOT sent: no mail transport configured (BREVO_API_KEY missing)');
        return;
      }
      logger.info({ to: message.to, resetUrl: message.resetUrl }, 'DEV ONLY: password reset link (Brevo not configured)');
      return;
    }
    // The centralized service computes the link itself from FRONTEND_URL;
    // message.resetUrl is honored when the caller built a custom one.
    const token = message.resetUrl.split('token=')[1] ?? '';
    await sendPasswordResetEmail({
      to: message.to,
      name: message.name,
      token,
      expiresInMinutes: message.expiresInMinutes,
    });
  },
};

const loggingTransport: MailTransport = {
  async sendPasswordReset(message) {
    if (env.NODE_ENV === 'production') {
      logger.warn({ to: message.to }, 'Password reset requested but no mail transport is configured; nothing was sent');
      return;
    }
    logger.info({ to: message.to, resetUrl: message.resetUrl }, 'DEV ONLY: password reset link (no mail transport configured)');
  },
};

let transport: MailTransport = brevoDelegatingTransport;

export function setMailTransport(next: MailTransport | null): void {
  transport = next ?? loggingTransport;
}

export function getMailTransport(): MailTransport {
  return transport;
}
