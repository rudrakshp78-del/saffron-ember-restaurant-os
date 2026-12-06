import type {
  BillingBreakdown,
  Category,
  CounterPaymentMethod,
  CustomerTrackerStage,
  KitchenStation,
  KitchenTaskStatus,
  MenuItem,
  OrderPolicy,
  OrderStatus,
  PaymentStatus,
  Restaurant,
  RestaurantSettings,
  RestaurantTable,
  StaffRole,
  TaskPriority,
} from '@restaurant/shared';

export interface CustomerRestaurantResponse {
  restaurant: Pick<
    Restaurant,
    'id' | 'name' | 'slug' | 'logo_url' | 'address' | 'phone' | 'currency_code' | 'currency_symbol'
  >;
  settings: Pick<RestaurantSettings, 'default_gst_bps' | 'service_charge_bps' | 'order_policy'>;
  catalog: {
    categories: Category[];
    stations: KitchenStation[];
    items: MenuItem[];
  };
}

export interface CustomerSessionInitResponse {
  resumed: boolean;
  sessionToken: string;
  session: {
    id: string;
    sessionCode: string;
    tableId: string;
    tableCode: string;
    tableNumber: string;
    realtimeTopic: string;
    status: string;
    expiresAt: string;
  };
  restaurant: {
    id: string;
    name: string;
    logo_url: string | null;
    currency_symbol: string;
  };
}

export interface OrderItemDto {
  id: string;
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

export interface OrderDto {
  id: string;
  restaurant_id: string;
  table_id: string;
  table_code?: string;
  table_number?: string;
  table_session_id: string;
  session_code?: string;
  order_number: string;
  status: OrderStatus;
  trackerStage?: CustomerTrackerStage;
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
  placed_at: string;
  confirmed_at: string | null;
  sent_to_kitchen_at: string | null;
  ready_at: string | null;
  served_at: string | null;
  items: OrderItemDto[];
  history?: Array<{
    id: string;
    from_status: string | null;
    to_status: string;
    note: string | null;
    created_at: string;
  }>;
}

export interface InvoiceDto {
  id: string;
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
  generated_at: string;
  items: Array<{
    id: string;
    description: string;
    quantity: number;
    unit_price_paise: number;
    gst_rate_bps: number;
    total_paise: number;
  }>;
  payments: Array<{
    id: string;
    amount_paise: number;
    payment_method: CounterPaymentMethod;
    method_label: string | null;
    reference_note: string | null;
    confirmed_by_name?: string | null;
    received_at: string;
    notes: string | null;
  }>;
}

export interface CustomerBillResponse {
  restaurant: {
    name: string;
    address: string | null;
    phone: string | null;
    email: string | null;
    gstin: string | null;
    currency_symbol: string;
  };
  billing: {
    orderPolicy: OrderPolicy;
    unbilledRunningBreakdown: BillingBreakdown;
    unbilledOrderIds: string[];
    invoices: InvoiceDto[];
  };
  counterPaymentNotice: string;
}

export interface StaffProfileDto {
  userId: string;
  restaurantId: string;
  fullName: string;
  email: string;
  roles: StaffRole[];
  primaryRole: StaffRole;
  assignedStationId: string | null;
}

export interface KitchenTaskDto {
  id: string;
  order_id: string;
  order_number: string;
  kitchen_station_id: string;
  station_name: string;
  table_number: string;
  item_name: string;
  quantity: number;
  selected_customizations: OrderItemDto['selected_customizations'];
  special_instructions: string | null;
  status: KitchenTaskStatus;
  priority: TaskPriority;
  prep_time_minutes: number;
  created_at: string;
  accepted_at: string | null;
  started_at: string | null;
}

export interface TableWithSessionDto extends RestaurantTable {
  activeSession: {
    id: string;
    session_code: string;
    status: string;
    guest_count: number;
    created_at: string;
  } | null;
  runningTotalPaise: number;
}
