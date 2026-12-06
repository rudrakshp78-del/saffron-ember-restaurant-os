import crypto from 'node:crypto';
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
import { AppError } from '../src/utils/errors.js';
import type {
  AuditLogRecord,
  IngredientRecord,
  InvoiceRecord,
  KitchenTaskRecord,
  ManagerDashboardStats,
  NotificationRecord,
  OrderRecord,
  OwnerAnalyticsSummary,
  PaymentRecord,
  RecipeLink,
  RestaurantRepository,
  SessionBillingOverview,
  StaffProfile,
  TableSessionRecord,
} from '../src/repositories/types.js';

export class InMemoryTestRepository implements RestaurantRepository {
  public restaurant: Restaurant = {
    id: '11111111-1111-4111-8111-111111111111',
    name: 'Saffron & Ember Kitchen',
    slug: 'saffron-ember',
    logo_url: null,
    address: '42 Residency Road, Bengaluru',
    phone: '+91 80 4123 8900',
    email: 'desk@saffronember.in',
    gstin: '29AABCS1429B1Z5',
    currency_code: 'INR',
    currency_symbol: '₹',
    is_active: true,
  };

  public settings: RestaurantSettings = {
    restaurant_id: '11111111-1111-4111-8111-111111111111',
    default_gst_bps: 500,
    service_charge_bps: 0,
    order_policy: 'RUNNING_TAB',
    require_qr_token: false,
    auto_sync_inventory: true,
    business_details_verified: true,
    tax_configured: true,
    session_ttl_minutes: 240,
  };

  public stations: KitchenStation[] = [
    { id: '22222222-2222-4222-8222-222222222201', restaurant_id: this.restaurant.id, name: 'Main Kitchen', slug: 'main-kitchen', display_order: 1, is_active: true },
    { id: '22222222-2222-4222-8222-222222222202', restaurant_id: this.restaurant.id, name: 'Tandoor', slug: 'tandoor', display_order: 2, is_active: true },
    { id: '22222222-2222-4222-8222-222222222203', restaurant_id: this.restaurant.id, name: 'Beverages', slug: 'beverages', display_order: 3, is_active: true },
  ];

  public categories: Category[] = [
    { id: '33333333-3333-4333-8333-333333333301', restaurant_id: this.restaurant.id, name: 'Starters', slug: 'starters', description: null, sort_order: 1, is_active: true },
    { id: '33333333-3333-4333-8333-333333333308', restaurant_id: this.restaurant.id, name: 'Beverages', slug: 'beverages', description: null, sort_order: 2, is_active: true },
  ];

  public tables: RestaurantTable[] = [
    { id: '77777777-7777-4777-8777-777777777701', restaurant_id: this.restaurant.id, table_code: 'TABLE_01', table_number: '01', capacity: 4, zone: 'Indoor', qr_secret: 'secret-table-01', status: 'AVAILABLE', is_active: true },
    { id: '77777777-7777-4777-8777-777777777702', restaurant_id: this.restaurant.id, table_code: 'TABLE_02', table_number: '02', capacity: 4, zone: 'Indoor', qr_secret: 'secret-table-02', status: 'AVAILABLE', is_active: true },
  ];

  public menuItems: MenuItem[] = [
    {
      id: '44444444-4444-4444-8444-444444444401',
      restaurant_id: this.restaurant.id,
      category_id: '33333333-3333-4333-8333-333333333301',
      kitchen_station_id: '22222222-2222-4222-8222-222222222202',
      name: 'Charred Paneer Tikka',
      description: 'Charcoal-grilled cottage cheese',
      price_paise: 32000,
      dietary_type: 'veg',
      prep_time_minutes: 14,
      gst_rate_bps: 500,
      tax_category: 'RESTAURANT_FOOD',
      image_url: null,
      allergens: ['Dairy'],
      ingredients_summary: 'Paneer, yogurt, spices',
      spice_level: 'Medium',
      is_popular: true,
      is_available: true,
      price_version: 1,
      customizations: [],
    },
    {
      id: '44444444-4444-4444-8444-444444444415',
      restaurant_id: this.restaurant.id,
      category_id: '33333333-3333-4333-8333-333333333308',
      kitchen_station_id: '22222222-2222-4222-8222-222222222203',
      name: 'Alphonso Saffron Lassi',
      description: 'Mango yogurt cooler',
      price_paise: 18000,
      dietary_type: 'veg',
      prep_time_minutes: 5,
      gst_rate_bps: 500,
      tax_category: 'RESTAURANT_FOOD',
      image_url: null,
      allergens: ['Dairy'],
      ingredients_summary: 'Curd, mango, saffron',
      spice_level: 'None',
      is_popular: true,
      is_available: true,
      price_version: 1,
      customizations: [],
    },
    {
      id: '44444444-4444-4444-8444-444444444420',
      restaurant_id: this.restaurant.id,
      category_id: '33333333-3333-4333-8333-333333333301',
      kitchen_station_id: '22222222-2222-4222-8222-222222222201',
      name: 'Seasonal Kashmiri Morel Pulao',
      description: 'Unavailable weekend pure veg special',
      price_paise: 95000,
      dietary_type: 'veg',
      prep_time_minutes: 25,
      gst_rate_bps: 500,
      tax_category: 'RESTAURANT_FOOD',
      image_url: null,
      allergens: ['Dairy', 'Tree Nuts'],
      ingredients_summary: 'Himalayan morel mushrooms, saffron, basmati',
      spice_level: 'None',
      is_popular: false,
      is_available: false,
      price_version: 1,
      customizations: [],
    },
  ];

