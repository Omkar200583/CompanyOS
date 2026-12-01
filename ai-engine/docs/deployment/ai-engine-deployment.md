# AI Engine Deployment

## Build & run

```bash
npm run build     # tsc -> dist/
npm start         # node dist/server.js
```

With `NODE_ENV=production` the engine refuses to boot without a real `AI_ENGINE_SECRET` (fail-fast in `src/config/env.ts`).

## Environment

| Variable | Required | Notes |
|---|---|---|
| `PORT` | no (8000) | |
| `NODE_ENV` | yes (`production`) | strict secret checks |
| `MONGO_URI` | yes | engine database — **must persist** (LangGraph checkpoints live here) |
| `AI_ENGINE_SECRET` | **yes (prod)** | must equal the backend's value |
| `GROQ_API_KEY` | optional | empty = deterministic fallback mode |
| `GROQ_MODEL` | no (`llama-3.3-70b-versatile`) | |
| `BACKEND_URL` | no (`http://localhost:5000`) | reserved for callbacks |
| `WORKFLOW_TIMEOUT_MS` | no (~120000) | bounds each workflow run |
| `LLM_REQUEST_TIMEOUT_MS` | no (~30000) | bounds each model call |
| `LOG_LEVEL` | no (`info`) | |
| `DATA_DIR` | no (`./data`) | OCR rasterization scratch space |

## Checklist

- [ ] Network-private: only the backend can reach :8000 (no public ingress)
- [ ] `AI_ENGINE_SECRET` set and identical to the backend's; rotated together
- [ ] MongoDB with backups — **checkpoint collections are required to resume interrupted workflows**
- [ ] Health monitored: `GET /health` (reports `checkpointBackend: mongodb-checkpoint`)
- [ ] Groq key configured (or the fallback mode explicitly accepted)
- [ ] Logs shipped (Pino JSON); `LOG_LEVEL=info` in production
- [ ] Timeout budget reviewed (`WORKFLOW_TIMEOUT_MS` must exceed worst-case LLM latency)

## Deployment patterns

- **Docker**: single Node container on a private network next to the backend container and Mongo.
- **PaaS**: second private-only service; scale horizontally — executions are isolated by `executionId` thread ids, and MongoDB checkpoints allow any replica to resume a paused workflow.
- **Behind the backend only**: never expose the engine route publicly; TLS terminates at the internal network layer or platform edge.

## Graceful shutdown

`SIGINT`/`SIGTERM` close the HTTP server and the Mongo connection; in-flight background workflow tasks should be allowed to reach the next checkpoint (interrupted work resumes safely after redeploy thanks to the checkpointer).
