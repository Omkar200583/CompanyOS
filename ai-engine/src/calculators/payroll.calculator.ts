import { round2 } from './types.js';

export interface EmployeePayrollInput {
  employeeId: string;
  employeeName: string;
  monthlyCtcRupees: number;
  basicPercent?: number;
  hraPercentOfBasic?: number;
  overtimeHours?: number;
  overtimeHourlyRateRupees?: number;
  leaveEncashmentDays?: number;
  applyEpf?: boolean;
  applyEsi?: boolean;
  professionalTaxRupees?: number;
  tdsMonthlyRupees?: number;
}

export interface PayrollCalculatorInput {
  payPeriod?: string;
  employees?: EmployeePayrollInput[];
}

export function calculatePayrollRegister(input: PayrollCalculatorInput) {
  const warnings: string[] = [];
  const employees = input.employees ?? [];

  const breakdown = employees.map((emp) => {
    const ctc = round2(emp.monthlyCtcRupees ?? 0);
    const basicPct = Number(emp.basicPercent ?? 50);
    const hraPct = Number(emp.hraPercentOfBasic ?? 40);

    const basicRupees = round2((ctc * basicPct) / 100);
    const hraRupees = round2((basicRupees * hraPct) / 100);
    const overtimeRupees = round2(Number(emp.overtimeHours ?? 0) * Number(emp.overtimeHourlyRateRupees ?? 0));
    const dailyBasic = basicRupees / 30;
    const leaveEncashmentRupees = round2(Number(emp.leaveEncashmentDays ?? 0) * dailyBasic);
    const specialAllowanceRupees = round2(Math.max(0, ctc - basicRupees - hraRupees));

    const grossEarningsRupees = round2(
      basicRupees + hraRupees + specialAllowanceRupees + overtimeRupees + leaveEncashmentRupees,
    );

    const epfWage = Math.min(basicRupees, 15000);
    const employeeEpfRupees = emp.applyEpf !== false ? round2(epfWage * 0.12) : 0;
    const employerEpfRupees = emp.applyEpf !== false ? round2(epfWage * 0.12) : 0;

    const esiApplicable = emp.applyEsi !== false && grossEarningsRupees <= 21000;
    const employeeEsiRupees = esiApplicable ? round2(grossEarningsRupees * 0.0075) : 0;
    const employerEsiRupees = esiApplicable ? round2(grossEarningsRupees * 0.0325) : 0;

    const professionalTaxRupees = round2(emp.professionalTaxRupees ?? (grossEarningsRupees > 15000 ? 200 : 0));
    const tdsMonthlyRupees = round2(emp.tdsMonthlyRupees ?? 0);

    const totalDeductionsRupees = round2(
      employeeEpfRupees + employeeEsiRupees + professionalTaxRupees + tdsMonthlyRupees,
    );
    const netPayRupees = round2(Math.max(0, grossEarningsRupees - totalDeductionsRupees));

    if (ctc <= 0) {
      warnings.push(`Employee ${emp.employeeName} (${emp.employeeId}) has zero or negative monthly CTC`);
    }

    return {
      employeeId: emp.employeeId,
      employeeName: emp.employeeName,
      basicRupees,
      hraRupees,
      specialAllowanceRupees,
      overtimeRupees,
      leaveEncashmentRupees,
      grossEarningsRupees,
      employeeEpfRupees,
      employerEpfRupees,
      employeeEsiRupees,
      employerEsiRupees,
      professionalTaxRupees,
      tdsMonthlyRupees,
      totalDeductionsRupees,
      netPayRupees,
    };
  });

  const totals = {
    employeeCount: breakdown.length,
    totalGrossEarningsRupees: round2(breakdown.reduce((s, r) => s + r.grossEarningsRupees, 0)),
    totalEmployeeEpfRupees: round2(breakdown.reduce((s, r) => s + r.employeeEpfRupees, 0)),
    totalEmployerEpfRupees: round2(breakdown.reduce((s, r) => s + r.employerEpfRupees, 0)),
    totalEmployeeEsiRupees: round2(breakdown.reduce((s, r) => s + r.employeeEsiRupees, 0)),
    totalEmployerEsiRupees: round2(breakdown.reduce((s, r) => s + r.employerEsiRupees, 0)),
    totalProfessionalTaxRupees: round2(breakdown.reduce((s, r) => s + r.professionalTaxRupees, 0)),
    totalTdsRupees: round2(breakdown.reduce((s, r) => s + r.tdsMonthlyRupees, 0)),
    totalDeductionsRupees: round2(breakdown.reduce((s, r) => s + r.totalDeductionsRupees, 0)),
    totalNetPayoutRupees: round2(breakdown.reduce((s, r) => s + r.netPayRupees, 0)),
  };

  return {
    outputs: {
      payPeriod: input.payPeriod ?? null,
      totals,
      employees: breakdown,
    },
    warnings,
  };
}
