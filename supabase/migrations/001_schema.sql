-- ============================================================================
-- Migration 001: Normalized Relational Schema for QR Restaurant Ordering,
-- Kitchen Management & Automated Counter-Billing System
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. Restaurants
CREATE TABLE IF NOT EXISTS public.restaurants (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  slug TEXT NOT NULL UNIQUE,
  logo_url TEXT,
  address TEXT,
  phone TEXT,
  email TEXT,
  gstin TEXT,
  currency_code TEXT NOT NULL DEFAULT 'INR',
  currency_symbol TEXT NOT NULL DEFAULT '₹',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. Restaurant Settings
CREATE TABLE IF NOT EXISTS public.restaurant_settings (
  restaurant_id UUID PRIMARY KEY REFERENCES public.restaurants(id) ON DELETE CASCADE,
  default_gst_bps INTEGER NOT NULL DEFAULT 500 CHECK (default_gst_bps >= 0 AND default_gst_bps <= 2800),
  service_charge_bps INTEGER NOT NULL DEFAULT 0 CHECK (service_charge_bps >= 0 AND service_charge_bps <= 2000),
  order_policy TEXT NOT NULL DEFAULT 'RUNNING_TAB' CHECK (order_policy IN ('RUNNING_TAB', 'SEPARATE_ORDER')),
  require_qr_token BOOLEAN NOT NULL DEFAULT FALSE,
  auto_sync_inventory BOOLEAN NOT NULL DEFAULT TRUE,
  business_details_verified BOOLEAN NOT NULL DEFAULT FALSE,
  tax_configured BOOLEAN NOT NULL DEFAULT FALSE,
  session_ttl_minutes INTEGER NOT NULL DEFAULT 240 CHECK (session_ttl_minutes >= 30 AND session_ttl_minutes <= 1440),
  invoice_seq BIGINT NOT NULL DEFAULT 0,
  order_seq BIGINT NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3. Staff Users Profile (linked to Supabase Auth auth.users)
CREATE TABLE IF NOT EXISTS public.users (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  restaurant_id UUID NOT NULL REFERENCES public.restaurants(id) ON DELETE CASCADE,
  full_name TEXT NOT NULL,
  email TEXT NOT NULL,
  phone TEXT,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (restaurant_id, email)
);

-- 4. Kitchen Stations (declared before user_roles so chefs can optionally bind to a station)
CREATE TABLE IF NOT EXISTS public.kitchen_stations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  restaurant_id UUID NOT NULL REFERENCES public.restaurants(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  slug TEXT NOT NULL,
  display_order INTEGER NOT NULL DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (restaurant_id, slug)
);

-- 5. User Roles (RBAC)
CREATE TABLE IF NOT EXISTS public.user_roles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  restaurant_id UUID NOT NULL REFERENCES public.restaurants(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('owner', 'admin', 'manager', 'chef', 'kitchen_staff')),
  assigned_station_id UUID REFERENCES public.kitchen_stations(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, restaurant_id, role)
);

-- 6. Restaurant Tables
CREATE TABLE IF NOT EXISTS public.restaurant_tables (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  restaurant_id UUID NOT NULL REFERENCES public.restaurants(id) ON DELETE CASCADE,
  table_code TEXT NOT NULL,
  table_number TEXT NOT NULL,
  capacity INTEGER NOT NULL DEFAULT 4 CHECK (capacity > 0 AND capacity <= 40),
  zone TEXT NOT NULL DEFAULT 'Main Dining',
  qr_secret TEXT NOT NULL DEFAULT encode(gen_random_bytes(16), 'hex'),
  status TEXT NOT NULL DEFAULT 'AVAILABLE' CHECK (
    status IN (
      'AVAILABLE',
      'OCCUPIED',
      'ORDER_PENDING',
      'FOOD_PREPARING',
      'BILL_REQUESTED',
      'PAYMENT_PENDING',
      'PAID'
    )
  ),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (restaurant_id, table_code),
  UNIQUE (restaurant_id, table_number)
);

-- 7. Customer Table Sessions (Zero-account QR dining sessions)
CREATE TABLE IF NOT EXISTS public.table_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  restaurant_id UUID NOT NULL REFERENCES public.restaurants(id) ON DELETE CASCADE,
  table_id UUID NOT NULL REFERENCES public.restaurant_tables(id) ON DELETE CASCADE,
  session_code TEXT NOT NULL,
  session_token_hash TEXT NOT NULL UNIQUE,
  realtime_topic TEXT NOT NULL,
  guest_count INTEGER NOT NULL DEFAULT 2 CHECK (guest_count > 0),
  status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'BILL_REQUESTED', 'CLOSED')),
  expires_at TIMESTAMPTZ NOT NULL,
  closed_at TIMESTAMPTZ,
  closed_by_staff_id UUID REFERENCES public.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 8. Categories
