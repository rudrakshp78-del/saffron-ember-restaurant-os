# Saffron & Ember Kitchen — AI-Powered QR Restaurant Ordering, Kitchen Management & Counter Billing OS

A production-ready, mobile-first QR restaurant ordering, multi-station Kitchen Display System (KDS), automated GST billing engine, and counter-payment management platform built with **React + Vite + TypeScript + Tailwind CSS**, **Node.js + Express**, **Supabase (PostgreSQL, Auth, Realtime, Storage)**, and **Vercel Services**.

> **Important Counter-Only Payment Policy**: Customers place orders digitally, track kitchen progress live, and receive/download itemized GST PDF bills on their mobile devices (`"Your final bill is ready. Please pay at the restaurant counter."`). There are **no online payment gateways, checkout SDKs, or customer payment buttons**. Staff manually confirm Cash, UPI, Google Pay, or PhonePe payments at the counter.

---

## Core Modules

1. **Customer QR Ordering & Live Tracker (`/menu?table=TABLE_01`)**
   - Server-verified table QR sessions without mandatory customer account creation.
   - Multi-category searchable menu (10 categories), dietary tags, customizations, unavailable-item locks, and mid-cart price-change protection.
   - 10-stage real-time order progress tracker + itemized running/final bill + downloadable PDF invoice.
   - Verified **Ask Chef AI** menu & allergen assistant strictly grounded in live kitchen availability.

2. **Manager Operations & Counter Billing (`/manager`)**
   - Real-time incoming order feed with audio chime & browser notifications.
   - Accept, reject (with reason), controlled pre-kitchen edits, dispatch to kitchen, or cancel.
   - Automated GST invoice generation, discount controls, partial/full counter payment recording (`CASH`, `UPI`, `GOOGLE_PAY`, `PHONEPE`, `OTHER`), and controlled table closure.

3. **Chef / Kitchen Display System (`/kitchen`)**
   - Tablet-optimized dark KDS with station routing (`Main Kitchen`, `Tandoor`, `Beverages`, `Desserts`).
   - Item-level workflow (`NEW -> ACCEPTED -> PREPARING -> READY -> SERVED`) with aggregated parent order status calculation and manager alerts.

4. **Owner Analytics, QR Studio, Menu, Inventory & Settings (`/owner`)**
   - Revenue analytics (strictly separating confirmed collections from outstanding bills), Cash vs UPI splits, best/least-selling dishes, and CSV/PDF reports.
   - High-res printable table tent QR code studio (`PNG` download, bulk print, secret rotation).
   - Menu CRUD, ingredient stock & recipe auto-sync, staff role provisioning, audit logs, and GSTIN/billing configuration.

---

## Quick Start (Local Development)

1. **Install dependencies:**
   ```bash
   npm install
   ```
2. **Setup Supabase:** Follow [docs/SUPABASE_SETUP.md](docs/SUPABASE_SETUP.md) to run migrations (`001_schema.sql`, `002_rpc_functions.sql`, `003_rls_and_storage.sql`), seed data (`seed.sql`), and bootstrap staff accounts.
3. **Configure Environment Variables:**
   ```bash
   cp .env.example .env.local
   ```
   Fill in your Supabase URL, keys, and `SESSION_HMAC_SECRET`.
4. **Run API & Frontend concurrently:**
   ```bash
   npm run dev
   ```
   - Frontend: `http://localhost:5173`
   - Backend API: `http://localhost:4000/api/health`

## Verification & Deployment
- **Tests & Checks:** See [docs/TESTING.md](docs/TESTING.md)
- **Vercel Deployment:** See [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md)
- **Security & Payment Compliance:** See [docs/SECURITY_CHECKLIST.md](docs/SECURITY_CHECKLIST.md)
