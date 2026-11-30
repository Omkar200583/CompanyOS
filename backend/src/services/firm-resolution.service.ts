import { CompanyModel, slugifyFirmName, type ICompany } from '../models/company.model.js';
import { CodedError } from '../utils/errors.js';

/**
 * Secure firm resolution for PUBLIC self-registration endpoints
 * (customer sign-up, vendor sign-up, staff access requests).
 *
 * Security rules:
 *  - the caller may only attach themselves to a firm they can NAME (slug,
 *    exact case-insensitive name) or reference by id;
 *  - when no firm is specified the shortcut only applies while the
 *    deployment still has exactly ONE firm (single-firm installs keep
 *    working unchanged); with several firms the request is rejected and the
 *    caller must name their firm — this removes the old "first firm wins"
 *    behaviour which could silently attach a stranger to the wrong tenant;
 *  - error messages never enumerate other firms' records.
 */
export async function resolveFirmForSelfRegistration(firmKey?: string | null): Promise<ICompany> {
  const key = (firmKey ?? '').trim();

  if (!key) {
    const firmCount = await CompanyModel.countDocuments({ tenantType: 'firm' });
    if (firmCount === 0) {
      throw new CodedError(
        409,
        'NO_FIRM_CONFIGURED',
        'No firm is set up on CompanyOS yet. A firm administrator must register first (Admin portal → Register).',
      );
    }
    if (firmCount > 1) {
      throw new CodedError(
        400,
        'FIRM_REQUIRED',
        'Multiple firms are registered on this deployment. Enter your firm\u2019s exact name (or its slug) to register.',
      );
    }
    const only = await CompanyModel.findOne({ tenantType: 'firm' });
    if (!only) throw new CodedError(409, 'NO_FIRM_CONFIGURED', 'No firm is set up on CompanyOS yet.');
    // Lazy, non-destructive migration: give pre-A2 firms a slug when first touched.
    if (!only.slug) {
      only.slug = await assignUniqueFirmSlug(only.name);
      await only.save();
    }
    return only;
  }

  const escaped = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const firm = /^[a-f0-9]{24}$/i.test(key)
    ? await CompanyModel.findOne({ _id: key, tenantType: 'firm' })
    : await CompanyModel.findOne({
        tenantType: 'firm',
        $or: [
          { slug: key.toLowerCase() },
          { name: new RegExp(`^${escaped}$`, 'i') },
        ],
      });

  if (!firm) {
    throw new CodedError(
      404,
      'FIRM_NOT_FOUND',
      'No firm matches that name. Check the exact firm name with your firm administrator and try again.',
    );
  }
  return firm;
}

/** Assign a unique slug to a newly created firm (called from the firm-creation path). */
export async function assignUniqueFirmSlug(name: string): Promise<string> {
  const base = slugifyFirmName(name);
  let candidate = base;
  for (let i = 2; i < 50; i += 1) {
    const clash = await CompanyModel.findOne({ slug: candidate, tenantType: 'firm' }).lean();
    if (!clash) return candidate;
    candidate = `${base}-${i}`;
  }
  return `${base}-${Date.now().toString(36)}`;
}
