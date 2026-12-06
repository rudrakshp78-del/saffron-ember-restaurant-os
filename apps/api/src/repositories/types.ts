import type {
  BillingBreakdown,
  Category,
  CounterPaymentMethod,
  DietaryType,
  InventoryTransactionType,
  KitchenStation,
  KitchenTaskStatus,
  MenuCustomization,
  MenuItem,
  OrderPolicy,
  OrderStatus,
  PaymentStatus,
  Restaurant,
  RestaurantSettings,
  RestaurantTable,
  SessionStatus,
  StaffRole,
  TableStatus,
  TaskPriority,
} from '@restaurant/shared';

export interface TableSessionRecord {
  id: string;
  restaurant_id: string;
  table_id: string;
  table_code: string;
  table_number: string;
  session_code: string;
  session_token_hash: string;
  realtime_topic: string;
  guest_count: number;
  status: SessionStatus;
  expires_at: string;
  closed_at: string | null;
  created_at: string;
}

export interface OrderItemRecord {
  id: string;
  order_id: string;
  menu_item_id: string;
  kitchen_station_id: string;
  station_name?: string;
  item_name: string;
  unit_price_paise: number;
  customization_delta_paise: number;
  selected_customizations: Array<{
    id: string;
    group_name: string;
    option_name: string;
    price_delta_paise: number;
  }>;
  quantity: number;
  gst_rate_bps: number;
  line_subtotal_paise: number;
  line_tax_paise: number;
  special_instructions: string | null;
  status: 'ACTIVE' | 'CANCELLED';
  kitchen_status?: KitchenTaskStatus | null;
}

export interface OrderStatusHistoryRecord {
  id: string;
  order_id: string;
  from_status: string | null;
  to_status: string;
  changed_by_type: 'customer' | 'staff' | 'system';
  changed_by_id: string | null;
  note: string | null;
  created_at: string;
}

export interface OrderRecord {
  id: string;
  restaurant_id: string;
  table_id: string;
  table_code?: string;
  table_number?: string;
  table_session_id: string;
  session_code?: string;
  order_number: string;
  idempotency_key: string;
  status: OrderStatus;
  special_instructions: string | null;
  subtotal_paise: number;
  tax_paise: number;
  service_charge_paise: number;
  total_paise: number;
  total_quantity: number;
  estimated_prep_minutes: number;
  rejection_reason: string | null;
  cancellation_reason: string | null;
  billed_invoice_id: string | null;
  inventory_deducted_at: string | null;
  placed_at: string;
  confirmed_at: string | null;
  sent_to_kitchen_at: string | null;
  ready_at: string | null;
  served_at: string | null;
  cancelled_at: string | null;
  items: OrderItemRecord[];
  history?: OrderStatusHistoryRecord[];
}

export interface KitchenTaskRecord {
  id: string;
  restaurant_id: string;
  order_id: string;
  order_number: string;
  order_item_id: string;
  kitchen_station_id: string;
  station_name: string;
  table_id: string;
  table_number: string;
  item_name: string;
  quantity: number;
  selected_customizations: OrderItemRecord['selected_customizations'];
  special_instructions: string | null;
  status: KitchenTaskStatus;
  priority: TaskPriority;
  prep_time_minutes: number;
  assigned_chef_id: string | null;
  accepted_at: string | null;
  started_at: string | null;
  ready_at: string | null;
  served_at: string | null;
  created_at: string;
}

export interface PaymentRecord {
  id: string;
  restaurant_id: string;
  invoice_id: string;
  idempotency_key: string;
  amount_paise: number;
  payment_method: CounterPaymentMethod;
  method_label: string | null;
  reference_note: string | null;
  confirmed_by_staff_id: string;
  confirmed_by_name?: string | null;
  received_at: string;
  notes: string | null;
}

export interface InvoiceRecord {
  id: string;
  restaurant_id: string;
  table_id: string;
  table_number: string;
  table_session_id: string;
  session_code: string;
  invoice_number: string;
  status: 'GENERATED' | 'VOID';
  payment_status: PaymentStatus;
  subtotal_paise: number;
  discount_paise: number;
  discount_reason: string | null;
  taxable_paise: number;
  cgst_paise: number;
  sgst_paise: number;
  service_charge_paise: number;
  grand_total_paise: number;
  paid_paise: number;
  balance_paise: number;
  business_snapshot: {
    name: string;
    address: string | null;
    phone: string | null;
    email: string | null;
    gstin: string | null;
    currency_symbol: string;
  };
  generated_by_staff_id: string | null;
  generated_at: string;
  items: Array<{
    id: string;
    order_id: string;
    order_item_id: string | null;
    description: string;
    quantity: number;
    unit_price_paise: number;
    gst_rate_bps: number;
    taxable_paise: number;
    cgst_paise: number;
    sgst_paise: number;
    total_paise: number;
  }>;
  payments: PaymentRecord[];
}

export interface StaffProfile {
  userId: string;
  restaurantId: string;
  fullName: string;
  email: string;
  phone: string | null;
  roles: StaffRole[];
  primaryRole: StaffRole;
  assignedStationId: string | null;
  isActive: boolean;
}

