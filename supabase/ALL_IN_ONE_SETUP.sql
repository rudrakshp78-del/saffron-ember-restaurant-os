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
  currency_symbol TEXT NOT NULL DEFAULT 'â‚¹',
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

-- 20. Counter Payments (Manual staff-recorded collections ONLY â€” NO online gateway fields)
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


-- ============================================================================
-- Migration 002: Atomic PostgreSQL RPC Functions (ACID Transactions & Locking)
-- ============================================================================

-- Helper: Trigger function for updated_at timestamps
CREATE OR REPLACE FUNCTION public.touch_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$;

DO $$
DECLARE
  tbl TEXT;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'restaurants', 'restaurant_settings', 'users', 'restaurant_tables',
    'table_sessions', 'menu_items', 'ingredients', 'orders',
    'kitchen_tasks', 'invoices'
  ]
  LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS trg_touch_%I ON public.%I;', tbl, tbl);
    EXECUTE format(
      'CREATE TRIGGER trg_touch_%I BEFORE UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();',
      tbl, tbl
    );
  END LOOP;
END;
$$;

-- Helper: Bump menu_items.price_version automatically whenever price_paise changes
CREATE OR REPLACE FUNCTION public.bump_menu_price_version()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.price_paise IS DISTINCT FROM OLD.price_paise THEN
    NEW.price_version = OLD.price_version + 1;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_bump_menu_price_version ON public.menu_items;
CREATE TRIGGER trg_bump_menu_price_version
  BEFORE UPDATE ON public.menu_items
  FOR EACH ROW
  EXECUTE FUNCTION public.bump_menu_price_version();