  public staffTokens = new Map<string, StaffProfile>([
    [
      'token-owner',
      {
        userId: '99999999-9999-4999-8999-999999999901',
        restaurantId: this.restaurant.id,
        fullName: 'Aarav Owner',
        email: 'owner@saffron.in',
        phone: null,
        roles: ['owner'],
        primaryRole: 'owner',
        assignedStationId: null,
        isActive: true,
      },
    ],
    [
      'token-manager',
      {
        userId: '99999999-9999-4999-8999-999999999902',
        restaurantId: this.restaurant.id,
        fullName: 'Meera Manager',
        email: 'manager@saffron.in',
        phone: null,
        roles: ['manager'],
        primaryRole: 'manager',
        assignedStationId: null,
        isActive: true,
      },
    ],
    [
      'token-chef',
      {
        userId: '99999999-9999-4999-8999-999999999903',
        restaurantId: this.restaurant.id,
        fullName: 'Vikram Chef',
        email: 'chef@saffron.in',
        phone: null,
        roles: ['chef'],
        primaryRole: 'chef',
        assignedStationId: null,
        isActive: true,
      },
    ],
  ]);

  public sessions: TableSessionRecord[] = [];
  public orders: OrderRecord[] = [];
  public kitchenTasks: KitchenTaskRecord[] = [];
  public invoices: InvoiceRecord[] = [];
  public payments: PaymentRecord[] = [];
  public ingredients: IngredientRecord[] = [
    {
      id: '55555555-5555-4555-8555-555555555501',
      restaurant_id: this.restaurant.id,
      name: 'Fresh Paneer',
      unit: 'kg',
      current_stock: 10,
      min_threshold: 2,
      cost_per_unit_paise: 42000,
      is_active: true,
      updated_at: new Date().toISOString(),
    },
  ];
  public recipes: RecipeLink[] = [
    {
      id: '66666666-6666-4666-8666-666666666601',
      menu_item_id: '44444444-4444-4444-8444-444444444401',
      ingredient_id: '55555555-5555-4555-8555-555555555501',
      ingredient_name: 'Fresh Paneer',
      unit: 'kg',
      quantity_required: 0.25,
    },
  ];
  public deductedOrders = new Set<string>();
  public notifications: NotificationRecord[] = [];
  public auditLogs: AuditLogRecord[] = [];

  async updateSessionTokenHash(sessionId: string, tokenHash: string) {
    const ses = this.sessions.find((s) => s.id === sessionId);
    if (ses) ses.session_token_hash = tokenHash;
  }

  async getDefaultRestaurant() {
    return { restaurant: this.restaurant, settings: this.settings };
  }

