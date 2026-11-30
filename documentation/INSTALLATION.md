# Installation & Running

## Prerequisites

| Requirement | Version | Notes |
|---|---|---|
| Node.js | 20+ (tested on 22/24) | `node --version` |
| npm | 9+ | ships with Node |
| MongoDB | 6/7 | local service or Docker; default URI `mongodb://127.0.0.1:27017` |

Optional (feature-level, the app runs without them and clearly reports unavailability):
- Razorpay key pair — real payment capture (`RAZORPAY_KEY_ID`/`RAZORPAY_KEY_SECRET`) and webhook secret (`RAZORPAY_WEBHOOK_SECRET`)
- Groq API key — live LLM answers (`GROQ_API_KEY`); without it the AI engine uses its documented deterministic fallbacks
- SMTP transport — password-reset e-mails; without it reset links are written to the backend log in development

## 1. Install dependencies

From the project root:

```bash
npm run install:all        # backend, ai-engine, frontend (uses npm --prefix)
```

## 2. Configure environment

```bash
npm run setup              # writes backend/.env, ai-engine/.env, frontend/.env
```

The script generates matching secrets (`JWT_SECRET`, shared `AI_ENGINE_SECRET`) and never overwrites existing `.env` files unless you pass `--force`. Service-specific templates with every variable documented: `backend/.env.example`, `ai-engine/.env.example`, `frontend/.env.example`.

## 3. Start MongoDB

- **Windows service**: `net start MongoDB` (default install) — or see POWERSHELL.md for a portable `mongod` launch.
- **Docker**: `docker run -d -p 27017:27017 --name companyos-mongo mongo:7`
- **Everything at once with Docker Compose**: `AI_ENGINE_SECRET=$(openssl rand -hex 32) JWT_SECRET=$(openssl rand -hex 32) docker compose up --build`

## 4. Run the three services (development)

```bash
npm run dev                # starts ai-engine :8000, backend :5000, frontend :5173
```

Then open http://localhost:5173

## 5. Verify integration

```bash
npm run check              # engine health, backend health, frontend, backend→engine secret match, CORS
```

## 6. Production build & run

```bash
npm --prefix frontend run build          # outputs frontend/dist (code-split vendor chunks)
npm --prefix backend run build           # tsc → backend/dist
npm --prefix ai-engine run build         # tsc → ai-engine/dist
NODE_ENV=production npm --prefix backend run start    # serves API on :5000
NODE_ENV=production npm --prefix ai-engine run start  # AI engine on :8000 (keep off the public internet)
# serve frontend/dist with any static host/CDN and point VITE_API_URL at the API origin
```

In production, set `NODE_ENV=production` so CORS locks to `FRONTEND_URL`, error bodies stop leaking internals, and cookies/tokens are handled accordingly.

## First-time order (fresh database)

1. Open `/admin/register` → create the administrator account **and the firm** → you land on the Admin dashboard.
2. `/user/register` (customer) and `/vendor/register` (vendor) now work. Once **more than one firm** exists, both forms additionally require the **firm name** field (secure firm selection — see AUTHENTICATION-AND-ROLES.md).
3. Managers/employees sign up at `/manager/register` or `/employee/register` (or the generic sign-in → request access); an admin activates them in **Admin → Users**.