-- ============================================================================
-- RPC 1: Send Order to Kitchen + Create Station Tasks + Deduct Inventory Once
-- ============================================================================
CREATE OR REPLACE FUNCTION public.send_order_to_kitchen_atomic(
  p_order_id UUID,
  p_staff_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_order public.orders%ROWTYPE;
  v_settings public.restaurant_settings%ROWTYPE;
  v_item RECORD;
  v_recipe RECORD;
  v_tasks_created INTEGER := 0;
BEGIN
  SELECT * INTO v_order FROM public.orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'ORDER_NOT_FOUND';
  END IF;

  IF v_order.status NOT IN ('PLACED', 'CONFIRMED') THEN
    RAISE EXCEPTION 'ORDER_ALREADY_IN_KITCHEN_OR_CLOSED:%', v_order.status;
  END IF;

  SELECT * INTO v_settings FROM public.restaurant_settings WHERE restaurant_id = v_order.restaurant_id;

  -- Confirm & transition to SENT_TO_KITCHEN
  UPDATE public.orders
  SET
    status = 'SENT_TO_KITCHEN',
    confirmed_at = COALESCE(confirmed_at, NOW()),
    sent_to_kitchen_at = NOW()
  WHERE id = v_order.id;

  -- Route each active item to its assigned kitchen station
  FOR v_item IN
    SELECT oi.*, mi.prep_time_minutes
    FROM public.order_items oi
    JOIN public.menu_items mi ON mi.id = oi.menu_item_id
    WHERE oi.order_id = v_order.id AND oi.status = 'ACTIVE'
  LOOP
    INSERT INTO public.kitchen_tasks (
      restaurant_id, order_id, order_item_id, kitchen_station_id,
      table_id, status, priority, prep_time_minutes
    )
    VALUES (
      v_order.restaurant_id, v_order.id, v_item.id, v_item.kitchen_station_id,
      v_order.table_id, 'NEW', 'NORMAL', v_item.prep_time_minutes
    )
    ON CONFLICT (order_item_id) DO NOTHING;
    v_tasks_created := v_tasks_created + 1;

    -- Idempotent inventory deduction (once per order + ingredient)
    IF COALESCE(v_settings.auto_sync_inventory, TRUE) AND v_order.inventory_deducted_at IS NULL THEN
      FOR v_recipe IN
        SELECT r.ingredient_id, (r.quantity_required * v_item.quantity) AS deduct_qty
        FROM public.recipes r
        WHERE r.menu_item_id = v_item.menu_item_id
      LOOP
        INSERT INTO public.inventory_transactions (
          restaurant_id, ingredient_id, order_id, transaction_type, quantity_delta, notes, created_by_staff_id
        )
        VALUES (
          v_order.restaurant_id, v_recipe.ingredient_id, v_order.id, 'ORDER_DEDUCTION',
          -v_recipe.deduct_qty, 'Auto deduction on kitchen dispatch ' || v_order.order_number, p_staff_id
        )
        ON CONFLICT (order_id, ingredient_id, transaction_type)
        WHERE order_id IS NOT NULL AND transaction_type IN ('ORDER_DEDUCTION', 'ORDER_REVERSAL')
        DO NOTHING;

        IF FOUND THEN
          UPDATE public.ingredients
          SET current_stock = GREATEST(0, current_stock - v_recipe.deduct_qty)
          WHERE id = v_recipe.ingredient_id;
        END IF;
      END LOOP;
    END IF;
  END LOOP;

  IF COALESCE(v_settings.auto_sync_inventory, TRUE) AND v_order.inventory_deducted_at IS NULL THEN
    UPDATE public.orders SET inventory_deducted_at = NOW() WHERE id = v_order.id;

    -- Mark dishes unavailable if any linked recipe ingredient fell below required quantity
    UPDATE public.menu_items mi
    SET is_available = FALSE
    WHERE mi.restaurant_id = v_order.restaurant_id
      AND mi.is_available = TRUE
      AND EXISTS (
        SELECT 1
        FROM public.recipes r
        JOIN public.ingredients ing ON ing.id = r.ingredient_id
        WHERE r.menu_item_id = mi.id
          AND ing.current_stock < r.quantity_required
      );
  END IF;

  -- Update table status
  UPDATE public.restaurant_tables
  SET status = 'FOOD_PREPARING'
  WHERE id = v_order.table_id AND status IN ('AVAILABLE', 'OCCUPIED', 'ORDER_PENDING');

  -- History + Chef notifications + Audit
  INSERT INTO public.order_status_history (order_id, from_status, to_status, changed_by_type, changed_by_id, note)
  VALUES (v_order.id, v_order.status, 'SENT_TO_KITCHEN', 'staff', p_staff_id, 'Order verified and routed to kitchen');

  INSERT INTO public.notifications (restaurant_id, target_role, table_session_id, type, title, message, metadata)
  VALUES
    (v_order.restaurant_id, 'chef', NULL, 'KITCHEN_NEW_ORDER', 'New Kitchen Ticket', 'Order ' || v_order.order_number || ' sent to kitchen', jsonb_build_object('order_id', v_order.id, 'order_number', v_order.order_number)),
    (v_order.restaurant_id, 'customer', v_order.table_session_id, 'ORDER_SENT_TO_KITCHEN', 'Sent to Kitchen', 'Your order ' || v_order.order_number || ' is now with our chefs', jsonb_build_object('order_id', v_order.id));

  INSERT INTO public.audit_logs (restaurant_id, actor_user_id, actor_role, action, entity_type, entity_id, after_data)
  VALUES (v_order.restaurant_id, p_staff_id, 'staff', 'SEND_TO_KITCHEN', 'order', v_order.id, jsonb_build_object('tasks_created', v_tasks_created));

  RETURN jsonb_build_object('order_id', v_order.id, 'status', 'SENT_TO_KITCHEN', 'tasks_created', v_tasks_created);
END;
$$;

-- ============================================================================
-- RPC 2: Record Counter Payment Atomically (Partial + Full + Idempotent)
-- ============================================================================
CREATE OR REPLACE FUNCTION public.record_payment_atomic(
  p_invoice_id UUID,
  p_staff_id UUID,
  p_idempotency_key TEXT,
  p_amount_paise INTEGER,
  p_payment_method TEXT,
  p_method_label TEXT DEFAULT NULL,
  p_reference_note TEXT DEFAULT NULL,
  p_notes TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_invoice public.invoices%ROWTYPE;
  v_existing public.payments%ROWTYPE;
  v_new_payment public.payments%ROWTYPE;
  v_new_paid INTEGER;
  v_new_balance INTEGER;
  v_new_status TEXT;
  v_unpaid_count INTEGER;
BEGIN
  IF p_amount_paise <= 0 THEN
    RAISE EXCEPTION 'INVALID_PAYMENT_AMOUNT';
  END IF;

  SELECT * INTO v_invoice FROM public.invoices WHERE id = p_invoice_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'INVOICE_NOT_FOUND';
  END IF;

  IF v_invoice.status <> 'GENERATED' THEN
    RAISE EXCEPTION 'INVOICE_VOIDED';
  END IF;

  -- Idempotency check
  SELECT * INTO v_existing
  FROM public.payments
  WHERE invoice_id = p_invoice_id AND idempotency_key = p_idempotency_key;
  IF FOUND THEN
    RETURN jsonb_build_object(
      'deduplicated', TRUE,
      'payment', to_jsonb(v_existing),
      'invoice_payment_status', v_invoice.payment_status,
      'balance_paise', v_invoice.balance_paise
    );
  END IF;

  IF p_amount_paise > v_invoice.balance_paise THEN
    RAISE EXCEPTION 'OVERPAYMENT_REJECTED:amount=% balance=%', p_amount_paise, v_invoice.balance_paise;
  END IF;

  INSERT INTO public.payments (
    restaurant_id, invoice_id, idempotency_key, amount_paise,
    payment_method, method_label, reference_note, confirmed_by_staff_id, notes
  )
  VALUES (
    v_invoice.restaurant_id, v_invoice.id, p_idempotency_key, p_amount_paise,
    p_payment_method, p_method_label, p_reference_note, p_staff_id, p_notes
  )
  RETURNING * INTO v_new_payment;

  v_new_paid := v_invoice.paid_paise + p_amount_paise;
  v_new_balance := v_invoice.grand_total_paise - v_new_paid;
  v_new_status := CASE WHEN v_new_balance = 0 THEN 'PAID' ELSE 'PARTIALLY_PAID' END;

  UPDATE public.invoices
  SET
    paid_paise = v_new_paid,
    balance_paise = v_new_balance,
    payment_status = v_new_status
  WHERE id = v_invoice.id;

  -- Check if session has any remaining unpaid invoices before setting table status to PAID
  SELECT COUNT(*) INTO v_unpaid_count
  FROM public.invoices
  WHERE table_session_id = v_invoice.table_session_id
    AND status = 'GENERATED'
    AND payment_status <> 'PAID';

  UPDATE public.restaurant_tables
  SET status = CASE WHEN v_unpaid_count = 0 THEN 'PAID' ELSE 'PAYMENT_PENDING' END
  WHERE id = v_invoice.table_id;

  INSERT INTO public.notifications (restaurant_id, target_role, table_session_id, type, title, message, metadata)
  VALUES (
    v_invoice.restaurant_id, 'customer', v_invoice.table_session_id,
    CASE WHEN v_new_balance = 0 THEN 'PAYMENT_COMPLETED' ELSE 'PAYMENT_PARTIAL' END,
    CASE WHEN v_new_balance = 0 THEN 'Payment Confirmed' ELSE 'Partial Payment Recorded' END,
    CASE WHEN v_new_balance = 0
      THEN 'Counter payment confirmed for ' || v_invoice.invoice_number || '. Thank you!'
      ELSE 'Partial counter payment recorded. Remaining balance updated.'
    END,
    jsonb_build_object('invoice_id', v_invoice.id, 'paid_paise', v_new_paid, 'balance_paise', v_new_balance)
  );

  INSERT INTO public.audit_logs (
    restaurant_id, actor_user_id, actor_role, action, entity_type, entity_id, before_data, after_data
  )
  VALUES (
    v_invoice.restaurant_id, p_staff_id, 'manager', 'RECORD_COUNTER_PAYMENT', 'invoice', v_invoice.id,
    jsonb_build_object('paid_paise', v_invoice.paid_paise, 'balance_paise', v_invoice.balance_paise),
    jsonb_build_object('payment_id', v_new_payment.id, 'amount_paise', p_amount_paise, 'method', p_payment_method, 'new_balance_paise', v_new_balance, 'payment_status', v_new_status)
  );

  RETURN jsonb_build_object(
    'deduplicated', FALSE,
    'payment', to_jsonb(v_new_payment),
    'invoice_payment_status', v_new_status,
    'paid_paise', v_new_paid,
    'balance_paise', v_new_balance
  );
END;
$$;


-- ============================================================================
-- Migration 003: Row Level Security (RLS), Realtime & Storage Policies
-- ============================================================================

-- Helper function: verify authenticated staff role for a restaurant
CREATE OR REPLACE FUNCTION public.has_restaurant_role(
  p_restaurant_id UUID,
  p_roles TEXT[]
)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.user_roles ur
    JOIN public.users u ON u.id = ur.user_id
    WHERE ur.user_id = auth.uid()
      AND ur.restaurant_id = p_restaurant_id
      AND u.is_active = TRUE
      AND ur.role = ANY(p_roles)
  );
$$;

-- Enable RLS across ALL 22 tables
ALTER TABLE public.restaurants ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.restaurant_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.kitchen_stations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.restaurant_tables ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.table_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.menu_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.menu_customizations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ingredients ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.recipes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.order_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.kitchen_tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.order_status_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.inventory_transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.invoices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.invoice_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;

-- Public catalog read-only policies (safe non-sensitive menu metadata only)
CREATE POLICY "Public read active restaurants"
  ON public.restaurants FOR SELECT
  USING (is_active = TRUE);

CREATE POLICY "Public read active categories"
  ON public.categories FOR SELECT
  USING (is_active = TRUE);

CREATE POLICY "Public read menu items"
  ON public.menu_items FOR SELECT
  USING (TRUE);

CREATE POLICY "Public read menu customizations"
  ON public.menu_customizations FOR SELECT
  USING (TRUE);

CREATE POLICY "Public read active kitchen stations"
  ON public.kitchen_stations FOR SELECT
  USING (is_active = TRUE);

-- NOTE: restaurant_tables, table_sessions, orders, order_items, invoices, payments,
-- audit_logs, users, user_roles, restaurant_settings have ZERO anon policies.
-- Customers access ONLY their own session data through verified Express API routes.

-- Staff self-profile & role visibility
CREATE POLICY "Staff read own user record"
  ON public.users FOR SELECT TO authenticated
  USING (id = auth.uid() OR public.has_restaurant_role(restaurant_id, ARRAY['owner', 'admin']));

CREATE POLICY "Staff read own roles"
  ON public.user_roles FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.has_restaurant_role(restaurant_id, ARRAY['owner', 'admin']));