  async getMenuCatalog(_restaurantId: string, includeUnavailable = true) {
    return {
      categories: this.categories,
      stations: this.stations,
      items: this.menuItems
        .filter((m) => includeUnavailable || m.is_available)
        .map((m) => ({
          ...m,
          category_name: this.categories.find((c) => c.id === m.category_id)?.name ?? 'Menu',
          station_name: this.stations.find((s) => s.id === m.kitchen_station_id)?.name ?? 'Main',
        })),
    };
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
    const table = this.tables.find((t) => t.table_code === params.tableCode && t.is_active);
    if (!table) throw new AppError(404, 'TABLE_UNAVAILABLE', 'Table unavailable');
    if (this.settings.require_qr_token && params.qrToken !== table.qr_secret) {
      throw new AppError(403, 'INVALID_QR_TOKEN', 'Invalid QR token');
    }
    if (params.qrToken && params.qrToken !== table.qr_secret) {
      throw new AppError(403, 'INVALID_QR_TOKEN', 'Invalid QR token');
    }

    if (params.existingTokenHash) {
      const existing = this.sessions.find(
        (s) => s.session_token_hash === params.existingTokenHash && s.table_id === table.id && s.status !== 'CLOSED'
      );
      if (existing) return { session: existing, table, resumed: true };
    }

    const session: TableSessionRecord = {
      id: crypto.randomUUID(),
      restaurant_id: params.restaurantId,
      table_id: table.id,
      table_code: table.table_code,
      table_number: table.table_number,
      session_code: `SES-${table.table_number}-${this.sessions.length + 1}`,
      session_token_hash: params.newSessionTokenHash,
      realtime_topic: params.realtimeTopic,
      guest_count: params.guestCount ?? 2,
      status: 'ACTIVE',
      expires_at: new Date(Date.now() + params.ttlMinutes * 60_000).toISOString(),
      closed_at: null,
      created_at: new Date().toISOString(),
    };
    this.sessions.push(session);
    if (table.status === 'AVAILABLE') table.status = 'OCCUPIED';
    return { session, table, resumed: false };
  }

  async getCustomerSessionByTokenHash(tokenHash: string) {
    return (
      this.sessions.find(
        (s) =>
          s.session_token_hash === tokenHash &&
          s.status !== 'CLOSED' &&
          new Date(s.expires_at).getTime() > Date.now()
      ) ?? null
    );
  }

  async getOrdersBySession(sessionId: string) {
    return this.orders.filter((o) => o.table_session_id === sessionId);
  }

  async getOrderByIdForSession(orderId: string, sessionId: string) {
    const order = this.orders.find((o) => o.id === orderId);
    if (!order) return null;
    if (order.table_session_id !== sessionId) {
      throw new AppError(403, 'CROSS_TABLE_ACCESS_DENIED', 'Forbidden');
    }
    return order;
  }

  async createCustomerOrder(params: {
    session: TableSessionRecord;
    idempotencyKey: string;
    specialInstructions?: string;
    breakdown: BillingBreakdown;
    estimatedPrepMinutes: number;
    menuItemsMap: Map<string, MenuItem>;
  }) {
    const existing = this.orders.find(
      (o) => o.table_session_id === params.session.id && o.idempotency_key === params.idempotencyKey
    );
    if (existing) return { order: existing, deduplicated: true };

    const orderId = crypto.randomUUID();
    const order: OrderRecord = {
      id: orderId,
      restaurant_id: params.session.restaurant_id,
      table_id: params.session.table_id,
      table_code: params.session.table_code,
      table_number: params.session.table_number,
      table_session_id: params.session.id,
      session_code: params.session.session_code,
      order_number: `ORD-${this.orders.length + 1}`,
      idempotency_key: params.idempotencyKey,
      status: 'PLACED',
      special_instructions: params.specialInstructions ?? null,
      subtotal_paise: params.breakdown.subtotalPaise,
      tax_paise: params.breakdown.totalTaxPaise,
      service_charge_paise: params.breakdown.serviceChargePaise,
      total_paise: params.breakdown.grandTotalPaise,
      total_quantity: params.breakdown.totalQuantity,
      estimated_prep_minutes: params.estimatedPrepMinutes,
      rejection_reason: null,
      cancellation_reason: null,
      billed_invoice_id: null,
      inventory_deducted_at: null,
      placed_at: new Date().toISOString(),
      confirmed_at: null,
      sent_to_kitchen_at: null,
      ready_at: null,
      served_at: null,
      cancelled_at: null,
      items: params.breakdown.items.map((line) => ({
        id: crypto.randomUUID(),
        order_id: orderId,
        menu_item_id: line.menuItemId,
        kitchen_station_id: params.menuItemsMap.get(line.menuItemId)!.kitchen_station_id,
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
      })),
      history: [],
    };
    this.orders.push(order);
    return { order, deduplicated: false };
  }

  async requestBillForSession(session: TableSessionRecord) {
    session.status = 'BILL_REQUESTED';
    const tbl = this.tables.find((t) => t.id === session.table_id);
    if (tbl) tbl.status = 'BILL_REQUESTED';
  }

