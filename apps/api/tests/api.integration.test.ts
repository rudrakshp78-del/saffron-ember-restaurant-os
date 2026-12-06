import { beforeEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import request from 'supertest';
import { COUNTER_PAYMENT_NOTICE } from '@restaurant/shared';
import { createApp } from '../src/app.js';
import type { AppConfig } from '../src/config/env.js';
import { InMemoryTestRepository } from './inMemoryRepository.js';

const testConfig: AppConfig = {
  port: 4000,
  nodeEnv: 'test',
  supabaseUrl: 'https://test.supabase.co',
  supabaseAnonKey: 'test-anon',
  supabaseServiceRoleKey: 'test-service-role',
  sessionHmacSecret: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
  corsAllowedOrigins: ['http://localhost:5173'],
  defaultRestaurantSlug: 'saffron-ember',
  aiGatewayApiKey: '',
  aiGatewayModel: 'google/gemini-2.5-flash',
  vercelOidcToken: '',
  geminiApiKey: '',
  openaiApiKey: '',
};

describe('Restaurant QR Ordering, Kitchen & Counter Billing API Integration', () => {
  let repo: InMemoryTestRepository;
  let app: ReturnType<typeof createApp>;

  beforeEach(() => {
    repo = new InMemoryTestRepository();
    app = createApp({ config: testConfig, repository: repo });
  });

  it('Scenario 1, 3, 4 & 5: Full QR -> Multi-Order -> Station Kitchen -> Billing -> Partial Counter Payment -> PDF -> Close Table', async () => {
    // 1. Customer scans TABLE_01 QR
    const initRes = await request(app)
      .post('/api/customer/sessions/init')
      .send({ tableCode: 'TABLE_01', guestCount: 3 });

    expect(initRes.status).toBe(201);
    const table1Token = initRes.body.sessionToken as string;
    const sessionId = initRes.body.session.id as string;

    // 2. Customer places Order 1 (2 items across Tandoor & Beverages stations)
    const order1Res = await request(app)
      .post('/api/customer/orders')
      .set('x-customer-session', table1Token)
      .send({
        idempotencyKey: 'idem-order-0001',
        items: [
          { menuItemId: '44444444-4444-4444-8444-444444444401', quantity: 1, customizationIds: [] },
          { menuItemId: '44444444-4444-4444-8444-444444444415', quantity: 1, customizationIds: [] },
        ],
      });

    expect(order1Res.status).toBe(201);
    const order1Id = order1Res.body.order.id as string;
    expect(order1Res.body.order.total_paise).toBe(52500); // ₹320 + ₹180 = ₹500 + 5% GST = ₹525

    // Scenario 6: Idempotent retry does not create duplicate order
    const dupOrderRes = await request(app)
      .post('/api/customer/orders')
      .set('x-customer-session', table1Token)
      .send({
        idempotencyKey: 'idem-order-0001',
        items: [
          { menuItemId: '44444444-4444-4444-8444-444444444401', quantity: 1, customizationIds: [] },
        ],
      });
    expect(dupOrderRes.status).toBe(200);
    expect(dupOrderRes.body.deduplicated).toBe(true);

    // 3. Manager accepts & sends Order 1 to kitchen
    const sendKitchenRes = await request(app)
      .post(`/api/manager/orders/${order1Id}/send-to-kitchen`)
      .set('Authorization', 'Bearer token-manager');

    expect(sendKitchenRes.status).toBe(200);
    expect(sendKitchenRes.body.order.status).toBe('SENT_TO_KITCHEN');

    // Controlled edit rule: modifying order AFTER kitchen dispatch must fail!
    const lockedEditRes = await request(app)
      .patch(`/api/manager/orders/${order1Id}`)
      .set('Authorization', 'Bearer token-manager')
      .send({
        items: [{ menuItemId: '44444444-4444-4444-8444-444444444401', quantity: 2 }],
        editReason: 'Late edit attempt',
      });
    expect(lockedEditRes.status).toBe(409);
    expect(lockedEditRes.body.error.code).toBe('ORDER_LOCKED_IN_KITCHEN');

    // 4. Scenario 5: Chef marks Beverage item READY while Tandoor item is PREPARING
    const tasksRes = await request(app)
      .get('/api/kitchen/tasks')
      .set('Authorization', 'Bearer token-chef');
    expect(tasksRes.body.tasks).toHaveLength(2);

    const bevTask = tasksRes.body.tasks.find((t: { station_name: string }) => t.station_name === 'Beverages');
    const tandoorTask = tasksRes.body.tasks.find((t: { station_name: string }) => t.station_name === 'Tandoor');

    await request(app).patch(`/api/kitchen/tasks/${bevTask.id}/status`).set('Authorization', 'Bearer token-chef').send({ status: 'ACCEPTED' });
    await request(app).patch(`/api/kitchen/tasks/${bevTask.id}/status`).set('Authorization', 'Bearer token-chef').send({ status: 'PREPARING' });
    const bevReadyRes = await request(app).patch(`/api/kitchen/tasks/${bevTask.id}/status`).set('Authorization', 'Bearer token-chef').send({ status: 'READY' });
    expect(bevReadyRes.body.orderStatus).toBe('PREPARING'); // Still PREPARING because Tandoor isn't done!

    await request(app).patch(`/api/kitchen/tasks/${tandoorTask.id}/status`).set('Authorization', 'Bearer token-chef').send({ status: 'ACCEPTED' });
    await request(app).patch(`/api/kitchen/tasks/${tandoorTask.id}/status`).set('Authorization', 'Bearer token-chef').send({ status: 'PREPARING' });
    const bothReadyRes = await request(app).patch(`/api/kitchen/tasks/${tandoorTask.id}/status`).set('Authorization', 'Bearer token-chef').send({ status: 'READY' });
    expect(bothReadyRes.body.orderStatus).toBe('READY');

    // 5. Scenario 3: Customer places a second order on the same visit
    const order2Res = await request(app)
      .post('/api/customer/orders')
      .set('x-customer-session', table1Token)
      .send({
        idempotencyKey: 'idem-order-0002',
        items: [{ menuItemId: '44444444-4444-4444-8444-444444444415', quantity: 1, customizationIds: [] }],
      });
    expect(order2Res.status).toBe(201);

    // 6. Customer views running bill (counter payment notice only)
    const billView = await request(app)
      .get('/api/customer/bill')
      .set('x-customer-session', table1Token);
    expect(billView.status).toBe(200);
    expect(billView.body.counterPaymentNotice).toBe(COUNTER_PAYMENT_NOTICE);
    // Running bill combines Order 1 (₹525) + Order 2 (₹189) = ₹714 (71400 paise)
    expect(billView.body.billing.unbilledRunningBreakdown.grandTotalPaise).toBe(71400);

    // 7. Manager generates combined final invoice
    const invRes = await request(app)
      .post('/api/manager/invoices/generate')
      .set('Authorization', 'Bearer token-manager')
      .send({ tableSessionId: sessionId });
    expect(invRes.status).toBe(201);
    const invoiceId = invRes.body.invoice.id as string;
    expect(invRes.body.invoice.grand_total_paise).toBe(71400);

    // Duplicate invoice generation is prevented (returns existing invoice cleanly)
    const dupInvRes = await request(app)
      .post('/api/manager/invoices/generate')
      .set('Authorization', 'Bearer token-manager')
      .send({ tableSessionId: sessionId });
    expect(dupInvRes.status).toBe(200);
    expect(dupInvRes.body.deduplicated).toBe(true);

    // Customer downloads real PDF invoice
    const pdfRes = await request(app)
      .get(`/api/customer/invoices/${invoiceId}/pdf`)
      .set('x-customer-session', table1Token);
    expect(pdfRes.status).toBe(200);
    expect(pdfRes.headers['content-type']).toContain('application/pdf');
    expect(Buffer.from(pdfRes.body).toString('utf8', 0, 4)).toBe('%PDF');

    // 8. Scenario 4: Manager records partial CASH payment (₹300), then remaining UPI (₹414)
    const partialRes = await request(app)
      .post('/api/manager/payments')
      .set('Authorization', 'Bearer token-manager')
      .send({
        invoiceId,
        idempotencyKey: 'pay-partial-1',
        amountPaise: 30000,
        paymentMethod: 'CASH',
      });
    expect(partialRes.status).toBe(201);
    expect(partialRes.body.invoice.payment_status).toBe('PARTIALLY_PAID');
    expect(partialRes.body.invoice.balance_paise).toBe(41400);

    // Cannot close table while balance remains!
    const prematureClose = await request(app)
      .post(`/api/manager/tables/${sessionId}/close`)
      .set('Authorization', 'Bearer token-manager')
      .send({});
    expect(prematureClose.status).toBe(409);

    // Overpayment rejected
    const overpay = await request(app)
      .post('/api/manager/payments')
      .set('Authorization', 'Bearer token-manager')
      .send({
        invoiceId,
        idempotencyKey: 'pay-overpay',
        amountPaise: 50000,
        paymentMethod: 'UPI',
      });
    expect(overpay.status).toBe(400);

    // Complete remaining balance via Google Pay at counter
    const finalPay = await request(app)
      .post('/api/manager/payments')
      .set('Authorization', 'Bearer token-manager')
      .send({
        invoiceId,
        idempotencyKey: 'pay-final-2',
        amountPaise: 41400,
        paymentMethod: 'GOOGLE_PAY',
      });
    expect(finalPay.status).toBe(201);
    expect(finalPay.body.invoice.payment_status).toBe('PAID');
    expect(finalPay.body.invoice.balance_paise).toBe(0);

    // 9. Manager manually closes table session
    const closeRes = await request(app)
      .post(`/api/manager/tables/${sessionId}/close`)
      .set('Authorization', 'Bearer token-manager')
      .send({});
    expect(closeRes.status).toBe(200);
    expect(repo.tables.find((t) => t.table_code === 'TABLE_01')?.status).toBe('AVAILABLE');
  });

  it('Scenario 2 & 7: Strict multi-table session isolation denies cross-table order & PDF access', async () => {
    const t1 = await request(app).post('/api/customer/sessions/init').send({ tableCode: 'TABLE_01' });
    const t2 = await request(app).post('/api/customer/sessions/init').send({ tableCode: 'TABLE_02' });

    const o2 = await request(app)
      .post('/api/customer/orders')
      .set('x-customer-session', t2.body.sessionToken)
      .send({
        idempotencyKey: 't2-order-1',
        items: [{ menuItemId: '44444444-4444-4444-8444-444444444415', quantity: 1, customizationIds: [] }],
      });
    const t2OrderId = o2.body.order.id as string;

    // Table 01 customer tries to fetch Table 02's order -> DENIED 403
    const hijack = await request(app)
      .get(`/api/customer/orders/${t2OrderId}`)
      .set('x-customer-session', t1.body.sessionToken);
    expect(hijack.status).toBe(403);
    expect(hijack.body.error.code).toBe('CROSS_TABLE_ACCESS_DENIED');

    // Table 01 list only returns Table 01 orders (0)
    const t1Orders = await request(app)
      .get('/api/customer/orders')
      .set('x-customer-session', t1.body.sessionToken);
    expect(t1Orders.body.orders).toHaveLength(0);
  });

  it('Scenario 8: Detects manager dish price changes while item is in customer cart', async () => {
    const t1 = await request(app).post('/api/customer/sessions/init').send({ tableCode: 'TABLE_01' });
    const token = t1.body.sessionToken as string;

    // Customer expects price ₹320 (32000 paise)
    // Manager updates price to ₹360 (36000 paise)
    await request(app)
      .patch('/api/owner/menu/44444444-4444-4444-8444-444444444401')
      .set('Authorization', 'Bearer token-owner')
      .send({ pricePaise: 36000 });

    const staleAttempt = await request(app)
      .post('/api/customer/orders')
      .set('x-customer-session', token)
      .send({
        idempotencyKey: 'price-check-1',
        items: [
          {
            menuItemId: '44444444-4444-4444-8444-444444444401',
            quantity: 1,
            customizationIds: [],
            expectedUnitPricePaise: 32000,
            expectedPriceVersion: 1,
          },
        ],
      });

    expect(staleAttempt.status).toBe(409);
    expect(staleAttempt.body.error.code).toBe('PRICE_OR_AVAILABILITY_CHANGED');
    expect(staleAttempt.body.error.details.changes[0].currentUnitTotalPaise).toBe(36000);

    // Customer confirms updated price
    const confirmedAttempt = await request(app)
      .post('/api/customer/orders')
      .set('x-customer-session', token)
      .send({
        idempotencyKey: 'price-check-1',
        acceptUpdatedPrices: true,
        items: [
          {
            menuItemId: '44444444-4444-4444-8444-444444444401',
            quantity: 1,
            customizationIds: [],
            expectedUnitPricePaise: 32000,
            expectedPriceVersion: 1,
          },
        ],
      });

    expect(confirmedAttempt.status).toBe(201);
    expect(confirmedAttempt.body.order.subtotal_paise).toBe(36000);
  });

  it('Scenario 11 & 12: No online payment endpoints exist & RBAC blocks Chef from payment/settings', async () => {
    const health = await request(app).get('/api/health');
    expect(health.status).toBe(200);
    expect(health.body.paymentMode).toBe('COUNTER_ONLY_NO_ONLINE_GATEWAY');

    const fakeCheckout = await request(app).post('/api/checkout').send({});
    expect(fakeCheckout.status).toBe(404);

    // Chef cannot record counter payment
    const chefPay = await request(app)
      .post('/api/manager/payments')
      .set('Authorization', 'Bearer token-chef')
      .send({});
    expect(chefPay.status).toBe(403);

    // Chef cannot access owner settings
    const chefSettings = await request(app)
      .get('/api/owner/settings')
      .set('Authorization', 'Bearer token-chef');
    expect(chefSettings.status).toBe(403);

    // Manager cannot edit financial settings (Owner/Admin only)
    const mgrSettings = await request(app)
      .put('/api/owner/settings')
      .set('Authorization', 'Bearer token-manager')
      .send({});
    expect(mgrSettings.status).toBe(403);
  });

  it('AI Assistant recommends only verified available dishes and never exposes unavailable items as available', async () => {
    const t1 = await request(app).post('/api/customer/sessions/init').send({ tableCode: 'TABLE_01' });
    const aiRes = await request(app)
      .post('/api/customer/ai-assistant')
      .set('x-customer-session', t1.body.sessionToken)
      .send({ message: 'What is your best vegetarian food?', dietaryPreference: 'veg' });

    expect(aiRes.status).toBe(200);
    expect(aiRes.body.suggestedItems.length).toBeGreaterThan(0);
    const ids = aiRes.body.suggestedItems.map((i: { id: string }) => i.id);
    expect(ids).not.toContain('44444444-4444-4444-8444-444444444420'); // unavailable seasonal special excluded
  });

  it('Scenario 10: Handles concurrent multi-table ordering bursts cleanly without cross-leakage', async () => {
    const t1 = await request(app).post('/api/customer/sessions/init').send({ tableCode: 'TABLE_01' });
    const t2 = await request(app).post('/api/customer/sessions/init').send({ tableCode: 'TABLE_02' });

    const burst = await Promise.all(
      Array.from({ length: 12 }).map((_, idx) => {
        const token = idx % 2 === 0 ? t1.body.sessionToken : t2.body.sessionToken;
        return request(app)
          .post('/api/customer/orders')
          .set('x-customer-session', token)
          .send({
            idempotencyKey: `concurrent-ord-${idx}`,
            items: [
              {
                menuItemId: '44444444-4444-4444-8444-444444444415',
                quantity: 1,
                customizationIds: [],
              },
            ],
          });
      })
    );

    expect(burst.every((r) => r.status === 201)).toBe(true);

    const [orders1, orders2] = await Promise.all([
      request(app).get('/api/customer/orders').set('x-customer-session', t1.body.sessionToken),
      request(app).get('/api/customer/orders').set('x-customer-session', t2.body.sessionToken),
    ]);
    expect(orders1.body.orders).toHaveLength(6);
    expect(orders2.body.orders).toHaveLength(6);
  });

  it('Blocks final invoice generation when business/tax details are unverified and enforces rotated QR tokens', async () => {
    repo.settings.require_qr_token = true;
    const badQr = await request(app)
      .post('/api/customer/sessions/init')
      .send({ tableCode: 'TABLE_01', qrToken: 'wrong-qr' });
    expect(badQr.status).toBe(403);

    const goodQr = await request(app)
      .post('/api/customer/sessions/init')
      .send({ tableCode: 'TABLE_01', qrToken: 'secret-table-01' });
    expect(goodQr.status).toBe(201);

    await request(app)
      .post('/api/customer/orders')
      .set('x-customer-session', goodQr.body.sessionToken)
      .send({
        idempotencyKey: 'tax-guard-order',
        items: [{ menuItemId: '44444444-4444-4444-8444-444444444415', quantity: 1, customizationIds: [] }],
      });

    repo.settings.tax_configured = false;
    const invBlocked = await request(app)
      .post('/api/manager/invoices/generate')
      .set('Authorization', 'Bearer token-manager')
      .send({ tableSessionId: goodQr.body.session.id });
    expect(invBlocked.status).toBe(400);
    expect(invBlocked.body.error.code).toBe('BILLING_SETTINGS_INCOMPLETE');
  });

  it('Enforces 100% Pure Veg customer menu filtering and blocks non-veg/egg creation by owners', async () => {
    // Inject a legacy non_veg item into repository state to verify customer API filtering
    repo.menuItems.push({
      id: '44444444-4444-4444-8444-444444444499',
      restaurant_id: repo.restaurant.id,
      category_id: '33333333-3333-4333-8333-333333333301',
      kitchen_station_id: '22222222-2222-4222-8222-222222222201',
      name: 'Legacy Non-Veg Dish',
      description: 'Should not appear to customers',
      price_paise: 40000,
      dietary_type: 'non_veg',
      prep_time_minutes: 15,
      gst_rate_bps: 500,
      tax_category: 'RESTAURANT_FOOD',
      image_url: null,
      allergens: [],
      ingredients_summary: 'Legacy',
      spice_level: 'Medium',
      is_popular: false,
      is_available: true,
      price_version: 1,
      customizations: [],
    });

    const restRes = await request(app).get('/api/customer/restaurant');
    expect(restRes.status).toBe(200);
    const items = restRes.body.catalog.items as Array<{ id: string; dietary_type: string }>;
    expect(items.every((i) => i.dietary_type === 'veg')).toBe(true);
    expect(items.some((i) => i.id === '44444444-4444-4444-8444-444444444499')).toBe(false);

    const rejectCreate = await request(app)
      .post('/api/owner/menu')
      .set('Authorization', 'Bearer token-owner')
      .send({
        categoryId: '33333333-3333-4333-8333-333333333301',
        kitchenStationId: '22222222-2222-4222-8222-222222222201',
        name: 'Test Chicken Dish',
        description: 'Should be rejected',
        pricePaise: 35000,
        dietaryType: 'non_veg',
        prepTimeMinutes: 15,
        gstRateBps: 500,
      });
    expect(rejectCreate.status).toBe(400);
    expect(rejectCreate.body.error.code).toBe('PURE_VEG_ONLY');
  });

  it('Static Package Compliance: Zero online payment gateway dependencies installed', () => {
    const pkgPaths = [
      path.resolve(process.cwd(), '../../package.json'),
      path.resolve(process.cwd(), 'package.json'),
      path.resolve(process.cwd(), '../web/package.json'),
    ];
    for (const p of pkgPaths) {
      if (!fs.existsSync(p)) continue;
      const content = fs.readFileSync(p, 'utf8').toLowerCase();
      expect(content).not.toContain('razorpay');
      expect(content).not.toContain('stripe');
      expect(content).not.toContain('paypal');
    }
  });
});
