# Windows PowerShell setup
Requires Node 20+ and MongoDB running on 127.0.0.1:27017.

```powershell
# 1. AI engine
cd ai-engine
Copy-Item .env.example .env     # set AI_ENGINE_SECRET; GROQ_API_KEY optional (fallback mode without it)
npm install
npm run dev                     # http://localhost:8000

# 2. Backend (new window)
cd backend
Copy-Item .env.example .env     # set JWT_SECRET; AI_ENGINE_SECRET must match the AI engine
npm install
npm run dev                     # http://localhost:5000

# 3. Frontend (new window)
cd frontend
Copy-Item .env.example .env
npm install
npm run dev                     # http://localhost:5173
```
Random secret: `[Convert]::ToHexString((1..32 | % { Get-Random -Max 256 }))`
First action: http://localhost:5173/admin/register to create the firm.
