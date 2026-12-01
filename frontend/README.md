# CompanyOS Frontend (React)

The React build of the AI Finance Command Center. Same product surface as the vanilla single-file frontend, rebuilt on **React 18 + Vite + React Router (hash) + Recharts**, live-only: every screen talks to the real Backend REST API (`http://localhost:5000/api/v1` by default), which is the only public entry to the AI Engine.

## Run

```bash
cd frontend-react
npm install
npm run dev        # http://localhost:5173  (dev server, proxies nothing — calls the backend directly)
npm run build      # production build → dist/
```

Serve `dist/` with any static server (the build uses relative `base: './'`, so it works from any folder or subpath). The backend URL can be changed in Settings → Backend connection (stored in `localStorage.companyos-api`); the JWT is stored in `localStorage.companyos-token`.

## Screens (full parity with the vanilla frontend)

Landing → Login → Register → Company setup → Dashboard Overview (stats, monthly bars + status donut via Recharts) · AI Command Center (8 agents, 12+ tools, LLM status) · Workflow Monitor (pipeline stepper, interrupt panels, executions table, Sync now) · Agent Execution Details (timeline + tool tags + result tables + raw JSON) · Invoice Inbox (search, status tabs, batch select → process) · Invoice Upload (drag & drop, batch) · Invoice Details (field corrections, delete, review + approval actions) · Exceptions & Compliance · Approval Workspace (queue + comments + history) · Financial Analytics (month selector, CSV export from `GET /reports/export?format=csv`, compliance posture) · Vendor Intelligence · AI Assistant (rule-based over live tenant data) · Finance Policies (versions + simulator) · Team (admin) · Audit Timeline (admin/manager) · Settings (profile, company defaults, appearance, connection).

## Behavior notes

- **Live-only**: there is no demo seed here. If the backend is unreachable the login screen explains exactly what to start (`backend/`, `ai-engine/`, MongoDB). All API errors surface with their real codes (401, 409, 413, 429…).
- **Polling**: while an execution is `queued`/`running` the store polls `GET /agents/executions/:id` every 4 s — that endpoint makes the backend sync fresh state from the AI Engine — plus invoices and approvals, so the stepper, interrupt panels and badges stay current.
- **Design system**: same tokens and classes as the vanilla page (dark-navy sidebar, blue/violet accents, Inter stack), light/dark workspace with the preference persisted; sidebar collapses to a drawer ≤960px and the layout is verified free of horizontal overflow at 375px.
- The style sheet is the ported vanilla design system (`src/styles.css`) — one source of truth, no Tailwind build.

## Proven against the real stack (2026-11-23)

Register (`rohit@zenith.test`) → create company → upload the three fixture PDFs → process → the real LangGraph run paused at **Human Review** (duplicate detected) → *continue* → paused at **Human Approval** (₹75,000 over the ₹50,000 threshold) → approved with a comment → Reporting Agent finished. Execution `1d6f6b30-…`: 8 steps, tools `extract_invoice_data`, `verify_invoice`, `check_duplicate_invoice`, `calculate_financial_summary`, `check_compliance_policy`, `generate_financial_report`; ledger synced to `verified` / `duplicate` / `approved`; dashboard stats 3 / 2 / 0 / 1 / ₹75,000; audit trail recorded.
