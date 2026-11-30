import crypto from 'node:crypto';

/**
 * Constant-time HMAC-SHA256 hex signature verification used for Razorpay
 * checkout verification (order_id|payment_id) and webhook payloads (raw body).
 */
export function verifyHmacHex(rawBody: string, secret: string, providedHex: string): boolean {
  if (!secret || !providedHex || !rawBody) return false;
  const expectedHex = crypto.createHmac('sha256', secret).update(rawBody).digest('hex');
  const a = Buffer.from(expectedHex, 'utf8');
  const b = Buffer.from(providedHex.trim(), 'utf8');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