CREATE TABLE IF NOT EXISTS public.categories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  restaurant_id UUID NOT NULL REFERENCES public.restaurants(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  slug TEXT NOT NULL,
  description TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (restaurant_id, slug)
);

-- 9. Menu Items (Prices stored strictly in integer paise)
CREATE TABLE IF NOT EXISTS public.menu_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  restaurant_id UUID NOT NULL REFERENCES public.restaurants(id) ON DELETE CASCADE,
  category_id UUID NOT NULL REFERENCES public.categories(id) ON DELETE RESTRICT,
  kitchen_station_id UUID NOT NULL REFERENCES public.kitchen_stations(id) ON DELETE RESTRICT,
  name TEXT NOT NULL,
  description TEXT NOT NULL,
  price_paise INTEGER NOT NULL CHECK (price_paise > 0),
  dietary_type TEXT NOT NULL DEFAULT 'veg' CHECK (dietary_type IN ('veg', 'non_veg', 'egg')),
  prep_time_minutes INTEGER NOT NULL DEFAULT 15 CHECK (prep_time_minutes > 0),
  gst_rate_bps INTEGER NOT NULL DEFAULT 500 CHECK (gst_rate_bps >= 0 AND gst_rate_bps <= 2800),
  tax_category TEXT NOT NULL DEFAULT 'RESTAURANT_FOOD',
  image_url TEXT,
  allergens TEXT[] NOT NULL DEFAULT '{}',
  ingredients_summary TEXT,
  spice_level TEXT,
  is_popular BOOLEAN NOT NULL DEFAULT FALSE,
  is_available BOOLEAN NOT NULL DEFAULT TRUE,
  price_version INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 10. Menu Customizations
CREATE TABLE IF NOT EXISTS public.menu_customizations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  menu_item_id UUID NOT NULL REFERENCES public.menu_items(id) ON DELETE CASCADE,
  group_name TEXT NOT NULL,
  option_name TEXT NOT NULL,
  selection_type TEXT NOT NULL DEFAULT 'single' CHECK (selection_type IN ('single', 'multiple')),
  is_required BOOLEAN NOT NULL DEFAULT FALSE,
  price_delta_paise INTEGER NOT NULL DEFAULT 0 CHECK (price_delta_paise >= 0),
  is_available BOOLEAN NOT NULL DEFAULT TRUE,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 11. Ingredients (Inventory)
CREATE TABLE IF NOT EXISTS public.ingredients (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  restaurant_id UUID NOT NULL REFERENCES public.restaurants(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  unit TEXT NOT NULL,
  current_stock NUMERIC(12, 3) NOT NULL DEFAULT 0 CHECK (current_stock >= 0),
  min_threshold NUMERIC(12, 3) NOT NULL DEFAULT 0 CHECK (min_threshold >= 0),
  cost_per_unit_paise INTEGER NOT NULL DEFAULT 0 CHECK (cost_per_unit_paise >= 0),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (restaurant_id, name)
);

-- 12. Recipes (Ingredient usage per dish)
CREATE TABLE IF NOT EXISTS public.recipes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  menu_item_id UUID NOT NULL REFERENCES public.menu_items(id) ON DELETE CASCADE,
  ingredient_id UUID NOT NULL REFERENCES public.ingredients(id) ON DELETE RESTRICT,
  quantity_required NUMERIC(12, 3) NOT NULL CHECK (quantity_required > 0),
  UNIQUE (menu_item_id, ingredient_id)
);