-- Restaurant settings: Managers can read operational settings; Owner/Admin manage all
CREATE POLICY "Managers and owners read settings"
  ON public.restaurant_settings FOR SELECT TO authenticated
  USING (public.has_restaurant_role(restaurant_id, ARRAY['owner', 'admin', 'manager']));

CREATE POLICY "Owners and admins update settings"
  ON public.restaurant_settings FOR UPDATE TO authenticated
  USING (public.has_restaurant_role(restaurant_id, ARRAY['owner', 'admin']));

-- Tables & Sessions: Manager, Admin, Owner, Chef (read table number for tickets)
CREATE POLICY "Staff read tables"
  ON public.restaurant_tables FOR SELECT TO authenticated
  USING (public.has_restaurant_role(restaurant_id, ARRAY['owner', 'admin', 'manager', 'chef', 'kitchen_staff']));

CREATE POLICY "Managers and admins manage tables"
  ON public.restaurant_tables FOR ALL TO authenticated
  USING (public.has_restaurant_role(restaurant_id, ARRAY['owner', 'admin', 'manager']));

CREATE POLICY "Managers read sessions"
  ON public.table_sessions FOR SELECT TO authenticated
  USING (public.has_restaurant_role(restaurant_id, ARRAY['owner', 'admin', 'manager']));

-- Orders & Order Items & Kitchen Tasks: Operational staff read/update
CREATE POLICY "Staff read orders"
  ON public.orders FOR SELECT TO authenticated
  USING (public.has_restaurant_role(restaurant_id, ARRAY['owner', 'admin', 'manager', 'chef', 'kitchen_staff']));

CREATE POLICY "Staff read order items"
  ON public.order_items FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.orders o
      WHERE o.id = order_id
        AND public.has_restaurant_role(o.restaurant_id, ARRAY['owner', 'admin', 'manager', 'chef', 'kitchen_staff'])
    )
  );

