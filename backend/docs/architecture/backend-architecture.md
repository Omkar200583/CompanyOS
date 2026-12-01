# Backend Architecture

## Stack

Express + TypeScript + Mongoose (MongoDB) + JWT + bcrypt + Multer + Zod + Helmet + CORS + express-rate-limit + Axios + Pino. Port **5000**. Entry points: `src/app.ts` (app factory), `src/server.ts` (DB connect, listen, graceful shutdown).

## Layout

```
backend/src/
├── config/       env.ts (Zod-validated env), database.ts (mongoose connection)
├── models/       user, company, invoice, vendor, approval, policy, agent-execution, report, audit-log
├── modules/      auth/ users/ companies/ invoices/ agents/ approvals/ policies/ reports/ audit/
│                 (each module owns its <name>.routes.ts — route + handler in one module)
├── routes/       index.ts — buildApiV1Router() assembling all modules under /api/v1
├── middleware/   auth (JWT), role (RBAC), validate (Zod), upload (Multer), error (centralized)
├── validators/   Zod schemas per domain (auth, company, invoice, agent, approval, report)
├── services/     ai-engine (Axios client), invoice (workflow coordination), storage (disk), notification
├── utils/        errors.ts (typed AppError hierarchy), jwt.ts, asyncHandler.ts, logger.ts (pino)
└── app.ts / server.ts
```

## Request flow

```
Request -> helmet/cors/rate-limit -> express.json -> request log
        -> requireAuth (JWT, user reload)
        -> requireCompany -> requireRole (RBAC)
        -> validate(schema) (Zod)
        -> module route handler (asyncHandler)
        -> services/models
        -> centralized errorHandler
```

## Principles (enforced in code)

- Controllers are thin; cross-cutting logic lives in services.
- Every handler is wrapped in `asyncHandler` so rejections reach the error middleware.
- Every query is scoped by the authenticated user's `companyId` — client-sent company ids are never trusted.
- Money: report aggregation accumulates in integer paise before converting to rupees.
- All errors flow through one structured shape: `{ error: { code, message, details? } }`.

## Error taxonomy (`src/utils/errors.ts`)

| Class | HTTP | Code |
|---|---|---|
| BadRequestError / ZodError / CastError | 400 | BAD_REQUEST / VALIDATION_ERROR |
| UnauthorizedError | 401 | UNAUTHORIZED |
| ForbiddenError | 403 | FORBIDDEN |
| NotFoundError | 404 | NOT_FOUND |
| ConflictError / duplicate key | 409 | CONFLICT |
| PayloadTooLarge / multer LIMIT_FILE_SIZE / body-parser too.large | 413 | PAYLOAD_TOO_LARGE |
| BadGatewayError (engine unreachable/rejected) | 502 | BAD_GATEWAY |
| anything else | 500 | INTERNAL_ERROR (message hidden in production) |

## Startup & shutdown

`server.ts` validates env (production requires real secrets), connects MongoDB, listens on `PORT`, and handles `SIGINT`/`SIGTERM` with graceful server close + DB disconnect (forced exit after 10 s).
