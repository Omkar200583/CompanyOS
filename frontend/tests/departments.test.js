import { describe, it, expect } from 'vitest';

/**
 * Departments model: the ten CompanyOS service verticals, backend domain
 * code normalization, and catalog grouping.
 */
import {
  DEPARTMENTS,
  DEPARTMENT_BY_CODE,
  departmentLabel,
  groupCatalogByDepartment,
} from '../src/services/departments.service.js';

describe('departments service', () => {
  it('defines exactly the ten required departments with stable codes', () => {
    expect(DEPARTMENTS).toHaveLength(10);
    expect(DEPARTMENTS.map((d) => d.name)).toEqual([
      'Accounting & Bookkeeping',
      'Tax Preparation',
      'GST & Compliance',
      'Payroll & HR',
      'Insurance Claims',
      'Recruitment & Hiring',
      'Customer Support',
      'Vendor Management',
      'Financial Advisory',
      'Client Management',
    ]);
    expect(DEPARTMENT_BY_CODE.GST_COMPLIANCE.name).toBe('GST & Compliance');
  });

  it('maps legacy backend domain codes to the canonical departments', () => {
    expect(departmentLabel('FINANCE_ACCOUNTING')).toBe('Accounting & Bookkeeping');
    expect(departmentLabel('TAX_OPERATIONS')).toBe('Tax Preparation');
    expect(departmentLabel('LEGAL_COMPLIANCE')).toBe('GST & Compliance');
    expect(departmentLabel('RECRUITMENT_HR')).toBe('Recruitment & Hiring');
    expect(departmentLabel('BUSINESS_OPERATIONS')).toBe('Financial Advisory');
    expect(departmentLabel('unknown_code')).toBe('unknown_code');
  });

  it('groups a live catalog into the ten departments', () => {
    const groups = groupCatalogByDepartment([
      { id: 's1', name: 'Monthly bookkeeping', serviceDomain: 'ACCOUNTING' },
      { id: 's2', name: 'GSTR-3B filing', serviceDomain: 'TAX_OPERATIONS' },
      { id: 's3', name: 'Payroll run', serviceDomain: 'PAYROLL_HR' },
      { id: 's4', name: 'Claims desk', serviceDomain: 'INSURANCE' },
    ]);
    expect(groups).toHaveLength(10);
    const accounting = groups.find((g) => g.code === 'ACCOUNTING');
    const tax = groups.find((g) => g.code === 'TAX');
    expect(accounting.services).toHaveLength(1);
    expect(tax.services[0].name).toBe('GSTR-3B filing');
    const empty = groups.filter((g) => g.services.length === 0);
    expect(empty).toHaveLength(6);
  });

  it('places uncatalogued domains into an explicit bucket instead of dropping them', () => {
    const groups = groupCatalogByDepartment([
      { id: 's9', name: 'Odd vertical', serviceDomain: 'SPACE_MINING' },
    ]);
    const total = groups.reduce((n, g) => n + g.services.length, 0);
    expect(total).toBe(1);
  });
});

describe('role model (modules/roles.js)', () => {
  it('maps backend roles to the five personas and their workspace homes', async () => {
    const { personaFor, homeFor, canAccessWorkspace } = await import('../src/modules/roles.js');
    expect(personaFor({ role: 'admin' }).key).toBe('ADMIN');
    expect(personaFor({ role: 'manager' }).key).toBe('MANAGER');
    expect(personaFor({ role: 'accountant' }).key).toBe('EMPLOYEE');
    expect(personaFor({ role: 'reviewer' }).key).toBe('EMPLOYEE');
    expect(personaFor({ role: 'CLIENT_ADMIN' }).key).toBe('CUSTOMER');
    expect(personaFor({ role: 'CLIENT_USER' }).key).toBe('CUSTOMER');
    expect(personaFor({ role: 'vendor' }).key).toBe('VENDOR');
    expect(personaFor({ role: 'viewer' })).toBeNull();

    expect(homeFor({ role: 'CLIENT_ADMIN' })).toBe('/user/dashboard');
    expect(homeFor({ role: 'admin' })).toBe('/admin/dashboard');
    expect(homeFor({ role: 'accountant' })).toBe('/employee/dashboard');
    expect(homeFor({ role: 'manager' })).toBe('/manager/dashboard');
    expect(homeFor({ role: 'vendor' })).toBe('/vendor/dashboard');
    expect(homeFor({ role: 'viewer' })).toBe('/app/overview');

    expect(canAccessWorkspace('/app/workspace/admin', { role: 'admin' })).toBe(true);
    expect(canAccessWorkspace('/app/workspace/admin', { role: 'accountant' })).toBe(false);
    expect(canAccessWorkspace('/app/workspace/customer', { role: 'CLIENT_USER' })).toBe(true);
    expect(canAccessWorkspace('/app/workspace/vendor', { role: 'CLIENT_USER' })).toBe(false);
    // Non-workspace routes are not gated here.
    expect(canAccessWorkspace('/app/overview', { role: 'viewer' })).toBe(true);
  });

  it('enforces strict role-app access for the five independent applications', async () => {
    const { canAccessRoleApp, ROLE_APPS } = await import('../src/modules/roles.js');
    expect(canAccessRoleApp('admin', { role: 'admin' })).toBe(true);
    expect(canAccessRoleApp('admin', { role: 'manager' })).toBe(false);
    expect(canAccessRoleApp('user', { role: 'CLIENT_ADMIN' })).toBe(true);
    expect(canAccessRoleApp('user', { role: 'admin' })).toBe(false);
    expect(canAccessRoleApp('employee', { role: 'accountant' })).toBe(true);
    expect(canAccessRoleApp('employee', { role: 'reviewer' })).toBe(true);
    expect(canAccessRoleApp('employee', { role: 'manager' })).toBe(false);
    expect(canAccessRoleApp('manager', { role: 'manager' })).toBe(true);
    expect(canAccessRoleApp('manager', { role: 'admin' })).toBe(false);
    expect(canAccessRoleApp('vendor', { role: 'vendor' })).toBe(true);
    expect(canAccessRoleApp('vendor', { role: 'CLIENT_USER' })).toBe(false);
    expect(Object.keys(ROLE_APPS).sort()).toEqual(['admin', 'employee', 'manager', 'user', 'vendor']);
  });
});
