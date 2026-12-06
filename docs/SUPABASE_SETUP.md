# Supabase Setup & Database Migration Guide

## 1. Create Your Supabase Project
1. Sign in at [supabase.com](https://supabase.com) and click **New Project** (or provision via **Vercel Marketplace -> Integrations -> Supabase**).
2. Copy from **Project Settings -> API**:
   - `SUPABASE_URL` (also set as `VITE_SUPABASE_URL`)
   - `SUPABASE_ANON_KEY` (also set as `VITE_SUPABASE_ANON_KEY`)
   - `SUPABASE_SERVICE_ROLE_KEY` (**Server-only! Never expose in `VITE_*` variables!**)

## 2. Run SQL Migrations & Seed Data
Run these SQL files **in exact order** inside the **Supabase Dashboard -> SQL Editor** (or via `supabase db push` if using Supabase CLI):

1. `supabase/migrations/001_schema.sql` — Creates all 22 normalized relational tables, indexes, and unique constraints (including idempotency keys and zero payment gateway tables).
2. `supabase/migrations/002_rpc_functions.sql` — Creates triggers (`touch_updated_at`, `bump_menu_price_version`) and atomic `SECURITY DEFINER` PostgreSQL RPCs (`send_order_to_kitchen_atomic`, `record_payment_atomic`).
3. `supabase/migrations/003_rls_and_storage.sql` — Enables Row Level Security on all 22 tables, configures strict role-scoped staff policies, blocks direct `anon` access to orders/invoices/payments/sessions, enables `supabase_realtime`, and creates the `menu-images` Storage bucket.
4. `supabase/seed.sql` — Seeds **Saffron & Ember Kitchen**, 4 kitchen stations (`Main Kitchen`, `Tandoor`, `Beverages`, `Desserts`), 10 dining tables (`TABLE_01` through `TABLE_10`), all 10 menu categories, 20 dishes with customizations, and sample ingredients + recipes.

## 3. Configure Authentication & Seed Staff Accounts
1. In **Supabase Dashboard -> Authentication -> Providers -> Email**, verify Email sign-in is enabled.
2. Copy `.env.example` to `.env.local` and fill in `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, and a 64-char hex `SESSION_HMAC_SECRET`.
3. Bootstrap initial Owner, Manager, and Chef accounts:
   ```bash
   node scripts/seed-staff.mjs
   ```
   *(Change default passwords immediately in production or override via `SEED_OWNER_PASSWORD`, `SEED_MANAGER_PASSWORD`, `SEED_CHEF_PASSWORD` before running.)*

## 4. Storage Setup
`003_rls_and_storage.sql` automatically creates the public `menu-images` bucket for dish photography and restaurant logos uploaded by Owner/Admin/Manager accounts from `/owner`.

## 5. Automated Backups
Enable **Daily Backups / Point-in-Time Recovery (PITR)** under **Supabase Project Settings -> Database -> Backups** for production deployments.