  async getSessionBillingSummary(session: TableSessionRecord): Promise<SessionBillingOverview> {
    const sesOrders = this.orders.filter(
      (o) =>
        o.table_session_id === session.id &&
        o.billed_invoice_id === null &&
        o.status !== 'CANCELLED' &&
        o.status !== 'REJECTED'
    );
    const items: BillableLineItem[] = sesOrders.flatMap((o) =>
      o.items
        .filter((i) => i.status === 'ACTIVE')
        .map((i) => ({
          orderId: o.id,
          orderItemId: i.id,
          menuItemId: i.menu_item_id,
          itemName: i.item_name,
          quantity: i.quantity,
          unitBasePricePaise: i.unit_price_paise,
          customizationDeltaPaise: i.customization_delta_paise,
          gstRateBps: i.gst_rate_bps,
          selectedCustomizations: i.selected_customizations,
        }))
    );
    const unbilledRunningBreakdown = calculateBillingBreakdown({
      items,
      serviceChargeBps: this.settings.service_charge_bps,
    });
    const invoices = this.invoices.filter(
      (i) => i.table_session_id === session.id && i.status === 'GENERATED'
    );
    return {
      session,
      orderPolicy: this.settings.order_policy,
      unbilledRunningBreakdown,
      unbilledOrderIds: sesOrders.map((o) => o.id),
      invoices,
    };
  }

  async getInvoiceById(invoiceId: string) {
    return this.invoices.find((i) => i.id === invoiceId) ?? null;
  }

  async getSessionNotifications(sessionId: string) {
    return this.notifications.filter((n) => n.table_session_id === sessionId);
  }

  async getStaffProfile(token: string) {
    return this.staffTokens.get(token) ?? null;
  }

  async getManagerOverview(): Promise<ManagerDashboardStats> {
    return {
      todaySalesPaise: this.payments.reduce((s, p) => s + p.amount_paise, 0),
      todayOrders: this.orders.length,
      activeOrders: this.orders.filter((o) => !['SERVED', 'CANCELLED', 'REJECTED'].includes(o.status)).length,
      pendingApprovalOrders: this.orders.filter((o) => o.status === 'PLACED').length,
      completedOrders: this.orders.filter((o) => o.status === 'SERVED').length,
      cancelledOrders: this.orders.filter((o) => o.status === 'CANCELLED' || o.status === 'REJECTED').length,
      unpaidBills: this.invoices.filter((i) => i.status === 'GENERATED' && i.payment_status === 'UNPAID').length,
      partiallyPaidBills: this.invoices.filter((i) => i.status === 'GENERATED' && i.payment_status === 'PARTIALLY_PAID').length,
      paidBills: this.invoices.filter((i) => i.status === 'GENERATED' && i.payment_status === 'PAID').length,
      occupiedTables: this.tables.filter((t) => t.status !== 'AVAILABLE').length,
      availableTables: this.tables.filter((t) => t.status === 'AVAILABLE').length,
    };
  }

  async listOrders() {
    return { orders: this.orders, total: this.orders.length };
  }

  async acceptOrder(_rid: string, orderId: string) {
    const order = this.orders.find((o) => o.id === orderId);
    if (!order) throw new AppError(404, 'ORDER_NOT_FOUND', 'Order not found');
    if (order.status !== 'PLACED') throw new AppError(409, 'INVALID_ORDER_STATE', 'Cannot accept');
    order.status = 'CONFIRMED';
    order.confirmed_at = new Date().toISOString();
    return order;
  }

