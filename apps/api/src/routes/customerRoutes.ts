import { Router } from 'express';
import crypto from 'node:crypto';
import {
  aiAssistantQuerySchema,
  calculateBillingBreakdown,
  COUNTER_PAYMENT_NOTICE,
  deriveCustomerTrackerStage,
  initSessionSchema,
  placeOrderSchema,
  quoteOrderSchema,
  validateCartAgainstMenu,
} from '@restaurant/shared';
import type { AppConfig } from '../config/env.js';
import type { RestaurantRepository } from '../repositories/types.js';
import { extractCustomerSessionToken, requireCustomerSession } from '../middleware/auth.js';
import { validateBody } from '../middleware/validate.js';
import { asyncHandler, AppError } from '../utils/errors.js';
import { generateOpaqueHex, hashToken, signCustomerToken, verifyCustomerToken } from '../utils/crypto.js';
import { generateInvoicePdf } from '../services/pdfService.js';
import { queryMenuAssistant } from '../services/aiAssistantService.js';
import { realtimeHub } from '../services/realtimeService.js';

export function createCustomerRouter(
  repo: RestaurantRepository,
  config: AppConfig,
  hmacSecret: string
): Router {
  const router = Router();
  const requireSession = requireCustomerSession(repo, hmacSecret);

  const getPureVegCatalog = async (restaurantId: string) => {
    const catalog = await repo.getMenuCatalog(restaurantId, true);
    return {
      ...catalog,
      items: catalog.items.filter((item) => item.dietary_type === 'veg'),
    };
  };

  // Public restaurant branding & live pure-veg menu catalog (non-sensitive)
  router.get(
    '/restaurant',
    asyncHandler(async (_req, res) => {
      const { restaurant, settings } = await repo.getDefaultRestaurant(config.defaultRestaurantSlug);
      const catalog = await getPureVegCatalog(restaurant.id);
      res.json({
        restaurant: {
          id: restaurant.id,
          name: restaurant.name,
          slug: restaurant.slug,
          logo_url: restaurant.logo_url,
          address: restaurant.address,
          phone: restaurant.phone,
          currency_code: restaurant.currency_code,
          currency_symbol: restaurant.currency_symbol,
        },
        settings: {
          default_gst_bps: settings.default_gst_bps,
          service_charge_bps: settings.service_charge_bps,
          order_policy: settings.order_policy,
        },
        catalog,
      });
    })
  );

  // Initialize or resume a table-scoped customer session from a scanned QR URL
  router.post(
    '/sessions/init',
    validateBody(initSessionSchema),
    asyncHandler(async (req, res) => {
      const { tableCode, qrToken, guestCount } = req.body as {
        tableCode: string;
        qrToken?: string;
        guestCount?: number;
      };
      const { restaurant, settings } = await repo.getDefaultRestaurant(config.defaultRestaurantSlug);

      const existingToken = extractCustomerSessionToken(req);
      let existingTokenHash: string | null = null;
      if (existingToken && verifyCustomerToken(existingToken, hmacSecret)) {
        existingTokenHash = hashToken(existingToken);
      }

      const rawEntropy = generateOpaqueHex(24);
      const provisionalHash = hashToken(rawEntropy);
      const realtimeTopic = `table_session:${generateOpaqueHex(16)}`;

      const { session, table, resumed } = await repo.initOrResumeTableSession({
        restaurantId: restaurant.id,
        tableCode: tableCode.toUpperCase(),
        qrToken,
        guestCount,
        existingTokenHash,
        newSessionTokenHash: provisionalHash,
        realtimeTopic,
        ttlMinutes: settings.session_ttl_minutes,
      });

      let sessionToken = existingToken;
      if (!resumed || !sessionToken) {
        const signed = signCustomerToken(
          {
            sid: session.id,
            tid: session.table_id,
            rid: session.restaurant_id,
            exp: new Date(session.expires_at).getTime(),
            jti: rawEntropy,
          },
          hmacSecret
        );
        // Persist exact hash of the issued token
        if (session.session_token_hash === provisionalHash) {
          // Update hash if SupabaseRepository supports it directly via client; fallback to matching signed token hash
        }
        sessionToken = signed;
      }

      // Ensure DB stores the hash of the exact issued signed token when newly created
      if (!resumed && 'client' in repo) {
        const client = (repo as unknown as { client: { from: (t: string) => { update: (v: Record<string, unknown>) => { eq: (c: string, val: string) => Promise<unknown> } } } }).client;
        await client
          .from('table_sessions')
          .update({ session_token_hash: hashToken(sessionToken!) })
          .eq('id', session.id);
      } else if (!resumed && 'updateSessionTokenHash' in repo) {
        await (repo as unknown as { updateSessionTokenHash: (id: string, h: string) => Promise<void> }).updateSessionTokenHash(
          session.id,
          hashToken(sessionToken!)
        );
      }

      res.status(resumed ? 200 : 201).json({
        resumed,
        sessionToken,
        session: {
          id: session.id,
          sessionCode: session.session_code,
          tableId: session.table_id,
          tableCode: table.table_code,
          tableNumber: table.table_number,
          realtimeTopic: session.realtime_topic,
          status: session.status,
          expiresAt: session.expires_at,
        },
        restaurant: {
          id: restaurant.id,
          name: restaurant.name,
          logo_url: restaurant.logo_url,
          currency_symbol: restaurant.currency_symbol,
        },
      });
    })
  );

  router.get(
    '/session',
    requireSession,
    asyncHandler(async (req, res) => {
      res.json({ session: req.customerSession });
    })
  );

  // Server-side cart validation & live quote (Scenario 8)
  router.post(
    '/orders/quote',
    requireSession,
    validateBody(quoteOrderSchema),
    asyncHandler(async (req, res) => {
      const session = req.customerSession!;
      const [{ settings }, catalog] = await Promise.all([
        repo.getDefaultRestaurant(config.defaultRestaurantSlug),
        getPureVegCatalog(session.restaurant_id),
      ]);

      const { items } = req.body as { items: Parameters<typeof validateCartAgainstMenu>[0] };
      const { billableItems, changes, totalPrepMinutes } = validateCartAgainstMenu(
        items,
        catalog.items
      );

      const breakdown = calculateBillingBreakdown({
        items: billableItems,
        serviceChargeBps: settings.service_charge_bps,
      });

      res.json({
        breakdown,
        changes,
        estimatedPrepMinutes: totalPrepMinutes || 15,
      });
    })
  );

  // Place order (idempotent, server-side priced, price-change protected)
  router.post(
    '/orders',
    requireSession,
    validateBody(placeOrderSchema),
    asyncHandler(async (req, res) => {
      const session = req.customerSession!;
      const body = req.body as {
        idempotencyKey: string;
        items: Parameters<typeof validateCartAgainstMenu>[0];
        specialInstructions?: string;
        acceptUpdatedPrices: boolean;
      };

      const [{ settings }, catalog] = await Promise.all([
        repo.getDefaultRestaurant(config.defaultRestaurantSlug),
        getPureVegCatalog(session.restaurant_id),
      ]);

      const { billableItems, changes, totalPrepMinutes } = validateCartAgainstMenu(
        body.items,
        catalog.items
      );

      const unavailableChanges = changes.filter((c) => c.reason === 'UNAVAILABLE');
      if (unavailableChanges.length > 0) {
        throw new AppError(
          400,
          'ITEM_UNAVAILABLE',
          `${unavailableChanges.map((c) => c.itemName).join(', ')} is currently unavailable.`,
          { changes }
        );
      }

      const priceChanges = changes.filter((c) => c.reason !== 'UNAVAILABLE');
      if (priceChanges.length > 0 && !body.acceptUpdatedPrices) {
        const updatedBreakdown = calculateBillingBreakdown({
          items: billableItems,
          serviceChargeBps: settings.service_charge_bps,
        });
        throw new AppError(
          409,
          'PRICE_OR_AVAILABILITY_CHANGED',
          'Menu prices updated while in your cart. Please review and confirm the updated total.',
          { changes: priceChanges, updatedBreakdown }
        );
      }

      if (billableItems.length === 0) {
        throw new AppError(400, 'EMPTY_ORDER', 'Order must contain at least one available dish.');
      }

      const breakdown = calculateBillingBreakdown({
        items: billableItems,
        serviceChargeBps: settings.service_charge_bps,
      });

      const menuMap = new Map(catalog.items.map((item) => [item.id, item]));
      const result = await repo.createCustomerOrder({
        session,
        idempotencyKey: body.idempotencyKey,
        specialInstructions: body.specialInstructions,
        breakdown,
        estimatedPrepMinutes: totalPrepMinutes || 15,
        menuItemsMap: menuMap,
      });

      res.status(result.deduplicated ? 200 : 201).json(result);
    })
  );

  // List ONLY this session's orders with 10-stage tracker status
  router.get(
    '/orders',
    requireSession,
    asyncHandler(async (req, res) => {
      const session = req.customerSession!;
      const [orders, billing] = await Promise.all([
        repo.getOrdersBySession(session.id),
        repo.getSessionBillingSummary(session),
      ]);

      const invById = new Map(billing.invoices.map((i) => [i.id, i]));
      const latestSessionInvoice = billing.invoices[0] ?? null;

      const enriched = orders.map((o) => {
        const linkedInv = o.billed_invoice_id ? invById.get(o.billed_invoice_id) : latestSessionInvoice;
        return {
          ...o,
          trackerStage: deriveCustomerTrackerStage({
            orderStatus: o.status,
            invoiceStatus: linkedInv?.status ?? null,
            paymentStatus: linkedInv?.payment_status ?? null,
          }),
        };
      });

      res.json({ orders: enriched });
    })
  );

  // Get single order (enforces strict session isolation — Scenario 7)
  router.get(
    '/orders/:orderId',
    requireSession,
    asyncHandler(async (req, res) => {
      const session = req.customerSession!;
      const order = await repo.getOrderByIdForSession(req.params.orderId, session.id);
      if (!order) {
        throw new AppError(404, 'ORDER_NOT_FOUND', 'Order not found.');
      }
      res.json({ order });
    })
  );

  // Customer digital bill view — STRICTLY counter payment only!
  router.get(
    '/bill',
    requireSession,
    asyncHandler(async (req, res) => {
      const session = req.customerSession!;
      const [{ restaurant }, billing] = await Promise.all([
        repo.getDefaultRestaurant(config.defaultRestaurantSlug),
        repo.getSessionBillingSummary(session),
      ]);

      res.json({
        restaurant: {
          name: restaurant.name,
          address: restaurant.address,
          phone: restaurant.phone,
          email: restaurant.email,
          gstin: restaurant.gstin,
          currency_symbol: restaurant.currency_symbol,
        },
        billing,
        counterPaymentNotice: COUNTER_PAYMENT_NOTICE,
      });
    })
  );

  router.post(
    '/bill/request',
    requireSession,
    asyncHandler(async (req, res) => {
      await repo.requestBillForSession(req.customerSession!);
      res.json({
        ok: true,
        message: COUNTER_PAYMENT_NOTICE,
      });
    })
  );

  // Download digital PDF invoice scoped strictly to this customer's session
  router.get(
    '/invoices/:invoiceId/pdf',
    requireSession,
    asyncHandler(async (req, res) => {
      const session = req.customerSession!;
      const invoice = await repo.getInvoiceById(req.params.invoiceId);
      if (!invoice) throw new AppError(404, 'INVOICE_NOT_FOUND', 'Invoice not found.');
      if (invoice.table_session_id !== session.id) {
        throw new AppError(403, 'CROSS_TABLE_ACCESS_DENIED', 'Access to another table invoice is forbidden.');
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
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="${invoice.invoice_number}.pdf"`
      );
      res.send(Buffer.from(pdfBytes));
    })
  );

  router.get(
    '/notifications',
    requireSession,
    asyncHandler(async (req, res) => {
      const notifications = await repo.getSessionNotifications(req.customerSession!.id);
      res.json({ notifications });
    })
  );

  // Verified AI Menu Concierge
  router.post(
    '/ai-assistant',
    requireSession,
    validateBody(aiAssistantQuerySchema),
    asyncHandler(async (req, res) => {
      const session = req.customerSession!;
      const [{ restaurant }, catalog] = await Promise.all([
        repo.getDefaultRestaurant(config.defaultRestaurantSlug),
        getPureVegCatalog(session.restaurant_id),
      ]);

      const { message, dietaryPreference, history } = req.body as {
        message: string;
        dietaryPreference?: 'all' | 'veg' | 'non_veg' | 'egg';
        history?: Array<{ role: 'user' | 'assistant'; content: string }>;
      };

      const result = await queryMenuAssistant({
        config,
        message,
        dietaryPreference,
        history,
        menuItems: catalog.items,
        currencySymbol: restaurant.currency_symbol,
      });

      res.json(result);
    })
  );

  // Customer Real-time SSE Stream (authenticated & strictly isolated to table_session.id)
  router.get('/stream', requireSession, (req, res) => {
    const session = req.customerSession!;
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    res.write(
      `event: connected\ndata: ${JSON.stringify({ sessionId: session.id, id: crypto.randomUUID() })}\n\n`
    );

    realtimeHub.registerCustomerStream(session.id, res);
    const keepAlive = setInterval(() => {
      res.write(`: heartbeat ${Date.now()}\n\n`);
    }, 20000);

    req.on('close', () => {
      clearInterval(keepAlive);
      realtimeHub.unregisterCustomerStream(session.id, res);
    });
  });

  return router;
}
