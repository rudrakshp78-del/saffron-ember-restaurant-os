# Deployment Guide (Vercel + Supabase)

## Architecture Deployed
This repository uses **Vercel Services** (`vercel.json` at repo root):
- **`frontend`** (`apps/web`): React + Vite + Tailwind CSS static SPA with SPA fallback rewrite in `apps/web/vercel.json`.
- **`backend`** (`apps/api/src/server.ts`): Express.js API running natively on Vercel Functions (Node.js 24 LTS).

## Step 1: Configure Supabase First
Complete all steps in `docs/SUPABASE_SETUP.md` so your PostgreSQL tables, RLS policies, RPCs, Storage bucket, and initial staff user exist.

## Step 2: Configure Environment Variables in Vercel
In **Vercel Project Settings -> Environment Variables** (for Production & Preview):

| Variable | Target | Secret? | Description |
| --- | --- | --- | --- |
| `SUPABASE_URL` | Server + Build | No | Supabase project URL |
| `SUPABASE_ANON_KEY` | Server + Build | No | Supabase public anon key |
| `VITE_SUPABASE_URL` | Frontend Build | No | Same Supabase project URL |
| `VITE_SUPABASE_ANON_KEY` | Frontend Build | No | Same Supabase anon key |
| `VITE_API_BASE_URL` | Frontend Build | No | Set to `/api` |
| `VITE_APP_URL` | Frontend Build | No | Your live Vercel URL (used when generating printable QR codes!) |
| `SUPABASE_SERVICE_ROLE_KEY` | Server Only | **YES** | Supabase service role key (NEVER prefix with `VITE_`) |
| `SESSION_HMAC_SECRET` | Server Only | **YES** | 64-char random hex (`node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`) |
| `CORS_ALLOWED_ORIGINS` | Server Only | No | Comma-separated allowed origins including your Vercel URL |
| `AI_GATEWAY_API_KEY` | Server Only | **YES** | Optional; or use Vercel OIDC (`VERCEL_OIDC_TOKEN`) automatically on Vercel |
| `AI_GATEWAY_MODEL` | Server Only | No | e.g. `google/gemini-2.5-flash` |

## Step 3: Deploy with Vercel CLI or Git Integration
```bash
npm i -g vercel
vercel login
vercel link
vercel --prod
```

## Step 4: Post-Deploy Verification
1. Visit `https://<your-project>.vercel.app/api/health` and confirm:
   - `"ok": true`
   - `"paymentMode": "COUNTER_ONLY_NO_ONLINE_GATEWAY"`
2. Open `/owner` -> **Tables & QR Studio**, verify QR codes point to `https://<your-project>.vercel.app/menu?table=TABLE_01`, and print/download table tent cards.
3. Scan a printed QR with a phone camera or Google Lens to verify mobile ordering -> Manager acceptance -> Kitchen preparation -> PDF bill -> Counter payment confirmation -> Table close.

## Scaling Notes
- Menu data is read-optimized; `apps/api` runs statelessly behind Vercel Fluid Compute while PostgreSQL RPCs guarantee ACID locking on kitchen dispatch, invoice numbering, and partial counter payments.
- When scaling beyond free-tier concurrency, upgrade Supabase compute / connection pooling and enable Upstash Redis (`vercel integration add upstash`) for distributed rate limiting.
