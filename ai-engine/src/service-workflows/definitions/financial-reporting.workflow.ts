import type { ServiceWorkflowDefinition, ServiceStepContext, ServiceStepResult } from '../types.js';
import { getInvoicesByIds, listCompanyInvoices } from '../../services/invoice.service.js';
import { paiseToRupees, rupeesToPaise, sumPaise } from '../../utils/money.js';

/**
 * SERVICE 7 — FINANCIAL REPORTING
 * Report Request → Data Retrieval → Data Validation → Financial Calculations →
 * Metric Verification → Report Generation → Export → Delivery.
 *
 * ALL arithmetic is deterministic integer-paise code (never LLM output).
 * Data comes from the engine's own invoice store (tenant-scoped) or from a
 * provided dataset — the report states which source was used.
 */

interface ReportDatasetRow {
  date?: string | null;
  vendorName?: string | null;
  description?: string | null;
  totalRupees?: number | string | null;
  taxRupees?: number | string | null;
  status?: string | null;
}

const REPORT_TYPES = ['invoice_summary', 'expenses', 'vendor_summary', 'monthly', 'trial_balance'] as const;
type ReportType = (typeof REPORT_TYPES)[number];

const INCLUDED_STATUSES = new Set(['extracted', 'verified', 'pending_approval', 'approved']);

function datasetRows(ctx: ServiceStepContext): ReportDatasetRow[] {
  const rows = ctx.input.dataset;
  if (!Array.isArray(rows)) return [];
  return rows.filter((r): r is ReportDatasetRow => Boolean(r) && typeof r === 'object');
}

function paise(rowValue: number | string | null | undefined): number {
  return rupeesToPaise(typeof rowValue === 'number' ? rowValue : Number.parseFloat(String(rowValue ?? 0))) ?? 0;
}

