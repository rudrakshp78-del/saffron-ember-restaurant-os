import type {
  CounterPaymentMethod,
  CustomerTrackerStage,
  KitchenTaskStatus,
  OrderStatus,
  StaffRole,
  TableStatus,
} from './types.js';

export const COUNTER_PAYMENT_METHODS: Array<{
  value: CounterPaymentMethod;
  label: string;
  group: 'CASH' | 'UPI' | 'OTHER';
}> = [
  { value: 'CASH', label: 'Cash at Counter', group: 'CASH' },
  { value: 'UPI', label: 'UPI (Counter QR / App)', group: 'UPI' },
  { value: 'GOOGLE_PAY', label: 'Google Pay (Counter)', group: 'UPI' },
  { value: 'PHONEPE', label: 'PhonePe (Counter)', group: 'UPI' },
  { value: 'OTHER', label: 'Other Counter Method', group: 'OTHER' },
];

export const ORDER_EDITABLE_STATUSES: ReadonlySet<OrderStatus> = new Set([
  'PLACED',
  'CONFIRMED',
]);

export const KITCHEN_ACTIVE_ORDER_STATUSES: ReadonlySet<OrderStatus> = new Set([
  'SENT_TO_KITCHEN',
  'PREPARING',
  'READY',
  'SERVED',
]);

export const KITCHEN_TASK_TRANSITIONS: Record<KitchenTaskStatus, KitchenTaskStatus[]> = {
  NEW: ['ACCEPTED', 'CANCELLED'],
  ACCEPTED: ['PREPARING', 'CANCELLED'],
  PREPARING: ['READY', 'CANCELLED'],
  READY: ['SERVED'],
  SERVED: [],
  CANCELLED: [],
};

export const CUSTOMER_TRACKER_STAGES: Array<{
  key: CustomerTrackerStage;
  step: number;
  label: string;
  description: string;
}> = [
  {
    key: 'ORDER_PLACED',
    step: 1,
    label: 'Order Placed',
    description: 'Your order has been received by the restaurant.',
  },
  {
    key: 'WAITING_FOR_APPROVAL',
    step: 2,
    label: 'Waiting for Manager Approval',
    description: 'Our floor manager is reviewing your order.',
  },
  {
    key: 'ORDER_CONFIRMED',
    step: 3,
    label: 'Order Confirmed',
    description: 'Your order is confirmed and queued for the kitchen.',
  },
  {
    key: 'SENT_TO_KITCHEN',
    step: 4,
    label: 'Sent to Kitchen',
    description: 'Dishes have been routed to our kitchen stations.',
  },
  {
    key: 'PREPARING_FOOD',
    step: 5,
    label: 'Preparing Your Food',
    description: 'Our chefs are actively preparing your dishes.',
  },
  {
    key: 'FOOD_READY',
    step: 6,
    label: 'Food Ready',
    description: 'Your dishes are plated and ready for table service.',
  },
  {
    key: 'SERVED',
    step: 7,
    label: 'Served',
    description: 'Enjoy your meal! Order more anytime from this table.',
  },
  {
    key: 'BILL_GENERATED',
    step: 8,
    label: 'Bill Generated',
    description: 'Your itemized GST bill is ready to review or download.',
  },
  {
    key: 'PAYMENT_PENDING',
    step: 9,
    label: 'Payment Pending',
    description: 'Your final bill is ready. Please pay at the restaurant counter.',
  },
  {
    key: 'PAYMENT_COMPLETED',
    step: 10,
    label: 'Payment Completed',
    description: 'Counter payment confirmed. Thank you for dining with us!',
  },
];

export const TABLE_STATUS_META: Record<
  TableStatus,
  { label: string; badgeTone: string }
> = {
  AVAILABLE: { label: 'Available', badgeTone: 'emerald' },
  OCCUPIED: { label: 'Occupied', badgeTone: 'sky' },
  ORDER_PENDING: { label: 'Order Pending', badgeTone: 'amber' },
  FOOD_PREPARING: { label: 'Food Preparing', badgeTone: 'orange' },
  BILL_REQUESTED: { label: 'Bill Requested', badgeTone: 'purple' },
  PAYMENT_PENDING: { label: 'Payment Pending', badgeTone: 'rose' },
  PAID: { label: 'Paid', badgeTone: 'teal' },
};

export const ROLE_HIERARCHY: Record<StaffRole, number> = {
  kitchen_staff: 1,
  chef: 2,
  manager: 3,
  admin: 4,
  owner: 5,
};

export const ROLE_PERMISSIONS = {
  VIEW_KITCHEN: new Set<StaffRole>(['kitchen_staff', 'chef', 'manager', 'admin', 'owner']),
  UPDATE_KITCHEN_TASK: new Set<StaffRole>(['kitchen_staff', 'chef', 'manager', 'admin', 'owner']),
  MANAGE_ORDERS: new Set<StaffRole>(['manager', 'admin', 'owner']),
  RECORD_COUNTER_PAYMENT: new Set<StaffRole>(['manager', 'admin', 'owner']),
  MANAGE_TABLES: new Set<StaffRole>(['manager', 'admin', 'owner']),
  MANAGE_MENU: new Set<StaffRole>(['manager', 'admin', 'owner']),
  MANAGE_INVENTORY: new Set<StaffRole>(['manager', 'admin', 'owner']),
  VIEW_ANALYTICS: new Set<StaffRole>(['manager', 'admin', 'owner']),
  MANAGE_FINANCIAL_SETTINGS: new Set<StaffRole>(['admin', 'owner']),
  MANAGE_STAFF: new Set<StaffRole>(['admin', 'owner']),
  OVERRIDE_UNPAID_CLOSE: new Set<StaffRole>(['admin', 'owner']),
} as const;

export const COUNTER_PAYMENT_NOTICE =
  'Your final bill is ready. Please pay at the restaurant counter.';