export interface IngredientRecord {
  id: string;
  restaurant_id: string;
  name: string;
  unit: string;
  current_stock: number;
  min_threshold: number;
  cost_per_unit_paise: number;
  is_active: boolean;
  updated_at: string;
}

export interface RecipeLink {
  id: string;
  menu_item_id: string;
  ingredient_id: string;
  ingredient_name?: string;
  unit?: string;
  quantity_required: number;
}

export interface NotificationRecord {
  id: string;
  restaurant_id: string;
  target_role: string | null;
  target_user_id: string | null;
  table_session_id: string | null;
  type: string;
  title: string;
  message: string;
  metadata: Record<string, unknown>;
  is_read: boolean;
  created_at: string;
}

export interface AuditLogRecord {
  id: string;
  restaurant_id: string;
  actor_user_id: string | null;
  actor_role: string | null;
  action: string;
  entity_type: string;
  entity_id: string | null;
  before_data: Record<string, unknown> | null;
  after_data: Record<string, unknown> | null;
  created_at: string;
}

export interface ManagerDashboardStats {
  todaySalesPaise: number;
  todayOrders: number;
  activeOrders: number;
  pendingApprovalOrders: number;
  completedOrders: number;
  cancelledOrders: number;
  unpaidBills: number;
  partiallyPaidBills: number;
  paidBills: number;
  occupiedTables: number;
  availableTables: number;
}

export interface OwnerAnalyticsSummary {
  fromDate: string;
  toDate: string;
  collectedRevenuePaise: number;
  outstandingAmountPaise: number;
  totalOrders: number;
  cancelledOrders: number;
  averageOrderValuePaise: number;
  totalTaxPaise: number;
  totalDiscountsPaise: number;
  unpaidBillsCount: number;
  partiallyPaidBillsCount: number;
  paidBillsCount: number;
  cashCollectedPaise: number;
  upiCollectedPaise: number;
  otherCollectedPaise: number;
  paymentMethodBreakdown: Array<{ method: string; totalPaise: number; count: number }>;
  dailyRevenue: Array<{ date: string; collectedPaise: number; ordersCount: number }>;
  bestSellingDishes: Array<{ menuItemId: string; name: string; quantity: number; revenuePaise: number }>;
  leastSellingDishes: Array<{ menuItemId: string; name: string; quantity: number; revenuePaise: number }>;
  tableSales: Array<{ tableNumber: string; ordersCount: number; billedPaise: number }>;
}

export interface SessionBillingOverview {
  session: TableSessionRecord;
  orderPolicy: OrderPolicy;
  unbilledRunningBreakdown: BillingBreakdown;
  unbilledOrderIds: string[];
  invoices: InvoiceRecord[];
}

export interface RestaurantRepository {
  getDefaultRestaurant(slug?: string): Promise<{
    restaurant: Restaurant;
    settings: RestaurantSettings;
  }>;

  getMenuCatalog(
    restaurantId: string,
    includeUnavailable?: boolean
  ): Promise<{
    categories: Category[];
    stations: KitchenStation[];
    items: MenuItem[];
  }>;

  initOrResumeTableSession(params: {
    restaurantId: string;
    tableCode: string;
    qrToken?: string;
    guestCount?: number;
    existingTokenHash?: string | null;
    newSessionTokenHash: string;
    realtimeTopic: string;
    ttlMinutes: number;
  }): Promise<{
    session: TableSessionRecord;
    table: RestaurantTable;
    resumed: boolean;
  }>;

  getCustomerSessionByTokenHash(tokenHash: string): Promise<TableSessionRecord | null>;

  getOrdersBySession(sessionId: string): Promise<OrderRecord[]>;
  getOrderByIdForSession(orderId: string, sessionId: string): Promise<OrderRecord | null>;

  createCustomerOrder(params: {
    session: TableSessionRecord;
    idempotencyKey: string;
    specialInstructions?: string;
    breakdown: BillingBreakdown;
    estimatedPrepMinutes: number;
    menuItemsMap: Map<string, MenuItem>;
  }): Promise<{ order: OrderRecord; deduplicated: boolean }>;

  requestBillForSession(session: TableSessionRecord): Promise<void>;
  getSessionBillingSummary(session: TableSessionRecord): Promise<SessionBillingOverview>;
  getInvoiceById(invoiceId: string): Promise<InvoiceRecord | null>;
  getSessionNotifications(sessionId: string): Promise<NotificationRecord[]>;

  // Staff Auth
  getStaffProfile(token: string): Promise<StaffProfile | null>;

