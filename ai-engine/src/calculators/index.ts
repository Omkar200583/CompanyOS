import type { ServiceDomain } from '../state/graph.types.js';
import { computeCanonicalHash, type CalculatorTrace } from './types.js';
import { calculateAccountingMetrics } from './accounting.calculator.js';
import { calculateGstAndTax } from './gst-tax.calculator.js';
import { calculatePayrollRegister } from './payroll.calculator.js';
import { calculateInsuranceClaim } from './insurance.calculator.js';
import { calculateRecruitmentMetrics } from './recruitment.calculator.js';
import { calculateClientValueMetrics } from './client-value.calculator.js';

export {
  calculateAccountingMetrics,
  calculateGstAndTax,
  calculatePayrollRegister,
  calculateInsuranceClaim,
  calculateRecruitmentMetrics,
  calculateClientValueMetrics,
};
export type { CalculatorTrace };

export function runDomainCalculator(
  domain: ServiceDomain,
  payload: Record<string, unknown> = {},
): CalculatorTrace | null {
  const start = Date.now();

  if (domain === 'ACCOUNTING') {
    const { outputs, warnings } = calculateAccountingMetrics(payload as any);
    return {
      calculatorId: 'calc.accounting.v1',
      version: '1.0.0',
      domain,
      inputs: payload,
      outputs,
      warnings,
      auditHash: computeCanonicalHash({ calculatorId: 'calc.accounting.v1', inputs: payload, outputs }),
      durationMs: Date.now() - start,
    };
  }

  if (domain === 'TAX_GST') {
    const { outputs, warnings } = calculateGstAndTax(payload as any);
    return {
      calculatorId: 'calc.tax_gst.v1',
      version: '1.0.0',
      domain,
      inputs: payload,
      outputs,
      warnings,
      auditHash: computeCanonicalHash({ calculatorId: 'calc.tax_gst.v1', inputs: payload, outputs }),
      durationMs: Date.now() - start,
    };
  }

  if (domain === 'PAYROLL') {
    const { outputs, warnings } = calculatePayrollRegister(payload as any);
    return {
      calculatorId: 'calc.payroll.v1',
      version: '1.0.0',
      domain,
      inputs: payload,
      outputs,
      warnings,
      auditHash: computeCanonicalHash({ calculatorId: 'calc.payroll.v1', inputs: payload, outputs }),
      durationMs: Date.now() - start,
    };
  }

  if (domain === 'INSURANCE') {
    const { outputs, warnings } = calculateInsuranceClaim(payload as any);
    return {
      calculatorId: 'calc.insurance.v1',
      version: '1.0.0',
      domain,
      inputs: payload,
      outputs,
      warnings,
      auditHash: computeCanonicalHash({ calculatorId: 'calc.insurance.v1', inputs: payload, outputs }),
      durationMs: Date.now() - start,
    };
  }

  if (domain === 'RECRUITMENT') {
    const { outputs, warnings } = calculateRecruitmentMetrics(payload as any);
    return {
      calculatorId: 'calc.recruitment.v1',
      version: '1.0.0',
      domain,
      inputs: payload,
      outputs,
      warnings,
      auditHash: computeCanonicalHash({ calculatorId: 'calc.recruitment.v1', inputs: payload, outputs }),
      durationMs: Date.now() - start,
    };
  }

  return null;
}

