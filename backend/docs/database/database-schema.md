# Backend Database Schema

Mongoose models in `backend/src/models/`. All business documents carry `companyId` (tenant key). Timestamps via `{timestamps: true}`; `versionKey` disabled.

## user
`name` (2–120) · `email` (unique, lowercased, indexed) · `passwordHash` (bcrypt 12) · `role` enum `admin|manager|accountant|viewer` · `companyId: ObjectId|null` (indexed) · `isActive: boolean` · `lastLoginAt`.

## company
`name` · `gstin|null` · `address|null` · `currency` (default `INR`) · `createdBy` · `settings: { approvalThresholdRupees (default 50000), monthlyBudgetRupees|null }`.

## invoice
`companyId` (indexed) · `uploadedBy` · `invoiceNumber|vendorName|vendorGstin|invoiceDate|dueDate: string|null` · `grandTotal: number|null` (decimal rupees) · `currency` · `status` enum `uploaded, processing, extracted, verified, invalid, duplicate, pending_approval, approved, rejected, excluded, failed` (indexed) · `file: {originalName, storedName, path, mimeType, sizeBytes, checksum(sha256)}` · `aiEngineInvoiceId|null` (cached engine-side id) · `lastExecutionId|null` · `aiEngineStatus|null` · `extracted|verification|compliance: Mixed|null` · `createdBy`.
Indexes: `{companyId, createdAt}`.

## vendor
`companyId` · `name` · `gstin|null` · `invoiceCount` · `totalBilledPaise` (integer paise) — upserted from approved invoice results.

## approval (mirror of the AI Engine ledger)
`approvalId` (engine id; unique per company) · `companyId` · `invoiceId|null` · `invoiceNumber|vendorName` · `amountRupees` · `currency` · `reason` · `assignedRole` (default `manager`) · `requestedBy` · `workflowExecutionId` (indexed) · `status` enum `pending|approved|rejected|cancelled` · `decidedBy|decisionComment|decidedAt`.
Indexes: `{companyId, approvalId}` unique.

## policy
`companyId` · `name` · `version` (auto-increment per company; rule changes bump it) · `active` · `rules: { approvalThresholdRupees, monthlyBudgetRupees|null, requiredFields[], duplicateWindowDays, maxInvoiceAgeDays, blockedVendors[], currency }` · `createdBy`.

## agentexecution (job record)
`executionId` (AI Engine id) · `companyId` · `submittedBy` · `workflowType` · `status` enum `queued|running|waiting_for_input|completed|failed|timeout` · `invoiceIds[]` (backend ids) · `interrupt|result|error: Mixed|null` · `history: Mixed[]` · `lastSyncedAt`.
Indexes: `{companyId, executionId}` unique.

## report
`companyId` · `type` enum `monthly|expenses|compliance` · `month|null` · `generatedBy` · `content: Mixed` (pre-computed summary) · `agentExecutionId|null`.

## auditlog (append-only)
`companyId|null` · `actor: {userId, email, role}` · `action` (indexed, e.g. `invoice.uploaded`, `auth.login_failed`, `workflow.invoice_processing_started`, `workflow.human_review_submitted`, `approval.human_approved|rejected`, `policy.created|updated|deleted`, `report.monthly_generated`) · `resourceType` · `resourceId` · `metadata: Mixed` · `ip`.
Indexes: `{companyId, createdAt}`, action, resourceId.

## Conventions

- Tenant scope on every query; unique compound keys where duplicates would corrupt state.
- Money: engine and reports use integer paise; the invoice document stores decimal rupees for display/API convenience.
- Mixed fields hold third-party JSON payloads (engine DTOs) verbatim for traceability.