CREATE POLICY "Staff read order status history"
  ON public.order_status_history FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.orders o
      WHERE o.id = order_id
        AND public.has_restaurant_role(o.restaurant_id, ARRAY['owner', 'admin', 'manager', 'chef', 'kitchen_staff'])
    )
  );

CREATE POLICY "Kitchen staff read and update kitchen tasks"
  ON public.kitchen_tasks FOR SELECT TO authenticated
  USING (public.has_restaurant_role(restaurant_id, ARRAY['owner', 'admin', 'manager', 'chef', 'kitchen_staff']));

-- Invoices & Payments: STRICTLY Manager, Admin, Owner (Chefs & Kitchen Staff EXCLUDED)
CREATE POLICY "Managers and owners read invoices"
  ON public.invoices FOR SELECT TO authenticated
  USING (public.has_restaurant_role(restaurant_id, ARRAY['owner', 'admin', 'manager']));

CREATE POLICY "Managers and owners read invoice items"
  ON public.invoice_items FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.invoices inv
      WHERE inv.id = invoice_id
        AND public.has_restaurant_role(inv.restaurant_id, ARRAY['owner', 'admin', 'manager'])
    )
  );

CREATE POLICY "Managers and owners read payments"
  ON public.payments FOR SELECT TO authenticated
  USING (public.has_restaurant_role(restaurant_id, ARRAY['owner', 'admin', 'manager']));

-- Inventory: Manager, Admin, Owner
CREATE POLICY "Managers and owners read ingredients"
  ON public.ingredients FOR SELECT TO authenticated
  USING (public.has_restaurant_role(restaurant_id, ARRAY['owner', 'admin', 'manager', 'chef']));

CREATE POLICY "Managers and owners read recipes"
  ON public.recipes FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.menu_items mi
      WHERE mi.id = menu_item_id
        AND public.has_restaurant_role(mi.restaurant_id, ARRAY['owner', 'admin', 'manager', 'chef'])
    )
  );

CREATE POLICY "Managers and owners read inventory transactions"
  ON public.inventory_transactions FOR SELECT TO authenticated
  USING (public.has_restaurant_role(restaurant_id, ARRAY['owner', 'admin', 'manager']));

-- Notifications: Staff read notifications for their restaurant (non-customer)
CREATE POLICY "Staff read notifications"
  ON public.notifications FOR SELECT TO authenticated
  USING (
    target_role IS DISTINCT FROM 'customer'
    AND public.has_restaurant_role(restaurant_id, ARRAY['owner', 'admin', 'manager', 'chef', 'kitchen_staff'])
  );

-- Audit Logs: Owner & Admin only
CREATE POLICY "Owners and admins read audit logs"
  ON public.audit_logs FOR SELECT TO authenticated
  USING (public.has_restaurant_role(restaurant_id, ARRAY['owner', 'admin']));

-- ============================================================================
-- Supabase Realtime Publication
-- ============================================================================
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE
      public.orders,
      public.order_items,
      public.kitchen_tasks,
      public.restaurant_tables,
      public.invoices,
      public.payments,
      public.notifications;
  END IF;
EXCEPTION WHEN duplicate_object THEN
  NULL;
END;
$$;

-- ============================================================================
-- Explicit PostgreSQL Schema & Table Grants (ensures service_role & RLS work)
-- ============================================================================
GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
GRANT ALL ON ALL TABLES IN SCHEMA public TO service_role;
GRANT ALL ON ALL SEQUENCES IN SCHEMA public TO service_role;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO service_role;
GRANT SELECT ON public.restaurants, public.categories, public.menu_items, public.menu_customizations, public.kitchen_stations TO anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO authenticated;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO authenticated;

-- ============================================================================
-- Supabase Storage Bucket for Menu Food Photos & Restaurant Logo
-- ============================================================================
INSERT INTO storage.buckets (id, name, public)
VALUES ('menu-images', 'menu-images', TRUE)
ON CONFLICT (id) DO NOTHING;

CREATE POLICY "Public view menu images"
  ON storage.objects FOR SELECT
  USING (bucket_id = 'menu-images');

CREATE POLICY "Authenticated staff upload menu images"
  ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'menu-images');

CREATE POLICY "Authenticated staff update menu images"
  ON storage.objects FOR UPDATE TO authenticated
  USING (bucket_id = 'menu-images');


-- ============================================================================
-- Seed Data: Saffron & Ember Kitchen (100% Pure Vegetarian)
-- Includes 10 categories, 4 kitchen stations, 10 tables, 20 pure veg
-- dishes with customizations, ingredients & recipe links.
-- Safe to run repeatedly (idempotent deterministic UUIDs).
-- ============================================================================

