import type { ToolContext } from './context.js';
import { createSearchInvoicesTool } from './invoice-search.tool.js';
import { createInvoiceDetailsTool } from './invoice-details.tool.js';
import { createInvoiceExtractionTool } from './invoice-extraction.tool.js';
import { createInvoiceVerificationTool } from './invoice-verification.tool.js';
import { createDuplicateDetectionTool } from './duplicate-detection.tool.js';
import { createFinancialCalculationTool } from './financial-calculation.tool.js';
import { createComplianceCheckTool } from './compliance-check.tool.js';
import { createApprovalRequestTool } from './approval-request.tool.js';
import { createApprovalStatusTool } from './approval-status.tool.js';
import { createReportGenerationTool } from './report-generation.tool.js';
import { createAuditLogTool } from './audit-log.tool.js';
import { createVendorSearchTool } from './vendor-search.tool.js';

/**
 * The 12 CompanyOS tools, all bound to a tenant/actor/execution context.
 * Agents receive this bundle; each tool is a real LangChain tool created
 * with tool() + Zod schema validation.
 */
export function createTools(ctx: ToolContext) {
  return {
    searchInvoices: createSearchInvoicesTool(ctx),
    getInvoiceDetails: createInvoiceDetailsTool(ctx),
    extractInvoiceData: createInvoiceExtractionTool(ctx),
    verifyInvoice: createInvoiceVerificationTool(ctx),
    checkDuplicateInvoice: createDuplicateDetectionTool(ctx),
    calculateFinancialSummary: createFinancialCalculationTool(ctx),
    checkCompliancePolicy: createComplianceCheckTool(ctx),
    createApprovalRequest: createApprovalRequestTool(ctx),
    getApprovalStatus: createApprovalStatusTool(ctx),
    generateFinancialReport: createReportGenerationTool(ctx),
    createAuditLog: createAuditLogTool(ctx),
    searchVendor: createVendorSearchTool(ctx),
  };
}

export type CompanyOSTools = ReturnType<typeof createTools>;

export const TOOL_NAMES = [
  'search_invoices',
  'get_invoice_details',
  'extract_invoice_data',
  'verify_invoice',
  'check_duplicate_invoice',
  'calculate_financial_summary',
  'check_compliance_policy',
  'create_approval_request',
  'get_approval_status',
  'generate_financial_report',
  'search_vendor',
  'create_audit_log',
] as const;
