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
