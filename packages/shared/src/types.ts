export type StaffRole = 'owner' | 'admin' | 'manager' | 'chef' | 'kitchen_staff';

export type DietaryType = 'veg' | 'non_veg' | 'egg';

export type OrderPolicy = 'RUNNING_TAB' | 'SEPARATE_ORDER';

export type TableStatus =
  | 'AVAILABLE'
  | 'OCCUPIED'
  | 'ORDER_PENDING'
  | 'FOOD_PREPARING'
  | 'BILL_REQUESTED'
  | 'PAYMENT_PENDING'
  | 'PAID';

export type SessionStatus = 'ACTIVE' | 'BILL_REQUESTED' | 'CLOSED';

export type OrderStatus =
  | 'PLACED'
  | 'CONFIRMED'
  | 'SENT_TO_KITCHEN'
  | 'PREPARING'
  | 'READY'
  | 'SERVED'
  | 'CANCELLED'
  | 'REJECTED';

export type KitchenTaskStatus =
  | 'NEW'
  | 'ACCEPTED'
  | 'PREPARING'
  | 'READY'
  | 'SERVED'
  | 'CANCELLED';

export type TaskPriority = 'NORMAL' | 'HIGH' | 'URGENT';

export type PaymentStatus = 'UNPAID' | 'PARTIALLY_PAID' | 'PAID';

export type CounterPaymentMethod =
  | 'CASH'
  | 'UPI'
  | 'GOOGLE_PAY'
  | 'PHONEPE'
  | 'OTHER';

export type InventoryTransactionType =
  | 'PURCHASE'
  | 'ORDER_DEDUCTION'
  | 'ORDER_REVERSAL'
  | 'WASTAGE'
  | 'ADJUSTMENT';

export type CustomerTrackerStage =
  | 'ORDER_PLACED'
  | 'WAITING_FOR_APPROVAL'
  | 'ORDER_CONFIRMED'
  | 'SENT_TO_KITCHEN'
  | 'PREPARING_FOOD'
  | 'FOOD_READY'
  | 'SERVED'
  | 'BILL_GENERATED'
  | 'PAYMENT_PENDING'
  | 'PAYMENT_COMPLETED';

export interface Restaurant {
  id: string;
  name: string;
  slug: string;
  logo_url: string | null;
  address: string | null;
  phone: string | null;
  email: string | null;
  gstin: string | null;
  currency_code: string;
  currency_symbol: string;
  is_active: boolean;
}

export interface RestaurantSettings {
  restaurant_id: string;
  default_gst_bps: number;
  service_charge_bps: number;
  order_policy: OrderPolicy;
  require_qr_token: boolean;
  auto_sync_inventory: boolean;
  business_details_verified: boolean;
  tax_configured: boolean;
  session_ttl_minutes: number;
}

export interface RestaurantTable {
  id: string;
  restaurant_id: string;
  table_code: string;
  table_number: string;
  capacity: number;
  zone: string;
  qr_secret: string;
  status: TableStatus;
  is_active: boolean;
}

export interface Category {
  id: string;
  restaurant_id: string;
  name: string;
  slug: string;
  description: string | null;
  sort_order: number;
  is_active: boolean;
}

export interface MenuCustomization {
  id: string;
  menu_item_id: string;
  group_name: string;
  option_name: string;
  selection_type: 'single' | 'multiple';
  is_required: boolean;
  price_delta_paise: number;
  is_available: boolean;
  sort_order: number;
}

export interface KitchenStation {
  id: string;
  restaurant_id: string;
  name: string;
  slug: string;
  display_order: number;
  is_active: boolean;
}

export interface MenuItem {
  id: string;
  restaurant_id: string;
  category_id: string;
  kitchen_station_id: string;
  name: string;
  description: string;
  price_paise: number;
  dietary_type: DietaryType;
  prep_time_minutes: number;
  gst_rate_bps: number;
  tax_category: string;
  image_url: string | null;
  allergens: string[];
  ingredients_summary: string | null;
  spice_level: string | null;
  is_popular: boolean;
  is_available: boolean;
  price_version: number;
  customizations?: MenuCustomization[];
  category_name?: string;
  station_name?: string;
}

export interface SelectedCustomization {
  id: string;
  group_name: string;
  option_name: string;
  price_delta_paise: number;
}

export interface OrderItemInput {
  menuItemId: string;
  quantity: number;
  customizationIds: string[];
  specialInstructions?: string;
  expectedUnitPricePaise?: number;
  expectedPriceVersion?: number;
}

export interface PriceChangeDetail {
  menuItemId: string;
  itemName: string;
  reason: 'UNAVAILABLE' | 'PRICE_CHANGED' | 'CUSTOMIZATION_CHANGED';
  expectedUnitTotalPaise?: number;
  currentUnitTotalPaise?: number;
}

export interface BillableLineItem {
  orderId?: string;
  orderItemId?: string;
  menuItemId: string;
  itemName: string;
  quantity: number;
  unitBasePricePaise: number;
  customizationDeltaPaise: number;
  gstRateBps: number;
  selectedCustomizations: SelectedCustomization[];
  specialInstructions?: string | null;
}

export interface CalculatedLineItem extends BillableLineItem {
  unitTotalPaise: number;
  lineSubtotalPaise: number;
  lineDiscountPaise: number;
  lineTaxablePaise: number;
  lineCgstPaise: number;
  lineSgstPaise: number;
  lineTaxPaise: number;
  lineTotalPaise: number;
}

export interface BillingBreakdown {
  items: CalculatedLineItem[];
  subtotalPaise: number;
  discountPaise: number;
  taxablePaise: number;
  cgstPaise: number;
  sgstPaise: number;
  totalTaxPaise: number;
  serviceChargePaise: number;
  grandTotalPaise: number;
  totalQuantity: number;
}
