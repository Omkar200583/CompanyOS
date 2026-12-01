import { env } from './env.js';

export const appConfig = {
  serviceName: 'companyos-backend',
  version: '2.0.0',
  port: env.PORT,
  aiEngineUrl: env.AI_ENGINE_URL,
  frontendUrl: env.FRONTEND_URL,
  highRiskApprovalThresholdPaise: 2_500_000, // INR 25,000
  supportedDomains: [
    'ACCOUNTING',
    'BOOKKEEPING',
    'TAX',
    'GST_COMPLIANCE',
    'INSURANCE',
    'RECRUITMENT',
    'CUSTOMER_SUPPORT',
    'PAYROLL_HR',
    'VENDOR_MANAGEMENT',
    'FINANCIAL_ADVISORY',
  ] as const,
};
