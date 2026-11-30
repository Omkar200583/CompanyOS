import { api } from '../api.js';

/**
 * CompanyOS service departments. The backend catalog (`GET /services/catalog`)
 * returns live services with `serviceDomain` codes; the ten business verticals
 * below are the canonical departments of the platform. Codes align with the
 * backend's service domain vocabulary where one exists (ACCOUNTING, TAX,
 * GST_COMPLIANCE, PAYROLL_HR, INSURANCE, RECRUITMENT, CUSTOMER_SUPPORT,
 * VENDOR_MANAGEMENT, FINANCIAL_ADVISORY, CLIENT_MANAGEMENT).
 */
export const DEPARTMENTS = [
  {
    code: 'ACCOUNTING',
    name: 'Accounting & Bookkeeping',
    blurb: 'Ledger maintenance, monthly book close, bank reconciliation and MIS reports.',
    typical: ['Monthly bookkeeping', 'Bank reconciliation', 'Ledger scrutiny & close'],
  },
  {
    code: 'TAX',
    name: 'Tax Preparation',
    blurb: 'Income tax returns, advance tax computation and capital gains statements.',
    typical: ['ITR preparation', 'Advance tax working', 'TDS returns'],
  },
  {
    code: 'GST_COMPLIANCE',
    name: 'GST & Compliance',
    blurb: 'GSTR-1/3B filing, 2B reconciliation, input tax credit and notices.',
    typical: ['GSTR-1 & 3B filing', 'GSTR-2B reconciliation', 'GST notice replies'],
  },
  {
    code: 'PAYROLL_HR',
    name: 'Payroll & HR',
    blurb: 'Payroll runs, PF/ESI challans, statutory registers and HR compliance.',
    typical: ['Monthly payroll processing', 'PF & ESI filings', 'HR policy compliance'],
  },
  {
    code: 'INSURANCE',
    name: 'Insurance Claims',
    blurb: 'Claim documentation, filing, follow-up and settlement tracking.',
    typical: ['Claim preparation', 'Insurer follow-up', 'Settlement review'],
  },
  {
    code: 'RECRUITMENT',
    name: 'Recruitment & Hiring',
    blurb: 'Sourcing, screening, interview orchestration and offer management.',
    typical: ['Role onboarding', 'Candidate screening', 'Offer & joining'],
  },
  {
    code: 'CUSTOMER_SUPPORT',
    name: 'Customer Support',
    blurb: 'Ticket triage, SLA-bound responses and escalation management.',
    typical: ['Ticket queue', 'SLA responses', 'Escalation desk'],
  },
  {
    code: 'VENDOR_MANAGEMENT',
    name: 'Vendor Management',
    blurb: 'Vendor onboarding, agreements, spend analysis and performance scoring.',
    typical: ['Vendor onboarding', 'Agreement tracking', 'Spend analytics'],
  },
  {
    code: 'FINANCIAL_ADVISORY',
    name: 'Financial Advisory',
    blurb: 'Budgeting, cash-flow planning, unit economics and board reporting.',
    typical: ['Annual budget', 'Cash-flow forecast', 'Board pack'],
  },
  {
    code: 'CLIENT_MANAGEMENT',
    name: 'Client Management',
    blurb: 'Engagement health, renewals, retention plays and satisfaction tracking.',
    typical: ['Engagement reviews', 'Renewal pipeline', 'Health scores'],
  },
];

export const DEPARTMENT_BY_CODE = Object.fromEntries(DEPARTMENTS.map((d) => [d.code, d]));

/**
 * Backend service-domain codes seen in the wild (DepartmentCasesPanel used
 * FINANCE_ACCOUNTING, TAX_OPERATIONS, LEGAL_COMPLIANCE, RECRUITMENT_HR,
 * CUSTOMER_SUPPORT, BUSINESS_OPERATIONS, FINANCE) mapped to the canonical
 * ten departments.
 */
export const DEPARTMENT_ALIASES = {
  FINANCE_ACCOUNTING: 'ACCOUNTING',
  ACCOUNTS: 'ACCOUNTING',
  BOOKKEEPING: 'ACCOUNTING',
  TAX_OPERATIONS: 'TAX',
  INCOME_TAX: 'TAX',
  LEGAL_COMPLIANCE: 'GST_COMPLIANCE',
  COMPLIANCE: 'GST_COMPLIANCE',
  GST: 'GST_COMPLIANCE',
  PAYROLL: 'PAYROLL_HR',
  HR: 'PAYROLL_HR',
  RECRUITMENT_HR: 'RECRUITMENT',
  HIRING: 'RECRUITMENT',
  SUPPORT: 'CUSTOMER_SUPPORT',
  CUSTOMER_SERVICE: 'CUSTOMER_SUPPORT',
  VENDOR: 'VENDOR_MANAGEMENT',
  VENDORS: 'VENDOR_MANAGEMENT',
  BUSINESS_OPERATIONS: 'FINANCIAL_ADVISORY',
  FINANCE: 'FINANCIAL_ADVISORY',
  ADVISORY: 'FINANCIAL_ADVISORY',
  CLIENT: 'CLIENT_MANAGEMENT',
  CUSTOMER_SUCCESS: 'CLIENT_MANAGEMENT',
  CRM: 'CLIENT_MANAGEMENT',
};

function canonicalCode(raw) {
  const code = String(raw || '').toUpperCase().trim().replace(/[\s-]+/g, '_');
  if (DEPARTMENT_BY_CODE[code]) return code;
  return DEPARTMENT_ALIASES[code] || null;
}

/** Department display name for any backend domain code (falls back to the raw code). */
export function departmentLabel(code) {
  if (!code) return '—';
  const canon = canonicalCode(code);
  return canon ? DEPARTMENT_BY_CODE[canon].name : code;
}

/** Live catalog grouped by department, merging backend services into the ten verticals. */
export function groupCatalogByDepartment(services) {
  const groups = DEPARTMENTS.map((d) => ({ ...d, services: [] }));
  const byCode = Object.fromEntries(groups.map((g) => [g.code, g]));
  (services || []).forEach((svc) => {
    const code = canonicalCode(svc.serviceDomain || svc.domain) || 'FINANCIAL_ADVISORY';
    byCode[code].services.push(svc);
  });
  return groups;
}

export const departmentsApi = {
  /** Live catalog from the backend (same endpoint the client portal uses). */
  listServices: () => api('/services/catalog').then((r) => r.services || []),
  /** Department case/workflow records. `department` is a domain code or omitted for all. */
  listCases: (department) =>
    api('/departments' + (department ? '?department=' + encodeURIComponent(department) : '')).then(
      (r) => r.cases || r.items || [],
    ),
  createCase: (body) => api('/departments/cases', { method: 'POST', body }),
  resolveCase: (caseId, decision, resolutionNotes) =>
    api('/departments/cases/' + encodeURIComponent(caseId) + '/resolve', {
      method: 'PATCH',
      body: { decision, resolutionNotes },
    }),
};
