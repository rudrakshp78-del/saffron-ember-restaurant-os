import { describe, expect, it } from 'vitest';
import {
  calculateBillingBreakdown,
  computeAggregatedOrderStatus,
  deriveCustomerTrackerStage,
  validateCartAgainstMenu,
} from '../src/billing.js';
import type { MenuItem } from '../src/types.js';

describe('Billing Engine & Domain Rules (@restaurant/shared)', () => {
  const sampleMenu: MenuItem[] = [
    {
      id: '11111111-1111-4111-8111-111111111101',
      restaurant_id: 'rest-1',
      category_id: 'cat-1',
      kitchen_station_id: 'st-tandoor',
      name: 'Charred Paneer Tikka',
      description: 'Smoky paneer',
      price_paise: 32000,
      dietary_type: 'veg',
      prep_time_minutes: 14,
      gst_rate_bps: 500,
      tax_category: 'RESTAURANT_FOOD',
      image_url: null,
      allergens: ['Dairy'],
      ingredients_summary: null,
      spice_level: 'Medium',
      is_popular: true,
      is_available: true,
      price_version: 2,
      customizations: [
        {
          id: '22222222-2222-4222-8222-222222222201',
          menu_item_id: '11111111-1111-4111-8111-111111111101',
          group_name: 'Add-ons',
          option_name: 'Extra Mint Chutney',
          selection_type: 'multiple',
          is_required: false,
          price_delta_paise: 3000,
          is_available: true,
          sort_order: 1,
        },
      ],
    },
    {
      id: '11111111-1111-4111-8111-111111111102',
      restaurant_id: 'rest-1',
      category_id: 'cat-bev',
      kitchen_station_id: 'st-bev',
      name: 'Cold Brew Tonic',
      description: 'Coffee tonic',
      price_paise: 21000,
      dietary_type: 'veg',
      prep_time_minutes: 4,
      gst_rate_bps: 1800,
      tax_category: 'AERATED_BEV',
      image_url: null,
      allergens: [],
      ingredients_summary: null,
      spice_level: null,
      is_popular: false,
      is_available: false,
      price_version: 1,
      customizations: [],
    },
  ];

  it('computes deterministic integer-paise CGST + SGST + service charge + proportional discount', () => {
    const breakdown = calculateBillingBreakdown({
      items: [
        {
          menuItemId: 'item-1',
          itemName: 'Paneer Tikka',
          quantity: 2,
          unitBasePricePaise: 32000,
          customizationDeltaPaise: 3000,
          gstRateBps: 500, // 5%
          selectedCustomizations: [],
        },
        {
          menuItemId: 'item-2',
          itemName: 'Cold Brew',
          quantity: 1,
          unitBasePricePaise: 21000,
          customizationDeltaPaise: 0,
          gstRateBps: 1800, // 18%
          selectedCustomizations: [],
        },
      ],
      serviceChargeBps: 500, // 5%
      discount: { type: 'PERCENT', value: 10 }, // 10% discount
    });

    // Subtotal: (35000 * 2) + 21000 = 91000 paise (₹910.00)
    expect(breakdown.subtotalPaise).toBe(91000);
    // 10% discount = 9100 paise
    expect(breakdown.discountPaise).toBe(9100);
    // Taxable = 81900 paise
    expect(breakdown.taxablePaise).toBe(81900);
    // Line 1 taxable = 63000 * 5% = 3150; Line 2 taxable = 18900 * 18% = 3402 -> total tax = 6552
    expect(breakdown.totalTaxPaise).toBe(6552);
    expect(breakdown.cgstPaise + breakdown.sgstPaise).toBe(6552);
    // Service charge 5% of 81900 = 4095
    expect(breakdown.serviceChargePaise).toBe(4095);
    expect(breakdown.grandTotalPaise).toBe(81900 + 6552 + 4095);
    expect(breakdown.totalQuantity).toBe(3);
  });

  it('detects price changes and unavailable items (Scenario 8 & Section 4)', () => {
    const validation = validateCartAgainstMenu(
      [
        {
          menuItemId: '11111111-1111-4111-8111-111111111101',
          quantity: 1,
          customizationIds: ['22222222-2222-4222-8222-222222222201'],
          expectedUnitPricePaise: 30000, // outdated price
          expectedPriceVersion: 1,
        },
        {
          menuItemId: '11111111-1111-4111-8111-111111111102',
          quantity: 1,
          customizationIds: [],
        },
      ],
      sampleMenu
    );

    expect(validation.changes).toHaveLength(2);
    expect(validation.changes[0]).toMatchObject({
      reason: 'PRICE_CHANGED',
      expectedUnitTotalPaise: 30000,
      currentUnitTotalPaise: 35000,
    });
    expect(validation.changes[1]).toMatchObject({
      reason: 'UNAVAILABLE',
    });
    // Billable items strictly reflect live DB price
    expect(validation.billableItems).toHaveLength(1);
    expect(validation.billableItems[0].unitBasePricePaise).toBe(32000);
  });

  it('keeps overall order status PREPARING when 1 item is READY and 1 is PREPARING (Scenario 5)', () => {
    expect(computeAggregatedOrderStatus('SENT_TO_KITCHEN', ['READY', 'PREPARING'])).toBe(
      'PREPARING'
    );
    expect(computeAggregatedOrderStatus('PREPARING', ['READY', 'READY'])).toBe('READY');
    expect(computeAggregatedOrderStatus('READY', ['SERVED', 'READY'])).toBe('READY');
    expect(computeAggregatedOrderStatus('READY', ['SERVED', 'SERVED'])).toBe('SERVED');
  });

  it('derives all 10 customer tracker stages accurately', () => {
    expect(deriveCustomerTrackerStage({ orderStatus: 'PLACED' })).toBe('WAITING_FOR_APPROVAL');
    expect(deriveCustomerTrackerStage({ orderStatus: 'CONFIRMED' })).toBe('ORDER_CONFIRMED');
    expect(deriveCustomerTrackerStage({ orderStatus: 'SENT_TO_KITCHEN' })).toBe('SENT_TO_KITCHEN');
    expect(deriveCustomerTrackerStage({ orderStatus: 'PREPARING' })).toBe('PREPARING_FOOD');
    expect(deriveCustomerTrackerStage({ orderStatus: 'READY' })).toBe('FOOD_READY');
    expect(deriveCustomerTrackerStage({ orderStatus: 'SERVED' })).toBe('SERVED');
    expect(
      deriveCustomerTrackerStage({
        orderStatus: 'SERVED',
        invoiceStatus: 'GENERATED',
        paymentStatus: 'UNPAID',
      })
    ).toBe('PAYMENT_PENDING');
    expect(
      deriveCustomerTrackerStage({
        orderStatus: 'SERVED',
        invoiceStatus: 'GENERATED',
        paymentStatus: 'PAID',
      })
    ).toBe('PAYMENT_COMPLETED');
  });
});
