# CompanyOS — Documentation

Complete documentation for the CompanyOS A2 integrated platform
(React frontend · Express/TypeScript backend · LangGraph AI engine · MongoDB).

| Document | Contents |
|---|---|
| [INSTALLATION.md](INSTALLATION.md) | Prerequisites, environment setup, MongoDB, running all three services |
| [POWERSHELL.md](POWERSHELL.md) | Copy-paste Windows PowerShell commands for every step |
| [AUTHENTICATION-AND-ROLES.md](AUTHENTICATION-AND-ROLES.md) | Auth flows, JWT handling, role permission matrix, firm selection |
| [SERVICE-JOB-LIFECYCLE.md](SERVICE-JOB-LIFECYCLE.md) | The authoritative 14-state service-job engine and transition rules |
| [SERVICES.md](SERVICES.md) | The eight professional services and their workflows |
| [SERVICE-WORKFLOWS.md](SERVICE-WORKFLOWS.md) | A2 service-specific autonomous workflow engine: architecture, step lists, decision pauses, persistence |
| [API.md](API.md) | REST API surface grouped by module |
| [AI-INTEGRATION.md](AI-INTEGRATION.md) | Backend ⇄ AI engine contract, agents, execution tracking |
| [PAYMENTS.md](PAYMENTS.md) | Razorpay order → checkout → server-side verification → webhooks → reconciliation |
| [DATABASE.md](DATABASE.md) | Schema, indexes, safe migrations, backup & restore |
| [TESTING.md](TESTING.md) | How to run every automated and live test suite |
| [IMPLEMENTATION-REPORT-A2.md](IMPLEMENTATION-REPORT-A2.md) | What was implemented and fixed in the A2 round, with test evidence |
| [IMPLEMENTATION-REPORT-SERVICE-WORKFLOWS.md](IMPLEMENTATION-REPORT-SERVICE-WORKFLOWS.md) | Service-specific autonomous workflows: implementation report with executed test evidence |

Deeper module-level docs also ship in the repositories:
`backend/docs/` (architecture, database schema, security, deployment),
`ai-engine/docs/` (agents, tools, workflows, LangGraph guides),
`frontend/README.md`.
