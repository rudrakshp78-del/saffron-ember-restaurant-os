import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import {
  calculateBillingBreakdown,
  computeAggregatedOrderStatus,
  KITCHEN_TASK_TRANSITIONS,
  ORDER_EDITABLE_STATUSES,
  type BillableLineItem,
  type BillingBreakdown,
  type Category,
  type CounterPaymentMethod,
  type DietaryType,
  type InventoryTransactionType,
  type KitchenStation,
  type KitchenTaskStatus,
  type MenuCustomization,
  type MenuItem,
  type OrderPolicy,
  type OrderStatus,
  type Restaurant,
  type RestaurantSettings,
  type RestaurantTable,
  type StaffRole,
  type TableStatus,
  type TaskPriority,
} from '@restaurant/shared';
import { AppError } from '../utils/errors.js';
import { generateOpaqueHex } from '../utils/crypto.js';
import { realtimeHub } from '../services/realtimeService.js';
import type {
  AuditLogRecord,
  IngredientRecord,
  InvoiceRecord,
  KitchenTaskRecord,
  ManagerDashboardStats,
  NotificationRecord,
  OrderItemRecord,
  OrderRecord,
  OrderStatusHistoryRecord,
  OwnerAnalyticsSummary,
  PaymentRecord,
  RecipeLink,
  RestaurantRepository,
  SessionBillingOverview,
  StaffProfile,
  TableSessionRecord,
} from './types.js';

export class SupabaseRepository implements RestaurantRepository {
  public readonly client: SupabaseClient;

