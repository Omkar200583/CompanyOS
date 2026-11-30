import { describe, it, expect } from 'vitest';
import {
  canUpload,
  canDecide,
  canSee,
  vendorStats,
  exceptionsList,
  activePolicyRules,
  money0,
  monthLabel,
} from '../src/format.js';

describe('Frontend domain helpers & RBAC rules (src/format.js)', () => {
  it('enforces role-based UI permissions consistently with backend RBAC', () => {
    expect(canUpload('admin')).toBe(true);
    expect(canUpload('manager')).toBe(true);
    expect(canUpload('accountant')).toBe(true);
    expect(canUpload('viewer')).toBe(false);

    expect(canDecide('admin')).toBe(true);
    expect(canDecide('manager')).toBe(true);
    expect(canDecide('accountant')).toBe(false);
    expect(canDecide('viewer')).toBe(false);

    expect(canSee('team', 'admin')).toBe(true);
    expect(canSee('team', 'manager')).toBe(false);
    expect(canSee('audit', 'manager')).toBe(true);
    expect(canSee('audit', 'accountant')).toBe(false);
    expect(canSee('overview', 'viewer')).toBe(true);
  });

  it('aggregates vendor spend and flags duplicates/invalid invoices', () => {
    const invoices = [
      { id: '1', vendorName: 'Acme Corp', invoiceNumber: 'INV-1', status: 'approved', grandTotal: 40000 },
      { id: '2', vendorName: 'Acme Corp', invoiceNumber: 'INV-2', status: 'pending_approval', grandTotal: 80000 },
      { id: '3', vendorName: 'Acme Corp', invoiceNumber: 'INV-1', status: 'duplicate', grandTotal: 40000 },
    ];
    const stats = vendorStats(invoices);
    expect(stats).toHaveLength(1);
    expect(stats[0].approved).toBe(40000);
    expect(stats[0].open).toBe(80000);
    expect(stats[0].flags).toHaveLength(1);
  });

  it('builds exception items and resolves active policy rules', () => {
    const rules = activePolicyRules([
      { active: false, rules: { approvalThresholdRupees: 99000 } },
      { active: true, rules: { approvalThresholdRupees: 50000, duplicateWindowDays: 30 } },
    ]);
    expect(rules.approvalThresholdRupees).toBe(50000);

    const ex = exceptionsList(
      [
        { id: 'a', status: 'pending_approval', grandTotal: 75000 },
        { id: 'b', status: 'invalid' },
        { id: 'c', status: 'approved', grandTotal: 10000 },
      ],
      rules
    );
    expect(ex).toHaveLength(2);
    expect(money0(50000)).toContain('50,000');
    expect(monthLabel('2026-11')).toBe('Nov');
  });
});