  // Manager
  getManagerOverview(restaurantId: string): Promise<ManagerDashboardStats>;
  listOrders(
    restaurantId: string,
    options?: { status?: string; tableId?: string; page?: number; pageSize?: number }
  ): Promise<{ orders: OrderRecord[]; total: number }>;
  acceptOrder(restaurantId: string, orderId: string, staffId: string): Promise<OrderRecord>;
  rejectOrder(
    restaurantId: string,
    orderId: string,
    staffId: string,
    reason: string
  ): Promise<OrderRecord>;
  editOrderPreKitchen(params: {
    restaurantId: string;
    orderId: string;
    staffId: string;
    breakdown: BillingBreakdown;
    estimatedPrepMinutes: number;
    specialInstructions?: string;
    editReason: string;
    menuItemsMap: Map<string, MenuItem>;
  }): Promise<OrderRecord>;
  sendOrderToKitchen(restaurantId: string, orderId: string, staffId: string): Promise<OrderRecord>;
  cancelOrder(
    restaurantId: string,
    orderId: string,
    staffId: string,
    reason: string
  ): Promise<OrderRecord>;
  listInvoices(restaurantId: string, paymentStatus?: string): Promise<InvoiceRecord[]>;
  generateInvoice(params: {
    restaurantId: string;
    staffId: string;
    tableSessionId: string;
    orderId?: string;
    discountType?: 'PERCENT' | 'FLAT';
    discountValue?: number;
    discountReason?: string;
  }): Promise<{ invoice: InvoiceRecord; deduplicated: boolean }>;
  recordCounterPayment(params: {
    restaurantId: string;
    staffId: string;
    invoiceId: string;
    idempotencyKey: string;
    amountPaise: number;
    paymentMethod: CounterPaymentMethod;
    methodLabel?: string;
    referenceNote?: string;
    notes?: string;
  }): Promise<{
    deduplicated: boolean;
    payment: PaymentRecord;
    invoice: InvoiceRecord;
  }>;
  closeTableSession(params: {
    restaurantId: string;
    sessionId: string;
    staffId: string;
    staffRole: StaffRole;
    overrideUnpaidReason?: string;
  }): Promise<{ sessionId: string; tableId: string }>;

  // Kitchen
  listKitchenTasks(restaurantId: string, stationId?: string): Promise<KitchenTaskRecord[]>;
  updateKitchenTaskStatus(params: {
    restaurantId: string;
    taskId: string;
    staffId: string;
    status: 'ACCEPTED' | 'PREPARING' | 'READY' | 'SERVED';
  }): Promise<{ task: KitchenTaskRecord; orderStatus: OrderStatus }>;
  updateKitchenTaskPriority(
    restaurantId: string,
    taskId: string,
    staffId: string,
    priority: TaskPriority
  ): Promise<KitchenTaskRecord>;
  notifyManagerFromKitchen(
    restaurantId: string,
    staffId: string,
    message: string,
    orderId?: string
  ): Promise<void>;

  // Tables & QR
  listTablesWithActiveSession(restaurantId: string): Promise<
    Array<
      RestaurantTable & {
        activeSession: TableSessionRecord | null;
        runningTotalPaise: number;
      }
    >
  >;
  createTable(
    restaurantId: string,
    staffId: string,
    input: { tableCode: string; tableNumber: string; capacity: number; zone: string; isActive: boolean }
  ): Promise<RestaurantTable>;
  updateTable(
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
  ): Promise<RestaurantTable>;
  deleteTable(restaurantId: string, tableId: string, staffId: string): Promise<void>;
  regenerateTableQr(restaurantId: string, tableId: string, staffId: string): Promise<RestaurantTable>;

  // Menu Management
  createMenuItem(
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
  ): Promise<MenuItem>;
  updateMenuItem(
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
  ): Promise<MenuItem>;
  deleteMenuItem(restaurantId: string, menuItemId: string, staffId: string): Promise<void>;
  addCustomization(
    restaurantId: string,
    menuItemId: string,
    input: {
      groupName: string;
      optionName: string;
      selectionType: 'single' | 'multiple';
      isRequired: boolean;
      priceDeltaPaise: number;
    }
  ): Promise<MenuCustomization>;

  // Inventory & Recipes
  listIngredients(restaurantId: string): Promise<IngredientRecord[]>;
  upsertIngredient(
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
  ): Promise<IngredientRecord>;
  recordInventoryTransaction(
    restaurantId: string,
    staffId: string,
    input: {
      ingredientId: string;
      transactionType: Extract<InventoryTransactionType, 'PURCHASE' | 'WASTAGE' | 'ADJUSTMENT'>;
      quantity: number;
      notes?: string;
    }
  ): Promise<IngredientRecord>;
  listRecipes(restaurantId: string): Promise<RecipeLink[]>;
  setDishRecipes(
    restaurantId: string,
    menuItemId: string,
    items: Array<{ ingredientId: string; quantityRequired: number }>
  ): Promise<void>;

  // Analytics, Notifications, Settings, Staff, Audit Logs
  getAnalytics(restaurantId: string, fromDate: string, toDate: string): Promise<OwnerAnalyticsSummary>;
  listNotifications(restaurantId: string, roles: StaffRole[]): Promise<NotificationRecord[]>;
  markNotificationRead(restaurantId: string, notificationId: string): Promise<void>;
  updateRestaurantSettings(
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
  ): Promise<{ restaurant: Restaurant; settings: RestaurantSettings }>;
  listStaff(restaurantId: string): Promise<StaffProfile[]>;
  createStaffMember(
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
  ): Promise<StaffProfile>;
  listAuditLogs(restaurantId: string, limit?: number, offset?: number): Promise<AuditLogRecord[]>;
}
