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
