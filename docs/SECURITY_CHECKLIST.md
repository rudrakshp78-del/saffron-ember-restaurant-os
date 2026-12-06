# Security & Counter-Payment Compliance Checklist

## Counter-Payment Compliance
- [x] Zero Razorpay, Stripe, PayPal, or payment gateway SDKs installed in frontend or backend.
- [x] Zero online checkout endpoints, payment links, or customer-facing payment initiation buttons.
- [x] Customer billing screen explicitly instructs: `"Your final bill is ready. Please pay at the restaurant counter."`
- [x] Only authenticated `owner`, `admin`, and `manager` roles can record manual counter payments (`POST /api/manager/payments`).
- [x] Every manual payment records `confirmed_by_staff_id`, `received_at`, `payment_method`, `idempotency_key`, and writes an immutable `audit_logs` entry.

## Authentication, Sessions & RLS
- [x] `SUPABASE_SERVICE_ROLE_KEY` and `SESSION_HMAC_SECRET` exist ONLY in backend environment variables (never `VITE_*`).
- [x] Customer table sessions use HMAC-SHA256 signed tokens verified via `crypto.timingSafeEqual` and stored as SHA-256 hashes in `table_sessions`.
- [x] `anon` PostgreSQL role has zero `SELECT` access to `table_sessions`, `orders`, `order_items`, `invoices`, `payments`, `users`, `user_roles`, `restaurant_settings`, or `audit_logs`.
- [x] Customer realtime notifications broadcast on unguessable per-session `realtime_topic` channels and authenticated SSE streams.

## Input Validation, Integrity & Hardening
- [x] All Express routes validate JSON payloads with strict `zod` schemas (`validateBody`).
- [x] `helmet()` security headers, strict CORS allowlist, and rate limiting (`express-rate-limit`) enforced on `/api` and `/api/customer/ai-assistant`.
- [x] Backend billing engine computes all totals in integer paise strictly from live DB prices (`menu_items`, `menu_customizations`).
- [x] Orders cannot be silently edited once `status` advances to `SENT_TO_KITCHEN` or beyond (`409 ORDER_LOCKED_IN_KITCHEN`).
- [x] Inventory deduction and reversal enforce `UNIQUE (order_id, ingredient_id, transaction_type)` to prevent double deduction on retries.
- [x] Invoice generation checks `business_details_verified && tax_configured` and prevents double billing via `orders.billed_invoice_id`.