  async rejectOrder(_rid: string, orderId: string, _sid: string, reason: string) {
    const order = this.orders.find((o) => o.id === orderId);
    if (!order) throw new AppError(404, 'ORDER_NOT_FOUND', 'Order not found');
    if (!ORDER_EDITABLE_STATUSES.has(order.status)) {
      throw new AppError(409, 'CANNOT_REJECT_AFTER_KITCHEN', 'Already in kitchen');
    }
    order.status = 'REJECTED';
    order.rejection_reason = reason;
    return order;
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
  }) {
    const order = this.orders.find((o) => o.id === params.orderId);
    if (!order) throw new AppError(404, 'ORDER_NOT_FOUND', 'Order not found');
    if (!ORDER_EDITABLE_STATUSES.has(order.status)) {
      throw new AppError(409, 'ORDER_LOCKED_IN_KITCHEN', 'Order already sent to kitchen');
    }
    order.subtotal_paise = params.breakdown.subtotalPaise;
    order.tax_paise = params.breakdown.totalTaxPaise;
    order.total_paise = params.breakdown.grandTotalPaise;
    order.total_quantity = params.breakdown.totalQuantity;
    order.items = params.breakdown.items.map((line) => ({
      id: crypto.randomUUID(),
      order_id: order.id,
      menu_item_id: line.menuItemId,
      kitchen_station_id: params.menuItemsMap.get(line.menuItemId)!.kitchen_station_id,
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
    }));
    return order;
  }

  async sendOrderToKitchen(_rid: string, orderId: string) {
    const order = this.orders.find((o) => o.id === orderId);
    if (!order) throw new AppError(404, 'ORDER_NOT_FOUND', 'Order not found');
    if (!ORDER_EDITABLE_STATUSES.has(order.status)) {
      throw new AppError(409, 'ORDER_ALREADY_IN_KITCHEN', 'Already sent');
    }
    order.status = 'SENT_TO_KITCHEN';
    order.sent_to_kitchen_at = new Date().toISOString();

    for (const oi of order.items) {
      const station = this.stations.find((s) => s.id === oi.kitchen_station_id)!;
      this.kitchenTasks.push({
        id: crypto.randomUUID(),
        restaurant_id: order.restaurant_id,
        order_id: order.id,
        order_number: order.order_number,
        order_item_id: oi.id,
        kitchen_station_id: oi.kitchen_station_id,
        station_name: station.name,
        table_id: order.table_id,
        table_number: order.table_number ?? '01',
        item_name: oi.item_name,
        quantity: oi.quantity,
        selected_customizations: oi.selected_customizations,
        special_instructions: oi.special_instructions,
        status: 'NEW',
        priority: 'NORMAL',
        prep_time_minutes: 15,
        assigned_chef_id: null,
        accepted_at: null,
        started_at: null,
        ready_at: null,
        served_at: null,
        created_at: new Date().toISOString(),
      });

      if (!this.deductedOrders.has(order.id)) {
        for (const rec of this.recipes.filter((r) => r.menu_item_id === oi.menu_item_id)) {
          const ing = this.ingredients.find((i) => i.id === rec.ingredient_id);
          if (ing) ing.current_stock = Math.max(0, ing.current_stock - rec.quantity_required * oi.quantity);
        }
      }
    }
    this.deductedOrders.add(order.id);
    order.inventory_deducted_at = new Date().toISOString();
    return order;
  }

  async cancelOrder(_rid: string, orderId: string, _sid: string, reason: string) {
    const order = this.orders.find((o) => o.id === orderId);
    if (!order) throw new AppError(404, 'ORDER_NOT_FOUND', 'Order not found');
    order.status = 'CANCELLED';
    order.cancellation_reason = reason;
    return order;
  }

  async listInvoices(_rid: string, paymentStatus?: string) {
    return this.invoices.filter(
      (i) => i.status === 'GENERATED' && (!paymentStatus || i.payment_status === paymentStatus)
    );
  }

  async generateInvoice(params: {
    restaurantId: string;
    staffId: string;
    tableSessionId: string;
    orderId?: string;
    discountType?: 'PERCENT' | 'FLAT';
    discountValue?: number;
    discountReason?: string;
  }) {
    if (!this.settings.business_details_verified || !this.settings.tax_configured) {
      throw new AppError(400, 'BILLING_SETTINGS_INCOMPLETE', 'Complete business & tax settings first.');
    }

    const session = this.sessions.find((s) => s.id === params.tableSessionId);
    if (!session) throw new AppError(404, 'SESSION_NOT_FOUND', 'Session not found');

    const unbilled = this.orders.filter(
      (o) =>
        o.table_session_id === params.tableSessionId &&
        o.billed_invoice_id === null &&
        o.status !== 'CANCELLED' &&
        o.status !== 'REJECTED'
    );

    if (unbilled.length === 0) {
      const existing = this.invoices.find(
        (i) => i.table_session_id === params.tableSessionId && i.status === 'GENERATED'
      );
      if (existing) return { invoice: existing, deduplicated: true };
      throw new AppError(400, 'NO_BILLABLE_ORDERS', 'No billable orders');
    }

    const billableItems: BillableLineItem[] = unbilled.flatMap((o) =>
      o.items.map((i) => ({
        orderId: o.id,
        orderItemId: i.id,
        menuItemId: i.menu_item_id,
        itemName: i.item_name,
        quantity: i.quantity,
        unitBasePricePaise: i.unit_price_paise,
        customizationDeltaPaise: i.customization_delta_paise,
        gstRateBps: i.gst_rate_bps,
        selectedCustomizations: i.selected_customizations,
      }))
    );

    const breakdown = calculateBillingBreakdown({
      items: billableItems,
      serviceChargeBps: this.settings.service_charge_bps,
      discount:
        params.discountType && params.discountValue
          ? { type: params.discountType, value: params.discountValue }
          : null,
    });

    const invId = crypto.randomUUID();
    const invoice: InvoiceRecord = {
      id: invId,
      restaurant_id: params.restaurantId,
      table_id: session.table_id,
      table_number: session.table_number,
      table_session_id: session.id,
      session_code: session.session_code,
      invoice_number: `INV-2026-${String(this.invoices.length + 1).padStart(4, '0')}`,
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
        name: this.restaurant.name,
        address: this.restaurant.address,
        phone: this.restaurant.phone,
        email: this.restaurant.email,
        gstin: this.restaurant.gstin,
        currency_symbol: this.restaurant.currency_symbol,
      },
      generated_by_staff_id: params.staffId,
      generated_at: new Date().toISOString(),
      items: breakdown.items.map((l) => ({
        id: crypto.randomUUID(),
        order_id: l.orderId!,
        order_item_id: l.orderItemId ?? null,
        description: l.itemName,
        quantity: l.quantity,
        unit_price_paise: l.unitTotalPaise,
        gst_rate_bps: l.gstRateBps,
        taxable_paise: l.lineTaxablePaise,
        cgst_paise: l.lineCgstPaise,
        sgst_paise: l.lineSgstPaise,
        total_paise: l.lineTotalPaise,
      })),
      payments: [],
    };

    this.invoices.push(invoice);
    for (const o of unbilled) o.billed_invoice_id = invId;
    return { invoice, deduplicated: false };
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
    const invoice = this.invoices.find((i) => i.id === params.invoiceId);
    if (!invoice) throw new AppError(404, 'INVOICE_NOT_FOUND', 'Invoice not found');

    const dup = invoice.payments.find((p) => p.idempotency_key === params.idempotencyKey);
    if (dup) return { deduplicated: true, payment: dup, invoice };

    if (params.amountPaise > invoice.balance_paise) {
      throw new AppError(400, 'OVERPAYMENT_REJECTED', 'Exceeds remaining balance');
    }

    const payment: PaymentRecord = {
      id: crypto.randomUUID(),
      restaurant_id: params.restaurantId,
      invoice_id: invoice.id,
      idempotency_key: params.idempotencyKey,
      amount_paise: params.amountPaise,
      payment_method: params.paymentMethod,
      method_label: params.methodLabel ?? null,
      reference_note: params.referenceNote ?? null,
      confirmed_by_staff_id: params.staffId,
      confirmed_by_name: 'Meera Manager',
      received_at: new Date().toISOString(),
      notes: params.notes ?? null,
    };

    this.payments.push(payment);
    invoice.payments.push(payment);
    invoice.paid_paise += params.amountPaise;
    invoice.balance_paise = invoice.grand_total_paise - invoice.paid_paise;
    invoice.payment_status = invoice.balance_paise === 0 ? 'PAID' : 'PARTIALLY_PAID';

    const tbl = this.tables.find((t) => t.id === invoice.table_id);
    if (tbl) tbl.status = invoice.balance_paise === 0 ? 'PAID' : 'PAYMENT_PENDING';

    return { deduplicated: false, payment, invoice };
  }

  async closeTableSession(params: {
    restaurantId: string;
    sessionId: string;
    staffId: string;
    staffRole: StaffRole;
    overrideUnpaidReason?: string;
  }) {
    const session = this.sessions.find((s) => s.id === params.sessionId);
    if (!session) throw new AppError(404, 'SESSION_NOT_FOUND', 'Not found');

    const hasBalance = this.invoices.some(
      (i) => i.table_session_id === session.id && i.status === 'GENERATED' && i.balance_paise > 0
    );
    if (hasBalance && (!params.overrideUnpaidReason || !['owner', 'admin'].includes(params.staffRole))) {
      throw new AppError(409, 'UNSETTLED_TABLE_BALANCE', 'Unpaid balance remains');
    }

    session.status = 'CLOSED';
    session.closed_at = new Date().toISOString();
    const tbl = this.tables.find((t) => t.id === session.table_id);
    if (tbl) tbl.status = 'AVAILABLE';
    return { sessionId: session.id, tableId: session.table_id };
  }

  async listKitchenTasks(_rid: string, stationId?: string) {
    return this.kitchenTasks.filter(
      (t) =>
        ['NEW', 'ACCEPTED', 'PREPARING', 'READY'].includes(t.status) &&
        (!stationId || stationId === 'ALL' || t.kitchen_station_id === stationId)
    );
  }

  async updateKitchenTaskStatus(params: {
    restaurantId: string;
    taskId: string;
    staffId: string;
    status: 'ACCEPTED' | 'PREPARING' | 'READY' | 'SERVED';
  }) {
    const task = this.kitchenTasks.find((t) => t.id === params.taskId);
    if (!task) throw new AppError(404, 'TASK_NOT_FOUND', 'Task not found');
    const allowed = KITCHEN_TASK_TRANSITIONS[task.status];
    if (!allowed.includes(params.status)) {
      throw new AppError(409, 'INVALID_KITCHEN_TRANSITION', 'Invalid transition');
    }
    task.status = params.status;
    const order = this.orders.find((o) => o.id === task.order_id)!;
    const siblingStatuses = this.kitchenTasks
      .filter((t) => t.order_id === order.id)
      .map((t) => t.status);
    order.status = computeAggregatedOrderStatus(order.status, siblingStatuses);
    return { task, orderStatus: order.status };
  }

  async updateKitchenTaskPriority(_rid: string, taskId: string, _sid: string, priority: TaskPriority) {
    const task = this.kitchenTasks.find((t) => t.id === taskId)!;
    task.priority = priority;
    return task;
  }

  async notifyManagerFromKitchen(rid: string, _sid: string, message: string) {
    this.notifications.push({
      id: crypto.randomUUID(),
      restaurant_id: rid,
      target_role: 'manager',
      target_user_id: null,
      table_session_id: null,
      type: 'KITCHEN_ALERT',
      title: 'Kitchen Alert',
      message,
      metadata: {},
      is_read: false,
      created_at: new Date().toISOString(),
    });
  }

  async listTablesWithActiveSession() {
    return this.tables.map((t) => {
      const ses = this.sessions.find((s) => s.table_id === t.id && s.status !== 'CLOSED') ?? null;
      return { ...t, activeSession: ses, runningTotalPaise: 0 };
    });
  }

  async createTable(rid: string, _sid: string, input: { tableCode: string; tableNumber: string; capacity: number; zone: string; isActive: boolean }) {
    const tbl: RestaurantTable = {
      id: crypto.randomUUID(),
      restaurant_id: rid,
      table_code: input.tableCode.toUpperCase(),
      table_number: input.tableNumber,
      capacity: input.capacity,
      zone: input.zone,
      qr_secret: 'new-secret',
      status: 'AVAILABLE',
      is_active: input.isActive,
    };
    this.tables.push(tbl);
    return tbl;
  }

  async updateTable(_rid: string, id: string, _sid: string, input: Partial<RestaurantTable>) {
    const tbl = this.tables.find((t) => t.id === id)!;
    Object.assign(tbl, input);
    return tbl;
  }

  async deleteTable(_rid: string, id: string) {
    this.tables = this.tables.filter((t) => t.id !== id);
  }

  async regenerateTableQr(_rid: string, id: string) {
    const tbl = this.tables.find((t) => t.id === id)!;
    tbl.qr_secret = `rotated-${crypto.randomUUID().slice(0, 8)}`;
    return tbl;
  }

  async createMenuItem(rid: string, _sid: string, input: {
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
  }) {
    const item: MenuItem = {
      id: crypto.randomUUID(),
      restaurant_id: rid,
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
      price_version: 1,
      customizations: [],
    };
    this.menuItems.push(item);
    return item;
  }

  async updateMenuItem(_rid: string, menuItemId: string, _sid: string, input: Partial<{ pricePaise: number; isAvailable: boolean; name: string }>) {
    const item = this.menuItems.find((m) => m.id === menuItemId);
    if (!item) throw new AppError(404, 'MENU_ITEM_NOT_FOUND', 'Not found');
    if (input.pricePaise !== undefined && input.pricePaise !== item.price_paise) {
      item.price_paise = input.pricePaise;
      item.price_version += 1;
    }
    if (input.isAvailable !== undefined) item.is_available = input.isAvailable;
    if (input.name !== undefined) item.name = input.name;
    return item;
  }

  async deleteMenuItem(_rid: string, id: string) {
    this.menuItems = this.menuItems.filter((m) => m.id !== id);
  }

  async addCustomization(_rid: string, menuItemId: string, input: { groupName: string; optionName: string; selectionType: 'single' | 'multiple'; isRequired: boolean; priceDeltaPaise: number }): Promise<MenuCustomization> {
    const cust: MenuCustomization = {
      id: crypto.randomUUID(),
      menu_item_id: menuItemId,
      group_name: input.groupName,
      option_name: input.optionName,
      selection_type: input.selectionType,
      is_required: input.isRequired,
      price_delta_paise: input.priceDeltaPaise,
      is_available: true,
      sort_order: 1,
    };
    return cust;
  }

  async listIngredients() {
    return this.ingredients;
  }

  async upsertIngredient(rid: string, _sid: string, input: { id?: string; name: string; unit: string; currentStock: number; minThreshold: number; costPerUnitPaise: number; isActive: boolean }) {
    const ing: IngredientRecord = {
      id: input.id ?? crypto.randomUUID(),
      restaurant_id: rid,
      name: input.name,
      unit: input.unit,
      current_stock: input.currentStock,
      min_threshold: input.minThreshold,
      cost_per_unit_paise: input.costPerUnitPaise,
      is_active: input.isActive,
      updated_at: new Date().toISOString(),
    };
    this.ingredients.push(ing);
    return ing;
  }

  async recordInventoryTransaction(_rid: string, _sid: string, input: { ingredientId: string; transactionType: Extract<InventoryTransactionType, 'PURCHASE' | 'WASTAGE' | 'ADJUSTMENT'>; quantity: number }) {
    const ing = this.ingredients.find((i) => i.id === input.ingredientId)!;
    const delta = input.transactionType === 'WASTAGE' ? -Math.abs(input.quantity) : input.quantity;
    ing.current_stock = Math.max(0, ing.current_stock + delta);
    return ing;
  }

  async listRecipes() {
    return this.recipes;
  }

  async setDishRecipes() {}

  async getAnalytics(_rid: string, fromDate: string, toDate: string): Promise<OwnerAnalyticsSummary> {
    const collectedRevenuePaise = this.payments.reduce((s, p) => s + p.amount_paise, 0);
    const outstandingAmountPaise = this.invoices
      .filter((i) => i.status === 'GENERATED')
      .reduce((s, i) => s + i.balance_paise, 0);

    return {
      fromDate,
      toDate,
      collectedRevenuePaise,
      outstandingAmountPaise,
      totalOrders: this.orders.length,
      cancelledOrders: this.orders.filter((o) => o.status === 'CANCELLED').length,
      averageOrderValuePaise: 0,
      totalTaxPaise: this.invoices.reduce((s, i) => s + i.cgst_paise + i.sgst_paise, 0),
      totalDiscountsPaise: this.invoices.reduce((s, i) => s + i.discount_paise, 0),
      unpaidBillsCount: this.invoices.filter((i) => i.payment_status === 'UNPAID').length,
      partiallyPaidBillsCount: this.invoices.filter((i) => i.payment_status === 'PARTIALLY_PAID').length,
      paidBillsCount: this.invoices.filter((i) => i.payment_status === 'PAID').length,
      cashCollectedPaise: this.payments.filter((p) => p.payment_method === 'CASH').reduce((s, p) => s + p.amount_paise, 0),
      upiCollectedPaise: this.payments.filter((p) => ['UPI', 'GOOGLE_PAY', 'PHONEPE'].includes(p.payment_method)).reduce((s, p) => s + p.amount_paise, 0),
      otherCollectedPaise: 0,
      paymentMethodBreakdown: [],
      dailyRevenue: [],
      bestSellingDishes: [],
      leastSellingDishes: [],
      tableSales: [],
    };
  }

  async listNotifications() {
    return this.notifications;
  }

  async markNotificationRead() {}

  async updateRestaurantSettings(_rid: string, _sid: string, input: {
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
  }) {
    this.restaurant.name = input.name;
    this.settings.business_details_verified = input.businessDetailsVerified;
    this.settings.tax_configured = input.taxConfigured;
    this.settings.order_policy = input.orderPolicy;
    return { restaurant: this.restaurant, settings: this.settings };
  }

  async listStaff() {
    return [...this.staffTokens.values()];
  }

  async createStaffMember(rid: string, _sid: string, input: { email: string; password: string; fullName: string; role: StaffRole }): Promise<StaffProfile> {
    return {
      userId: crypto.randomUUID(),
      restaurantId: rid,
      fullName: input.fullName,
      email: input.email,
      phone: null,
      roles: [input.role],
      primaryRole: input.role,
      assignedStationId: null,
      isActive: true,
    };
  }

  async listAuditLogs() {
    return this.auditLogs;
  }
}
