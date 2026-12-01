# Windows PowerShell — Complete Command Reference

Every command below was verified against the actual scripts shipped in this
repository (`package.json`, `backend/package.json`, `ai-engine/package.json`,
`frontend/package.json`, `scripts/setup.mjs`, `scripts/dev.mjs`,
`scripts/check.mjs`). Run PowerShell **as a normal user** from the folder where
you extracted the ZIP (the folder that contains `package.json`).

## 1. Extract the complete ZIP

```powershell
Expand-Archive -Path "$HOME\Downloads\CompanyOS-A2-Complete-Integrated-Project.zip" -DestinationPath "$HOME\CompanyOS" -Force
Set-Location "$HOME\CompanyOS"
```

## 2. Verify prerequisites

```powershell
node --version          # expect v20 or newer
npm --version
mongo --version         # or: & "C:\Program Files\MongoDB\Server\7.0\bin\mongod.exe" --version
```

## 3. Install dependencies (all three services)

```powershell
npm run install:all
```

## 4. Configure environment files (one command, matching secrets)

```powershell
npm run setup
# re-generate (overwrites existing .env files):
npm run setup -- --force
```

This writes `backend\.env`, `ai-engine\.env`, `frontend\.env` with a shared
`AI_ENGINE_SECRET` so the backend and the engine can talk. Add real provider
credentials afterwards, e.g.:

```powershell
Add-Content backend\.env "`nRAZORPAY_KEY_ID=rzp_test_xxxxxxxx"
Add-Content backend\.env "RAZORPAY_KEY_SECRET=your_test_secret"
Add-Content backend\.env "RAZORPAY_WEBHOOK_SECRET=whsec_xxxxxxxx"
Add-Content ai-engine\.env "`nGROQ_API_KEY=gsk_xxxxxxxx"
```

## 5. Start MongoDB

Using the Windows service (if MongoDB was installed with the service option):

```powershell
net start MongoDB
```

Portable MongoDB (no service installed) — keep this window open:

```powershell
New-Item -ItemType Directory -Force -Path "$HOME\companyos-mongo-data" | Out-Null
& "C:\Program Files\MongoDB\Server\7.0\bin\mongod.exe" --dbpath "$HOME\companyos-mongo-data" --port 27017 --bind_ip 127.0.0.1
```

Or Docker:

```powershell
docker run -d --name companyos-mongo -p 27017:27017 mongo:7
```

## 6. Start the three services (development)

Option A — one command (three consoles managed by the script):

```powershell
npm run dev
```

Option B — three separate PowerShell windows (useful to read each log):

```powershell
# window 1
npm --prefix ai-engine run dev       # LangGraph AI engine on http://localhost:8000
# window 2
npm --prefix backend run dev         # Express API on http://localhost:5000
# window 3
npm --prefix frontend run dev        # Vite dev server on http://localhost:5173
```

Open http://localhost:5173 in the browser.

## 7. Run the integration check (proves the three services talk to each other)

```powershell
npm run check
```

Expected output ends with `All checks passed`.

## 8. Run automated tests

```powershell
npm run test:all                      # backend → ai-engine → frontend suites
```

Individual suites:

```powershell
npm --prefix backend test             # 122 tests (vitest, mongodb-memory-server)
npm --prefix ai-engine test           # 82 tests + 2 OCR-skips
npm --prefix frontend test            # 63 tests (jsdom)
```

Note: the backend/AI suites boot an **in-memory MongoDB** automatically
(mongodb-memory-server downloads a mongod binary on first run). To use a local
mongod instead of downloading:

```powershell
$env:MONGOMS_SYSTEM_BINARY = "C:\Program Files\MongoDB\Server\7.0\bin\mongod.exe"
npm --prefix backend test
npm --prefix ai-engine test
```

## 9. Production builds and typechecks

```powershell
npm --prefix frontend run build       # Vite production bundle in frontend\dist
npm --prefix backend run build        # tsc -> backend\dist
npm --prefix ai-engine run build      # tsc -> ai-engine\dist
npm --prefix backend run typecheck    # tsc --noEmit (if present in scripts; otherwise:)
npx --prefix backend tsc --noEmit -p backend\tsconfig.json
```

## 10. Run the production servers

```powershell
$env:NODE_ENV="production"; npm --prefix backend run start       # API :5000
$env:NODE_ENV="production"; npm --prefix ai-engine run start     # AI engine :8000 (internal network only)
# frontend\dist is static — host it with IIS/nginx/CDN and point VITE_API_URL to the API origin at build time.
```

## 11. Database backup & restore (never drop live data)

```powershell
# backup
& "C:\Program Files\MongoDB\Server\7.0\bin\mongodump.exe" --uri="mongodb://127.0.0.1:27017" --out="$HOME\companyos-backup-$(Get-Date -Format yyyyMMdd-HHmm)"
# restore (into the same or a recovery instance)
& "C:\Program Files\MongoDB\Server\7.0\bin\mongorestore.exe" --uri="mongodb://127.0.0.1:27017" "$HOME\companyos-backup-20260101-1200"
```

## 12. First portal order

1. `Start-Process "http://localhost:5173/admin/register"` → create admin + firm.
2. `/user/register` (customer) and `/vendor/register` (vendor) — with several firms present, type the exact firm name.
3. `/manager/register`, `/employee/register` → an admin activates them under Admin → Users.

## Troubleshooting

| Symptom | Fix |
|---|---|
| `/auth/request-access` 404 | the backend running is an old copy — stop it and start the backend from this project |
| `Multiple firms are registered…` at sign-up | type your firm's exact name (or slug) in the firm field |
| AI engine 502 on workflows | `npm run check` — the backend must reach :8000 with the same `AI_ENGINE_SECRET` |
| Payments 503 `PAYMENT_UNCONFIGURED` | add the Razorpay keys to `backend\.env` and restart the backend |
| mongodb-memory-server download fails in tests | set `MONGOMS_SYSTEM_BINARY` as shown above |
