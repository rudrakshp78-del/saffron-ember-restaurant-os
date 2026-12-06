import type {
  BillableLineItem,
  BillingBreakdown,
  CalculatedLineItem,
  CustomerTrackerStage,
  KitchenTaskStatus,
  MenuItem,
  OrderItemInput,
  OrderStatus,
  PaymentStatus,
  PriceChangeDetail,
} from './types.js';

export function roundPaise(value: number): number {
  return Math.round(value);
}

export function calculateDiscountPaise(
  subtotalPaise: number,
  discount?: { type: 'PERCENT' | 'FLAT'; value: number } | null
): number {
  if (!discount || subtotalPaise <= 0 || discount.value <= 0) {
    return 0;
  }
  if (discount.type === 'PERCENT') {
    const clampedBps = Math.min(Math.max(Math.round(discount.value * 100), 0), 10000);
    return Math.min(subtotalPaise, Math.round((subtotalPaise * clampedBps) / 10000));
  }
  return Math.min(subtotalPaise, Math.max(0, Math.round(discount.value)));
}

/**
 * Computes deterministic, integer-paise GST-compliant billing totals.
 * Discounts are distributed proportionally across line items before GST computation
 * so multi-slab GST (e.g. 5% food vs 18% beverages) remains exact.
 */
export function calculateBillingBreakdown(params: {
  items: BillableLineItem[];
  serviceChargeBps: number;
  discount?: { type: 'PERCENT' | 'FLAT'; value: number } | null;
  explicitDiscountPaise?: number;
}): BillingBreakdown {
  const rawLines = params.items.filter((item) => item.quantity > 0);
  const subtotalPaise = rawLines.reduce((acc, item) => {
    const unitTotal = item.unitBasePricePaise + item.customizationDeltaPaise;
    return acc + unitTotal * item.quantity;
  }, 0);

  const requestedDiscount =
    params.explicitDiscountPaise !== undefined
      ? Math.min(subtotalPaise, Math.max(0, Math.round(params.explicitDiscountPaise)))
      : calculateDiscountPaise(subtotalPaise, params.discount);

  let allocatedDiscount = 0;
  const calculatedItems: CalculatedLineItem[] = rawLines.map((item, index) => {
    const unitTotalPaise = item.unitBasePricePaise + item.customizationDeltaPaise;
    const lineSubtotalPaise = unitTotalPaise * item.quantity;

    let lineDiscountPaise = 0;
    if (requestedDiscount > 0 && subtotalPaise > 0) {
      if (index === rawLines.length - 1) {
        lineDiscountPaise = Math.max(0, requestedDiscount - allocatedDiscount);
      } else {
        lineDiscountPaise = Math.floor((lineSubtotalPaise * requestedDiscount) / subtotalPaise);
        allocatedDiscount += lineDiscountPaise;
      }
    }

    const lineTaxablePaise = Math.max(0, lineSubtotalPaise - lineDiscountPaise);
    const lineTaxPaise = Math.round((lineTaxablePaise * item.gstRateBps) / 10000);
    const lineCgstPaise = Math.floor(lineTaxPaise / 2);
    const lineSgstPaise = lineTaxPaise - lineCgstPaise;
    const lineTotalPaise = lineTaxablePaise + lineTaxPaise;

    return {
      ...item,
      unitTotalPaise,
      lineSubtotalPaise,
      lineDiscountPaise,
      lineTaxablePaise,
      lineCgstPaise,
      lineSgstPaise,
      lineTaxPaise,
      lineTotalPaise,
    };
  });

  const taxablePaise = calculatedItems.reduce((sum, i) => sum + i.lineTaxablePaise, 0);
  const cgstPaise = calculatedItems.reduce((sum, i) => sum + i.lineCgstPaise, 0);
  const sgstPaise = calculatedItems.reduce((sum, i) => sum + i.lineSgstPaise, 0);
  const totalTaxPaise = cgstPaise + sgstPaise;
  const serviceChargePaise =
    params.serviceChargeBps > 0
      ? Math.round((taxablePaise * params.serviceChargeBps) / 10000)
      : 0;
  const grandTotalPaise = taxablePaise + totalTaxPaise + serviceChargePaise;
  const totalQuantity = calculatedItems.reduce((sum, i) => sum + i.quantity, 0);

  return {
    items: calculatedItems,
    subtotalPaise,
    discountPaise: requestedDiscount,
    taxablePaise,
    cgstPaise,
    sgstPaise,
    totalTaxPaise,
    serviceChargePaise,
    grandTotalPaise,
    totalQuantity,
  };
}

/**
 * Verifies cart items against live database menu prices & availability (Scenario 8).
 */