DO $$
DECLARE
  v_rest_id UUID := '11111111-1111-4111-8111-111111111111';

  -- Kitchen Stations
  v_st_main UUID := '22222222-2222-4222-8222-222222222201';
  v_st_tandoor UUID := '22222222-2222-4222-8222-222222222202';
  v_st_bev UUID := '22222222-2222-4222-8222-222222222203';
  v_st_des UUID := '22222222-2222-4222-8222-222222222204';

  -- Categories (All 10 required categories)
  v_cat_starters UUID := '33333333-3333-4333-8333-333333333301';
  v_cat_main UUID := '33333333-3333-4333-8333-333333333302';
  v_cat_indian UUID := '33333333-3333-4333-8333-333333333303';
  v_cat_chinese UUID := '33333333-3333-4333-8333-333333333304';
  v_cat_italian UUID := '33333333-3333-4333-8333-333333333305';
  v_cat_pizza UUID := '33333333-3333-4333-8333-333333333306';
  v_cat_burgers UUID := '33333333-3333-4333-8333-333333333307';
  v_cat_bev UUID := '33333333-3333-4333-8333-333333333308';
  v_cat_des UUID := '33333333-3333-4333-8333-333333333309';
  v_cat_offers UUID := '33333333-3333-4333-8333-333333333310';

  -- Sample Dishes for customizations & recipes
  v_item_paneer_tikka UUID := '44444444-4444-4444-8444-444444444401';
  v_item_paneer_makhani UUID := '44444444-4444-4444-8444-444444444403';
  v_item_dal_makhani UUID := '44444444-4444-4444-8444-444444444404';
  v_item_garlic_naan UUID := '44444444-4444-4444-8444-444444444405';
  v_item_margherita UUID := '44444444-4444-4444-8444-444444444411';
  v_item_veg_burger UUID := '44444444-4444-4444-8444-444444444413';
  v_item_mango_lassi UUID := '44444444-4444-4444-8444-444444444415';

  -- Ingredients
  v_ing_paneer UUID := '55555555-5555-4555-8555-555555555501';
  v_ing_mushrooms UUID := '55555555-5555-4555-8555-555555555502';
  v_ing_flour UUID := '55555555-5555-4555-8555-555555555503';
  v_ing_mozzarella UUID := '55555555-5555-4555-8555-555555555504';
  v_ing_mango UUID := '55555555-5555-4555-8555-555555555505';
  v_ing_butter UUID := '55555555-5555-4555-8555-555555555506';

  i INTEGER;
