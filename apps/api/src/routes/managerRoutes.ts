import { Router } from 'express';
import {
  calculateBillingBreakdown,
  closeTableSessionSchema,
  generateInvoiceSchema,
  managerEditOrderSchema,
  recordCounterPaymentSchema,
  rejectOrCancelOrderSchema,
  ROLE_PERMISSIONS,
  validateCartAgainstMenu,
} from '@restaurant/shared';
import type { AppConfig } from '../config/env.js';
import type { RestaurantRepository } from '../repositories/types.js';
import { requireStaffRole } from '../middleware/auth.js';
import { validateBody } from '../middleware/validate.js';
import { asyncHandler, AppError } from '../utils/errors.js';
import { generateInvoicePdf } from '../services/pdfService.js';
import { realtimeHub } from '../services/realtimeService.js';

export function createManagerRouter(
  repo: RestaurantRepository,
  config: AppConfig
): Router {
  const router = Router();
  const requireManager = requireStaffRole(repo, ROLE_PERMISSIONS.MANAGE_ORDERS);
  const requirePaymentConfirm = requireStaffRole(repo, ROLE_PERMISSIONS.RECORD_COUNTER_PAYMENT);

  router.get(
    '/overview',
    requireManager,
    asyncHandler(async (req, res) => {
      const stats = await repo.getManagerOverview(req.staff!.restaurantId);
      res.json({ stats });
    })
  );

  router.get(
    '/orders',
    requireManager,
    asyncHandler(async (req, res) => {
      const status = typeof req.query.status === 'string' ? req.query.status : undefined;
      const tableId = typeof req.query.tableId === 'string' ? req.query.tableId : undefined;
      const page = req.query.page ? Number(req.query.page) : 1;
      const pageSize = req.query.pageSize ? Number(req.query.pageSize) : 50;

      const result = await repo.listOrders(req.staff!.restaurantId, {
        status,
        tableId,
        page,
        pageSize,
      });
      res.json(result);
    })
  );

  router.post(
    '/orders/:id/accept',
    requireManager,
    asyncHandler(async (req, res) => {
      const order = await repo.acceptOrder(req.staff!.restaurantId, req.params.id, req.staff!.userId);
      res.json({ order });
    })
  );

  router.post(
    '/orders/:id/reject',
    requireManager,
    validateBody(rejectOrCancelOrderSchema),
    asyncHandler(async (req, res) => {
      const { reason } = req.body as { reason: string };
      const order = await repo.rejectOrder(
        req.staff!.restaurantId,
        req.params.id,
        req.staff!.userId,
        reason
      );
      res.json({ order });
    })
  );

  // Controlled edit: strictly blocked after order is sent to kitchen
  router.patch(
    '/orders/:id',
    requireManager,
    validateBody(managerEditOrderSchema),
    asyncHandler(async (req, res) => {
      const staff = req.staff!;
      const body = req.body as {
        items: Parameters<typeof validateCartAgainstMenu>[0];
        specialInstructions?: string;
        editReason: string;
      };

      const [{ settings }, catalog] = await Promise.all([
        repo.getDefaultRestaurant(config.defaultRestaurantSlug),
        repo.getMenuCatalog(staff.restaurantId, true),
      ]);

      const { billableItems, changes, totalPrepMinutes } = validateCartAgainstMenu(
        body.items,
        catalog.items
      );

      if (changes.some((c) => c.reason === 'UNAVAILABLE')) {
        throw new AppError(400, 'ITEM_UNAVAILABLE', 'Cannot add unavailable dishes while editing order.');
      }

      const breakdown = calculateBillingBreakdown({
        items: billableItems,
        serviceChargeBps: settings.service_charge_bps,
      });
      const menuMap = new Map(catalog.items.map((m) => [m.id, m]));

      const order = await repo.editOrderPreKitchen({
        restaurantId: staff.restaurantId,
        orderId: req.params.id,
        staffId: staff.userId,
        breakdown,
        estimatedPrepMinutes: totalPrepMinutes || 15,
        specialInstructions: body.specialInstructions,
        editReason: body.editReason,
        menuItemsMap: menuMap,
      });

      res.json({ order });
    })
  );

  router.post(
    '/orders/:id/send-to-kitchen',
    requireManager,
    asyncHandler(async (req, res) => {
      const order = await repo.sendOrderToKitchen(
        req.staff!.restaurantId,
        req.params.id,
        req.staff!.userId
      );
      res.json({ order });
    })
  );

  router.post(
    '/orders/:id/cancel',
    requireManager,
    validateBody(rejectOrCancelOrderSchema),
    asyncHandler(async (req, res) => {
      const { reason } = req.body as { reason: string };
      const order = await repo.cancelOrder(
        req.staff!.restaurantId,
        req.params.id,
        req.staff!.userId,
        reason
      );
      res.json({ order });
    })
  );

  router.get(
    '/tables',
    requireManager,
    asyncHandler(async (req, res) => {
      const tables = await repo.listTablesWithActiveSession(req.staff!.restaurantId);
      res.json({ tables });
    })
  );

  router.post(
    '/tables/:sessionId/close',
    requireManager,
    validateBody(closeTableSessionSchema),
    asyncHandler(async (req, res) => {
      const staff = req.staff!;
      const { overrideUnpaidReason } = req.body as { overrideUnpaidReason?: string };
      const result = await repo.closeTableSession({
        restaurantId: staff.restaurantId,
        sessionId: req.params.sessionId,
        staffId: staff.userId,
        staffRole: staff.primaryRole,
        overrideUnpaidReason,
      });
      res.json(result);
    })
  );

  router.get(
    '/invoices',
    requireManager,
    asyncHandler(async (req, res) => {
      const paymentStatus = typeof req.query.paymentStatus === 'string' ? req.query.paymentStatus : undefined;
      const invoices = await repo.listInvoices(req.staff!.restaurantId, paymentStatus);
      res.json({ invoices });
    })
  );

  router.post(
    '/invoices/generate',
    requireManager,
    validateBody(generateInvoiceSchema),
    asyncHandler(async (req, res) => {
      const staff = req.staff!;
      const body = req.body as {
        tableSessionId: string;
        orderId?: string;
        discountType?: 'PERCENT' | 'FLAT';
        discountValue?: number;
        discountReason?: string;
      };
      const result = await repo.generateInvoice({
        restaurantId: staff.restaurantId,
        staffId: staff.userId,
        ...body,
      });
      res.status(result.deduplicated ? 200 : 201).json(result);
    })
  );

  router.get(
    '/invoices/:invoiceId/pdf',
    requireManager,
    asyncHandler(async (req, res) => {
      const invoice = await repo.getInvoiceById(req.params.invoiceId);
      if (!invoice || invoice.restaurant_id !== req.staff!.restaurantId) {
        throw new AppError(404, 'INVOICE_NOT_FOUND', 'Invoice not found.');
      }

      const pdfBytes = await generateInvoicePdf({
        invoiceNumber: invoice.invoice_number,
        generatedAt: invoice.generated_at,
        tableNumber: invoice.table_number,
        sessionCode: invoice.session_code,
        paymentStatus: invoice.payment_status,
        currencySymbol: invoice.business_snapshot.currency_symbol || '₹',
        restaurant: invoice.business_snapshot,
        items: invoice.items.map((i) => ({
          description: i.description,
          quantity: i.quantity,
          unitPricePaise: i.unit_price_paise,
          gstRateBps: i.gst_rate_bps,
          totalPaise: i.total_paise,
        })),
        subtotalPaise: invoice.subtotal_paise,
        discountPaise: invoice.discount_paise,
        discountReason: invoice.discount_reason,
        taxablePaise: invoice.taxable_paise,
        cgstPaise: invoice.cgst_paise,
        sgstPaise: invoice.sgst_paise,
        serviceChargePaise: invoice.service_charge_paise,
        grandTotalPaise: invoice.grand_total_paise,
        paidPaise: invoice.paid_paise,
        balancePaise: invoice.balance_paise,
        payments: invoice.payments.map((p) => ({
          paymentMethod: p.payment_method,
          methodLabel: p.method_label,
          amountPaise: p.amount_paise,
          receivedAt: p.received_at,
          confirmedByName: p.confirmed_by_name,
        })),
      });

      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="${invoice.invoice_number}.pdf"`);
      res.send(Buffer.from(pdfBytes));
    })
  );

  // Manual Counter Payment Recording ONLY — strictly authorized Manager/Admin/Owner
  router.post(
    '/payments',
    requirePaymentConfirm,
    validateBody(recordCounterPaymentSchema),
    asyncHandler(async (req, res) => {
      const staff = req.staff!;
      const body = req.body as {
        invoiceId: string;
        idempotencyKey: string;
        amountPaise: number;
        paymentMethod: 'CASH' | 'UPI' | 'GOOGLE_PAY' | 'PHONEPE' | 'OTHER';
        methodLabel?: string;
        referenceNote?: string;
        notes?: string;
      };
      const result = await repo.recordCounterPayment({
        restaurantId: staff.restaurantId,
        staffId: staff.userId,
        ...body,
      });
      res.status(result.deduplicated ? 200 : 201).json(result);
    })
  );

  router.get(
    '/notifications',
    requireStaffRole(repo, ROLE_PERMISSIONS.VIEW_KITCHEN),
    asyncHandler(async (req, res) => {
      const notifications = await repo.listNotifications(req.staff!.restaurantId, req.staff!.roles);
      res.json({ notifications });
    })
  );

  router.post(
    '/notifications/:id/read',
    requireStaffRole(repo, ROLE_PERMISSIONS.VIEW_KITCHEN),
    asyncHandler(async (req, res) => {
      await repo.markNotificationRead(req.staff!.restaurantId, req.params.id);
      res.json({ ok: true });
    })
  );

  router.get(
    '/stream',
    requireStaffRole(repo, ROLE_PERMISSIONS.VIEW_KITCHEN),
    (req, res) => {
      const restaurantId = req.staff!.restaurantId;
      res.setHeader('Content-Type', 'text/event-stream');
      res.setHeader('Cache-Control', 'no-cache');
      res.setHeader('Connection', 'keep-alive');
      res.flushHeaders?.();
      res.write(`event: connected\ndata: ${JSON.stringify({ restaurantId })}\n\n`);

      realtimeHub.registerStaffStream(restaurantId, res);
      const keepAlive = setInterval(() => {
        res.write(`: heartbeat ${Date.now()}\n\n`);
      }, 20000);

      req.on('close', () => {
        clearInterval(keepAlive);
        realtimeHub.unregisterStaffStream(restaurantId, res);
      });
    }
  );

  return router;
}