  constructor(supabaseUrl: string, serviceRoleKey: string) {
    this.client = createClient(supabaseUrl, serviceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
    realtimeHub.attachSupabase(this.client);
  }

  private assertNoError<T>(result: { data: T; error: { message: string; code?: string } | null }): T {
    if (result.error) {
      throw new AppError(500, 'DB_ERROR', result.error.message);
    }
    return result.data;
  }

  async getDefaultRestaurant(slug = 'saffron-ember'): Promise<{
    restaurant: Restaurant;
    settings: RestaurantSettings;
  }> {
    let { data: restaurant, error } = await this.client
      .from('restaurants')
      .select('*')
      .eq('slug', slug)
      .eq('is_active', true)
      .maybeSingle();

    if (error) throw new AppError(500, 'DB_ERROR', error.message);

    if (!restaurant) {
      const fallback = await this.client
        .from('restaurants')
        .select('*')
        .eq('is_active', true)
        .limit(1)
        .maybeSingle();
      if (fallback.error) throw new AppError(500, 'DB_ERROR', fallback.error.message);
      restaurant = fallback.data;
    }

    if (!restaurant) {
      throw new AppError(404, 'RESTAURANT_NOT_FOUND', 'No active restaurant configured. Run Supabase seed.');
    }

    const { data: settings, error: sErr } = await this.client
      .from('restaurant_settings')
      .select('*')
      .eq('restaurant_id', restaurant.id)
      .single();

    if (sErr || !settings) {
      throw new AppError(500, 'SETTINGS_NOT_FOUND', sErr?.message || 'Restaurant settings missing');
    }

    return {
      restaurant: restaurant as Restaurant,
      settings: settings as RestaurantSettings,
    };
  }

  async getMenuCatalog(restaurantId: string, includeUnavailable = true) {
    const [catRes, stationRes, itemRes, custRes] = await Promise.all([
      this.client
        .from('categories')
        .select('*')
        .eq('restaurant_id', restaurantId)
        .eq('is_active', true)
        .order('sort_order', { ascending: true }),
      this.client
        .from('kitchen_stations')
        .select('*')
        .eq('restaurant_id', restaurantId)
        .eq('is_active', true)
        .order('display_order', { ascending: true }),
      this.client
        .from('menu_items')
        .select('*')
        .eq('restaurant_id', restaurantId)
        .order('name', { ascending: true }),
      this.client
        .from('menu_customizations')
        .select('*, menu_items!inner(restaurant_id)')
        .eq('menu_items.restaurant_id', restaurantId)
        .order('sort_order', { ascending: true }),
    ]);

    const categories = this.assertNoError(catRes) as Category[];
    const stations = this.assertNoError(stationRes) as KitchenStation[];
    const rawItems = this.assertNoError(itemRes) as MenuItem[];
    const rawCustomizations = this.assertNoError(custRes) as Array<MenuCustomization>;

    const catMap = new Map(categories.map((c) => [c.id, c.name]));
    const stMap = new Map(stations.map((s) => [s.id, s.name]));
    const custByItem = new Map<string, MenuCustomization[]>();

    for (const c of rawCustomizations) {
      const list = custByItem.get(c.menu_item_id) ?? [];
      list.push({
        id: c.id,
        menu_item_id: c.menu_item_id,
        group_name: c.group_name,
        option_name: c.option_name,
        selection_type: c.selection_type,
        is_required: c.is_required,
        price_delta_paise: c.price_delta_paise,
        is_available: c.is_available,
        sort_order: c.sort_order,
      });
      custByItem.set(c.menu_item_id, list);
    }

    const items = rawItems
      .filter((item) => includeUnavailable || item.is_available)
      .map((item) => ({
        ...item,
        category_name: catMap.get(item.category_id) ?? 'Menu',
        station_name: stMap.get(item.kitchen_station_id) ?? 'Main Kitchen',
        customizations: custByItem.get(item.id) ?? [],
      }));

    return { categories, stations, items };
  }

  async initOrResumeTableSession(params: {
    restaurantId: string;
    tableCode: string;
    qrToken?: string;
    guestCount?: number;
    existingTokenHash?: string | null;
    newSessionTokenHash: string;
    realtimeTopic: string;
    ttlMinutes: number;
  }) {
    const [{ data: table, error: tErr }, { data: settings }] = await Promise.all([
      this.client
        .from('restaurant_tables')
        .select('*')
        .eq('restaurant_id', params.restaurantId)
        .eq('table_code', params.tableCode)
        .maybeSingle(),
      this.client
        .from('restaurant_settings')
        .select('require_qr_token')
        .eq('restaurant_id', params.restaurantId)
        .single(),
    ]);

    if (tErr) throw new AppError(500, 'DB_ERROR', tErr.message);
    if (!table || !table.is_active) {
      throw new AppError(404, 'TABLE_UNAVAILABLE', 'This table QR code is invalid or currently disabled.');
    }

    const requireQr = Boolean(settings?.require_qr_token);
    if (requireQr && (!params.qrToken || params.qrToken !== table.qr_secret)) {
      throw new AppError(403, 'INVALID_QR_TOKEN', 'Invalid or rotated table QR token. Please scan the current table QR.');
    }
    if (params.qrToken && params.qrToken !== table.qr_secret) {
      throw new AppError(403, 'INVALID_QR_TOKEN', 'This table QR code has been regenerated. Please scan the latest QR.');
    }

    // Attempt to resume existing session if client already holds a valid session token for THIS table
    if (params.existingTokenHash) {
      const { data: existing } = await this.client
        .from('table_sessions')
        .select('*')
        .eq('session_token_hash', params.existingTokenHash)
        .eq('table_id', table.id)
        .neq('status', 'CLOSED')
        .gt('expires_at', new Date().toISOString())
        .maybeSingle();

      if (existing) {
        return {
          session: {
            ...(existing as TableSessionRecord),
            table_code: table.table_code,
            table_number: table.table_number,
          },
          table: table as RestaurantTable,
          resumed: true,
        };
      }
    }

    // Also attach to an active unclosed dining session for the same table if guests scan together,
    // OR create a fresh secure session if none active. Issuing a fresh token hash prevents stealing,
    // while keeping table_sessions clean. Here each scan initializes its own secure session if none exists.
    const expiresAt = new Date(Date.now() + params.ttlMinutes * 60_000).toISOString();
    const sessionCode = `SES-${table.table_number}-${generateOpaqueHex(3).toUpperCase()}`;

    const { data: created, error: cErr } = await this.client
      .from('table_sessions')
      .insert({
        restaurant_id: params.restaurantId,
        table_id: table.id,
        session_code: sessionCode,
        session_token_hash: params.newSessionTokenHash,
        realtime_topic: params.realtimeTopic,
        guest_count: params.guestCount ?? 2,
        status: 'ACTIVE',
        expires_at: expiresAt,
      })
      .select('*')
      .single();

    if (cErr || !created) {
      throw new AppError(500, 'SESSION_CREATE_FAILED', cErr?.message || 'Unable to start table session');
    }

    if (table.status === 'AVAILABLE') {
      await this.client
        .from('restaurant_tables')
        .update({ status: 'OCCUPIED' })
        .eq('id', table.id);
      table.status = 'OCCUPIED';
    }

    return {
      session: {
        ...(created as TableSessionRecord),
        table_code: table.table_code,
        table_number: table.table_number,
      },
      table: table as RestaurantTable,
      resumed: false,
    };
  }

  async getCustomerSessionByTokenHash(tokenHash: string): Promise<TableSessionRecord | null> {
    const { data, error } = await this.client
      .from('table_sessions')
      .select('*, restaurant_tables!inner(table_code, table_number, is_active)')
      .eq('session_token_hash', tokenHash)
      .neq('status', 'CLOSED')
      .gt('expires_at', new Date().toISOString())
      .maybeSingle();

    if (error || !data) return null;
    const tbl = (data as unknown as { restaurant_tables: { table_code: string; table_number: string; is_active: boolean } }).restaurant_tables;
    if (!tbl.is_active) return null;

    return {
      id: data.id,
      restaurant_id: data.restaurant_id,
      table_id: data.table_id,
      table_code: tbl.table_code,
      table_number: tbl.table_number,
      session_code: data.session_code,
      session_token_hash: data.session_token_hash,
      realtime_topic: data.realtime_topic,
      guest_count: data.guest_count,
      status: data.status,
      expires_at: data.expires_at,
      closed_at: data.closed_at,
      created_at: data.created_at,
    };
  }

  private async hydrateOrders(rawOrders: Array<Record<string, unknown>>): Promise<OrderRecord[]> {
    if (rawOrders.length === 0) return [];
    const orderIds = rawOrders.map((o) => String(o.id));
    const tableIds = [...new Set(rawOrders.map((o) => String(o.table_id)))];
    const sessionIds = [...new Set(rawOrders.map((o) => String(o.table_session_id)))];

    const [itemsRes, tasksRes, histRes, tablesRes, sessionsRes, stationsRes] = await Promise.all([
      this.client.from('order_items').select('*').in('order_id', orderIds).order('created_at', { ascending: true }),
      this.client.from('kitchen_tasks').select('order_item_id, status').in('order_id', orderIds),
      this.client.from('order_status_history').select('*').in('order_id', orderIds).order('created_at', { ascending: true }),
      this.client.from('restaurant_tables').select('id, table_code, table_number').in('id', tableIds),
      this.client.from('table_sessions').select('id, session_code').in('id', sessionIds),
      this.client.from('kitchen_stations').select('id, name'),
    ]);

    const items = this.assertNoError(itemsRes) as Array<OrderItemRecord>;
    const tasks = this.assertNoError(tasksRes) as Array<{ order_item_id: string; status: KitchenTaskStatus }>;
    const history = this.assertNoError(histRes) as Array<OrderStatusHistoryRecord>;
    const tables = this.assertNoError(tablesRes) as Array<{ id: string; table_code: string; table_number: string }>;
    const sessions = this.assertNoError(sessionsRes) as Array<{ id: string; session_code: string }>;
    const stations = this.assertNoError(stationsRes) as Array<{ id: string; name: string }>;

    const taskByItem = new Map(tasks.map((t) => [t.order_item_id, t.status]));
    const tableMap = new Map(tables.map((t) => [t.id, t]));
    const sessionMap = new Map(sessions.map((s) => [s.id, s]));
    const stationMap = new Map(stations.map((s) => [s.id, s.name]));

    const itemsByOrder = new Map<string, OrderItemRecord[]>();
    for (const item of items) {
      const arr = itemsByOrder.get(item.order_id) ?? [];
      arr.push({
        ...item,
        station_name: stationMap.get(item.kitchen_station_id) ?? 'Kitchen',
        kitchen_status: taskByItem.get(item.id) ?? null,
      });
      itemsByOrder.set(item.order_id, arr);
    }

    const histByOrder = new Map<string, OrderStatusHistoryRecord[]>();
    for (const h of history) {
      const arr = histByOrder.get(h.order_id) ?? [];
      arr.push(h);
      histByOrder.set(h.order_id, arr);
    }

    return rawOrders.map((o) => {
      const tbl = tableMap.get(String(o.table_id));
      const ses = sessionMap.get(String(o.table_session_id));
      return {
        ...(o as unknown as OrderRecord),
        table_code: tbl?.table_code,
        table_number: tbl?.table_number,
        session_code: ses?.session_code,
        items: itemsByOrder.get(String(o.id)) ?? [],
        history: histByOrder.get(String(o.id)) ?? [],
      };
    });
  }

  async getOrdersBySession(sessionId: string): Promise<OrderRecord[]> {
    const { data, error } = await this.client
      .from('orders')
      .select('*')
      .eq('table_session_id', sessionId)
      .order('placed_at', { ascending: false });

    if (error) throw new AppError(500, 'DB_ERROR', error.message);
    return this.hydrateOrders((data ?? []) as Array<Record<string, unknown>>);
  }

  async getOrderByIdForSession(orderId: string, sessionId: string): Promise<OrderRecord | null> {
    const { data, error } = await this.client
      .from('orders')
      .select('*')
      .eq('id', orderId)
      .maybeSingle();

    if (error) throw new AppError(500, 'DB_ERROR', error.message);
    if (!data) return null;
    if (data.table_session_id !== sessionId) {
      throw new AppError(403, 'CROSS_TABLE_ACCESS_DENIED', 'Access to another table session order is strictly prohibited.');
    }
    const hydrated = await this.hydrateOrders([data as Record<string, unknown>]);
    return hydrated[0] ?? null;
  }

  async createCustomerOrder(params: {
    session: TableSessionRecord;
    idempotencyKey: string;
    specialInstructions?: string;
    breakdown: BillingBreakdown;
    estimatedPrepMinutes: number;
    menuItemsMap: Map<string, MenuItem>;
  }): Promise<{ order: OrderRecord; deduplicated: boolean }> {
    // Idempotency check
    const { data: existing } = await this.client
      .from('orders')
      .select('*')
      .eq('table_session_id', params.session.id)
      .eq('idempotency_key', params.idempotencyKey)
      .maybeSingle();

    if (existing) {
      const hydrated = await this.hydrateOrders([existing as Record<string, unknown>]);
      return { order: hydrated[0], deduplicated: true };
    }

    const orderNumber = `ORD-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${generateOpaqueHex(3).toUpperCase()}`;

    const { data: insertedOrder, error: oErr } = await this.client
      .from('orders')
      .insert({
        restaurant_id: params.session.restaurant_id,
        table_id: params.session.table_id,
        table_session_id: params.session.id,
        order_number: orderNumber,
        idempotency_key: params.idempotencyKey,
        status: 'PLACED',
        special_instructions: params.specialInstructions ?? null,
        subtotal_paise: params.breakdown.subtotalPaise,
        tax_paise: params.breakdown.totalTaxPaise,
        service_charge_paise: params.breakdown.serviceChargePaise,
        total_paise: params.breakdown.grandTotalPaise,
        total_quantity: params.breakdown.totalQuantity,
        estimated_prep_minutes: params.estimatedPrepMinutes,
      })
      .select('*')
      .single();

    if (oErr) {
      // Handle concurrent idempotency race condition gracefully
      if (oErr.code === '23505') {
        const { data: raceOrder } = await this.client
          .from('orders')
          .select('*')
          .eq('table_session_id', params.session.id)
          .eq('idempotency_key', params.idempotencyKey)
          .single();
        const hydrated = await this.hydrateOrders([raceOrder as Record<string, unknown>]);
        return { order: hydrated[0], deduplicated: true };
      }
      throw new AppError(500, 'ORDER_INSERT_FAILED', oErr.message);
    }

    const itemRows = params.breakdown.items.map((line) => {
      const dbMenu = params.menuItemsMap.get(line.menuItemId)!;
      return {
        order_id: insertedOrder.id,
        menu_item_id: line.menuItemId,
        kitchen_station_id: dbMenu.kitchen_station_id,
        item_name: line.itemName,
        unit_price_paise: line.unitBasePricePaise,
        customization_delta_paise: line.customizationDeltaPaise,
        selected_customizations: line.selectedCustomizations,
        quantity: line.quantity,
        gst_rate_bps: line.gstRateBps,
        line_subtotal_paise: line.lineSubtotalPaise,
        line_tax_paise: line.lineTaxPaise,
        special_instructions: line.specialInstructions ?? null,
        status: 'ACTIVE',
      };
    });

    const { error: iErr } = await this.client.from('order_items').insert(itemRows);
    if (iErr) throw new AppError(500, 'ORDER_ITEMS_INSERT_FAILED', iErr.message);

    await Promise.all([
      this.client.from('order_status_history').insert({
        order_id: insertedOrder.id,
        from_status: null,
        to_status: 'PLACED',
        changed_by_type: 'customer',
        changed_by_id: params.session.id,
        note: `Placed by Table ${params.session.table_number}`,
      }),
      this.client
        .from('restaurant_tables')
        .update({ status: 'ORDER_PENDING' })
        .eq('id', params.session.table_id)
        .in('status', ['AVAILABLE', 'OCCUPIED', 'PAID']),
      this.client.from('notifications').insert({
        restaurant_id: params.session.restaurant_id,
        target_role: 'manager',
        table_session_id: params.session.id,
        type: 'NEW_ORDER',
        title: `New Order • Table ${params.session.table_number}`,
        message: `${orderNumber} (${params.breakdown.totalQuantity} items) awaiting approval`,
        metadata: { order_id: insertedOrder.id, table_number: params.session.table_number },
      }),
    ]);

    const hydrated = await this.hydrateOrders([insertedOrder as Record<string, unknown>]);

    await realtimeHub.emit({
      type: 'ORDER_PLACED',
      restaurantId: params.session.restaurant_id,
      tableSessionId: params.session.id,
      realtimeTopic: params.session.realtime_topic,
      data: { orderId: insertedOrder.id, orderNumber },
      timestamp: new Date().toISOString(),
    });

    return { order: hydrated[0], deduplicated: false };
  }

  async requestBillForSession(session: TableSessionRecord): Promise<void> {
    await Promise.all([
      this.client
        .from('table_sessions')
        .update({ status: 'BILL_REQUESTED' })
        .eq('id', session.id)
        .eq('status', 'ACTIVE'),
      this.client
        .from('restaurant_tables')
        .update({ status: 'BILL_REQUESTED' })
        .eq('id', session.table_id)
        .neq('status', 'PAID'),
      this.client.from('notifications').insert({
        restaurant_id: session.restaurant_id,
        target_role: 'manager',
        table_session_id: session.id,
        type: 'BILL_REQUESTED',
        title: `Bill Requested • Table ${session.table_number}`,
        message: `Table ${session.table_number} (${session.session_code}) requested their final bill`,
        metadata: { session_id: session.id, table_id: session.table_id },
      }),
    ]);

    await realtimeHub.emit({
      type: 'BILL_REQUESTED',
      restaurantId: session.restaurant_id,
      tableSessionId: session.id,
      realtimeTopic: session.realtime_topic,
      timestamp: new Date().toISOString(),
    });
  }

  private async hydrateInvoices(rawInvoices: Array<Record<string, unknown>>): Promise<InvoiceRecord[]> {
    if (rawInvoices.length === 0) return [];
    const invoiceIds = rawInvoices.map((i) => String(i.id));
    const tableIds = [...new Set(rawInvoices.map((i) => String(i.table_id)))];
    const sessionIds = [...new Set(rawInvoices.map((i) => String(i.table_session_id)))];

    const [itemsRes, paymentsRes, tablesRes, sessionsRes, usersRes] = await Promise.all([
      this.client.from('invoice_items').select('*').in('invoice_id', invoiceIds),
      this.client.from('payments').select('*').in('invoice_id', invoiceIds).order('received_at', { ascending: true }),
      this.client.from('restaurant_tables').select('id, table_number').in('id', tableIds),
      this.client.from('table_sessions').select('id, session_code').in('id', sessionIds),
      this.client.from('users').select('id, full_name'),
    ]);

    const items = this.assertNoError(itemsRes) as InvoiceRecord['items'] & Array<{ invoice_id: string }>;
    const payments = this.assertNoError(paymentsRes) as Array<PaymentRecord>;
    const tables = this.assertNoError(tablesRes) as Array<{ id: string; table_number: string }>;
    const sessions = this.assertNoError(sessionsRes) as Array<{ id: string; session_code: string }>;
    const users = this.assertNoError(usersRes) as Array<{ id: string; full_name: string }>;

    const tableMap = new Map(tables.map((t) => [t.id, t.table_number]));
    const sessionMap = new Map(sessions.map((s) => [s.id, s.session_code]));
    const userMap = new Map(users.map((u) => [u.id, u.full_name]));

    const itemsByInv = new Map<string, InvoiceRecord['items']>();
    for (const item of items as Array<InvoiceRecord['items'][number] & { invoice_id: string }>) {
      const list = itemsByInv.get(item.invoice_id) ?? [];
      list.push(item);
      itemsByInv.set(item.invoice_id, list);
    }

    const payByInv = new Map<string, PaymentRecord[]>();
    for (const p of payments) {
      const list = payByInv.get(p.invoice_id) ?? [];
      list.push({
        ...p,
        confirmed_by_name: userMap.get(p.confirmed_by_staff_id) ?? 'Staff',
      });
      payByInv.set(p.invoice_id, list);
    }

    return rawInvoices.map((inv) => ({
      ...(inv as unknown as InvoiceRecord),
      table_number: tableMap.get(String(inv.table_id)) ?? '00',
      session_code: sessionMap.get(String(inv.table_session_id)) ?? '',
      items: itemsByInv.get(String(inv.id)) ?? [],
      payments: payByInv.get(String(inv.id)) ?? [],
    }));
  }

  async getSessionBillingSummary(session: TableSessionRecord): Promise<SessionBillingOverview> {
    const [{ data: settings }, orders, invoicesRes] = await Promise.all([
      this.client
        .from('restaurant_settings')
        .select('order_policy, service_charge_bps')
        .eq('restaurant_id', session.restaurant_id)
        .single(),
      this.getOrdersBySession(session.id),
      this.client
        .from('invoices')
        .select('*')
        .eq('table_session_id', session.id)
        .eq('status', 'GENERATED')
        .order('generated_at', { ascending: false }),
    ]);

    const unbilledOrders = orders.filter(
      (o) =>
        o.billed_invoice_id === null &&
        o.status !== 'CANCELLED' &&
        o.status !== 'REJECTED'
    );

    const billableItems: BillableLineItem[] = [];
    for (const ord of unbilledOrders) {
      for (const item of ord.items) {
        if (item.status !== 'ACTIVE') continue;
        billableItems.push({
          orderId: ord.id,
          orderItemId: item.id,
          menuItemId: item.menu_item_id,
          itemName: item.item_name,
          quantity: item.quantity,
          unitBasePricePaise: item.unit_price_paise,
          customizationDeltaPaise: item.customization_delta_paise,
          gstRateBps: item.gst_rate_bps,
          selectedCustomizations: item.selected_customizations ?? [],
          specialInstructions: item.special_instructions,
        });
      }
    }

    const unbilledRunningBreakdown = calculateBillingBreakdown({
      items: billableItems,
      serviceChargeBps: settings?.service_charge_bps ?? 0,
    });

    const invoices = await this.hydrateInvoices(
      (this.assertNoError(invoicesRes) ?? []) as Array<Record<string, unknown>>
    );

    return {
      session,
      orderPolicy: (settings?.order_policy as OrderPolicy) ?? 'RUNNING_TAB',
      unbilledRunningBreakdown,
      unbilledOrderIds: unbilledOrders.map((o) => o.id),
      invoices,
    };
  }

  async getInvoiceById(invoiceId: string): Promise<InvoiceRecord | null> {
    const { data, error } = await this.client
      .from('invoices')
      .select('*')
      .eq('id', invoiceId)
      .maybeSingle();

    if (error) throw new AppError(500, 'DB_ERROR', error.message);
    if (!data) return null;
    const hydrated = await this.hydrateInvoices([data as Record<string, unknown>]);
    return hydrated[0] ?? null;
  }

  async getSessionNotifications(sessionId: string): Promise<NotificationRecord[]> {
    const { data, error } = await this.client
      .from('notifications')
      .select('*')
      .eq('table_session_id', sessionId)
      .eq('target_role', 'customer')
      .order('created_at', { ascending: false })
      .limit(25);

    if (error) throw new AppError(500, 'DB_ERROR', error.message);
    return (data ?? []) as NotificationRecord[];
  }

  async getStaffProfile(token: string): Promise<StaffProfile | null> {
    const { data: userRes, error: authErr } = await this.client.auth.getUser(token);
    if (authErr || !userRes?.user) return null;

    const uid = userRes.user.id;
    const [profileRes, rolesRes] = await Promise.all([
      this.client.from('users').select('*').eq('id', uid).maybeSingle(),
      this.client.from('user_roles').select('*').eq('user_id', uid),
    ]);

    if (profileRes.error || !profileRes.data || !profileRes.data.is_active) return null;
    const roleRows = (rolesRes.data ?? []) as Array<{
      role: StaffRole;
      assigned_station_id: string | null;
    }>;
    if (roleRows.length === 0) return null;

    const roles = roleRows.map((r) => r.role);
    return {
      userId: uid,
      restaurantId: profileRes.data.restaurant_id,
      fullName: profileRes.data.full_name,
      email: profileRes.data.email,
      phone: profileRes.data.phone,
      roles,
      primaryRole: roles[0],
      assignedStationId: roleRows[0].assigned_station_id,
      isActive: profileRes.data.is_active,
    };
  }

  async getManagerOverview(restaurantId: string): Promise<ManagerDashboardStats> {
    const todayStart = new Date();
    todayStart.setHours(0, 0, 0, 0);
    const todayIso = todayStart.toISOString();

    const [paymentsRes, ordersRes, invoicesRes, tablesRes] = await Promise.all([
      this.client
        .from('payments')
        .select('amount_paise')
        .eq('restaurant_id', restaurantId)
        .gte('received_at', todayIso),
      this.client
        .from('orders')
        .select('status, placed_at')
        .eq('restaurant_id', restaurantId)
        .gte('placed_at', todayIso),
      this.client
        .from('invoices')
        .select('payment_status')
        .eq('restaurant_id', restaurantId)
        .eq('status', 'GENERATED'),
      this.client
        .from('restaurant_tables')
        .select('status, is_active')
        .eq('restaurant_id', restaurantId)
        .eq('is_active', true),
    ]);

    const payments = this.assertNoError(paymentsRes) as Array<{ amount_paise: number }>;
    const orders = this.assertNoError(ordersRes) as Array<{ status: OrderStatus }>;
    const invoices = this.assertNoError(invoicesRes) as Array<{ payment_status: string }>;
    const tables = this.assertNoError(tablesRes) as Array<{ status: TableStatus }>;

    const todaySalesPaise = payments.reduce((sum, p) => sum + p.amount_paise, 0);
    const activeStatuses = new Set<OrderStatus>(['PLACED', 'CONFIRMED', 'SENT_TO_KITCHEN', 'PREPARING', 'READY']);

    return {
      todaySalesPaise,
      todayOrders: orders.length,
      activeOrders: orders.filter((o) => activeStatuses.has(o.status)).length,
      pendingApprovalOrders: orders.filter((o) => o.status === 'PLACED').length,
      completedOrders: orders.filter((o) => o.status === 'SERVED').length,
      cancelledOrders: orders.filter((o) => o.status === 'CANCELLED' || o.status === 'REJECTED').length,
      unpaidBills: invoices.filter((i) => i.payment_status === 'UNPAID').length,
      partiallyPaidBills: invoices.filter((i) => i.payment_status === 'PARTIALLY_PAID').length,
      paidBills: invoices.filter((i) => i.payment_status === 'PAID').length,
      occupiedTables: tables.filter((t) => t.status !== 'AVAILABLE').length,
      availableTables: tables.filter((t) => t.status === 'AVAILABLE').length,
    };
  }

  async listOrders(
    restaurantId: string,
    options?: { status?: string; tableId?: string; page?: number; pageSize?: number }
  ): Promise<{ orders: OrderRecord[]; total: number }> {
    const page = Math.max(1, options?.page ?? 1);
    const pageSize = Math.min(100, Math.max(1, options?.pageSize ?? 50));
    const from = (page - 1) * pageSize;
    const to = from + pageSize - 1;

    let query = this.client
      .from('orders')
      .select('*', { count: 'exact' })
      .eq('restaurant_id', restaurantId)
      .order('placed_at', { ascending: false })
      .range(from, to);

    if (options?.status && options.status !== 'ALL') {
      query = query.eq('status', options.status);
    }
    if (options?.tableId) {
      query = query.eq('table_id', options.tableId);
    }

    const { data, error, count } = await query;
    if (error) throw new AppError(500, 'DB_ERROR', error.message);

    const orders = await this.hydrateOrders((data ?? []) as Array<Record<string, unknown>>);
    return { orders, total: count ?? orders.length };
  }

  private async getOrderOrThrow(restaurantId: string, orderId: string): Promise<Record<string, unknown>> {
    const { data, error } = await this.client
      .from('orders')
      .select('*')
      .eq('id', orderId)
      .eq('restaurant_id', restaurantId)
      .maybeSingle();

    if (error) throw new AppError(500, 'DB_ERROR', error.message);
    if (!data) throw new AppError(404, 'ORDER_NOT_FOUND', 'Order not found');
    return data as Record<string, unknown>;
  }

  private async getSessionRealtimeTopic(sessionId: string): Promise<string | undefined> {
    const { data } = await this.client
      .from('table_sessions')
      .select('realtime_topic')
      .eq('id', sessionId)
      .maybeSingle();
    return data?.realtime_topic;
  }

  async acceptOrder(restaurantId: string, orderId: string, staffId: string): Promise<OrderRecord> {
    const existing = await this.getOrderOrThrow(restaurantId, orderId);
    if (existing.status !== 'PLACED') {
      throw new AppError(409, 'INVALID_ORDER_STATE', `Cannot accept order in status ${String(existing.status)}`);
    }

    const { error } = await this.client
      .from('orders')
      .update({ status: 'CONFIRMED', confirmed_at: new Date().toISOString() })
      .eq('id', orderId);

    if (error) throw new AppError(500, 'DB_ERROR', error.message);

    await Promise.all([
      this.client.from('order_status_history').insert({
        order_id: orderId,
        from_status: 'PLACED',
        to_status: 'CONFIRMED',
        changed_by_type: 'staff',
        changed_by_id: staffId,
        note: 'Order accepted by manager',
      }),
      this.client.from('notifications').insert({
        restaurant_id: restaurantId,
        target_role: 'customer',
        table_session_id: existing.table_session_id,
        type: 'ORDER_CONFIRMED',
        title: 'Order Confirmed',
        message: `Order ${String(existing.order_number)} has been accepted by the manager.`,
        metadata: { order_id: orderId },
      }),
      this.client.from('audit_logs').insert({
        restaurant_id: restaurantId,
        actor_user_id: staffId,
        actor_role: 'manager',
        action: 'ACCEPT_ORDER',
        entity_type: 'order',
        entity_id: orderId,
      }),
    ]);

    const topic = await this.getSessionRealtimeTopic(String(existing.table_session_id));
    await realtimeHub.emit({
      type: 'ORDER_CONFIRMED',
      restaurantId,
      tableSessionId: String(existing.table_session_id),
      realtimeTopic: topic,
      data: { orderId },
      timestamp: new Date().toISOString(),
    });

    const refreshed = await this.getOrderOrThrow(restaurantId, orderId);
    return (await this.hydrateOrders([refreshed]))[0];
  }

  async rejectOrder(
    restaurantId: string,
    orderId: string,
    staffId: string,
    reason: string
  ): Promise<OrderRecord> {
    const existing = await this.getOrderOrThrow(restaurantId, orderId);
    if (!ORDER_EDITABLE_STATUSES.has(existing.status as OrderStatus)) {
      throw new AppError(
        409,
        'CANNOT_REJECT_AFTER_KITCHEN',
        'Order has already been sent to the kitchen. Use cancellation with reason instead.'
      );
    }

    const { error } = await this.client
      .from('orders')
      .update({
        status: 'REJECTED',
        rejection_reason: reason,
        cancelled_at: new Date().toISOString(),
      })
      .eq('id', orderId);

    if (error) throw new AppError(500, 'DB_ERROR', error.message);

    await Promise.all([
      this.client.from('order_status_history').insert({
        order_id: orderId,
        from_status: String(existing.status),
        to_status: 'REJECTED',
        changed_by_type: 'staff',
        changed_by_id: staffId,
        note: `Rejected: ${reason}`,
      }),
      this.client.from('notifications').insert({
        restaurant_id: restaurantId,
        target_role: 'customer',
        table_session_id: existing.table_session_id,
        type: 'ORDER_REJECTED',
        title: 'Order Declined',
        message: `Order ${String(existing.order_number)} was declined: ${reason}`,
        metadata: { order_id: orderId },
      }),
      this.client.from('audit_logs').insert({
        restaurant_id: restaurantId,
        actor_user_id: staffId,
        actor_role: 'manager',
        action: 'REJECT_ORDER',
        entity_type: 'order',
        entity_id: orderId,
        after_data: { reason },
      }),
    ]);

    const topic = await this.getSessionRealtimeTopic(String(existing.table_session_id));
    await realtimeHub.emit({
      type: 'ORDER_REJECTED',
      restaurantId,
      tableSessionId: String(existing.table_session_id),
      realtimeTopic: topic,
      data: { orderId, reason },
      timestamp: new Date().toISOString(),
    });

    const refreshed = await this.getOrderOrThrow(restaurantId, orderId);
    return (await this.hydrateOrders([refreshed]))[0];
  }

  async editOrderPreKitchen(params: {
    restaurantId: string;
    orderId: string;
    staffId: string;
    breakdown: BillingBreakdown;
    estimatedPrepMinutes: number;
    specialInstructions?: string;
    editReason: string;
    menuItemsMap: Map<string, MenuItem>;
  }): Promise<OrderRecord> {
    const existing = await this.getOrderOrThrow(params.restaurantId, params.orderId);
    if (!ORDER_EDITABLE_STATUSES.has(existing.status as OrderStatus)) {
      throw new AppError(
        409,
        'ORDER_LOCKED_IN_KITCHEN',
        'Cannot silently modify an order that has already been sent to the kitchen.'
      );
    }

    if (existing.billed_invoice_id) {
      throw new AppError(409, 'ORDER_ALREADY_BILLED', 'Cannot edit an already invoiced order.');
    }

    await this.client.from('order_items').delete().eq('order_id', params.orderId);

    const newRows = params.breakdown.items.map((line) => {
      const dbMenu = params.menuItemsMap.get(line.menuItemId)!;
      return {
        order_id: params.orderId,
        menu_item_id: line.menuItemId,
        kitchen_station_id: dbMenu.kitchen_station_id,
        item_name: line.itemName,
        unit_price_paise: line.unitBasePricePaise,
        customization_delta_paise: line.customizationDeltaPaise,
        selected_customizations: line.selectedCustomizations,
        quantity: line.quantity,
        gst_rate_bps: line.gstRateBps,
        line_subtotal_paise: line.lineSubtotalPaise,
        line_tax_paise: line.lineTaxPaise,
        special_instructions: line.specialInstructions ?? null,
        status: 'ACTIVE',
      };
    });

    await this.client.from('order_items').insert(newRows);
    await this.client
      .from('orders')
      .update({
        special_instructions: params.specialInstructions ?? existing.special_instructions,
        subtotal_paise: params.breakdown.subtotalPaise,
        tax_paise: params.breakdown.totalTaxPaise,
        service_charge_paise: params.breakdown.serviceChargePaise,
        total_paise: params.breakdown.grandTotalPaise,
        total_quantity: params.breakdown.totalQuantity,
        estimated_prep_minutes: params.estimatedPrepMinutes,
      })
      .eq('id', params.orderId);

    await Promise.all([
      this.client.from('order_status_history').insert({
        order_id: params.orderId,
        from_status: String(existing.status),
        to_status: String(existing.status),
        changed_by_type: 'staff',
        changed_by_id: params.staffId,
        note: `Controlled pre-kitchen edit: ${params.editReason}`,
      }),
      this.client.from('audit_logs').insert({
        restaurant_id: params.restaurantId,
        actor_user_id: params.staffId,
        actor_role: 'manager',
        action: 'EDIT_ORDER_PRE_KITCHEN',
        entity_type: 'order',
        entity_id: params.orderId,
        before_data: { total_paise: existing.total_paise },
        after_data: { total_paise: params.breakdown.grandTotalPaise, reason: params.editReason },
      }),
    ]);

    const topic = await this.getSessionRealtimeTopic(String(existing.table_session_id));
    await realtimeHub.emit({
      type: 'ORDER_UPDATED',
      restaurantId: params.restaurantId,
      tableSessionId: String(existing.table_session_id),
      realtimeTopic: topic,
      data: { orderId: params.orderId },
      timestamp: new Date().toISOString(),
    });

    const refreshed = await this.getOrderOrThrow(params.restaurantId, params.orderId);
    return (await this.hydrateOrders([refreshed]))[0];
  }

  async sendOrderToKitchen(restaurantId: string, orderId: string, staffId: string): Promise<OrderRecord> {
    const existing = await this.getOrderOrThrow(restaurantId, orderId);
    const { error } = await this.client.rpc('send_order_to_kitchen_atomic', {
      p_order_id: orderId,
      p_staff_id: staffId,
    });

    if (error) {
      if (error.message.includes('ORDER_ALREADY_IN_KITCHEN_OR_CLOSED')) {
        throw new AppError(409, 'ORDER_ALREADY_IN_KITCHEN', 'Order has already been sent to the kitchen or closed.');
      }
      throw new AppError(500, 'KITCHEN_DISPATCH_FAILED', error.message);
    }

    const topic = await this.getSessionRealtimeTopic(String(existing.table_session_id));
    await realtimeHub.emit({
      type: 'SENT_TO_KITCHEN',
      restaurantId,
      tableSessionId: String(existing.table_session_id),
      realtimeTopic: topic,
      data: { orderId },
      timestamp: new Date().toISOString(),
    });

    const refreshed = await this.getOrderOrThrow(restaurantId, orderId);
    return (await this.hydrateOrders([refreshed]))[0];
  }

  async cancelOrder(
    restaurantId: string,
    orderId: string,
    staffId: string,
    reason: string
  ): Promise<OrderRecord> {
    const existing = await this.getOrderOrThrow(restaurantId, orderId);
    if (existing.status === 'CANCELLED' || existing.status === 'REJECTED') {
      throw new AppError(409, 'ORDER_ALREADY_CANCELLED', 'Order is already cancelled or rejected.');
    }
    if (existing.billed_invoice_id) {
      throw new AppError(409, 'ORDER_ALREADY_BILLED', 'Cannot cancel an invoiced order.');
    }

    await Promise.all([
      this.client
        .from('orders')
        .update({
          status: 'CANCELLED',
          cancellation_reason: reason,
          cancelled_at: new Date().toISOString(),
        })
        .eq('id', orderId),
      this.client
        .from('kitchen_tasks')
        .update({ status: 'CANCELLED' })
        .eq('order_id', orderId)
        .in('status', ['NEW', 'ACCEPTED', 'PREPARING']),
      this.client
        .from('order_items')
        .update({ status: 'CANCELLED' })
        .eq('order_id', orderId),
    ]);

    // Safe one-time inventory reversal if previously deducted
    if (existing.inventory_deducted_at) {
      const { data: deductions } = await this.client
        .from('inventory_transactions')
        .select('ingredient_id, quantity_delta')
        .eq('order_id', orderId)
        .eq('transaction_type', 'ORDER_DEDUCTION');

      for (const ded of (deductions ?? []) as Array<{ ingredient_id: string; quantity_delta: number }>) {
        const restoreQty = Math.abs(Number(ded.quantity_delta));
        const { error: revErr } = await this.client.from('inventory_transactions').insert({
          restaurant_id: restaurantId,
          ingredient_id: ded.ingredient_id,
          order_id: orderId,
          transaction_type: 'ORDER_REVERSAL',
          quantity_delta: restoreQty,
          notes: `Reversal on order cancellation: ${reason}`,
          created_by_staff_id: staffId,
        });
        if (!revErr) {
          const { data: ing } = await this.client
            .from('ingredients')
            .select('current_stock')
            .eq('id', ded.ingredient_id)
            .single();
          if (ing) {
            await this.client
              .from('ingredients')
              .update({ current_stock: Number(ing.current_stock) + restoreQty })
              .eq('id', ded.ingredient_id);
          }
        }
      }
    }

    await Promise.all([
      this.client.from('order_status_history').insert({
        order_id: orderId,
        from_status: String(existing.status),
        to_status: 'CANCELLED',
        changed_by_type: 'staff',
        changed_by_id: staffId,
        note: `Cancelled: ${reason}`,
      }),
      this.client.from('notifications').insert([
        {
          restaurant_id: restaurantId,
          target_role: 'chef',
          table_session_id: null,
          type: 'ORDER_CANCELLED',
          title: 'Kitchen Ticket Cancelled',
          message: `Order ${String(existing.order_number)} cancelled: ${reason}`,
          metadata: { order_id: orderId },
        },
        {
          restaurant_id: restaurantId,
          target_role: 'customer',
          table_session_id: existing.table_session_id,
          type: 'ORDER_CANCELLED',
          title: 'Order Cancelled',
          message: `Order ${String(existing.order_number)} was cancelled (${reason}).`,
          metadata: { order_id: orderId },
        },
      ]),
      this.client.from('audit_logs').insert({
        restaurant_id: restaurantId,
        actor_user_id: staffId,
        actor_role: 'manager',
        action: 'CANCEL_ORDER',
        entity_type: 'order',
        entity_id: orderId,
        after_data: { reason },
      }),
    ]);

    const topic = await this.getSessionRealtimeTopic(String(existing.table_session_id));
    await realtimeHub.emit({
      type: 'ORDER_CANCELLED',
      restaurantId,
      tableSessionId: String(existing.table_session_id),
      realtimeTopic: topic,
      data: { orderId, reason },
      timestamp: new Date().toISOString(),
    });

    const refreshed = await this.getOrderOrThrow(restaurantId, orderId);
    return (await this.hydrateOrders([refreshed]))[0];
  }

  async listInvoices(restaurantId: string, paymentStatus?: string): Promise<InvoiceRecord[]> {
    let query = this.client
      .from('invoices')
      .select('*')
      .eq('restaurant_id', restaurantId)
      .eq('status', 'GENERATED')
      .order('generated_at', { ascending: false })
      .limit(100);

    if (paymentStatus && paymentStatus !== 'ALL') {
      query = query.eq('payment_status', paymentStatus);
    }

    const { data, error } = await query;
    if (error) throw new AppError(500, 'DB_ERROR', error.message);
    return this.hydrateInvoices((data ?? []) as Array<Record<string, unknown>>);
  }

  async generateInvoice(params: {
    restaurantId: string;
    staffId: string;
    tableSessionId: string;
    orderId?: string;
    discountType?: 'PERCENT' | 'FLAT';
    discountValue?: number;
    discountReason?: string;
  }): Promise<{ invoice: InvoiceRecord; deduplicated: boolean }> {
    const [{ data: restaurant }, { data: settings }, { data: session }] = await Promise.all([
      this.client.from('restaurants').select('*').eq('id', params.restaurantId).single(),
      this.client.from('restaurant_settings').select('*').eq('restaurant_id', params.restaurantId).single(),
      this.client.from('table_sessions').select('*').eq('id', params.tableSessionId).eq('restaurant_id', params.restaurantId).maybeSingle(),
    ]);

    if (!session) throw new AppError(404, 'SESSION_NOT_FOUND', 'Table session not found');
    if (!restaurant || !settings) throw new AppError(500, 'CONFIG_MISSING', 'Restaurant configuration missing');

    if (!settings.business_details_verified || !settings.tax_configured || !restaurant.address || !restaurant.phone) {
      throw new AppError(
        400,
        'BILLING_SETTINGS_INCOMPLETE',
        'Complete restaurant business details and tax configuration in Owner Settings before generating final invoices.'
      );
    }

    // Fetch unbilled active orders in this session
    let unbilledQuery = this.client
      .from('orders')
      .select('*')
      .eq('table_session_id', params.tableSessionId)
      .is('billed_invoice_id', null)
      .not('status', 'in', '("CANCELLED","REJECTED")');

    if (params.orderId) {
      unbilledQuery = unbilledQuery.eq('id', params.orderId);
    }

    const { data: unbilledRaw, error: uErr } = await unbilledQuery;
    if (uErr) throw new AppError(500, 'DB_ERROR', uErr.message);

    const unbilledOrders = await this.hydrateOrders((unbilledRaw ?? []) as Array<Record<string, unknown>>);

    if (unbilledOrders.length === 0) {
      // Check if an active invoice already exists — prevent duplicate invoice generation cleanly!
      const { data: existingInv } = await this.client
        .from('invoices')
        .select('*')
        .eq('table_session_id', params.tableSessionId)
        .eq('status', 'GENERATED')
        .order('generated_at', { ascending: false })
        .limit(1)
        .maybeSingle();

      if (existingInv) {
        const hydrated = await this.hydrateInvoices([existingInv as Record<string, unknown>]);
        return { invoice: hydrated[0], deduplicated: true };
      }

      throw new AppError(400, 'NO_BILLABLE_ORDERS', 'No confirmed/active unbilled orders found for this table session.');
    }

    // If RUNNING_TAB and there is an existing UNPAID (0 paise paid) invoice, combine cleanly without double-billing
    if (settings.order_policy === 'RUNNING_TAB' && !params.orderId) {
      const { data: unpaidInv } = await this.client
        .from('invoices')
        .select('*')
        .eq('table_session_id', params.tableSessionId)
        .eq('status', 'GENERATED')
        .eq('paid_paise', 0)
        .maybeSingle();

      if (unpaidInv) {
        await this.client.from('orders').update({ billed_invoice_id: null }).eq('billed_invoice_id', unpaidInv.id);
        await this.client.from('invoices').update({ status: 'VOID' }).eq('id', unpaidInv.id);

        // Re-fetch all unbilled orders now including the voided invoice's orders
        const { data: combinedRaw } = await this.client
          .from('orders')
          .select('*')
          .eq('table_session_id', params.tableSessionId)
          .is('billed_invoice_id', null)
          .not('status', 'in', '("CANCELLED","REJECTED")');
        unbilledOrders.splice(
          0,
          unbilledOrders.length,
          ...(await this.hydrateOrders((combinedRaw ?? []) as Array<Record<string, unknown>>))
        );
      }
    }

    const billableItems: BillableLineItem[] = [];
    for (const ord of unbilledOrders) {
      for (const item of ord.items) {
        if (item.status !== 'ACTIVE') continue;
        billableItems.push({
          orderId: ord.id,
          orderItemId: item.id,
          menuItemId: item.menu_item_id,
          itemName:
            item.selected_customizations.length > 0
              ? `${item.item_name} (${item.selected_customizations.map((c) => c.option_name).join(', ')})`
              : item.item_name,
          quantity: item.quantity,
          unitBasePricePaise: item.unit_price_paise,
          customizationDeltaPaise: item.customization_delta_paise,
          gstRateBps: item.gst_rate_bps,
          selectedCustomizations: item.selected_customizations,
          specialInstructions: item.special_instructions,
        });
      }
    }

    const discount =
      params.discountType && params.discountValue
        ? { type: params.discountType, value: params.discountValue }
        : null;

    const breakdown = calculateBillingBreakdown({
      items: billableItems,
      serviceChargeBps: settings.service_charge_bps,
      discount,
    });

    const invoiceNumber = `INV-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${generateOpaqueHex(3).toUpperCase()}`;

    const { data: createdInv, error: invErr } = await this.client
      .from('invoices')
      .insert({
        restaurant_id: params.restaurantId,
        table_id: session.table_id,
        table_session_id: session.id,
        invoice_number: invoiceNumber,
        status: 'GENERATED',
        payment_status: 'UNPAID',
        subtotal_paise: breakdown.subtotalPaise,
        discount_paise: breakdown.discountPaise,
        discount_reason: params.discountReason ?? null,
        taxable_paise: breakdown.taxablePaise,
        cgst_paise: breakdown.cgstPaise,
        sgst_paise: breakdown.sgstPaise,
        service_charge_paise: breakdown.serviceChargePaise,
        grand_total_paise: breakdown.grandTotalPaise,
        paid_paise: 0,
        balance_paise: breakdown.grandTotalPaise,
        business_snapshot: {
          name: restaurant.name,
          address: restaurant.address,
          phone: restaurant.phone,
          email: restaurant.email,
          gstin: restaurant.gstin,
          currency_symbol: restaurant.currency_symbol,
        },
        generated_by_staff_id: params.staffId,
      })
      .select('*')
      .single();

    if (invErr || !createdInv) throw new AppError(500, 'INVOICE_CREATE_FAILED', invErr?.message || 'Unable to generate invoice');

    const invoiceItemRows = breakdown.items.map((line) => ({
      invoice_id: createdInv.id,
      order_id: line.orderId!,
      order_item_id: line.orderItemId ?? null,
      description: line.itemName,
      quantity: line.quantity,
      unit_price_paise: line.unitTotalPaise,
      gst_rate_bps: line.gstRateBps,
      taxable_paise: line.lineTaxablePaise,
      cgst_paise: line.lineCgstPaise,
      sgst_paise: line.lineSgstPaise,
      total_paise: line.lineTotalPaise,
    }));

    const orderIds = unbilledOrders.map((o) => o.id);
    await Promise.all([
      this.client.from('invoice_items').insert(invoiceItemRows),
      this.client.from('orders').update({ billed_invoice_id: createdInv.id }).in('id', orderIds),
      this.client.from('restaurant_tables').update({ status: 'PAYMENT_PENDING' }).eq('id', session.table_id),
      this.client.from('notifications').insert({
        restaurant_id: params.restaurantId,
        target_role: 'customer',
        table_session_id: session.id,
        type: 'BILL_GENERATED',
        title: 'Final Bill Ready',
        message: 'Your final bill is ready. Please pay at the restaurant counter.',
        metadata: { invoice_id: createdInv.id, invoice_number: invoiceNumber },
      }),
      this.client.from('audit_logs').insert({
        restaurant_id: params.restaurantId,
        actor_user_id: params.staffId,
        actor_role: 'manager',
        action: 'GENERATE_INVOICE',
        entity_type: 'invoice',
        entity_id: createdInv.id,
        after_data: { invoice_number: invoiceNumber, grand_total_paise: breakdown.grandTotalPaise },
      }),
    ]);

    await realtimeHub.emit({
      type: 'BILL_GENERATED',
      restaurantId: params.restaurantId,
      tableSessionId: session.id,
      realtimeTopic: session.realtime_topic,
      data: { invoiceId: createdInv.id, invoiceNumber },
      timestamp: new Date().toISOString(),
    });

    const hydrated = await this.hydrateInvoices([createdInv as Record<string, unknown>]);
    return { invoice: hydrated[0], deduplicated: false };
  }

  async recordCounterPayment(params: {
    restaurantId: string;
    staffId: string;
    invoiceId: string;
    idempotencyKey: string;
    amountPaise: number;
    paymentMethod: CounterPaymentMethod;
    methodLabel?: string;
    referenceNote?: string;
    notes?: string;
  }) {
    const inv = await this.getInvoiceById(params.invoiceId);
    if (!inv || inv.restaurant_id !== params.restaurantId) {
      throw new AppError(404, 'INVOICE_NOT_FOUND', 'Invoice not found');
    }

    const { data, error } = await this.client.rpc('record_payment_atomic', {
      p_invoice_id: params.invoiceId,
      p_staff_id: params.staffId,
      p_idempotency_key: params.idempotencyKey,
      p_amount_paise: params.amountPaise,
      p_payment_method: params.paymentMethod,
      p_method_label: params.methodLabel ?? null,
      p_reference_note: params.referenceNote ?? null,
      p_notes: params.notes ?? null,
    });

    if (error) {
      if (error.message.includes('OVERPAYMENT_REJECTED')) {
        throw new AppError(400, 'OVERPAYMENT_REJECTED', 'Payment amount exceeds remaining invoice balance.');
      }
      if (error.message.includes('INVALID_PAYMENT_AMOUNT')) {
        throw new AppError(400, 'INVALID_PAYMENT_AMOUNT', 'Payment amount must be greater than zero.');
      }
      throw new AppError(500, 'PAYMENT_RECORD_FAILED', error.message);
    }

    const updatedInv = (await this.getInvoiceById(params.invoiceId))!;
    const topic = await this.getSessionRealtimeTopic(inv.table_session_id);
    await realtimeHub.emit({
      type: 'PAYMENT_RECORDED',
      restaurantId: params.restaurantId,
      tableSessionId: inv.table_session_id,
      realtimeTopic: topic,
      data: { invoiceId: params.invoiceId, paymentStatus: updatedInv.payment_status },
      timestamp: new Date().toISOString(),
    });

    return {
      deduplicated: Boolean((data as { deduplicated?: boolean })?.deduplicated),
      payment: (data as { payment: PaymentRecord }).payment,
      invoice: updatedInv,
    };
  }

  async closeTableSession(params: {
    restaurantId: string;
    sessionId: string;
    staffId: string;
    staffRole: StaffRole;
    overrideUnpaidReason?: string;
  }): Promise<{ sessionId: string; tableId: string }> {
    const { data: session, error: sErr } = await this.client
      .from('table_sessions')
      .select('*')
      .eq('id', params.sessionId)
      .eq('restaurant_id', params.restaurantId)
      .maybeSingle();

    if (sErr || !session) throw new AppError(404, 'SESSION_NOT_FOUND', 'Table session not found');
    if (session.status === 'CLOSED') {
      return { sessionId: session.id, tableId: session.table_id };
    }

    // Check unpaid/unbilled orders or unpaid invoices
    const [unbilledRes, unpaidInvRes] = await Promise.all([
      this.client
        .from('orders')
        .select('id')
        .eq('table_session_id', session.id)
        .is('billed_invoice_id', null)
        .not('status', 'in', '("CANCELLED","REJECTED")'),
      this.client
        .from('invoices')
        .select('id, balance_paise')
        .eq('table_session_id', session.id)
        .eq('status', 'GENERATED')
        .gt('balance_paise', 0),
    ]);

    const hasUnbilled = (unbilledRes.data ?? []).length > 0;
    const hasBalance = (unpaidInvRes.data ?? []).length > 0;

    if (hasUnbilled || hasBalance) {
      if (!params.overrideUnpaidReason || !['owner', 'admin'].includes(params.staffRole)) {
        throw new AppError(
          409,
          'UNSETTLED_TABLE_BALANCE',
          'Table has unbilled orders or unpaid invoice balance. Generate final bill and confirm counter payment before closing.'
        );
      }
    }

    await Promise.all([
      this.client
        .from('table_sessions')
        .update({
          status: 'CLOSED',
          closed_at: new Date().toISOString(),
          closed_by_staff_id: params.staffId,
        })
        .eq('id', session.id),
      this.client
        .from('restaurant_tables')
        .update({ status: 'AVAILABLE' })
        .eq('id', session.table_id),
      this.client.from('audit_logs').insert({
        restaurant_id: params.restaurantId,
        actor_user_id: params.staffId,
        actor_role: params.staffRole,
        action: 'CLOSE_TABLE_SESSION',
        entity_type: 'table_session',
        entity_id: session.id,
        after_data: {
          table_id: session.table_id,
          override_reason: params.overrideUnpaidReason ?? null,
        },
      }),
    ]);

    await realtimeHub.emit({
      type: 'TABLE_CLOSED',
      restaurantId: params.restaurantId,
      tableSessionId: session.id,
      realtimeTopic: session.realtime_topic,
      timestamp: new Date().toISOString(),
    });

    return { sessionId: session.id, tableId: session.table_id };
  }

  async listKitchenTasks(restaurantId: string, stationId?: string): Promise<KitchenTaskRecord[]> {
    let query = this.client
      .from('kitchen_tasks')
      .select(`
        *,
        orders!inner(order_number, table_session_id),
        order_items!inner(item_name, quantity, selected_customizations, special_instructions),
        kitchen_stations!inner(name),
        restaurant_tables!inner(table_number)
      `)
      .eq('restaurant_id', restaurantId)
      .in('status', ['NEW', 'ACCEPTED', 'PREPARING', 'READY'])
      .order('created_at', { ascending: true });

    if (stationId && stationId !== 'ALL') {
      query = query.eq('kitchen_station_id', stationId);
    }

    const { data, error } = await query;
    if (error) throw new AppError(500, 'DB_ERROR', error.message);

    return ((data ?? []) as Array<Record<string, unknown>>).map((row) => {
      const ord = row.orders as { order_number: string };
      const oi = row.order_items as {
        item_name: string;
        quantity: number;
        selected_customizations: OrderItemRecord['selected_customizations'];
        special_instructions: string | null;
      };
      const st = row.kitchen_stations as { name: string };
      const tbl = row.restaurant_tables as { table_number: string };

      return {
        id: String(row.id),
        restaurant_id: String(row.restaurant_id),
        order_id: String(row.order_id),
        order_number: ord.order_number,
        order_item_id: String(row.order_item_id),
        kitchen_station_id: String(row.kitchen_station_id),
        station_name: st.name,
        table_id: String(row.table_id),
        table_number: tbl.table_number,
        item_name: oi.item_name,
        quantity: oi.quantity,
        selected_customizations: oi.selected_customizations ?? [],
        special_instructions: oi.special_instructions,
        status: row.status as KitchenTaskStatus,
        priority: row.priority as TaskPriority,
        prep_time_minutes: Number(row.prep_time_minutes),
        assigned_chef_id: (row.assigned_chef_id as string | null) ?? null,
        accepted_at: (row.accepted_at as string | null) ?? null,
        started_at: (row.started_at as string | null) ?? null,
        ready_at: (row.ready_at as string | null) ?? null,
        served_at: (row.served_at as string | null) ?? null,
        created_at: String(row.created_at),
      };
    });
  }

  async updateKitchenTaskStatus(params: {
    restaurantId: string;
    taskId: string;
    staffId: string;
    status: 'ACCEPTED' | 'PREPARING' | 'READY' | 'SERVED';
  }): Promise<{ task: KitchenTaskRecord; orderStatus: OrderStatus }> {
    const { data: taskRow, error: tErr } = await this.client
      .from('kitchen_tasks')
      .select('*')
      .eq('id', params.taskId)
      .eq('restaurant_id', params.restaurantId)
      .maybeSingle();

    if (tErr || !taskRow) throw new AppError(404, 'TASK_NOT_FOUND', 'Kitchen task not found');
    const currentStatus = taskRow.status as KitchenTaskStatus;
    const allowedNext = KITCHEN_TASK_TRANSITIONS[currentStatus] ?? [];
    if (!allowedNext.includes(params.status)) {
      throw new AppError(
        409,
        'INVALID_KITCHEN_TRANSITION',
        `Cannot move task from ${currentStatus} to ${params.status}`
      );
    }

    const patch: Record<string, unknown> = {
      status: params.status,
      assigned_chef_id: taskRow.assigned_chef_id || params.staffId,
    };
    const now = new Date().toISOString();
    if (params.status === 'ACCEPTED') patch.accepted_at = now;
    if (params.status === 'PREPARING') patch.started_at = now;
    if (params.status === 'READY') patch.ready_at = now;
    if (params.status === 'SERVED') patch.served_at = now;

    await this.client.from('kitchen_tasks').update(patch).eq('id', params.taskId);

    // Recalculate parent order status strictly from ALL active tasks in this order
    const [orderRes, siblingTasksRes] = await Promise.all([
      this.client.from('orders').select('*').eq('id', taskRow.order_id).single(),
      this.client.from('kitchen_tasks').select('status').eq('order_id', taskRow.order_id),
    ]);

    const order = orderRes.data!;
    const siblingStatuses = ((siblingTasksRes.data ?? []) as Array<{ status: KitchenTaskStatus }>).map(
      (s) => s.status
    );
    const nextOrderStatus = computeAggregatedOrderStatus(
      order.status as OrderStatus,
      siblingStatuses
    );

    if (nextOrderStatus !== order.status) {
      const orderPatch: Record<string, unknown> = { status: nextOrderStatus };
      if (nextOrderStatus === 'READY') orderPatch.ready_at = now;
      if (nextOrderStatus === 'SERVED') orderPatch.served_at = now;

      await Promise.all([
        this.client.from('orders').update(orderPatch).eq('id', order.id),
        this.client.from('order_status_history').insert({
          order_id: order.id,
          from_status: order.status,
          to_status: nextOrderStatus,
          changed_by_type: 'staff',
          changed_by_id: params.staffId,
          note: `Kitchen status updated to ${nextOrderStatus}`,
        }),
      ]);

      if (nextOrderStatus === 'READY') {
        await this.client.from('notifications').insert([
          {
            restaurant_id: params.restaurantId,
            target_role: 'manager',
            table_session_id: null,
            type: 'FOOD_READY',
            title: 'Food Ready for Pickup',
            message: `Order ${order.order_number} is ready to serve.`,
            metadata: { order_id: order.id },
          },
          {
            restaurant_id: params.restaurantId,
            target_role: 'customer',
            table_session_id: order.table_session_id,
            type: 'FOOD_READY',
            title: 'Your Food is Ready!',
            message: `Order ${order.order_number} is plated and coming to your table.`,
            metadata: { order_id: order.id },
          },
        ]);
      } else if (nextOrderStatus === 'PREPARING') {
        await this.client.from('notifications').insert({
          restaurant_id: params.restaurantId,
          target_role: 'customer',
          table_session_id: order.table_session_id,
          type: 'FOOD_PREPARING',
          title: 'Preparing Your Food',
          message: `Our chefs started preparing order ${order.order_number}.`,
          metadata: { order_id: order.id },
        });
      }
    }

    const topic = await this.getSessionRealtimeTopic(String(order.table_session_id));
    await realtimeHub.emit({
      type: 'KITCHEN_TASK_UPDATED',
      restaurantId: params.restaurantId,
      tableSessionId: String(order.table_session_id),
      realtimeTopic: topic,
      data: { orderId: order.id, taskId: params.taskId, orderStatus: nextOrderStatus },
      timestamp: now,
    });

    const allTasks = await this.listKitchenTasks(params.restaurantId);
    const updatedTask = allTasks.find((t) => t.id === params.taskId);
    return {
      task: updatedTask ?? {
        ...(taskRow as unknown as KitchenTaskRecord),
        order_number: order.order_number,
        station_name: 'Kitchen',
        table_number: '',
        item_name: '',
        quantity: 1,
        selected_customizations: [],
        special_instructions: null,
        status: params.status,
      },
      orderStatus: nextOrderStatus,
    };
  }

  async updateKitchenTaskPriority(
    restaurantId: string,
    taskId: string,
    staffId: string,
    priority: TaskPriority
  ): Promise<KitchenTaskRecord> {
    const { data, error } = await this.client
      .from('kitchen_tasks')
      .update({ priority })
      .eq('id', taskId)
      .eq('restaurant_id', restaurantId)
      .select('*')
      .maybeSingle();

    if (error || !data) throw new AppError(404, 'TASK_NOT_FOUND', 'Kitchen task not found');

    await this.client.from('notifications').insert({
      restaurant_id: restaurantId,
      target_role: 'chef',
      type: 'PRIORITY_CHANGED',
      title: 'Order Priority Updated',
      message: `Kitchen task marked ${priority}`,
      metadata: { task_id: taskId, staff_id: staffId },
    });

    await realtimeHub.emit({
      type: 'KITCHEN_PRIORITY_UPDATED',
      restaurantId,
      data: { taskId, priority },
      timestamp: new Date().toISOString(),
    });

    const list = await this.listKitchenTasks(restaurantId);
    return list.find((t) => t.id === taskId)!;
  }

  async notifyManagerFromKitchen(
    restaurantId: string,
    staffId: string,
    message: string,
    orderId?: string
  ): Promise<void> {
    await this.client.from('notifications').insert({
      restaurant_id: restaurantId,
      target_role: 'manager',
      type: 'KITCHEN_ALERT',
      title: 'Kitchen Alert',
      message,
      metadata: { order_id: orderId ?? null, chef_id: staffId },
    });

    await realtimeHub.emit({
      type: 'KITCHEN_ALERT',
      restaurantId,
      data: { message, orderId },
      timestamp: new Date().toISOString(),
    });
  }

  async listTablesWithActiveSession(restaurantId: string) {
    const [tablesRes, sessionsRes, ordersRes] = await Promise.all([
      this.client
        .from('restaurant_tables')
        .select('*')
        .eq('restaurant_id', restaurantId)
        .order('table_number', { ascending: true }),
      this.client
        .from('table_sessions')
        .select('*')
        .eq('restaurant_id', restaurantId)
        .neq('status', 'CLOSED')
        .gt('expires_at', new Date().toISOString()),
      this.client
        .from('orders')
        .select('table_session_id, total_paise, status')
        .eq('restaurant_id', restaurantId)
        .not('status', 'in', '("CANCELLED","REJECTED")'),
    ]);

    const tables = this.assertNoError(tablesRes) as RestaurantTable[];
    const sessions = this.assertNoError(sessionsRes) as TableSessionRecord[];
    const orders = this.assertNoError(ordersRes) as Array<{
      table_session_id: string;
      total_paise: number;
    }>;

    const sessionByTable = new Map(sessions.map((s) => [s.table_id, s]));
    const totalBySession = new Map<string, number>();
    for (const o of orders) {
      totalBySession.set(
        o.table_session_id,
        (totalBySession.get(o.table_session_id) ?? 0) + o.total_paise
      );
    }

    return tables.map((t) => {
      const ses = sessionByTable.get(t.id) ?? null;
      return {
        ...t,
        activeSession: ses
          ? { ...ses, table_code: t.table_code, table_number: t.table_number }
          : null,
        runningTotalPaise: ses ? (totalBySession.get(ses.id) ?? 0) : 0,
      };
    });
  }

  async createTable(
    restaurantId: string,
    staffId: string,
    input: { tableCode: string; tableNumber: string; capacity: number; zone: string; isActive: boolean }
  ): Promise<RestaurantTable> {
    const { data, error } = await this.client
      .from('restaurant_tables')
      .insert({
        restaurant_id: restaurantId,
        table_code: input.tableCode.toUpperCase(),
        table_number: input.tableNumber,
        capacity: input.capacity,
        zone: input.zone,
        is_active: input.isActive,
      })
      .select('*')
      .single();

    if (error || !data) throw new AppError(400, 'TABLE_CREATE_FAILED', error?.message || 'Unable to create table');
    await this.client.from('audit_logs').insert({
      restaurant_id: restaurantId,
      actor_user_id: staffId,
      action: 'CREATE_TABLE',
      entity_type: 'restaurant_table',
      entity_id: data.id,
    });
    return data as RestaurantTable;
  }

  async updateTable(
    restaurantId: string,
    tableId: string,
    staffId: string,
    input: Partial<{
      tableCode: string;
      tableNumber: string;
      capacity: number;
      zone: string;
      isActive: boolean;
      status: TableStatus;
    }>
  ): Promise<RestaurantTable> {
    const patch: Record<string, unknown> = {};
    if (input.tableCode !== undefined) patch.table_code = input.tableCode.toUpperCase();
    if (input.tableNumber !== undefined) patch.table_number = input.tableNumber;
    if (input.capacity !== undefined) patch.capacity = input.capacity;
    if (input.zone !== undefined) patch.zone = input.zone;
    if (input.isActive !== undefined) patch.is_active = input.isActive;
    if (input.status !== undefined) patch.status = input.status;

    const { data, error } = await this.client
      .from('restaurant_tables')
      .update(patch)
      .eq('id', tableId)
      .eq('restaurant_id', restaurantId)
      .select('*')
      .single();

    if (error || !data) throw new AppError(404, 'TABLE_NOT_FOUND', error?.message || 'Table not found');
    await this.client.from('audit_logs').insert({
      restaurant_id: restaurantId,
      actor_user_id: staffId,
      action: 'UPDATE_TABLE',
      entity_type: 'restaurant_table',
      entity_id: tableId,
      after_data: patch,
    });
    return data as RestaurantTable;
  }

  async deleteTable(restaurantId: string, tableId: string, staffId: string): Promise<void> {
    const { data: activeSession } = await this.client
      .from('table_sessions')
      .select('id')
      .eq('table_id', tableId)
      .neq('status', 'CLOSED')
      .maybeSingle();

    if (activeSession) {
      throw new AppError(409, 'TABLE_IN_USE', 'Close active dining session before deleting this table.');
    }

    const { error } = await this.client
      .from('restaurant_tables')
      .delete()
      .eq('id', tableId)
      .eq('restaurant_id', restaurantId);

    if (error) {
      throw new AppError(
        409,
        'TABLE_HAS_HISTORY',
        'Table has historical orders/invoices and cannot be deleted. Disable it instead.'
      );
    }

    await this.client.from('audit_logs').insert({
      restaurant_id: restaurantId,
      actor_user_id: staffId,
      action: 'DELETE_TABLE',
      entity_type: 'restaurant_table',
      entity_id: tableId,
    });
  }

  async regenerateTableQr(restaurantId: string, tableId: string, staffId: string): Promise<RestaurantTable> {
    const newSecret = generateOpaqueHex(16);
    const { data, error } = await this.client
      .from('restaurant_tables')
      .update({ qr_secret: newSecret })
      .eq('id', tableId)
      .eq('restaurant_id', restaurantId)
      .select('*')
      .single();

    if (error || !data) throw new AppError(404, 'TABLE_NOT_FOUND', 'Table not found');
    await this.client.from('audit_logs').insert({
      restaurant_id: restaurantId,
      actor_user_id: staffId,
      action: 'REGENERATE_TABLE_QR',
      entity_type: 'restaurant_table',
      entity_id: tableId,
    });
    return data as RestaurantTable;
  }

  async createMenuItem(
    restaurantId: string,
    staffId: string,
    input: {
      categoryId: string;
      kitchenStationId: string;
      name: string;
      description: string;
      pricePaise: number;
      dietaryType: DietaryType;
      prepTimeMinutes: number;
      gstRateBps: number;
      taxCategory: string;
      imageUrl?: string | null;
      allergens: string[];
      ingredientsSummary?: string | null;
      spiceLevel?: string | null;
      isPopular: boolean;
      isAvailable: boolean;
    }
  ): Promise<MenuItem> {
    const { data, error } = await this.client
      .from('menu_items')
      .insert({
        restaurant_id: restaurantId,
        category_id: input.categoryId,
        kitchen_station_id: input.kitchenStationId,
        name: input.name,
        description: input.description,
        price_paise: input.pricePaise,
        dietary_type: input.dietaryType,
        prep_time_minutes: input.prepTimeMinutes,
        gst_rate_bps: input.gstRateBps,
        tax_category: input.taxCategory,
        image_url: input.imageUrl ?? null,
        allergens: input.allergens,
        ingredients_summary: input.ingredientsSummary ?? null,
        spice_level: input.spiceLevel ?? null,
        is_popular: input.isPopular,
        is_available: input.isAvailable,
      })
      .select('*')
      .single();

    if (error || !data) throw new AppError(400, 'MENU_CREATE_FAILED', error?.message || 'Unable to create menu item');
    await this.client.from('audit_logs').insert({
      restaurant_id: restaurantId,
      actor_user_id: staffId,
      action: 'CREATE_MENU_ITEM',
      entity_type: 'menu_item',
      entity_id: data.id,
      after_data: { name: input.name, price_paise: input.pricePaise },
    });
    return data as MenuItem;
  }

  async updateMenuItem(
    restaurantId: string,
    menuItemId: string,
    staffId: string,
    input: Partial<{
      categoryId: string;
      kitchenStationId: string;
      name: string;
      description: string;
      pricePaise: number;
      dietaryType: DietaryType;
      prepTimeMinutes: number;
      gstRateBps: number;
      taxCategory: string;
      imageUrl: string | null;
      allergens: string[];
      ingredientsSummary: string | null;
      spiceLevel: string | null;
      isPopular: boolean;
      isAvailable: boolean;
    }>
  ): Promise<MenuItem> {
    const patch: Record<string, unknown> = {};
    if (input.categoryId !== undefined) patch.category_id = input.categoryId;
    if (input.kitchenStationId !== undefined) patch.kitchen_station_id = input.kitchenStationId;
    if (input.name !== undefined) patch.name = input.name;
    if (input.description !== undefined) patch.description = input.description;
    if (input.pricePaise !== undefined) patch.price_paise = input.pricePaise;
    if (input.dietaryType !== undefined) patch.dietary_type = input.dietaryType;
    if (input.prepTimeMinutes !== undefined) patch.prep_time_minutes = input.prepTimeMinutes;
    if (input.gstRateBps !== undefined) patch.gst_rate_bps = input.gstRateBps;
    if (input.taxCategory !== undefined) patch.tax_category = input.taxCategory;
    if (input.imageUrl !== undefined) patch.image_url = input.imageUrl;
    if (input.allergens !== undefined) patch.allergens = input.allergens;
    if (input.ingredientsSummary !== undefined) patch.ingredients_summary = input.ingredientsSummary;
    if (input.spiceLevel !== undefined) patch.spice_level = input.spiceLevel;
    if (input.isPopular !== undefined) patch.is_popular = input.isPopular;
    if (input.isAvailable !== undefined) patch.is_available = input.isAvailable;

    const { data, error } = await this.client
      .from('menu_items')
      .update(patch)
      .eq('id', menuItemId)
      .eq('restaurant_id', restaurantId)
      .select('*')
      .single();

    if (error || !data) throw new AppError(404, 'MENU_ITEM_NOT_FOUND', error?.message || 'Menu item not found');

    await this.client.from('audit_logs').insert({
      restaurant_id: restaurantId,
      actor_user_id: staffId,
      action: 'UPDATE_MENU_ITEM',
      entity_type: 'menu_item',
      entity_id: menuItemId,
      after_data: patch,
    });

    return data as MenuItem;
  }

  async deleteMenuItem(restaurantId: string, menuItemId: string, staffId: string): Promise<void> {
    const { error } = await this.client
      .from('menu_items')
      .delete()
      .eq('id', menuItemId)
      .eq('restaurant_id', restaurantId);

    if (error) {
      throw new AppError(
        409,
        'MENU_ITEM_REFERENCED',
        'Item appears on past orders and cannot be deleted; mark it Unavailable instead.'
      );
    }

    await this.client.from('audit_logs').insert({
      restaurant_id: restaurantId,
      actor_user_id: staffId,
      action: 'DELETE_MENU_ITEM',
      entity_type: 'menu_item',
      entity_id: menuItemId,
    });
  }

  async addCustomization(
    _restaurantId: string,
    menuItemId: string,
    input: {
      groupName: string;
      optionName: string;
      selectionType: 'single' | 'multiple';
      isRequired: boolean;
      priceDeltaPaise: number;
    }
  ): Promise<MenuCustomization> {
    const { data, error } = await this.client
      .from('menu_customizations')
      .insert({
        menu_item_id: menuItemId,
        group_name: input.groupName,
        option_name: input.optionName,
        selection_type: input.selectionType,
        is_required: input.isRequired,
        price_delta_paise: input.priceDeltaPaise,
      })
      .select('*')
      .single();

    if (error || !data) throw new AppError(400, 'CUSTOMIZATION_FAILED', error?.message || 'Unable to add customization');
    return data as MenuCustomization;
  }

  async listIngredients(restaurantId: string): Promise<IngredientRecord[]> {
    const { data, error } = await this.client
      .from('ingredients')
      .select('*')
      .eq('restaurant_id', restaurantId)
      .order('name', { ascending: true });

    if (error) throw new AppError(500, 'DB_ERROR', error.message);
    return ((data ?? []) as Array<Record<string, unknown>>).map((row) => ({
      ...(row as unknown as IngredientRecord),
      current_stock: Number(row.current_stock),
      min_threshold: Number(row.min_threshold),
    }));
  }

  async upsertIngredient(
    restaurantId: string,
    staffId: string,
    input: {
      id?: string;
      name: string;
      unit: string;
      currentStock: number;
      minThreshold: number;
      costPerUnitPaise: number;
      isActive: boolean;
    }
  ): Promise<IngredientRecord> {
    const payload = {
      ...(input.id ? { id: input.id } : {}),
      restaurant_id: restaurantId,
      name: input.name,
      unit: input.unit,
      current_stock: input.currentStock,
      min_threshold: input.minThreshold,
      cost_per_unit_paise: input.costPerUnitPaise,
      is_active: input.isActive,
    };

    const { data, error } = await this.client
      .from('ingredients')
      .upsert(payload)
      .select('*')
      .single();

    if (error || !data) throw new AppError(400, 'INGREDIENT_SAVE_FAILED', error?.message || 'Unable to save ingredient');

    await this.client.from('audit_logs').insert({
      restaurant_id: restaurantId,
      actor_user_id: staffId,
      action: 'UPSERT_INGREDIENT',
      entity_type: 'ingredient',
      entity_id: data.id,
      after_data: payload,
    });

    return {
      ...(data as IngredientRecord),
      current_stock: Number(data.current_stock),
      min_threshold: Number(data.min_threshold),
    };
  }

  async recordInventoryTransaction(
    restaurantId: string,
    staffId: string,
    input: {
      ingredientId: string;
      transactionType: Extract<InventoryTransactionType, 'PURCHASE' | 'WASTAGE' | 'ADJUSTMENT'>;
      quantity: number;
      notes?: string;
    }
  ): Promise<IngredientRecord> {
    const { data: ing, error: gErr } = await this.client
      .from('ingredients')
      .select('*')
      .eq('id', input.ingredientId)
      .eq('restaurant_id', restaurantId)
      .single();

    if (gErr || !ing) throw new AppError(404, 'INGREDIENT_NOT_FOUND', 'Ingredient not found');

    const delta =
      input.transactionType === 'WASTAGE'
        ? -Math.abs(input.quantity)
        : input.transactionType === 'PURCHASE'
          ? Math.abs(input.quantity)
          : input.quantity;

    const newStock = Math.max(0, Number(ing.current_stock) + delta);

    await Promise.all([
      this.client.from('inventory_transactions').insert({
        restaurant_id: restaurantId,
        ingredient_id: input.ingredientId,
        transaction_type: input.transactionType,
        quantity_delta: delta,
        notes: input.notes ?? null,
        created_by_staff_id: staffId,
      }),
      this.client
        .from('ingredients')
        .update({ current_stock: newStock })
        .eq('id', input.ingredientId),
    ]);

    // Sync dish availability if auto_sync_inventory enabled
    const { data: settings } = await this.client
      .from('restaurant_settings')
      .select('auto_sync_inventory')
      .eq('restaurant_id', restaurantId)
      .single();

    if (settings?.auto_sync_inventory) {
      const { data: affectedRecipes } = await this.client
        .from('recipes')
        .select('menu_item_id')
        .eq('ingredient_id', input.ingredientId);

      for (const rec of (affectedRecipes ?? []) as Array<{ menu_item_id: string }>) {
        const { data: allReqs } = await this.client
          .from('recipes')
          .select('quantity_required, ingredients!inner(current_stock)')
          .eq('menu_item_id', rec.menu_item_id);

        const reqRows = (allReqs ?? []) as unknown as Array<{
          quantity_required: number;
          ingredients: { current_stock: number } | Array<{ current_stock: number }>;
        }>;
        const canMake = reqRows.every((r) => {
          const ingObj = Array.isArray(r.ingredients) ? r.ingredients[0] : r.ingredients;
          return Number(ingObj?.current_stock ?? 0) >= Number(r.quantity_required);
        });

        await this.client
          .from('menu_items')
          .update({ is_available: canMake })
          .eq('id', rec.menu_item_id);
      }
    }

    const { data: updated } = await this.client
      .from('ingredients')
      .select('*')
      .eq('id', input.ingredientId)
      .single();

    return {
      ...(updated as IngredientRecord),
      current_stock: Number(updated.current_stock),
      min_threshold: Number(updated.min_threshold),
    };
  }

  async listRecipes(restaurantId: string): Promise<RecipeLink[]> {
    const { data, error } = await this.client
      .from('recipes')
      .select('*, ingredients!inner(name, unit, restaurant_id)')
      .eq('ingredients.restaurant_id', restaurantId);

    if (error) throw new AppError(500, 'DB_ERROR', error.message);
    return ((data ?? []) as Array<Record<string, unknown>>).map((row) => {
      const ing = row.ingredients as { name: string; unit: string };
      return {
        id: String(row.id),
        menu_item_id: String(row.menu_item_id),
        ingredient_id: String(row.ingredient_id),
        ingredient_name: ing.name,
        unit: ing.unit,
        quantity_required: Number(row.quantity_required),
      };
    });
  }

  async setDishRecipes(
    _restaurantId: string,
    menuItemId: string,
    items: Array<{ ingredientId: string; quantityRequired: number }>
  ): Promise<void> {
    await this.client.from('recipes').delete().eq('menu_item_id', menuItemId);
    if (items.length > 0) {
      await this.client.from('recipes').insert(
        items.map((item) => ({
          menu_item_id: menuItemId,
          ingredient_id: item.ingredientId,
          quantity_required: item.quantityRequired,
        }))
      );
    }
  }

  async getAnalytics(restaurantId: string, fromDate: string, toDate: string): Promise<OwnerAnalyticsSummary> {
    const fromIso = new Date(`${fromDate}T00:00:00.000Z`).toISOString();
    const toIso = new Date(`${toDate}T23:59:59.999Z`).toISOString();

    const [paymentsRes, invoicesRes, ordersRes, orderItemsRes, menuRes, tablesRes] = await Promise.all([
      this.client
        .from('payments')
        .select('amount_paise, payment_method, received_at')
        .eq('restaurant_id', restaurantId)
        .gte('received_at', fromIso)
        .lte('received_at', toIso),
      this.client
        .from('invoices')
        .select('id, payment_status, balance_paise, discount_paise, cgst_paise, sgst_paise, grand_total_paise, table_id, generated_at')
        .eq('restaurant_id', restaurantId)
        .eq('status', 'GENERATED')
        .gte('generated_at', fromIso)
        .lte('generated_at', toIso),
      this.client
        .from('orders')
        .select('id, status, table_id, total_paise, placed_at')
        .eq('restaurant_id', restaurantId)
        .gte('placed_at', fromIso)
        .lte('placed_at', toIso),
      this.client
        .from('order_items')
        .select('menu_item_id, item_name, quantity, line_subtotal_paise, status, orders!inner(restaurant_id, status, placed_at)')
        .eq('orders.restaurant_id', restaurantId)
        .gte('orders.placed_at', fromIso)
        .lte('orders.placed_at', toIso),
      this.client.from('menu_items').select('id, name').eq('restaurant_id', restaurantId),
      this.client.from('restaurant_tables').select('id, table_number').eq('restaurant_id', restaurantId),
    ]);

    const payments = this.assertNoError(paymentsRes) as Array<{
      amount_paise: number;
      payment_method: CounterPaymentMethod;
      received_at: string;
    }>;
    const invoices = this.assertNoError(invoicesRes) as Array<{
      payment_status: string;
      balance_paise: number;
      discount_paise: number;
      cgst_paise: number;
      sgst_paise: number;
      grand_total_paise: number;
      table_id: string;
    }>;
    const orders = this.assertNoError(ordersRes) as Array<{
      id: string;
      status: OrderStatus;
      table_id: string;
      total_paise: number;
      placed_at: string;
    }>;
    const orderItems = (this.assertNoError(orderItemsRes) ?? []) as unknown as Array<{
      menu_item_id: string;
      item_name: string;
      quantity: number;
      line_subtotal_paise: number;
      status: string;
      orders: { status: OrderStatus } | Array<{ status: OrderStatus }>;
    }>;
    const menuList = this.assertNoError(menuRes) as Array<{ id: string; name: string }>;
    const tableList = this.assertNoError(tablesRes) as Array<{ id: string; table_number: string }>;

    // Revenue strictly counts confirmed manual counter payments!
    const collectedRevenuePaise = payments.reduce((sum, p) => sum + p.amount_paise, 0);
    const outstandingAmountPaise = invoices.reduce((sum, i) => sum + i.balance_paise, 0);

    let cashCollectedPaise = 0;
    let upiCollectedPaise = 0;
    let otherCollectedPaise = 0;
    const methodMap = new Map<string, { totalPaise: number; count: number }>();

    for (const p of payments) {
      if (p.payment_method === 'CASH') cashCollectedPaise += p.amount_paise;
      else if (['UPI', 'GOOGLE_PAY', 'PHONEPE'].includes(p.payment_method)) upiCollectedPaise += p.amount_paise;
      else otherCollectedPaise += p.amount_paise;

      const cur = methodMap.get(p.payment_method) ?? { totalPaise: 0, count: 0 };
      cur.totalPaise += p.amount_paise;
      cur.count += 1;
      methodMap.set(p.payment_method, cur);
    }

    const dailyMap = new Map<string, { collectedPaise: number; ordersCount: number }>();
    for (const p of payments) {
      const day = p.received_at.slice(0, 10);
      const cur = dailyMap.get(day) ?? { collectedPaise: 0, ordersCount: 0 };
      cur.collectedPaise += p.amount_paise;
      dailyMap.set(day, cur);
    }
    for (const o of orders) {
      const day = o.placed_at.slice(0, 10);
      const cur = dailyMap.get(day) ?? { collectedPaise: 0, ordersCount: 0 };
      cur.ordersCount += 1;
      dailyMap.set(day, cur);
    }

    const dishStats = new Map<string, { menuItemId: string; name: string; quantity: number; revenuePaise: number }>();
    for (const m of menuList) {
      dishStats.set(m.id, { menuItemId: m.id, name: m.name, quantity: 0, revenuePaise: 0 });
    }
    for (const oi of orderItems) {
      const ordObj = Array.isArray(oi.orders) ? oi.orders[0] : oi.orders;
      if (oi.status !== 'ACTIVE' || ordObj?.status === 'CANCELLED' || ordObj?.status === 'REJECTED') {
        continue;
      }
      const cur = dishStats.get(oi.menu_item_id) ?? {
        menuItemId: oi.menu_item_id,
        name: oi.item_name,
        quantity: 0,
        revenuePaise: 0,
      };
      cur.quantity += oi.quantity;
      cur.revenuePaise += oi.line_subtotal_paise;
      dishStats.set(oi.menu_item_id, cur);
    }

    const sortedDishes = [...dishStats.values()].sort((a, b) => b.quantity - a.quantity || b.revenuePaise - a.revenuePaise);

    const tableMap = new Map(tableList.map((t) => [t.id, t.table_number]));
    const tableSalesMap = new Map<string, { tableNumber: string; ordersCount: number; billedPaise: number }>();
    for (const o of orders) {
      if (o.status === 'CANCELLED' || o.status === 'REJECTED') continue;
      const num = tableMap.get(o.table_id) ?? 'Unknown';
      const cur = tableSalesMap.get(num) ?? { tableNumber: num, ordersCount: 0, billedPaise: 0 };
      cur.ordersCount += 1;
      cur.billedPaise += o.total_paise;
      tableSalesMap.set(num, cur);
    }

    const validOrders = orders.filter((o) => o.status !== 'CANCELLED' && o.status !== 'REJECTED');
    const avgOrder =
      validOrders.length > 0
        ? Math.round(validOrders.reduce((s, o) => s + o.total_paise, 0) / validOrders.length)
        : 0;

    return {
      fromDate,
      toDate,
      collectedRevenuePaise,
      outstandingAmountPaise,
      totalOrders: orders.length,
      cancelledOrders: orders.filter((o) => o.status === 'CANCELLED' || o.status === 'REJECTED').length,
      averageOrderValuePaise: avgOrder,
      totalTaxPaise: invoices.reduce((s, i) => s + i.cgst_paise + i.sgst_paise, 0),
      totalDiscountsPaise: invoices.reduce((s, i) => s + i.discount_paise, 0),
      unpaidBillsCount: invoices.filter((i) => i.payment_status === 'UNPAID').length,
      partiallyPaidBillsCount: invoices.filter((i) => i.payment_status === 'PARTIALLY_PAID').length,
      paidBillsCount: invoices.filter((i) => i.payment_status === 'PAID').length,
      cashCollectedPaise,
      upiCollectedPaise,
      otherCollectedPaise,
      paymentMethodBreakdown: [...methodMap.entries()].map(([method, v]) => ({
        method,
        totalPaise: v.totalPaise,
        count: v.count,
      })),
      dailyRevenue: [...dailyMap.entries()]
        .map(([date, v]) => ({ date, collectedPaise: v.collectedPaise, ordersCount: v.ordersCount }))
        .sort((a, b) => a.date.localeCompare(b.date)),
      bestSellingDishes: sortedDishes.slice(0, 8),
      leastSellingDishes: [...sortedDishes].reverse().slice(0, 8),
      tableSales: [...tableSalesMap.values()].sort((a, b) => a.tableNumber.localeCompare(b.tableNumber)),
    };
  }

  async listNotifications(restaurantId: string, roles: StaffRole[]): Promise<NotificationRecord[]> {
    const roleFilter = roles.includes('owner') || roles.includes('admin') || roles.includes('manager')
      ? ['manager', 'chef', 'owner', 'admin']
      : ['chef', 'kitchen_staff'];

    const { data, error } = await this.client
      .from('notifications')
      .select('*')
      .eq('restaurant_id', restaurantId)
      .in('target_role', roleFilter)
      .order('created_at', { ascending: false })
      .limit(40);

    if (error) throw new AppError(500, 'DB_ERROR', error.message);
    return (data ?? []) as NotificationRecord[];
  }

  async markNotificationRead(restaurantId: string, notificationId: string): Promise<void> {
    await this.client
      .from('notifications')
      .update({ is_read: true })
      .eq('id', notificationId)
      .eq('restaurant_id', restaurantId);
  }

  async updateRestaurantSettings(
    restaurantId: string,
    staffId: string,
    input: {
      name: string;
      logoUrl?: string | null;
      address: string;
      phone: string;
      email: string;
      gstin: string | null;
      defaultGstBps: number;
      serviceChargeBps: number;
      orderPolicy: OrderPolicy;
      requireQrToken: boolean;
      autoSyncInventory: boolean;
      businessDetailsVerified: boolean;
      taxConfigured: boolean;
      sessionTtlMinutes: number;
    }
  ) {
    const [restRes, setRes] = await Promise.all([
      this.client
        .from('restaurants')
        .update({
          name: input.name,
          logo_url: input.logoUrl ?? null,
          address: input.address,
          phone: input.phone,
          email: input.email,
          gstin: input.gstin || null,
        })
        .eq('id', restaurantId)
        .select('*')
        .single(),
      this.client
        .from('restaurant_settings')
        .update({
          default_gst_bps: input.defaultGstBps,
          service_charge_bps: input.serviceChargeBps,
          order_policy: input.orderPolicy,
          require_qr_token: input.requireQrToken,
          auto_sync_inventory: input.autoSyncInventory,
          business_details_verified: input.businessDetailsVerified,
          tax_configured: input.taxConfigured,
          session_ttl_minutes: input.sessionTtlMinutes,
        })
        .eq('restaurant_id', restaurantId)
        .select('*')
        .single(),
    ]);

    const restaurant = this.assertNoError(restRes) as Restaurant;
    const settings = this.assertNoError(setRes) as RestaurantSettings;

    await this.client.from('audit_logs').insert({
      restaurant_id: restaurantId,
      actor_user_id: staffId,
      actor_role: 'owner',
      action: 'UPDATE_RESTAURANT_SETTINGS',
      entity_type: 'restaurant_settings',
      entity_id: restaurantId,
      after_data: input,
    });

    return { restaurant, settings };
  }

  async listStaff(restaurantId: string): Promise<StaffProfile[]> {
    const [usersRes, rolesRes] = await Promise.all([
      this.client.from('users').select('*').eq('restaurant_id', restaurantId).order('created_at', { ascending: true }),
      this.client.from('user_roles').select('*').eq('restaurant_id', restaurantId),
    ]);

    const users = this.assertNoError(usersRes) as Array<{
      id: string;
      restaurant_id: string;
      full_name: string;
      email: string;
      phone: string | null;
      is_active: boolean;
    }>;
    const roles = this.assertNoError(rolesRes) as Array<{
      user_id: string;
      role: StaffRole;
      assigned_station_id: string | null;
    }>;

    return users.map((u) => {
      const userRoles = roles.filter((r) => r.user_id === u.id);
      return {
        userId: u.id,
        restaurantId: u.restaurant_id,
        fullName: u.full_name,
        email: u.email,
        phone: u.phone,
        roles: userRoles.map((r) => r.role),
        primaryRole: userRoles[0]?.role ?? 'kitchen_staff',
        assignedStationId: userRoles[0]?.assigned_station_id ?? null,
        isActive: u.is_active,
      };
    });
  }

  async createStaffMember(
    restaurantId: string,
    createdByStaffId: string,
    input: {
      email: string;
      password: string;
      fullName: string;
      phone?: string;
      role: StaffRole;
      assignedStationId?: string | null;
    }
  ): Promise<StaffProfile> {
    const { data: authData, error: authErr } = await this.client.auth.admin.createUser({
      email: input.email,
      password: input.password,
      email_confirm: true,
      user_metadata: { full_name: input.fullName },
    });

    if (authErr || !authData.user) {
      throw new AppError(400, 'STAFF_AUTH_CREATE_FAILED', authErr?.message || 'Unable to create auth user');
    }

    const uid = authData.user.id;
    await Promise.all([
      this.client.from('users').insert({
        id: uid,
        restaurant_id: restaurantId,
        full_name: input.fullName,
        email: input.email,
        phone: input.phone ?? null,
      }),
      this.client.from('user_roles').insert({
        user_id: uid,
        restaurant_id: restaurantId,
        role: input.role,
        assigned_station_id: input.assignedStationId ?? null,
      }),
      this.client.from('audit_logs').insert({
        restaurant_id: restaurantId,
        actor_user_id: createdByStaffId,
        actor_role: 'owner',
        action: 'CREATE_STAFF_MEMBER',
        entity_type: 'user',
        entity_id: uid,
        after_data: { email: input.email, role: input.role },
      }),
    ]);

    return {
      userId: uid,
      restaurantId,
      fullName: input.fullName,
      email: input.email,
      phone: input.phone ?? null,
      roles: [input.role],
      primaryRole: input.role,
      assignedStationId: input.assignedStationId ?? null,
      isActive: true,
    };
  }

  async listAuditLogs(restaurantId: string, limit = 50, offset = 0): Promise<AuditLogRecord[]> {
    const { data, error } = await this.client
      .from('audit_logs')
      .select('*')
      .eq('restaurant_id', restaurantId)
      .order('created_at', { ascending: false })
      .range(offset, offset + limit - 1);

    if (error) throw new AppError(500, 'DB_ERROR', error.message);
    return (data ?? []) as AuditLogRecord[];
  }
}