-- 13. Invoices (declared before orders so orders.billed_invoice_id can reference it)
CREATE TABLE IF NOT EXISTS public.invoices (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  restaurant_id UUID NOT NULL REFERENCES public.restaurants(id) ON DELETE CASCADE,
  table_id UUID NOT NULL REFERENCES public.restaurant_tables(id) ON DELETE RESTRICT,
  table_session_id UUID NOT NULL REFERENCES public.table_sessions(id) ON DELETE RESTRICT,
  invoice_number TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'GENERATED' CHECK (status IN ('GENERATED', 'VOID')),
  payment_status TEXT NOT NULL DEFAULT 'UNPAID' CHECK (payment_status IN ('UNPAID', 'PARTIALLY_PAID', 'PAID')),
  subtotal_paise INTEGER NOT NULL CHECK (subtotal_paise >= 0),
  discount_paise INTEGER NOT NULL DEFAULT 0 CHECK (discount_paise >= 0),
  discount_reason TEXT,
  taxable_paise INTEGER NOT NULL CHECK (taxable_paise >= 0),
  cgst_paise INTEGER NOT NULL CHECK (cgst_paise >= 0),
  sgst_paise INTEGER NOT NULL CHECK (sgst_paise >= 0),
  service_charge_paise INTEGER NOT NULL DEFAULT 0 CHECK (service_charge_paise >= 0),
  grand_total_paise INTEGER NOT NULL CHECK (grand_total_paise >= 0),
  paid_paise INTEGER NOT NULL DEFAULT 0 CHECK (paid_paise >= 0),
  balance_paise INTEGER NOT NULL CHECK (balance_paise >= 0),
  business_snapshot JSONB NOT NULL,
  generated_by_staff_id UUID REFERENCES public.users(id) ON DELETE SET NULL,
  generated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (restaurant_id, invoice_number)
);

-- 14. Orders
CREATE TABLE IF NOT EXISTS public.orders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  restaurant_id UUID NOT NULL REFERENCES public.restaurants(id) ON DELETE CASCADE,
  table_id UUID NOT NULL REFERENCES public.restaurant_tables(id) ON DELETE RESTRICT,
  table_session_id UUID NOT NULL REFERENCES public.table_sessions(id) ON DELETE RESTRICT,
  order_number TEXT NOT NULL,
  idempotency_key TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'PLACED' CHECK (
    status IN (
      'PLACED',
      'CONFIRMED',
      'SENT_TO_KITCHEN',
      'PREPARING',
      'READY',
      'SERVED',
      'CANCELLED',
      'REJECTED'
    )
  ),
  special_instructions TEXT,
  subtotal_paise INTEGER NOT NULL CHECK (subtotal_paise >= 0),
  tax_paise INTEGER NOT NULL CHECK (tax_paise >= 0),
  service_charge_paise INTEGER NOT NULL DEFAULT 0 CHECK (service_charge_paise >= 0),
  total_paise INTEGER NOT NULL CHECK (total_paise >= 0),
  total_quantity INTEGER NOT NULL CHECK (total_quantity > 0),
  estimated_prep_minutes INTEGER NOT NULL DEFAULT 15,
  rejection_reason TEXT,
  cancellation_reason TEXT,
  billed_invoice_id UUID REFERENCES public.invoices(id) ON DELETE SET NULL,
  inventory_deducted_at TIMESTAMPTZ,
  placed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  confirmed_at TIMESTAMPTZ,
  sent_to_kitchen_at TIMESTAMPTZ,
  ready_at TIMESTAMPTZ,
  served_at TIMESTAMPTZ,
  cancelled_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (restaurant_id, order_number),
  UNIQUE (table_session_id, idempotency_key)
);

