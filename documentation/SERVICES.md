# The Eight Professional Services

All eight services run on the **same** service-job engine (see
SERVICE-JOB-LIFECYCLE.md), the same tenant-isolated document vault, the same
human-review gate, the same deliverable/invoice/notification plumbing. Each
service differs only in its catalog entry, validation, AI agent and quality
rules — nothing is a "display-only card".

| # | Service | `serviceDomain` | Required documents (catalog) | AI agent used |
|---|---|---|---|---|
| 1 | Bookkeeping & Accounting | `ACCOUNTING` | bank_statement, sales_register, purchase_invoices | `domain_specialist` (Accounting calculator) |
| 2 | Tax & GST Services | `TAX_GST` | gstr_2b, purchase_register, sales_invoices | `domain_specialist` (GST/Tax calculator) |
| 3 | Legal & Document Services | `LEGAL_DOCUMENTS` | agreement_or_deed, id_proofs, supporting_letters | deterministic document agent + human review |
| 4 | Recruitment & HR | `RECRUITMENT` | job_description, candidate_profiles | `domain_specialist` (Recruitment calculator) |
| 5 | Insurance Claim Processing | `INSURANCE` | policy_document, claim_form, supporting_bills | `domain_specialist` (Insurance calculator) |
| 6 | Payroll Management | `PAYROLL` | attendance_sheet, employee_master | `domain_specialist` (Payroll calculator) |
| 7 | Compliance Management | `COMPLIANCE` | policy_documents, licenses | compliance agent (policy screening) |
| 8 | Customer Support | `CUSTOMER_SUPPORT` | — | `client_success` agent |

`LEGAL_DOCUMENTS` and `COMPLIANCE` were added in the A2 round as first-class
domains across the catalog model, the job model, department routing
(`LEGAL_COMPLIANCE` department now routes to `LEGAL_DOCUMENTS`) and the SLA /
recurring-task validators.

## A2 service-specific autonomous workflows (new)

As of this round, eight of the ten domains execute as **dedicated, multi-step
AI service workflows** with real business logic, validation, human decision
pauses, persistent step-by-step progress and generated deliverables — see
[SERVICE-WORKFLOWS.md](SERVICE-WORKFLOWS.md) for the architecture and the
exact step list per service. The mapping:

| `serviceDomain` | Executed service workflow | Notes |
|---|---|---|
| `ACCOUNTING` | `bookkeeping` | extraction → classification → totals → reconciliation → discrepancy gate → ledger + report |
| `TAX_GST` | `tax_preparation` | checklist → validation → deterministic GST calc → consistency check → review → package (`NOT_FILED`) |
| `COMPLIANCE` / `LEGAL_DOCUMENTS` | `compliance` | configured rule engine → checks → action items → reviewer gate → report |
| `INSURANCE` | `insurance_claims` | claim intake → evidence → deterministic loss assessment → approval gate → package (`NOT_SUBMITTED`) |
| `RECRUITMENT` | `recruitment` | JD → candidate evaluation (job-related criteria only, protected fields stripped) → shortlist approval → interviews → report |
| `CUSTOMER_SUPPORT` | `customer_support` | ticket → classification → context/KB retrieval → resolution → escalation gate → closure |
| `INVOICE_PROCESSING` | `invoice_processing` | delegates to the dedicated invoice pipeline (unchanged behavior) |
| `PAYROLL`, `CLIENT_SUCCESS` | specialist agents | keep the existing deterministic domain-specialist orchestration |

Customers see the live per-step progress (`GET /service-requests/:id/execution`
rendered on the request tracking page), pending information/approval requests
inline, and the engine deliverables with their audit hashes.

## Per-service workflow (what actually happens)

1. **Customer request** — `POST /service-requests` validates the subscription
   and monthly quota, computes the SLA due date, and opens the job at
   `SUBMITTED` or `DOCUMENT_PENDING` (when the catalog lists required documents).
2. **Document upload & validation** — files are mime-checked (PDF/PNG/JPEG/CSV),
   size-capped (10 MB), checksummed (SHA-256) and stored under
   `DATA_DIR/uploads/{firmId}/{clientCompanyId}/{serviceRequestId}/` — an
   isolated per-tenant vault.
3. **AI processing** — `POST /service-requests/:id/submit` classifies the job by
   `serviceDomain`, selects the agent (domain specialists for
   Accounting/GST/Payroll/Insurance/Recruitment, service-specific agent
   otherwise), and executes the LangGraph workflow. If the engine is
   unreachable the job honestly becomes `FAILED` with `failureReason` and the
   customer can retry — nothing is faked.
4. **Structured result + persistence** — the engine's structured output is
   persisted in the deliverable report (JSON + CSV artifacts with checksums and
   an audit hash) linked to the job.
5. **Human review** — services flagged `requiresExpertSignOff` (and any result
   with `requiresHumanSignOff`) land in `HUMAN_REVIEW` on the manager/admin
   workbench queue. A reviewer can **approve** (with a signed PDF deliverable),
   **request changes** (reason recorded → `REQUEST_CHANGES`, customer
   re-submits) or **reject** (reason recorded → `REJECTED`).
6. **Quality check & delivery** — approval passes the recorded quality gate
   (checksum verification, artifact completeness), then
   `DELIVERABLE_READY → COMPLETED`; the customer is notified and downloads the
   PDF from their portal.
7. **Invoice & payment** — subscription billing generates ledger invoices
   (renewal scheduler with dedupe); payment settles **only** after server-side
   Razorpay signature verification or an audited admin adjustment.
8. **Notifications & history** — every state change emits persistent
   notifications (deduped by key) and the customer's service history shows the
   full timeline.

## Honest scope statement

Deliverables are *work products for qualified human review* — signed off inside
CompanyOS by an authorized reviewer. A GST return, legal filing, insurance
submission or government filing is only "completed" in the sense that the
prepared, human-authorized deliverable exists; actual statutory submission to a
government portal requires the firm's authorized integrations/credentials and is
explicitly **not** claimed or simulated by this software.
