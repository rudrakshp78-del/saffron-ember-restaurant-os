import { Router } from 'express';
import { z } from 'zod';
import {
  ingredientUpsertSchema,
  inventoryTransactionSchema,
  menuItemUpsertSchema,
  restaurantSettingsUpdateSchema,
  ROLE_PERMISSIONS,
  tableUpsertSchema,
} from '@restaurant/shared';
import type { AppConfig } from '../config/env.js';
import type { RestaurantRepository } from '../repositories/types.js';
import { requireStaffRole } from '../middleware/auth.js';
import { validateBody } from '../middleware/validate.js';
import { AppError, asyncHandler } from '../utils/errors.js';
import { generateOwnerReportPdf } from '../services/pdfService.js';

export function createOwnerRouter(
  repo: RestaurantRepository,
  config: AppConfig
): Router {
  const router = Router();
  const requireAnalytics = requireStaffRole(repo, ROLE_PERMISSIONS.VIEW_ANALYTICS);
  const requireTables = requireStaffRole(repo, ROLE_PERMISSIONS.MANAGE_TABLES);
  const requireMenu = requireStaffRole(repo, ROLE_PERMISSIONS.MANAGE_MENU);
  const requireInventory = requireStaffRole(repo, ROLE_PERMISSIONS.MANAGE_INVENTORY);
  const requireOwnerAdmin = requireStaffRole(repo, ROLE_PERMISSIONS.MANAGE_FINANCIAL_SETTINGS);

  const resolveDates = (query: Record<string, unknown>) => {
    const today = new Date().toISOString().slice(0, 10);
    const thirtyAgo = new Date(Date.now() - 30 * 86_400_000).toISOString().slice(0, 10);
    const fromDate = typeof query.from === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(query.from) ? query.from : thirtyAgo;
    const toDate = typeof query.to === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(query.to) ? query.to : today;
    return { fromDate, toDate };
  };

  // Analytics & Reports
  router.get(
    '/analytics',
    requireAnalytics,
    asyncHandler(async (req, res) => {
      const { fromDate, toDate } = resolveDates(req.query as Record<string, unknown>);
      const analytics = await repo.getAnalytics(req.staff!.restaurantId, fromDate, toDate);
      res.json({ analytics });
    })
  );

  router.get(
    '/analytics/export/csv',
    requireAnalytics,
    asyncHandler(async (req, res) => {
      const { fromDate, toDate } = resolveDates(req.query as Record<string, unknown>);
      const analytics = await repo.getAnalytics(req.staff!.restaurantId, fromDate, toDate);

      const lines = [
        'Metric,Value',
        `Period,"${analytics.fromDate} to ${analytics.toDate}"`,
        `Confirmed Revenue Collected (INR),${(analytics.collectedRevenuePaise / 100).toFixed(2)}`,
        `Cash Collections (INR),${(analytics.cashCollectedPaise / 100).toFixed(2)}`,
        `UPI Collections (INR),${(analytics.upiCollectedPaise / 100).toFixed(2)}`,
        `Outstanding Unpaid/Partial Bills (INR),${(analytics.outstandingAmountPaise / 100).toFixed(2)}`,
        `Total Orders,${analytics.totalOrders}`,
        `Cancelled Orders,${analytics.cancelledOrders}`,
        `Average Order Value (INR),${(analytics.averageOrderValuePaise / 100).toFixed(2)}`,
        `Total GST (INR),${(analytics.totalTaxPaise / 100).toFixed(2)}`,
        `Total Discounts (INR),${(analytics.totalDiscountsPaise / 100).toFixed(2)}`,
        '',
        'Top Dishes,Quantity,Revenue (INR)',
        ...analytics.bestSellingDishes.map(
          (d) => `"${d.name.replace(/"/g, '""')}",${d.quantity},${(d.revenuePaise / 100).toFixed(2)}`
        ),
      ];

      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="restaurant-report-${fromDate}-to-${toDate}.csv"`
      );
      res.send(lines.join('\n'));
    })
  );

  router.get(
    '/analytics/export/pdf',
    requireAnalytics,
    asyncHandler(async (req, res) => {
      const { fromDate, toDate } = resolveDates(req.query as Record<string, unknown>);
      const [{ restaurant }, analytics] = await Promise.all([
        repo.getDefaultRestaurant(config.defaultRestaurantSlug),
        repo.getAnalytics(req.staff!.restaurantId, fromDate, toDate),
      ]);

      const pdf = await generateOwnerReportPdf({
        restaurantName: restaurant.name,
        fromDate,
        toDate,
        currencySymbol: restaurant.currency_symbol,
        collectedRevenuePaise: analytics.collectedRevenuePaise,
        outstandingAmountPaise: analytics.outstandingAmountPaise,
        totalOrders: analytics.totalOrders,
        cancelledOrders: analytics.cancelledOrders,
        averageOrderValuePaise: analytics.averageOrderValuePaise,
        totalTaxPaise: analytics.totalTaxPaise,
        totalDiscountsPaise: analytics.totalDiscountsPaise,
        cashCollectedPaise: analytics.cashCollectedPaise,
        upiCollectedPaise: analytics.upiCollectedPaise,
        topDishes: analytics.bestSellingDishes,
      });

      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="restaurant-analytics-${fromDate}-to-${toDate}.pdf"`
      );
      res.send(Buffer.from(pdf));
    })
  );

  // Table & QR Code Management
  router.get(
    '/tables',
    requireTables,
    asyncHandler(async (req, res) => {
      const tables = await repo.listTablesWithActiveSession(req.staff!.restaurantId);
      res.json({ tables });
    })
  );

  router.post(
    '/tables',
    requireTables,
    validateBody(tableUpsertSchema),
    asyncHandler(async (req, res) => {
      const table = await repo.createTable(req.staff!.restaurantId, req.staff!.userId, req.body);
      res.status(201).json({ table });
    })
  );

  router.patch(
    '/tables/:id',
    requireTables,
    validateBody(tableUpsertSchema.partial()),
    asyncHandler(async (req, res) => {
      const table = await repo.updateTable(
        req.staff!.restaurantId,
        req.params.id,
        req.staff!.userId,
        req.body
      );
      res.json({ table });
    })
  );

  router.delete(
    '/tables/:id',
    requireTables,
    asyncHandler(async (req, res) => {
      await repo.deleteTable(req.staff!.restaurantId, req.params.id, req.staff!.userId);
      res.json({ ok: true });
    })
  );

  router.post(
    '/tables/:id/regenerate-qr',
    requireTables,
    asyncHandler(async (req, res) => {
      const table = await repo.regenerateTableQr(
        req.staff!.restaurantId,
        req.params.id,
        req.staff!.userId
      );
      res.json({ table });
    })
  );

  const assertPureVegDietary = (dietaryType?: string) => {
    if (dietaryType && dietaryType !== 'veg') {
      throw new AppError(
        400,
        'PURE_VEG_ONLY',
        'This restaurant serves a 100% Pure Vegetarian (Eggless) menu only.'
      );
    }
  };

  // Menu Management
  router.get(
    '/menu',
    requireMenu,
    asyncHandler(async (req, res) => {
      const catalog = await repo.getMenuCatalog(req.staff!.restaurantId, true);
      res.json({ catalog });
    })
  );

  router.post(
    '/menu',
    requireMenu,
    validateBody(menuItemUpsertSchema),
    asyncHandler(async (req, res) => {
      assertPureVegDietary(req.body.dietaryType);
      const item = await repo.createMenuItem(req.staff!.restaurantId, req.staff!.userId, req.body);
      res.status(201).json({ item });
    })
  );

  router.patch(
    '/menu/:id',
    requireMenu,
    validateBody(menuItemUpsertSchema.partial()),
    asyncHandler(async (req, res) => {
      assertPureVegDietary(req.body.dietaryType);
      const item = await repo.updateMenuItem(
        req.staff!.restaurantId,
        req.params.id,
        req.staff!.userId,
        req.body
      );
      res.json({ item });
    })
  );

  router.delete(
    '/menu/:id',
    requireMenu,
    asyncHandler(async (req, res) => {
      await repo.deleteMenuItem(req.staff!.restaurantId, req.params.id, req.staff!.userId);
      res.json({ ok: true });
    })
  );

  router.post(
    '/menu/:id/customizations',
    requireMenu,
    validateBody(
      z.object({
        groupName: z.string().trim().min(1).max(60),
        optionName: z.string().trim().min(1).max(80),
        selectionType: z.enum(['single', 'multiple']).default('single'),
        isRequired: z.boolean().default(false),
        priceDeltaPaise: z.number().int().nonnegative().default(0),
      })
    ),
    asyncHandler(async (req, res) => {
      const customization = await repo.addCustomization(
        req.staff!.restaurantId,
        req.params.id,
        req.body
      );
      res.status(201).json({ customization });
    })
  );

  // Inventory & Recipes
  router.get(
    '/inventory',
    requireInventory,
    asyncHandler(async (req, res) => {
      const [ingredients, recipes] = await Promise.all([
        repo.listIngredients(req.staff!.restaurantId),
        repo.listRecipes(req.staff!.restaurantId),
      ]);
      res.json({ ingredients, recipes });
    })
  );

  router.post(
    '/inventory/ingredients',
    requireInventory,
    validateBody(ingredientUpsertSchema.extend({ id: z.string().uuid().optional() })),
    asyncHandler(async (req, res) => {
      const ingredient = await repo.upsertIngredient(
        req.staff!.restaurantId,
        req.staff!.userId,
        req.body
      );
      res.status(201).json({ ingredient });
    })
  );

  router.post(
    '/inventory/transactions',
    requireInventory,
    validateBody(inventoryTransactionSchema),
    asyncHandler(async (req, res) => {
      const ingredient = await repo.recordInventoryTransaction(
        req.staff!.restaurantId,
        req.staff!.userId,
        req.body
      );
      res.status(201).json({ ingredient });
    })
  );

  router.put(
    '/inventory/recipes/:menuItemId',
    requireInventory,
    validateBody(
      z.object({
        items: z.array(
          z.object({
            ingredientId: z.string().uuid(),
            quantityRequired: z.number().positive(),
          })
        ),
      })
    ),
    asyncHandler(async (req, res) => {
      const { items } = req.body as {
        items: Array<{ ingredientId: string; quantityRequired: number }>;
      };
      await repo.setDishRecipes(req.staff!.restaurantId, req.params.menuItemId, items);
      res.json({ ok: true });
    })
  );

  router.get(
    '/inventory/export/csv',
    requireInventory,
    asyncHandler(async (req, res) => {
      const ingredients = await repo.listIngredients(req.staff!.restaurantId);
      const rows = [
        'Ingredient,Unit,Current Stock,Min Threshold,Status,Unit Cost (INR)',
        ...ingredients.map((i) => {
          const status = i.current_stock <= i.min_threshold ? 'LOW_STOCK' : 'HEALTHY';
          return `"${i.name.replace(/"/g, '""')}",${i.unit},${i.current_stock},${i.min_threshold},${status},${(i.cost_per_unit_paise / 100).toFixed(2)}`;
        }),
      ];
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="inventory-report.csv"');
      res.send(rows.join('\n'));
    })
  );

  // Financial & Restaurant Settings (STRICTLY Owner & Admin — Chef/Manager cannot alter)
  router.get(
    '/settings',
    requireOwnerAdmin,
    asyncHandler(async (_req, res) => {
      const data = await repo.getDefaultRestaurant(config.defaultRestaurantSlug);
      res.json(data);
    })
  );

  router.put(
    '/settings',
    requireOwnerAdmin,
    validateBody(restaurantSettingsUpdateSchema),
    asyncHandler(async (req, res) => {
      const updated = await repo.updateRestaurantSettings(
        req.staff!.restaurantId,
        req.staff!.userId,
        req.body
      );
      res.json(updated);
    })
  );

  // Staff Management & Security Audit Logs (STRICTLY Owner & Admin)
  router.get(
    '/staff',
    requireOwnerAdmin,
    asyncHandler(async (req, res) => {
      const staff = await repo.listStaff(req.staff!.restaurantId);
      res.json({ staff });
    })
  );

  router.post(
    '/staff',
    requireOwnerAdmin,
    validateBody(
      z.object({
        email: z.string().trim().email(),
        password: z.string().min(8).max(128),
        fullName: z.string().trim().min(2).max(120),
        phone: z.string().trim().max(25).optional(),
        role: z.enum(['owner', 'admin', 'manager', 'chef', 'kitchen_staff']),
        assignedStationId: z.string().uuid().nullable().optional(),
      })
    ),
    asyncHandler(async (req, res) => {
      const member = await repo.createStaffMember(
        req.staff!.restaurantId,
        req.staff!.userId,
        req.body
      );
      res.status(201).json({ member });
    })
  );

  router.get(
    '/audit-logs',
    requireOwnerAdmin,
    asyncHandler(async (req, res) => {
      const limit = req.query.limit ? Math.min(100, Number(req.query.limit)) : 50;
      const offset = req.query.offset ? Number(req.query.offset) : 0;
      const logs = await repo.listAuditLogs(req.staff!.restaurantId, limit, offset);
      res.json({ logs });
    })
  );

  return router;
}