-- 15. Order Items
CREATE TABLE IF NOT EXISTS public.order_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id UUID NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  menu_item_id UUID NOT NULL REFERENCES public.menu_items(id) ON DELETE RESTRICT,
  kitchen_station_id UUID NOT NULL REFERENCES public.kitchen_stations(id) ON DELETE RESTRICT,
  item_name TEXT NOT NULL,
  unit_price_paise INTEGER NOT NULL CHECK (unit_price_paise >= 0),
  customization_delta_paise INTEGER NOT NULL DEFAULT 0 CHECK (customization_delta_paise >= 0),
  selected_customizations JSONB NOT NULL DEFAULT '[]'::jsonb,
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  gst_rate_bps INTEGER NOT NULL DEFAULT 500 CHECK (gst_rate_bps >= 0),
  line_subtotal_paise INTEGER NOT NULL CHECK (line_subtotal_paise >= 0),
  line_tax_paise INTEGER NOT NULL CHECK (line_tax_paise >= 0),
  special_instructions TEXT,
  status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'CANCELLED')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 16. Kitchen Tasks (per item routed automatically to kitchen stations)
CREATE TABLE IF NOT EXISTS public.kitchen_tasks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  restaurant_id UUID NOT NULL REFERENCES public.restaurants(id) ON DELETE CASCADE,
  order_id UUID NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  order_item_id UUID NOT NULL UNIQUE REFERENCES public.order_items(id) ON DELETE CASCADE,
  kitchen_station_id UUID NOT NULL REFERENCES public.kitchen_stations(id) ON DELETE RESTRICT,
  table_id UUID NOT NULL REFERENCES public.restaurant_tables(id) ON DELETE RESTRICT,
  status TEXT NOT NULL DEFAULT 'NEW' CHECK (
    status IN ('NEW', 'ACCEPTED', 'PREPARING', 'READY', 'SERVED', 'CANCELLED')
  ),
  priority TEXT NOT NULL DEFAULT 'NORMAL' CHECK (priority IN ('NORMAL', 'HIGH', 'URGENT')),
  prep_time_minutes INTEGER NOT NULL DEFAULT 15,
  assigned_chef_id UUID REFERENCES public.users(id) ON DELETE SET NULL,
  accepted_at TIMESTAMPTZ,
  started_at TIMESTAMPTZ,
  ready_at TIMESTAMPTZ,
  served_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 17. Order Status History
CREATE TABLE IF NOT EXISTS public.order_status_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id UUID NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  from_status TEXT,
  to_status TEXT NOT NULL,
  changed_by_type TEXT NOT NULL CHECK (changed_by_type IN ('customer', 'staff', 'system')),
  changed_by_id UUID,
  note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 18. Inventory Transactions (unique constraint prevents double deduction per order/ingredient)
CREATE TABLE IF NOT EXISTS public.inventory_transactions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  restaurant_id UUID NOT NULL REFERENCES public.restaurants(id) ON DELETE CASCADE,
  ingredient_id UUID NOT NULL REFERENCES public.ingredients(id) ON DELETE RESTRICT,
  order_id UUID REFERENCES public.orders(id) ON DELETE SET NULL,
  transaction_type TEXT NOT NULL CHECK (
    transaction_type IN ('PURCHASE', 'ORDER_DEDUCTION', 'ORDER_REVERSAL', 'WASTAGE', 'ADJUSTMENT')
  ),
  quantity_delta NUMERIC(12, 3) NOT NULL,
  notes TEXT,
  created_by_staff_id UUID REFERENCES public.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_inventory_order_deduction
  ON public.inventory_transactions (order_id, ingredient_id, transaction_type)
  WHERE order_id IS NOT NULL AND transaction_type IN ('ORDER_DEDUCTION', 'ORDER_REVERSAL');