export const financialReportingWorkflow: ServiceWorkflowDefinition = {
  serviceType: 'financial_reporting',
  domain: 'ACCOUNTING',
  label: 'Financial Reporting',
  description: 'Financial reporting: tenant-scoped data retrieval, validation, deterministic calculations, metric verification, structured report and exports.',
  requiredInputFields: ['reportType'],
  requiredDocumentTypes: [],
  requiresHumanSignOff: false,

  steps: [
    {
      id: 'data_retrieval',
      label: 'Data Retrieval',
      agent: 'finance',
      description: 'Retrieve tenant-scoped financial records (engine invoice store or provided dataset).',
      async run(ctx): Promise<ServiceStepResult> {
        const reportType = String(ctx.input.reportType ?? 'invoice_summary');
        if (!REPORT_TYPES.includes(reportType as ReportType)) {
          return {
            status: 'awaiting_decision',
            summary: 'Unknown report type — clarification requested.',
            output: { reportType, supported: REPORT_TYPES },
            decision: {
              code: 'clarification',
              title: 'Report type not supported',
              message: `reportType "${reportType}" is not one of the supported types [${REPORT_TYPES.join(', ')}]. Choose a supported type or skip.`,
              items: [{ field: 'reportType', source: 'input' }],
              blocking: true,
            },
          };
        }
        const rows = datasetRows(ctx);
        if (rows.length > 0) {
          return {
            status: 'completed',
            summary: `Using client-provided dataset (${rows.length} row(s)); source=provided_dataset.`,
            output: { source: 'provided_dataset', rowCount: rows.length, reportType },
          };
        }
        const invoiceIds = Array.isArray(ctx.input.invoiceIds) ? ctx.input.invoiceIds.map(String) : [];
        let records: Array<Record<string, unknown>>;
        if (invoiceIds.length > 0) {
          const found = await getInvoicesByIds(ctx.companyId, invoiceIds);
          if (found.length !== invoiceIds.length) {
            return {
              status: 'awaiting_decision',
              summary: 'Some invoice ids do not exist in this company scope — clarification requested.',
              output: { requested: invoiceIds.length, found: found.length },
              decision: {
                code: 'clarification',
                title: 'Invoice ids not found',
                message: `${invoiceIds.length - found.length} of the requested invoice id(s) do not exist in this company scope. Verify the ids (tenant-isolated data cannot leak across companies) or skip.`,
                items: invoiceIds.filter((id) => !found.some((f) => String(f._id) === id)).map((id) => ({ field: `invoiceId:${id}`, source: 'input' })),
                blocking: true,
              },
            };
          }
          records = found.map((inv) => ({ ...inv.toObject() }));
        } else {
          const all = await listCompanyInvoices(ctx.companyId);
          const month = typeof ctx.input.month === 'string' ? ctx.input.month : null;
          records = (month ? all.filter((inv) => (inv.invoiceDate ?? '').slice(0, 7) === month) : all).map((inv) => ({ ...inv.toObject() }));
        }
        return {
          status: 'completed',
          summary: `Retrieved ${records.length} invoice record(s) from the engine store (tenant ${ctx.companyId}); source=engine_invoice_store.`,
          output: { source: 'engine_invoice_store', rowCount: records.length, reportType, month: ctx.input.month ?? null },
        };
      },
    },
    {
      id: 'data_validation',
      label: 'Data Validation',
      agent: 'verification',
      description: 'Validate row completeness, numeric fields and date formats; drop invalid rows with reasons.',
      async run(ctx): Promise<ServiceStepResult> {
        const retrieval = ctx.stepOutputs.data_retrieval?.output as { source?: string; reportType?: ReportType } | undefined;
        const rows = retrieval?.source === 'provided_dataset' ? datasetRows(ctx).map((r) => ({
          vendorName: r.vendorName ?? null,
          grandTotal: r.totalRupees ?? null,
          taxTotal: r.taxRupees ?? null,
          invoiceDate: r.date ?? null,
          status: r.status ?? 'extracted',
        })) : (await listCompanyInvoices(ctx.companyId)).map((inv) => ({
          vendorName: inv.vendorName ?? null,
          grandTotal: inv.grandTotal ?? null,
          taxTotal: inv.totalTax ?? null,
          invoiceDate: inv.invoiceDate ?? null,
          status: inv.status,
        }));

        const invalidRows: Array<{ index: number; reason: string }> = [];
        const validRows: Array<{ vendorName: string; grandTotalPaise: number; taxPaise: number; date: string | null; status: string }> = [];
        rows.forEach((row, index) => {
          const total = paise(row.grandTotal as number | string | null);
          if (total <= 0) {
            invalidRows.push({ index, reason: `Missing or non-positive grand total (${row.grandTotal ?? 'none'})` });
            return;
          }
          const tax = paise(row.taxTotal as number | string | null);
          if (tax > total) {
            invalidRows.push({ index, reason: `Tax (${tax}p) exceeds grand total (${total}p)` });
            return;
          }
          validRows.push({
            vendorName: (row.vendorName ?? 'Unknown vendor').trim(),
            grandTotalPaise: total,
            taxPaise: tax,
            date: (row.invoiceDate as string | null)?.slice(0, 10) ?? null,
            status: String(row.status ?? 'extracted'),
          });
        });

        return {
          status: 'completed',
          summary: `Validated ${rows.length} row(s): ${validRows.length} valid, ${invalidRows.length} excluded.`,
          output: { validRows, invalidRows, rowCount: rows.length },
        };
      },
    },
    {
      id: 'financial_calculations',
      label: 'Financial Calculations (deterministic)',
      agent: 'finance',
      description: 'Compute totals, tax totals, vendor rollups and monthly breakdowns in integer paise.',
      async run(ctx): Promise<ServiceStepResult> {
        const validation = ctx.stepOutputs.data_validation?.output as {
          validRows?: Array<{ vendorName: string; grandTotalPaise: number; taxPaise: number; date: string | null; status: string }>;
        } | undefined;
        const rows = (validation?.validRows ?? []).filter((r) => INCLUDED_STATUSES.has(r.status));
        const excluded = (validation?.validRows ?? []).filter((r) => !INCLUDED_STATUSES.has(r.status)).length;

        const grandTotalPaise = sumPaise(...rows.map((r) => r.grandTotalPaise));
        const taxTotalPaise = sumPaise(...rows.map((r) => r.taxPaise));
        const netPaise = grandTotalPaise - taxTotalPaise;

        const vendorMap = new Map<string, { count: number; totalPaise: number; taxPaise: number }>();
        const monthMap = new Map<string, { totalPaise: number; count: number }>();
        for (const r of rows) {
          const v = vendorMap.get(r.vendorName) ?? { count: 0, totalPaise: 0, taxPaise: 0 };
          v.count += 1;
          v.totalPaise += r.grandTotalPaise;
          v.taxPaise += r.taxPaise;
          vendorMap.set(r.vendorName, v);
          const month = (r.date ?? 'unknown').slice(0, 7);
          const m = monthMap.get(month) ?? { totalPaise: 0, count: 0 };
          m.totalPaise += r.grandTotalPaise;
          m.count += 1;
          monthMap.set(month, m);
        }

        return {
          status: 'completed',
          summary: `Computed over ${rows.length} included row(s): gross ₹${paiseToRupees(grandTotalPaise)}, tax ₹${paiseToRupees(taxTotalPaise)}, net ₹${paiseToRupees(netPaise)} (${excluded} row(s) excluded by status).`,
          output: {
            includedRowCount: rows.length,
            excludedByStatus: excluded,
            totals: { grandTotalPaise, taxTotalPaise, netPaise, grandTotalRupees: paiseToRupees(grandTotalPaise), taxTotalRupees: paiseToRupees(taxTotalPaise), netRupees: paiseToRupees(netPaise) },
            vendors: [...vendorMap.entries()].map(([vendorName, v]) => ({ vendorName, ...v, totalRupees: paiseToRupees(v.totalPaise) })).sort((a, b) => b.totalPaise - a.totalPaise),
            months: [...monthMap.entries()].map(([month, m]) => ({ month, ...m, totalRupees: paiseToRupees(m.totalPaise) })).sort((a, b) => a.month.localeCompare(b.month)),
          },
        };
      },
    },
    {
      id: 'metric_verification',
      label: 'Metric Verification',
      agent: 'verification',
      description: 'Independently recompute the key totals and compare with the calculation step.',
      async run(ctx): Promise<ServiceStepResult> {
        const validation = ctx.stepOutputs.data_validation?.output as {
          validRows?: Array<{ vendorName: string; grandTotalPaise: number; taxPaise: number; date: string | null; status: string }>;
        } | undefined;
        const calc = ctx.stepOutputs.financial_calculations?.output as { totals?: { grandTotalPaise?: number; taxTotalPaise?: number } } | undefined;
        const rows = (validation?.validRows ?? []).filter((r) => INCLUDED_STATUSES.has(r.status));
        const reGrand = rows.reduce((s, r) => s + r.grandTotalPaise, 0);
        const reTax = rows.reduce((s, r) => s + r.taxPaise, 0);
        const grandMatches = calc?.totals?.grandTotalPaise === reGrand;
        const taxMatches = calc?.totals?.taxTotalPaise === reTax;
        return {
          status: 'completed',
          summary: `Verification: gross ${reGrand}p vs ${calc?.totals?.grandTotalPaise}p (${grandMatches ? 'match' : 'MISMATCH'}); tax ${reTax}p vs ${calc?.totals?.taxTotalPaise}p (${taxMatches ? 'match' : 'MISMATCH'}).`,
          output: { grandMatches, taxMatches, recomputed: { grandTotalPaise: reGrand, taxTotalPaise: reTax } },
          warnings: grandMatches && taxMatches ? [] : ['Metric verification mismatch — report will be flagged and NOT marked verified.'],
        };
      },
    },
    {
      id: 'report_generation',
      label: 'Report Generation',
      agent: 'reporting',
      description: 'Generate the structured financial report with source attribution and verification status.',
      async run(ctx): Promise<ServiceStepResult> {
        const retrieval = ctx.stepOutputs.data_retrieval?.output as { source?: string; reportType?: ReportType; month?: string | null } | undefined;
        const calc = ctx.stepOutputs.financial_calculations?.output as { totals?: Record<string, number>; vendors?: Array<Record<string, unknown>>; months?: Array<Record<string, unknown>>; includedRowCount?: number; excludedByStatus?: number } | undefined;
        const verification = ctx.stepOutputs.metric_verification?.output as { grandMatches?: boolean; taxMatches?: boolean } | undefined;
        const verified = verification?.grandMatches === true && verification?.taxMatches === true;

        const report = {
          serviceType: 'financial_reporting' as const,
          reportType: retrieval?.reportType ?? 'invoice_summary',
          month: retrieval?.month ?? null,
          source: retrieval?.source ?? 'unknown',
          companyId: ctx.companyId,
          generatedAt: ctx.now.toISOString(),
          generatedBy: ctx.userId,
          rowCount: calc?.includedRowCount ?? 0,
          excludedByStatus: calc?.excludedByStatus ?? 0,
          totals: {
            grandTotalRupees: calc?.totals?.grandTotalRupees ?? 0,
            taxTotalRupees: calc?.totals?.taxTotalRupees ?? 0,
            netRupees: calc?.totals?.netRupees ?? 0,
          },
          vendors: calc?.vendors ?? [],
          months: calc?.months ?? [],
          metricVerification: { passed: verified, ...verification },
          disclaimer: 'All calculations are deterministic integer-paise computations over the listed source data. Figures reflect only the records visible in this tenant scope.',
        };
        return {
          status: 'completed',
          summary: `Financial report generated (${report.reportType}): gross ₹${report.totals.grandTotalRupees}, verified=${verified}.`,
          output: { financialReport: report, verified },
          artifacts: [{ kind: 'report', name: 'financial-report.json', payload: report as unknown as Record<string, unknown> }],
        };
      },
    },
  ],

  verify(ctx) {
    const verification = ctx.stepOutputs.metric_verification?.output as { grandMatches?: boolean; taxMatches?: boolean } | undefined;
    const report = (ctx.stepOutputs.report_generation?.output as { financialReport?: Record<string, unknown> } | undefined)?.financialReport;
    return {
      passed: Boolean(report) && verification?.grandMatches === true && verification?.taxMatches === true,
      checks: [
        { check: 'totals_recomputed_independently', passed: verification?.grandMatches === true && verification?.taxMatches === true, details: 'Gross and tax totals recomputed from source rows match the calculation step.' },
        { check: 'report_present', passed: Boolean(report), details: 'Financial report artifact exists.' },
        { check: 'tenant_scoped_source', passed: report?.source === 'engine_invoice_store' || report?.source === 'provided_dataset', details: `Data source: ${String(report?.source)}` },
      ],
      verifiedAt: ctx.now.toISOString(),
    };
  },

  async buildDeliverables(ctx) {
    const report = (ctx.stepOutputs.report_generation?.output as { financialReport?: Record<string, unknown> } | undefined)?.financialReport ?? {};
    const vendors = ((report.vendors as Array<{ vendorName: string; count: number; totalRupees: number }>) ?? []);
    const csv = [
      'vendorName,invoiceCount,totalRupees',
      ...vendors.map((v) => [v.vendorName.replace(/"/g, '""'), v.count, v.totalRupees].map((x) => `"${String(x)}"`).join(',')),
    ].join('\n');
    return [
      { kind: 'report', name: 'financial-report.json', contentType: 'application/json' as const, payload: report },
      { kind: 'export', name: 'financial-report-vendors.csv', contentType: 'text/csv' as const, payload: csv },
    ];
  },
};
