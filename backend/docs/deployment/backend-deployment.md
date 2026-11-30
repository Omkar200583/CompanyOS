# Backend Deployment

## Build & run

```bash
npm run build     # tsc -> dist/
npm start         # node dist/server.js
```

With `NODE_ENV=production` the service **exits on boot** unless `JWT_SECRET` and `AI_ENGINE_SECRET` are set (fail-fast, `src/config/env.ts`).

## Environment

| Variable | Required | Notes |
|---|---|---|
| `PORT` | no (5000) | |
| `NODE_ENV` | yes (`production`) | enables strict checks |
| `MONGO_URI` | yes | e.g. Atlas SRV string; backend database |
| `JWT_SECRET` | **yes (prod)** | `openssl rand -hex 32` |
| `JWT_EXPIRES_IN` | no (`1d`) | |
| `AI_ENGINE_URL` | yes | internal address of the AI Engine (keep it private) |
| `AI_ENGINE_SECRET` | **yes (prod)** | must equal the engine's value |
| `FRONTEND_URL` | yes (prod) | exact CORS origin |
| `DATA_DIR` | no (`./data`) | **must be a persistent volume** — invoice files live here |
| `AI_ENGINE_TIMEOUT_MS` | no (180000) | |
| `LOG_LEVEL` | no (`info`) | |

## Checklist

- [ ] MongoDB reachable (`serverSelectionTimeoutMS: 8000` fails fast on boot) with backups enabled
- [ ] Persistent volume mounted at `DATA_DIR` (uploads would otherwise be lost on redeploy)
- [ ] HTTPS in front of the service; CORS origin set to the real frontend/none
- [ ] `JWT_SECRET` + `AI_ENGINE_SECRET` from the secret manager, rotated together with the engine
- [ ] AI Engine reachable on `AI_ENGINE_URL` and **not** exposed publicly
- [ ] `GET /health` wired to monitoring (returns `{ok, service, uptimeSeconds}`)
- [ ] Logs shipped (Pino JSON), `LOG_LEVEL=info`
- [ ] Rate-limit expectations reviewed (300 req/min global, 50/15 min credentials)

## Deployment patterns

- **Single host**: `npm run build && npm start` under systemd/pm2 (graceful `SIGTERM` handled — server close + Mongo disconnect).
- **Docker**: two containers (backend, ai-engine) on a private network + Mongo; mount a volume for `DATA_DIR`.
- **PaaS (Render/Railway/Fly)**: deploy as a Node service; set env vars in the dashboard; attach a disk for uploads; the AI Engine as a second private-only service.

## Scaling

Stateless besides `DATA_DIR` — run multiple backend replicas behind a load balancer. Long-running workflows are job-based: nothing but polling connects to the backend, so horizontal scale is safe. Sticky sessions are not required.