BEGIN
  -- 1. Restaurant
  INSERT INTO public.restaurants (id, name, slug, logo_url, address, phone, email, gstin, currency_code, currency_symbol)
  VALUES (
    v_rest_id,
    'Saffron & Ember Kitchen',
    'saffron-ember',
    'https://images.unsplash.com/photo-1517248135467-4c7edcad34c4?auto=format&fit=crop&w=240&q=80',
    '42 Residency Road, Ashok Nagar, Bengaluru 560025',
    '+91 80 4123 8900',
    'desk@saffronember.in',
    '29AABCS1429B1Z5',
    'INR',
    'â‚¹'
  )
  ON CONFLICT (id) DO NOTHING;

  -- 2. Restaurant Settings (Business & tax details verified by default for immediate testing, editable in Owner Settings)
  INSERT INTO public.restaurant_settings (
    restaurant_id, default_gst_bps, service_charge_bps, order_policy,
    require_qr_token, auto_sync_inventory, business_details_verified, tax_configured, session_ttl_minutes
  )
  VALUES (v_rest_id, 500, 0, 'RUNNING_TAB', FALSE, TRUE, TRUE, TRUE, 240)
  ON CONFLICT (restaurant_id) DO NOTHING;

  -- 3. Kitchen Stations
  INSERT INTO public.kitchen_stations (id, restaurant_id, name, slug, display_order)
  VALUES
    (v_st_main, v_rest_id, 'Main Kitchen', 'main-kitchen', 1),
    (v_st_tandoor, v_rest_id, 'Tandoor', 'tandoor', 2),
    (v_st_bev, v_rest_id, 'Beverages', 'beverages', 3),
    (v_st_des, v_rest_id, 'Desserts', 'desserts', 4)
  ON CONFLICT (id) DO NOTHING;

  -- 4. Tables 01 to 10
  FOR i IN 1..10 LOOP
    INSERT INTO public.restaurant_tables (restaurant_id, table_code, table_number, capacity, zone)
    VALUES (
      v_rest_id,
      'TABLE_' || LPAD(i::TEXT, 2, '0'),
      LPAD(i::TEXT, 2, '0'),
      CASE WHEN i <= 4 THEN 2 WHEN i <= 8 THEN 4 ELSE 6 END,
      CASE WHEN i <= 6 THEN 'Indoor Dining' ELSE 'Courtyard Patio' END
    )
    ON CONFLICT (restaurant_id, table_code) DO NOTHING;
  END LOOP;

  -- 5. Categories
  INSERT INTO public.categories (id, restaurant_id, name, slug, description, sort_order)
  VALUES
    (v_cat_starters, v_rest_id, 'Starters', 'starters', 'Crisp small plates & tandoori bites', 1),
    (v_cat_main, v_rest_id, 'Main Course', 'main-course', 'Hearty signature entrees & bowls', 2),
    (v_cat_indian, v_rest_id, 'Indian Food', 'indian-food', 'Slow-simmered curries, biryanis & breads', 3),
    (v_cat_chinese, v_rest_id, 'Chinese Food', 'chinese-food', 'Wok-tossed Indo-Asian specialties', 4),
    (v_cat_italian, v_rest_id, 'Italian Food', 'italian-food', 'Handmade pastas & rustic risottos', 5),
    (v_cat_pizza, v_rest_id, 'Pizza', 'pizza', 'Wood-fired sourdough artisanal pizzas', 6),
    (v_cat_burgers, v_rest_id, 'Burgers', 'burgers', 'Brioche-bun gourmet smash burgers', 7),
    (v_cat_bev, v_rest_id, 'Beverages', 'beverages', 'Craft coolers, lassi & freshly brewed coffee', 8),
    (v_cat_des, v_rest_id, 'Desserts', 'desserts', 'House-crafted sweet finales', 9),
    (v_cat_offers, v_rest_id, 'Special Offers', 'special-offers', 'Chef tasting combos & value platters', 10)
  ON CONFLICT (id) DO NOTHING;

  -- 6. Menu Items (Prices in paise: 29900 = â‚¹299.00)
  INSERT INTO public.menu_items (
    id, restaurant_id, category_id, kitchen_station_id, name, description,
    price_paise, dietary_type, prep_time_minutes, gst_rate_bps, image_url,
    allergens, ingredients_summary, spice_level, is_popular, is_available
  )
  VALUES
    -- Starters
    (v_item_paneer_tikka, v_rest_id, v_cat_starters, v_st_tandoor, 'Charred Paneer Tikka',
     'Cottage cheese marinated in hung curd, Kashmiri chilli, and carom seeds, blistered over charcoal.',
     32000, 'veg', 14, 500, 'https://images.unsplash.com/photo-1567188040759-fb8a883dc6d8?auto=format&fit=crop&w=800&q=80',
     ARRAY['Dairy'], 'Cottage cheese, yogurt, bell peppers, red onion, Kashmiri chilli', 'Medium', TRUE, TRUE),

    ('44444444-4444-4444-8444-444444444402', v_rest_id, v_cat_starters, v_st_tandoor, 'Tandoori Stuffed Mushroom Tikka',
     'Juicy button mushrooms stuffed with spiced paneer & herbs, glazed in saffron yogurt over charcoal.',
     31000, 'veg', 15, 500, 'https://images.unsplash.com/photo-1567188040759-fb8a883dc6d8?auto=format&fit=crop&w=800&q=80',
     ARRAY['Dairy', 'Tree Nuts'], 'Button mushrooms, cottage cheese, hung curd, cashew paste, cardamom', 'Mild', TRUE, TRUE),

    -- Indian Food & Main Course
    (v_item_paneer_makhani, v_rest_id, v_cat_indian, v_st_main, 'Paneer Makhani Royale',
     'Charcoal-grilled malai paneer cubes simmered in velvety San Marzano tomato, cashew, and fenugreek makhani gravy.',
     39000, 'veg', 18, 500, 'https://images.unsplash.com/photo-1546833999-b9f581a1996d?auto=format&fit=crop&w=800&q=80',
     ARRAY['Dairy', 'Tree Nuts'], 'Charred paneer, tomato puree, cultured white butter, cashews, kasuri methi', 'Mild', TRUE, TRUE),

    (v_item_dal_makhani, v_rest_id, v_cat_indian, v_st_main, '24-Hour Dal Makhani',
     'Whole black urad lentils slow-simmered overnight with white butter and cream.',
     34000, 'veg', 12, 500, 'https://images.unsplash.com/photo-1546833999-b9f581a1996d?auto=format&fit=crop&w=800&q=80',
     ARRAY['Dairy'], 'Black urad dal, ginger juliennes, tomato, butter, cream', 'Mild', TRUE, TRUE),

    (v_item_garlic_naan, v_rest_id, v_cat_indian, v_st_tandoor, 'Burnt Garlic Butter Naan',
     'Fluffy tandoor-baked flatbread brushed with roasted garlic and salted butter.',
     9500, 'veg', 6, 500, 'https://images.unsplash.com/photo-1601050690597-df0568f70950?auto=format&fit=crop&w=800&q=80',
     ARRAY['Gluten', 'Dairy'], 'Refined wheat flour, yeast, roasted garlic, butter', 'None', TRUE, TRUE),

    ('44444444-4444-4444-8444-444444444406', v_rest_id, v_cat_main, v_st_main, 'Charred Tofu & Saffron Quinoa Bowl',
     'Herb-marinated crispy tofu over saffron quinoa, charred broccolini, roasted peppers, and citrus emulsion.',
     42000, 'veg', 18, 500, 'https://images.unsplash.com/photo-1476124369491-e7addf5db371?auto=format&fit=crop&w=800&q=80',
     ARRAY['Soy'], 'Organic tofu, saffron quinoa, broccolini, bell peppers, lemon herb olive oil', 'Mild', FALSE, TRUE),

    ('44444444-4444-4444-8444-444444444407', v_rest_id, v_cat_main, v_st_main, 'Subz Dum Biryani',
     'Fragrant aged basmati rice layered with seasonal vegetables, saffron milk, and mint.',
     36000, 'veg', 18, 500, 'https://images.unsplash.com/photo-1563379091339-03b21ab4a4f8?auto=format&fit=crop&w=800&q=80',
     ARRAY['Dairy', 'Tree Nuts'], 'Basmati rice, saffron, seasonal vegetables, rose water, fried onions', 'Medium', TRUE, TRUE),

    -- Chinese Food
    ('44444444-4444-4444-8444-444444444408', v_rest_id, v_cat_chinese, v_st_main, 'Crispy Chilli Lotus Stem',
     'Honey-glazed lotus root tossed with spring onions, roasted sesame, and dried chillies.',
     29000, 'veg', 12, 500, 'https://images.unsplash.com/photo-1585032226651-759b368d7246?auto=format&fit=crop&w=800&q=80',
     ARRAY['Soy', 'Sesame', 'Gluten'], 'Lotus stem, chilli paste, honey, sesame seeds, scallions', 'Spicy', TRUE, TRUE),

    ('44444444-4444-4444-8444-444444444409', v_rest_id, v_cat_chinese, v_st_main, 'Wok-Tossed Schezwan Hakka Noodles',
     'Hand-pulled noodles flash-seared with bell peppers, shiitake mushrooms, and house chilli oil.',
     28000, 'veg', 12, 500, 'https://images.unsplash.com/photo-1569718212165-3a8278d5f624?auto=format&fit=crop&w=800&q=80',
     ARRAY['Gluten', 'Soy'], 'Wheat noodles, shiitake, cabbage, bell pepper, Schezwan peppercorn', 'Spicy', FALSE, TRUE),

    -- Italian Food
    ('44444444-4444-4444-8444-444444444410', v_rest_id, v_cat_italian, v_st_main, 'Truffle Wild Mushroom Risotto',
     'Carnaroli rice simmered in porcini broth, finished with aged parmesan and black truffle oil.',
     46000, 'veg', 18, 500, 'https://images.unsplash.com/photo-1476124369491-e7addf5db371?auto=format&fit=crop&w=800&q=80',
     ARRAY['Dairy'], 'Carnaroli rice, porcini & button mushrooms, parmesan, truffle oil', 'None', TRUE, TRUE),

    -- Pizza
    (v_item_margherita, v_rest_id, v_cat_pizza, v_st_main, 'Neapolitan Burrata Margherita',
     '48-hour fermented sourdough crust topped with crushed San Marzano tomatoes, basil, and fresh burrata.',
     45000, 'veg', 15, 500, 'https://images.unsplash.com/photo-1574071318508-1cdbab80d002?auto=format&fit=crop&w=800&q=80',
     ARRAY['Gluten', 'Dairy'], 'Sourdough, tomato passata, fresh burrata, sweet basil, olive oil', 'None', TRUE, TRUE),

    ('44444444-4444-4444-8444-444444444412', v_rest_id, v_cat_pizza, v_st_main, 'Wood-Fired Truffle Funghi & Hot Honey Pizza',
     'Wood-fired sourdough layered with mozzarella, roasted wild mushrooms, caramelized onions, and wildflower chilli honey.',
     49000, 'veg', 16, 500, 'https://images.unsplash.com/photo-1574071318508-1cdbab80d002?auto=format&fit=crop&w=800&q=80',
     ARRAY['Gluten', 'Dairy'], 'Sourdough, mozzarella, cremini & shiitake mushrooms, caramelized onions, chilli honey', 'Medium', TRUE, TRUE),

    -- Burgers
    (v_item_veg_burger, v_rest_id, v_cat_burgers, v_st_main, 'Double Smash Crispy Veg Brioche Burger',
     'Two seared spiced garden & chickpea-herb patties, aged cheddar, caramelized onions, and eggless burger sauce.',
     35000, 'veg', 14, 500, 'https://images.unsplash.com/photo-1550547660-d9450f859349?auto=format&fit=crop&w=800&q=80',
     ARRAY['Gluten', 'Dairy'], 'Eggless brioche bun, crispy veggie patties, aged cheddar, pickles, roasted garlic dip', 'Medium', TRUE, TRUE),

    ('44444444-4444-4444-8444-444444444414', v_rest_id, v_cat_burgers, v_st_main, 'Crispy Halloumi & Avocado Burger',
     'Golden panko-crusted halloumi, smashed avocado, pickled slaw, and chipotle mayo on toasted brioche.',
     34000, 'veg', 13, 500, 'https://images.unsplash.com/photo-1550547660-d9450f859349?auto=format&fit=crop&w=800&q=80',
     ARRAY['Gluten', 'Dairy'], 'Brioche bun, halloumi cheese, avocado, red cabbage slaw', 'Mild', FALSE, TRUE),

    -- Beverages
    (v_item_mango_lassi, v_rest_id, v_cat_bev, v_st_bev, 'Alphonso Saffron Lassi',
     'Churned probiotic curd blended with Ratnagiri Alphonso mango pulp, saffron strands, and pistachio.',
     18000, 'veg', 5, 500, 'https://images.unsplash.com/photo-1527661591475-527312dd65f5?auto=format&fit=crop&w=800&q=80',
     ARRAY['Dairy', 'Tree Nuts'], 'Fresh curd, Alphonso mango, Kashmiri saffron, pistachios', 'None', TRUE, TRUE),

    ('44444444-4444-4444-8444-444444444416', v_rest_id, v_cat_bev, v_st_bev, 'Artisanal Cold Brew Tonic',
     '18-hour single-origin Chikmagalur cold brew poured over botanical tonic water and orange peel.',
     21000, 'veg', 4, 1800, 'https://images.unsplash.com/photo-1461023058943-07fcbe16d735?auto=format&fit=crop&w=800&q=80',
     ARRAY[]::TEXT[], 'Single-origin Arabica coffee, tonic water, Valencia orange zest', 'None', FALSE, TRUE),

    -- Desserts
    ('44444444-4444-4444-8444-444444444417', v_rest_id, v_cat_des, v_st_des, 'Warm Gulab Jamun Cheesecake',
     'Creamy baked cardamom cheesecake crowned with warm saffron-soaked gulab jamun and rose petals.',
     29000, 'veg', 8, 500, 'https://images.unsplash.com/photo-1551024601-bec78aea704b?auto=format&fit=crop&w=800&q=80',
     ARRAY['Dairy', 'Gluten', 'Tree Nuts'], 'Cream cheese, khoya, cardamom, saffron syrup, pistachios', 'None', TRUE, TRUE),

    ('44444444-4444-4444-8444-444444444418', v_rest_id, v_cat_des, v_st_des, 'Eggless Belgian Dark Chocolate Lava Cake',
     'Warm 100% eggless 70% dark chocolate fondant with a molten ganache center and Madagascar vanilla bean gelato.',
     31000, 'veg', 12, 500, 'https://images.unsplash.com/photo-1624353365286-3f8d62daad51?auto=format&fit=crop&w=800&q=80',
     ARRAY['Dairy', 'Gluten'], '100% eggless 70% Belgian dark chocolate, cultured butter, vanilla bean gelato', 'None', TRUE, TRUE),

    -- Special Offers & Unavailable Demo Item
    ('44444444-4444-4444-8444-444444444419', v_rest_id, v_cat_offers, v_st_main, 'Royal Vegetarian Feast Combo',
     'Includes Charred Paneer Tikka, 24-Hour Dal Makhani, 2 Garlic Naans, and 2 Alphonso Saffron Lassis.',
     79900, 'veg', 20, 500, 'https://images.unsplash.com/photo-1585937421612-70a008356fbe?auto=format&fit=crop&w=800&q=80',
     ARRAY['Dairy', 'Gluten', 'Tree Nuts'], 'Paneer tikka, dal makhani, garlic naan, mango lassi combo', 'Medium', TRUE, TRUE),

    ('44444444-4444-4444-8444-444444444420', v_rest_id, v_cat_offers, v_st_tandoor, 'Seasonal Kashmiri Morel (Gucchi) Pulao',
     'Limited weekend wild-harvested Himalayan morel mushroom pulao — currently sold out for this service.',
     95000, 'veg', 25, 500, 'https://images.unsplash.com/photo-1563379091339-03b21ab4a4f8?auto=format&fit=crop&w=800&q=80',
     ARRAY['Dairy', 'Tree Nuts'], 'Himalayan gucchi mushrooms, aged basmati, saffron, pistachios', 'None', FALSE, FALSE)
  ON CONFLICT (id) DO NOTHING;

  -- 7. Menu Customizations
  INSERT INTO public.menu_customizations (id, menu_item_id, group_name, option_name, selection_type, is_required, price_delta_paise, sort_order)
  VALUES
    ('66666666-6666-4666-8666-666666666601', v_item_paneer_tikka, 'Spice Level', 'Mild Herb', 'single', FALSE, 0, 1),
    ('66666666-6666-4666-8666-666666666602', v_item_paneer_tikka, 'Spice Level', 'Medium Classic', 'single', FALSE, 0, 2),
    ('66666666-6666-4666-8666-666666666603', v_item_paneer_tikka, 'Spice Level', 'Fiery Angara', 'single', FALSE, 0, 3),
    ('66666666-6666-4666-8666-666666666604', v_item_paneer_tikka, 'Add-ons', 'Extra Mint Chutney & Lachha', 'multiple', FALSE, 3000, 4),

    ('66666666-6666-4666-8666-666666666605', v_item_margherita, 'Crust Style', 'Classic Neapolitan', 'single', FALSE, 0, 1),
    ('66666666-6666-4666-8666-666666666606', v_item_margherita, 'Crust Style', 'Cheese Burst Crust', 'single', FALSE, 9000, 2),
    ('66666666-6666-4666-8666-666666666607', v_item_margherita, 'Toppings', 'Extra Burrata Ball', 'multiple', FALSE, 12000, 3),
    ('66666666-6666-4666-8666-666666666608', v_item_margherita, 'Toppings', 'Truffle Drizzle', 'multiple', FALSE, 6000, 4),

    ('66666666-6666-4666-8666-666666666609', v_item_veg_burger, 'Add-ons', 'Extra Aged Cheddar', 'multiple', FALSE, 4500, 1),
    ('66666666-6666-4666-8666-666666666610', v_item_veg_burger, 'Add-ons', 'Side Truffle Fries', 'multiple', FALSE, 9500, 2),

    ('66666666-6666-4666-8666-666666666611', v_item_paneer_makhani, 'Portion', 'Regular Bowl', 'single', FALSE, 0, 1),
    ('66666666-6666-4666-8666-666666666612', v_item_paneer_makhani, 'Portion', 'Family Share Pot', 'single', FALSE, 24000, 2)
  ON CONFLICT (id) DO NOTHING;

  -- 8. Ingredients & Recipes
  INSERT INTO public.ingredients (id, restaurant_id, name, unit, current_stock, min_threshold, cost_per_unit_paise)
  VALUES
    (v_ing_paneer, v_rest_id, 'Fresh Malai Paneer', 'kg', 25.000, 5.000, 42000),
    (v_ing_mushrooms, v_rest_id, 'Button & Wild Mushrooms', 'kg', 24.000, 5.000, 34000),
    (v_ing_flour, v_rest_id, 'Artisan Sourdough & Naan Flour', 'kg', 50.000, 10.000, 8000),
    (v_ing_mozzarella, v_rest_id, 'Fresh Mozzarella & Burrata', 'kg', 18.000, 4.000, 68000),
    (v_ing_mango, v_rest_id, 'Alphonso Mango Pulp', 'litre', 16.000, 3.000, 29000),
    (v_ing_butter, v_rest_id, 'Cultured White Butter', 'kg', 14.000, 2.500, 54000)
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.recipes (menu_item_id, ingredient_id, quantity_required)
  VALUES
    (v_item_paneer_tikka, v_ing_paneer, 0.220),
    (v_item_paneer_makhani, v_ing_paneer, 0.240),
    (v_item_paneer_makhani, v_ing_butter, 0.060),
    (v_item_dal_makhani, v_ing_butter, 0.050),
    (v_item_garlic_naan, v_ing_flour, 0.120),
    (v_item_garlic_naan, v_ing_butter, 0.025),
    (v_item_margherita, v_ing_flour, 0.250),
    (v_item_margherita, v_ing_mozzarella, 0.150),
    (v_item_mango_lassi, v_ing_mango, 0.150)
  ON CONFLICT (menu_item_id, ingredient_id) DO NOTHING;
END;
$$;