export function validateCartAgainstMenu(
  orderItems: OrderItemInput[],
  menuCatalog: MenuItem[]
): {
  billableItems: BillableLineItem[];
  changes: PriceChangeDetail[];
  totalPrepMinutes: number;
} {
  const menuById = new Map(menuCatalog.map((item) => [item.id, item]));
  const billableItems: BillableLineItem[] = [];
  const changes: PriceChangeDetail[] = [];
  let totalPrepMinutes = 0;

  for (const input of orderItems) {
    const dbItem = menuById.get(input.menuItemId);
    if (!dbItem || !dbItem.is_available) {
      changes.push({
        menuItemId: input.menuItemId,
        itemName: dbItem?.name ?? 'Menu Item',
        reason: 'UNAVAILABLE',
      });
      continue;
    }

    const customizationsMap = new Map(
      (dbItem.customizations ?? []).map((c) => [c.id, c])
    );

    const selectedCustomizations = [];
    let customizationDeltaPaise = 0;
    let invalidCustomization = false;

    for (const custId of input.customizationIds) {
      const cust = customizationsMap.get(custId);
      if (!cust || !cust.is_available) {
        invalidCustomization = true;
        break;
      }
      customizationDeltaPaise += cust.price_delta_paise;
      selectedCustomizations.push({
        id: cust.id,
        group_name: cust.group_name,
        option_name: cust.option_name,
        price_delta_paise: cust.price_delta_paise,
      });
    }

    if (invalidCustomization) {
      changes.push({
        menuItemId: dbItem.id,
        itemName: dbItem.name,
        reason: 'CUSTOMIZATION_CHANGED',
      });
      continue;
    }

    const currentUnitTotal = dbItem.price_paise + customizationDeltaPaise;
    if (
      (input.expectedUnitPricePaise !== undefined &&
        input.expectedUnitPricePaise !== currentUnitTotal) ||
      (input.expectedPriceVersion !== undefined &&
        input.expectedPriceVersion !== dbItem.price_version)
    ) {
      changes.push({
        menuItemId: dbItem.id,
        itemName: dbItem.name,
        reason: 'PRICE_CHANGED',
        expectedUnitTotalPaise: input.expectedUnitPricePaise,
        currentUnitTotalPaise: currentUnitTotal,
      });
    }

    totalPrepMinutes = Math.max(totalPrepMinutes, dbItem.prep_time_minutes);

    billableItems.push({
      menuItemId: dbItem.id,
      itemName: dbItem.name,
      quantity: input.quantity,
      unitBasePricePaise: dbItem.price_paise,
      customizationDeltaPaise,
      gstRateBps: dbItem.gst_rate_bps,
      selectedCustomizations,
      specialInstructions: input.specialInstructions ?? null,
    });
  }

  return { billableItems, changes, totalPrepMinutes };
}

/**
 * Computes overall order status from individual kitchen station item tasks (Scenario 5).
 * Ensures an order with 1 READY item and 1 PREPARING item remains PREPARING until ALL are READY.
 */
export function computeAggregatedOrderStatus(
  currentStatus: OrderStatus,
  taskStatuses: KitchenTaskStatus[]
): OrderStatus {
  if (currentStatus === 'CANCELLED' || currentStatus === 'REJECTED') {
    return currentStatus;
  }

  const active = taskStatuses.filter((s) => s !== 'CANCELLED');
  if (active.length === 0) {
    return currentStatus;
  }

  if (active.every((s) => s === 'SERVED')) {
    return 'SERVED';
  }
  if (active.every((s) => s === 'READY' || s === 'SERVED')) {
    return 'READY';
  }
  if (active.some((s) => s === 'PREPARING' || s === 'READY' || s === 'SERVED')) {
    return 'PREPARING';
  }
  if (active.some((s) => s === 'ACCEPTED' || s === 'NEW')) {
    return 'SENT_TO_KITCHEN';
  }
  return currentStatus;
}

/**
 * Derives the 10-step Customer Live Order Tracker stage strictly from confirmed backend events.
 */
export function deriveCustomerTrackerStage(params: {
  orderStatus: OrderStatus;
  invoiceStatus?: 'GENERATED' | 'VOID' | null;
  paymentStatus?: PaymentStatus | null;
}): CustomerTrackerStage {
  if (params.invoiceStatus === 'GENERATED') {
    if (params.paymentStatus === 'PAID') {
      return 'PAYMENT_COMPLETED';
    }
    if (params.paymentStatus === 'UNPAID' || params.paymentStatus === 'PARTIALLY_PAID') {
      return 'PAYMENT_PENDING';
    }
    return 'BILL_GENERATED';
  }

  switch (params.orderStatus) {
    case 'PLACED':
      return 'WAITING_FOR_APPROVAL';
    case 'CONFIRMED':
      return 'ORDER_CONFIRMED';
    case 'SENT_TO_KITCHEN':
      return 'SENT_TO_KITCHEN';
    case 'PREPARING':
      return 'PREPARING_FOOD';
    case 'READY':
      return 'FOOD_READY';
    case 'SERVED':
      return 'SERVED';
    default:
      return 'ORDER_PLACED';
  }
}

export function formatCurrency(paise: number, symbol = '₹'): string {
  const rupees = (paise / 100).toFixed(2);
  return `${symbol}${rupees}`;
}
