import { z } from 'zod';

export const gstinRegex =
  /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/;

export const initSessionSchema = z.object({
  tableCode: z
    .string()
    .trim()
    .min(2)
    .max(32)
    .regex(/^[A-Za-z0-9_-]+$/, 'Invalid table identifier'),
  qrToken: z.string().trim().max(128).optional(),
  guestCount: z.number().int().min(1).max(30).optional(),
});

export const orderItemInputSchema = z.object({
  menuItemId: z.string().uuid(),
  quantity: z.number().int().min(1).max(50),
  customizationIds: z.array(z.string().uuid()).max(20).default([]),
  specialInstructions: z.string().trim().max(300).optional(),
  expectedUnitPricePaise: z.number().int().nonnegative().optional(),
  expectedPriceVersion: z.number().int().positive().optional(),
});

export const quoteOrderSchema = z.object({
  items: z.array(orderItemInputSchema).min(1).max(50),
});

export const placeOrderSchema = z.object({
  idempotencyKey: z.string().trim().min(8).max(128),
  items: z.array(orderItemInputSchema).min(1).max(50),
  specialInstructions: z.string().trim().max(500).optional(),
  acceptUpdatedPrices: z.boolean().optional().default(false),
});

export const managerEditOrderSchema = z.object({
  items: z.array(
    z.object({
      menuItemId: z.string().uuid(),
      quantity: z.number().int().min(1).max(50),
      customizationIds: z.array(z.string().uuid()).max(20).default([]),
      specialInstructions: z.string().trim().max(300).optional(),
    })
  ).min(1).max(50),
  specialInstructions: z.string().trim().max(500).optional(),
  editReason: z.string().trim().min(3).max(300),
});

export const rejectOrCancelOrderSchema = z.object({
  reason: z.string().trim().min(3).max(300),
});

export const kitchenTaskUpdateSchema = z.object({
  status: z.enum(['ACCEPTED', 'PREPARING', 'READY', 'SERVED']),
});

export const kitchenPrioritySchema = z.object({
  priority: z.enum(['NORMAL', 'HIGH', 'URGENT']),
});

export const generateInvoiceSchema = z.object({
  tableSessionId: z.string().uuid(),
  orderId: z.string().uuid().optional(),
  discountType: z.enum(['PERCENT', 'FLAT']).optional(),
  discountValue: z.number().nonnegative().optional(),
  discountReason: z.string().trim().max(200).optional(),
});

export const recordCounterPaymentSchema = z.object({
  invoiceId: z.string().uuid(),
  idempotencyKey: z.string().trim().min(8).max(128),
  amountPaise: z.number().int().positive(),
  paymentMethod: z.enum(['CASH', 'UPI', 'GOOGLE_PAY', 'PHONEPE', 'OTHER']),
  methodLabel: z.string().trim().max(60).optional(),
  referenceNote: z.string().trim().max(120).optional(),
  notes: z.string().trim().max(300).optional(),
});

export const closeTableSessionSchema = z.object({
  overrideUnpaidReason: z.string().trim().min(5).max(300).optional(),
});

export const tableUpsertSchema = z.object({
  tableCode: z
    .string()
    .trim()
    .min(2)
    .max(32)
    .regex(/^[A-Za-z0-9_-]+$/),
  tableNumber: z.string().trim().min(1).max(16),
  capacity: z.number().int().min(1).max(40),
  zone: z.string().trim().min(1).max(60).default('Main Dining'),
  isActive: z.boolean().default(true),
});

export const menuItemUpsertSchema = z.object({
  categoryId: z.string().uuid(),
  kitchenStationId: z.string().uuid(),
  name: z.string().trim().min(2).max(120),
  description: z.string().trim().min(2).max(600),
  pricePaise: z.number().int().positive().max(10000000),
  dietaryType: z.enum(['veg', 'non_veg', 'egg']),
  prepTimeMinutes: z.number().int().min(1).max(180),
  gstRateBps: z.number().int().min(0).max(2800),
  taxCategory: z.string().trim().min(1).max(40).default('RESTAURANT_FOOD'),
  imageUrl: z.string().trim().url().nullable().optional(),
  allergens: z.array(z.string().trim().max(40)).max(20).default([]),
  ingredientsSummary: z.string().trim().max(400).nullable().optional(),
  spiceLevel: z.string().trim().max(30).nullable().optional(),
  isPopular: z.boolean().default(false),
  isAvailable: z.boolean().default(true),
});

export const ingredientUpsertSchema = z.object({
  name: z.string().trim().min(2).max(100),
  unit: z.string().trim().min(1).max(20),
  currentStock: z.number().nonnegative(),
  minThreshold: z.number().nonnegative(),
  costPerUnitPaise: z.number().int().nonnegative(),
  isActive: z.boolean().default(true),
});

export const inventoryTransactionSchema = z.object({
  ingredientId: z.string().uuid(),
  transactionType: z.enum(['PURCHASE', 'WASTAGE', 'ADJUSTMENT']),
  quantity: z.number().refine((v) => v !== 0, 'Quantity must be non-zero'),
  notes: z.string().trim().max(300).optional(),
});

export const restaurantSettingsUpdateSchema = z.object({
  name: z.string().trim().min(2).max(120),
  logoUrl: z.string().trim().url().nullable().optional(),
  address: z.string().trim().min(5).max(300),
  phone: z.string().trim().min(7).max(25),
  email: z.string().trim().email(),
  gstin: z
    .string()
    .trim()
    .toUpperCase()
    .regex(gstinRegex, 'Invalid 15-character Indian GSTIN')
    .nullable()
    .or(z.literal('')),
  defaultGstBps: z.number().int().min(0).max(2800),
  serviceChargeBps: z.number().int().min(0).max(2000),
  orderPolicy: z.enum(['RUNNING_TAB', 'SEPARATE_ORDER']),
  requireQrToken: z.boolean(),
  autoSyncInventory: z.boolean(),
  businessDetailsVerified: z.boolean(),
  taxConfigured: z.boolean(),
  sessionTtlMinutes: z.number().int().min(30).max(1440),
});

export const aiAssistantQuerySchema = z.object({
  message: z.string().trim().min(1).max(500),
  dietaryPreference: z.enum(['all', 'veg', 'non_veg', 'egg']).optional(),
  history: z
    .array(
      z.object({
        role: z.enum(['user', 'assistant']),
        content: z.string().max(1000),
      })
    )
    .max(8)
    .optional(),
});
