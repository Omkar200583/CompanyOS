/**
 * Decimal-safe money helpers.
 *
 * All money is handled as INTEGER PAISE (1 rupee = 100 paise) so arithmetic
 * never suffers from IEEE-754 float drift (e.g. 0.1 + 0.2 !== 0.3).
 * Amounts persisted/displayed as decimal rupees are converted at the edge.
 */

const PAISE = 100;

/** Parse a human amount string like "₹29,500.00", "Rs 29,500", "INR 1,234.5", "75000" into paise. */
export function parseAmountToPaise(raw: string | number | null | undefined): number | null {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw)) return null;
    return Math.round(raw * PAISE);
  }
  let s = raw.trim();
  if (!s) return null;
  s = s.replace(/[\u20b9$\u20ac\u00a3]/g, '');
  s = s.replace(/\b(inr|rs\.?|rupees?|indian rupees?|usd|eur)(?=\s|\d|$)/gi, '');
  s = s.replace(/[,\s]/g, '');
  if (!/^-?\d*\.?\d+$/.test(s)) return null;
  const value = Number.parseFloat(s);
  if (!Number.isFinite(value)) return null;
  return Math.round(value * PAISE);
}

/** Convert paise back to a decimal rupee number (e.g. 2950000 -> 29500). */
export function paiseToRupees(paise: number): number {
  return paise / PAISE;
}

/** Sum paise values, ignoring null/undefined entries. */
export function sumPaise(...values: Array<number | null | undefined>): number {
  return values.reduce<number>((acc, v) => (typeof v === 'number' && Number.isFinite(v) ? acc + v : acc), 0);
}

/** Format paise as an Indian-rupee string, e.g. 2950000 -> "₹29,500.00". */
export function formatINR(paise: number): string {
  const rupees = paise / PAISE;
  const formatted = rupees.toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return `\u20b9${formatted}`;
}

/** Exact integer comparison with a small tolerance in paise (default 0 = exact). */
export function paiseEquals(a: number | null, b: number | null, tolerancePaise = 0): boolean {
  if (a === null || b === null) return false;
  return Math.abs(a - b) <= tolerancePaise;
}

/** Map decimal-rupee numbers (from extraction) into paise, safely. */
export function rupeesToPaise(rupees: number | null | undefined): number | null {
  if (rupees === null || rupees === undefined || !Number.isFinite(rupees)) return null;
  return Math.round(rupees * PAISE);
}