-- 19. Invoice Line Items
CREATE TABLE IF NOT EXISTS public.invoice_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  invoice_id UUID NOT NULL REFERENCES public.invoices(id) ON DELETE CASCADE,
  order_id UUID NOT NULL REFERENCES public.orders(id) ON DELETE RESTRICT,
  order_item_id UUID REFERENCES public.order_items(id) ON DELETE SET NULL,
  description TEXT NOT NULL,
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  unit_price_paise INTEGER NOT NULL CHECK (unit_price_paise >= 0),
  gst_rate_bps INTEGER NOT NULL CHECK (gst_rate_bps >= 0),
  taxable_paise INTEGER NOT NULL CHECK (taxable_paise >= 0),
  cgst_paise INTEGER NOT NULL CHECK (cgst_paise >= 0),
  sgst_paise INTEGER NOT NULL CHECK (sgst_paise >= 0),
  total_paise INTEGER NOT NULL CHECK (total_paise >= 0)
);

-- 20. Counter Payments (Manual staff-recorded collections ONLY — NO online gateway fields)
CREATE TABLE IF NOT EXISTS public.payments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  restaurant_id UUID NOT NULL REFERENCES public.restaurants(id) ON DELETE CASCADE,
  invoice_id UUID NOT NULL REFERENCES public.invoices(id) ON DELETE RESTRICT,
  idempotency_key TEXT NOT NULL,
  amount_paise INTEGER NOT NULL CHECK (amount_paise > 0),
  payment_method TEXT NOT NULL CHECK (payment_method IN ('CASH', 'UPI', 'GOOGLE_PAY', 'PHONEPE', 'OTHER')),
  method_label TEXT,
  reference_note TEXT,
  confirmed_by_staff_id UUID NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  received_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (invoice_id, idempotency_key)
);

-- 21. Real-time Notifications
CREATE TABLE IF NOT EXISTS public.notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  restaurant_id UUID NOT NULL REFERENCES public.restaurants(id) ON DELETE CASCADE,
  target_role TEXT,
  target_user_id UUID REFERENCES public.users(id) ON DELETE CASCADE,
  table_session_id UUID REFERENCES public.table_sessions(id) ON DELETE CASCADE,
  type TEXT NOT NULL,
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  is_read BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 22. Security & Operations Audit Logs
CREATE TABLE IF NOT EXISTS public.audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  restaurant_id UUID NOT NULL REFERENCES public.restaurants(id) ON DELETE CASCADE,
  actor_user_id UUID REFERENCES public.users(id) ON DELETE SET NULL,
  actor_role TEXT,
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id UUID,
  before_data JSONB,
  after_data JSONB,
  ip_address TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ============================================================================
-- Performance & Query Indexes
-- ============================================================================
CREATE INDEX IF NOT EXISTS idx_tables_restaurant_status ON public.restaurant_tables (restaurant_id, status);
CREATE INDEX IF NOT EXISTS idx_sessions_table_status ON public.table_sessions (table_id, status, expires_at);
CREATE INDEX IF NOT EXISTS idx_menu_items_restaurant_cat ON public.menu_items (restaurant_id, category_id, is_available);
CREATE INDEX IF NOT EXISTS idx_orders_restaurant_placed ON public.orders (restaurant_id, placed_at DESC);
CREATE INDEX IF NOT EXISTS idx_orders_session_status ON public.orders (table_session_id, status);
CREATE INDEX IF NOT EXISTS idx_order_items_order ON public.order_items (order_id);
CREATE INDEX IF NOT EXISTS idx_kitchen_tasks_station_status ON public.kitchen_tasks (restaurant_id, kitchen_station_id, status, created_at);
CREATE INDEX IF NOT EXISTS idx_invoices_session_status ON public.invoices (table_session_id, status, payment_status);
CREATE INDEX IF NOT EXISTS idx_invoices_restaurant_generated ON public.invoices (restaurant_id, generated_at DESC);
CREATE INDEX IF NOT EXISTS idx_payments_invoice ON public.payments (invoice_id, received_at DESC);
CREATE INDEX IF NOT EXISTS idx_payments_restaurant_received ON public.payments (restaurant_id, received_at DESC);
CREATE INDEX IF NOT EXISTS idx_notifications_target ON public.notifications (restaurant_id, target_role, is_read, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_restaurant ON public.audit_logs (restaurant_id, created_at DESC);
