import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  Bell,
  CheckCircle2,
  Clock,
  Download,
  FileText,
  Minus,
  Plus,
  Receipt,
  Search,
  ShoppingBag,
  Sparkles,
  Trash2,
  UtensilsCrossed,
  X,
} from 'lucide-react';
import {
  calculateBillingBreakdown,
  COUNTER_PAYMENT_NOTICE,
  CUSTOMER_TRACKER_STAGES,
  formatCurrency,
  type BillingBreakdown,
  type MenuCustomization,
  type MenuItem,
  type PriceChangeDetail,
} from '@restaurant/shared';
import {
  ApiError,
  apiFetch,
  clearCustomerSessionToken,
  downloadProtectedPdf,
  getStoredCustomerSessionToken,
  storeCustomerSessionToken,
} from '../../lib/api';
import { supabase } from '../../lib/supabase';
import { playAlertTone, requestBrowserNotificationPermission, showBrowserNotification } from '../../lib/sound';
import type {
  CustomerBillResponse,
  CustomerRestaurantResponse,
  CustomerSessionInitResponse,
  OrderDto,
} from '../../types/api';
import { DietaryBadge } from '../../components/DietaryBadge';
import { StatusBadge } from '../../components/StatusBadge';
import { CustomizationModal } from '../../components/CustomizationModal';
import { AiConciergeDrawer } from '../../components/AiConciergeDrawer';
import { InvoicePreviewModal } from '../../components/InvoicePreviewModal';

interface CartEntry {
  cartKey: string;
  item: MenuItem;
  quantity: number;
  selectedCustomizations: MenuCustomization[];
  specialInstructions: string;
  expectedUnitPricePaise: number;
  expectedPriceVersion: number;
}

export function CustomerMenuPage() {
  const [searchParams] = useSearchParams();
  const queryClient = useQueryClient();

  const tableCode = (searchParams.get('table') || 'TABLE_01').toUpperCase();
  const qrToken = searchParams.get('qr') || undefined;

  const [sessionState, setSessionState] = useState<CustomerSessionInitResponse | null>(null);
  const [sessionError, setSessionError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<'menu' | 'tracker' | 'bill'>('menu');

  const [search, setSearch] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('ALL');
  const [dietaryFilter, setDietaryFilter] = useState<'ALL' | 'veg' | 'non_veg' | 'egg'>('ALL');
  const [sortBy, setSortBy] = useState<'popular' | 'price_asc' | 'price_desc' | 'prep_asc'>('popular');

  const [cart, setCart] = useState<CartEntry[]>([]);
  const [cartOpen, setCartOpen] = useState(false);
  const [orderNotes, setOrderNotes] = useState('');
  const [idempotencyKey, setIdempotencyKey] = useState(() => crypto.randomUUID());
  const [priceChangesAlert, setPriceChangesAlert] = useState<{
    changes: PriceChangeDetail[];
    updatedBreakdown?: BillingBreakdown;
  } | null>(null);

  const [customizingItem, setCustomizingItem] = useState<MenuItem | null>(null);
  const [aiOpen, setAiOpen] = useState(false);
  const [previewInvoice, setPreviewInvoice] = useState<CustomerBillResponse['billing']['invoices'][number] | null>(null);
  const [liveToast, setLiveToast] = useState<string | null>(null);

  // 1. Load Restaurant & Live Menu Catalog
  const restaurantQuery = useQuery({
    queryKey: ['customer-restaurant'],
    queryFn: () => apiFetch<CustomerRestaurantResponse>('/customer/restaurant'),
    staleTime: 30_000,
  });

  // 2. Initialize or Resume Secure Table Session
  useEffect(() => {
    let active = true;
    const init = async () => {
      setSessionError(null);
      try {
        const existingToken = getStoredCustomerSessionToken(tableCode);
        const res = await apiFetch<CustomerSessionInitResponse>('/customer/sessions/init', {
          method: 'POST',
          customerSessionToken: existingToken,
          body: { tableCode, qrToken },
        });
        if (!active) return;
        storeCustomerSessionToken(tableCode, res.sessionToken);
        setSessionState(res);
      } catch (err) {
        if (!active) return;
        clearCustomerSessionToken(tableCode);
        setSessionError(err instanceof Error ? err.message : 'Unable to verify table QR session');
      }
    };
    void init();
    return () => {
      active = false;
    };
  }, [tableCode, qrToken]);

  const sessionToken = sessionState?.sessionToken ?? null;

  // 3. Orders & Live Bill Queries (authenticated by x-customer-session)
  const ordersQuery = useQuery({
    queryKey: ['customer-orders', sessionState?.session.id],
    enabled: Boolean(sessionToken),
    queryFn: () =>
      apiFetch<{ orders: OrderDto[] }>('/customer/orders', {
        customerSessionToken: sessionToken,
      }),
    refetchInterval: 15_000,
  });

  const billQuery = useQuery({
    queryKey: ['customer-bill', sessionState?.session.id],
    enabled: Boolean(sessionToken),
    queryFn: () =>
      apiFetch<CustomerBillResponse>('/customer/bill', {
        customerSessionToken: sessionToken,
      }),
    refetchInterval: 20_000,
  });

  // 4. Real-time Synchronization (SSE + Supabase Realtime Broadcast + Reconnect sync)
  useEffect(() => {
    if (!sessionToken || !sessionState) return;
    const apiBase = (import.meta.env.VITE_API_BASE_URL as string | undefined) || '/api';
    const es = new EventSource(
      `${apiBase}/customer/stream?session_token=${encodeURIComponent(sessionToken)}`
    );

    const syncAll = (typeLabel?: string) => {
      void queryClient.invalidateQueries({ queryKey: ['customer-orders', sessionState.session.id] });
      void queryClient.invalidateQueries({ queryKey: ['customer-bill', sessionState.session.id] });
      void queryClient.invalidateQueries({ queryKey: ['customer-restaurant'] });
      if (typeLabel) {
        setLiveToast(typeLabel);
        playAlertTone('ready');
        showBrowserNotification('Order Update', typeLabel);
        setTimeout(() => setLiveToast(null), 5000);
      }
    };

    es.addEventListener('update', (ev) => {
      try {
        const parsed = JSON.parse((ev as MessageEvent).data) as { type: string };
        const friendly: Record<string, string> = {
          ORDER_CONFIRMED: 'Manager accepted your order!',
          SENT_TO_KITCHEN: 'Your order is now in the kitchen.',
          KITCHEN_TASK_UPDATED: 'Kitchen updated your dish preparation status.',
          BILL_GENERATED: 'Your final bill is ready at the counter.',
          PAYMENT_RECORDED: 'Counter payment confirmed. Thank you!',
        };
        syncAll(friendly[parsed.type]);
      } catch {
        syncAll();
      }
    });

    es.onopen = () => {
      // Catch up automatically after reconnect (Scenario 6)
      syncAll();
    };

    // Supabase Realtime Broadcast channel (for multi-instance Vercel serverless)
    const channel = supabase
      ?.channel(sessionState.session.realtimeTopic)
      .on('broadcast', { event: 'session_update' }, () => {
        syncAll('Live update received from restaurant.');
      })
      .subscribe();

    return () => {
      es.close();
      if (channel && supabase) void supabase.removeChannel(channel);
    };
  }, [sessionToken, sessionState, queryClient]);

  const currencySymbol = restaurantQuery.data?.restaurant.currency_symbol || '₹';
  const menuItems = restaurantQuery.data?.catalog.items ?? [];
  const categories = restaurantQuery.data?.catalog.categories ?? [];
  const serviceChargeBps = restaurantQuery.data?.settings.service_charge_bps ?? 0;

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = menuItems.filter((item) => {
      if (selectedCategory !== 'ALL' && item.category_id !== selectedCategory) return false;
      if (dietaryFilter !== 'ALL' && item.dietary_type !== dietaryFilter) return false;
      if (!q) return true;
      return (
        item.name.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q) ||
        (item.ingredients_summary ?? '').toLowerCase().includes(q)
      );
    });

    return [...list].sort((a, b) => {
      if (a.is_available !== b.is_available) return a.is_available ? -1 : 1;
      if (sortBy === 'price_asc') return a.price_paise - b.price_paise;
      if (sortBy === 'price_desc') return b.price_paise - a.price_paise;
      if (sortBy === 'prep_asc') return a.prep_time_minutes - b.prep_time_minutes;
      return Number(b.is_popular) - Number(a.is_popular);
    });
  }, [menuItems, selectedCategory, dietaryFilter, search, sortBy]);

  const cartBreakdown = useMemo(() => {
    return calculateBillingBreakdown({
      items: cart.map((c) => ({
        menuItemId: c.item.id,
        itemName: c.item.name,
        quantity: c.quantity,
        unitBasePricePaise: c.item.price_paise,
        customizationDeltaPaise: c.selectedCustomizations.reduce(
          (s, opt) => s + opt.price_delta_paise,
          0
        ),
        gstRateBps: c.item.gst_rate_bps,
        selectedCustomizations: c.selectedCustomizations.map((opt) => ({
          id: opt.id,
          group_name: opt.group_name,
          option_name: opt.option_name,
          price_delta_paise: opt.price_delta_paise,
        })),
      })),
      serviceChargeBps,
    });
  }, [cart, serviceChargeBps]);

  const addToCart = (payload: {
    item: MenuItem;
    quantity: number;
    selectedCustomizations: MenuCustomization[];
    specialInstructions: string;
  }) => {
    const custIds = payload.selectedCustomizations.map((c) => c.id).sort().join(',');
    const cartKey = `${payload.item.id}::${custIds}::${payload.specialInstructions}`;
    const delta = payload.selectedCustomizations.reduce((s, c) => s + c.price_delta_paise, 0);
    const unitTotal = payload.item.price_paise + delta;

    setCart((prev) => {
      const idx = prev.findIndex((p) => p.cartKey === cartKey);
      if (idx >= 0) {
        const copy = [...prev];
        copy[idx] = { ...copy[idx], quantity: copy[idx].quantity + payload.quantity };
        return copy;
      }
      return [
        ...prev,
        {
          cartKey,
          item: payload.item,
          quantity: payload.quantity,
          selectedCustomizations: payload.selectedCustomizations,
          specialInstructions: payload.specialInstructions,
          expectedUnitPricePaise: unitTotal,
          expectedPriceVersion: payload.item.price_version,
        },
      ];
    });
    setPriceChangesAlert(null);
    setIdempotencyKey(crypto.randomUUID());
    setCustomizingItem(null);
  };

  const placeOrderMutation = useMutation({
    mutationFn: async (acceptUpdatedPrices: boolean) => {
      if (!sessionToken) throw new Error('No active table session');
      return apiFetch<{ order: OrderDto; deduplicated: boolean }>('/customer/orders', {
        method: 'POST',
        customerSessionToken: sessionToken,
        body: {
          idempotencyKey,
          acceptUpdatedPrices,
          specialInstructions: orderNotes.trim() || undefined,
          items: cart.map((c) => ({
            menuItemId: c.item.id,
            quantity: c.quantity,
            customizationIds: c.selectedCustomizations.map((o) => o.id),
            specialInstructions: c.specialInstructions || undefined,
            expectedUnitPricePaise: c.expectedUnitPricePaise,
            expectedPriceVersion: c.expectedPriceVersion,
          })),
        },
      });
    },
    onSuccess: () => {
      setCart([]);
      setOrderNotes('');
      setCartOpen(false);
      setPriceChangesAlert(null);
      setIdempotencyKey(crypto.randomUUID());
      setActiveTab('tracker');
      void queryClient.invalidateQueries({ queryKey: ['customer-orders'] });
      void queryClient.invalidateQueries({ queryKey: ['customer-bill'] });
    },
    onError: (err) => {
      if (err instanceof ApiError && err.code === 'PRICE_OR_AVAILABILITY_CHANGED') {
        const details = err.details as {
          changes: PriceChangeDetail[];
          updatedBreakdown?: BillingBreakdown;
        };
        setPriceChangesAlert(details);
        void queryClient.invalidateQueries({ queryKey: ['customer-restaurant'] });
      }
    },
  });

  const requestBillMutation = useMutation({
    mutationFn: () =>
      apiFetch<{ ok: boolean; message: string }>('/customer/bill/request', {
        method: 'POST',
        customerSessionToken: sessionToken,
      }),
    onSuccess: () => {
      setLiveToast(COUNTER_PAYMENT_NOTICE);
      void queryClient.invalidateQueries({ queryKey: ['customer-bill'] });
    },
  });

  if (sessionError || restaurantQuery.isError) {
    const rawErr =
      sessionError ||
      (restaurantQuery.error instanceof Error
        ? restaurantQuery.error.message
        : 'Unable to load restaurant menu');
    const isNotConfigured =
      (restaurantQuery.error instanceof ApiError &&
        restaurantQuery.error.code === 'SERVICE_NOT_CONFIGURED') ||
      rawErr.toLowerCase().includes('supabase backend credentials');

    return (
      <div className="flex min-h-screen items-center justify-center bg-alabaster p-6">
        <div className="max-w-lg rounded-3xl border border-amber-200 bg-white p-8 text-center shadow-lg">
          <AlertTriangle className="mx-auto h-12 w-12 text-amber-600" />
          <h2 className="mt-4 font-display text-2xl font-bold text-stone-900">
            {isNotConfigured ? 'Supabase Database Setup Required' : 'Table QR Unavailable'}
          </h2>
          <p className="mt-2 text-sm text-stone-600">{rawErr}</p>
          {isNotConfigured && (
            <div className="mt-4 rounded-xl bg-amber-50 p-3.5 text-left text-xs text-amber-950">
              <p className="font-bold">To enable live menu & ordering for {tableCode}:</p>
              <ol className="mt-1.5 list-decimal space-y-1 pl-4">
                <li>Run the SQL files in <code>supabase/migrations/</code> and <code>supabase/seed.sql</code> in Supabase.</li>
                <li>Set <code>SUPABASE_URL</code>, <code>SUPABASE_ANON_KEY</code>, <code>SUPABASE_SERVICE_ROLE_KEY</code>, <code>VITE_SUPABASE_URL</code>, <code>VITE_SUPABASE_ANON_KEY</code>, and <code>SESSION_HMAC_SECRET</code> in Vercel Environment Variables and redeploy.</li>
              </ol>
            </div>
          )}
          <a
            href="/"
            className="mt-5 inline-flex items-center justify-center rounded-xl bg-stone-900 px-5 py-2.5 text-xs font-bold text-white hover:bg-stone-800"
          >
            Back to Table QR Directory
          </a>
        </div>
      </div>
    );
  }

  const orders = ordersQuery.data?.orders ?? [];
  const billing = billQuery.data?.billing;

  return (
    <div className="min-h-screen bg-alabaster pb-28 text-espresso">
      {/* Sticky Brand Header */}
      <header className="sticky top-0 z-30 border-b border-stone-200/80 bg-white/95 backdrop-blur-md">
        <div className="mx-auto flex max-w-4xl items-center justify-between px-4 py-3">
          <div className="flex items-center gap-3">
            {restaurantQuery.data?.restaurant.logo_url ? (
              <img
                src={restaurantQuery.data.restaurant.logo_url}
                alt={restaurantQuery.data.restaurant.name}
                className="h-10 w-10 rounded-xl object-cover shadow-sm"
              />
            ) : (
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-ember-600 text-white">
                <UtensilsCrossed className="h-5 w-5" />
              </div>
            )}
            <div>
              <h1 className="font-display text-base font-bold leading-tight text-stone-900 sm:text-lg">
                {restaurantQuery.data?.restaurant.name || 'Loading Menu...'}
              </h1>
              <div className="flex items-center gap-2 text-xs text-stone-500">
                <span className="rounded-md bg-ember-50 px-2 py-0.5 font-mono font-bold text-ember-700">
                  Table {sessionState?.session.tableNumber || tableCode}
                </span>
                {sessionState && (
                  <span className="hidden font-mono text-[11px] sm:inline">
                    {sessionState.session.sessionCode}
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void requestBrowserNotificationPermission()}
              title="Enable order status alerts"
              className="rounded-xl border border-stone-200 p-2 text-stone-600 hover:bg-stone-50"
            >
              <Bell className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => setAiOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-stone-900 px-3 py-2 text-xs font-bold text-white shadow-sm hover:bg-stone-800"
            >
              <Sparkles className="h-3.5 w-3.5 text-amber-300" /> Ask Chef AI
            </button>
          </div>
        </div>

        {/* Navigation Tabs */}
        <div className="mx-auto grid max-w-4xl grid-cols-3 border-t border-stone-100 bg-white px-2">
          {[
            { id: 'menu', label: 'Menu', icon: UtensilsCrossed },
            { id: 'tracker', label: `Order Status (${orders.length})`, icon: Clock },
            { id: 'bill', label: 'Bill & Receipt', icon: Receipt },
          ].map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id as typeof activeTab)}
                className={`flex items-center justify-center gap-1.5 border-b-2 py-3 text-xs font-bold transition sm:text-sm ${
                  active
                    ? 'border-ember-600 text-ember-700'
                    : 'border-transparent text-stone-500 hover:text-stone-900'
                }`}
              >
                <tab.icon className="h-4 w-4" />
                {tab.label}
              </button>
            );
          })}
        </div>
      </header>

      {liveToast && (
        <div className="mx-auto mt-3 max-w-4xl px-4">
          <div className="flex items-center justify-between rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-semibold text-emerald-900 shadow-sm">
            <span className="flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 text-emerald-600" /> {liveToast}
            </span>
            <button type="button" onClick={() => setLiveToast(null)}>
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

      <main className="mx-auto max-w-4xl px-4 pt-4">
        {/* ==================== TAB 1: DIGITAL MENU ==================== */}
        {activeTab === 'menu' && (
          <div className="space-y-4">
            {/* Search & Filters */}
            <div className="flex flex-col gap-2.5 sm:flex-row">
              <div className="relative flex-1">
                <Search className="absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-400" />
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search biryani, pizza, paneer, drinks..."
                  className="w-full rounded-xl border border-stone-200 bg-white py-2.5 pl-10 pr-4 text-sm focus:border-ember-500 focus:outline-none"
                />
              </div>

              <div className="flex items-center gap-2">
                <select
                  value={dietaryFilter}
                  onChange={(e) => setDietaryFilter(e.target.value as typeof dietaryFilter)}
                  className="rounded-xl border border-stone-200 bg-white px-3 py-2.5 text-xs font-semibold text-stone-700"
                >
                  <option value="ALL">All Dietary</option>
                  <option value="veg">Veg Only</option>
                  <option value="non_veg">Non-Veg Only</option>
                  <option value="egg">Egg</option>
                </select>

                <select
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
                  className="rounded-xl border border-stone-200 bg-white px-3 py-2.5 text-xs font-semibold text-stone-700"
                >
                  <option value="popular">Popular First</option>
                  <option value="price_asc">Price: Low → High</option>
                  <option value="price_desc">Price: High → Low</option>
                  <option value="prep_asc">Fastest Prep</option>
                </select>
              </div>
            </div>

            {/* Category Strip */}
            <div className="flex gap-2 overflow-x-auto pb-1">
              <button
                type="button"
                onClick={() => setSelectedCategory('ALL')}
                className={`whitespace-nowrap rounded-full px-4 py-1.5 text-xs font-bold transition ${
                  selectedCategory === 'ALL'
                    ? 'bg-stone-900 text-white'
                    : 'border border-stone-200 bg-white text-stone-700 hover:bg-stone-50'
                }`}
              >
                All Categories
              </button>
              {categories.map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setSelectedCategory(cat.id)}
                  className={`whitespace-nowrap rounded-full px-4 py-1.5 text-xs font-bold transition ${
                    selectedCategory === cat.id
                      ? 'bg-ember-600 text-white shadow-sm'
                      : 'border border-stone-200 bg-white text-stone-700 hover:bg-stone-50'
                  }`}
                >
                  {cat.name}
                </button>
              ))}
            </div>

            {/* Menu Grid */}
            {restaurantQuery.isLoading ? (
              <div className="grid gap-4 sm:grid-cols-2">
                {Array.from({ length: 6 }).map((_, idx) => (
                  <div key={idx} className="h-40 animate-pulse rounded-2xl bg-stone-200/70" />
                ))}
              </div>
            ) : (
              <div className="grid gap-4 sm:grid-cols-2">
                {filteredItems.map((item) => (
                  <article
                    key={item.id}
                    className={`flex gap-3.5 rounded-2xl border bg-white p-3.5 shadow-sm transition ${
                      item.is_available
                        ? 'border-stone-200/90 hover:border-ember-300'
                        : 'border-stone-200 opacity-60'
                    }`}
                  >
                    <div className="min-w-0 flex-1 flex flex-col justify-between">
                      <div>
                        <div className="flex items-center gap-2">
                          <DietaryBadge type={item.dietary_type} />
                          {item.is_popular && (
                            <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold uppercase text-amber-800">
                              Bestseller
                            </span>
                          )}
                          <span className="text-[11px] text-stone-400">
                            • {item.prep_time_minutes}m
                          </span>
                        </div>
                        <h3 className="mt-1.5 font-display text-base font-bold text-stone-900">
                          {item.name}
                        </h3>
                        <p className="mt-1 line-clamp-2 text-xs text-stone-600">{item.description}</p>
                      </div>

                      <div className="mt-3 flex items-center justify-between">
                        <span className="font-mono text-sm font-bold text-stone-900">
                          {formatCurrency(item.price_paise, currencySymbol)}
                        </span>

                        {item.is_available ? (
                          <button
                            type="button"
                            onClick={() => setCustomizingItem(item)}
                            className="inline-flex items-center gap-1 rounded-xl border border-ember-600 bg-ember-50 px-3.5 py-1.5 text-xs font-bold text-ember-700 hover:bg-ember-600 hover:text-white"
                          >
                            <Plus className="h-3.5 w-3.5" /> Add
                          </button>
                        ) : (
                          <span className="rounded-lg bg-stone-200 px-2.5 py-1 text-[11px] font-bold text-stone-600">
                            Unavailable
                          </span>
                        )}
                      </div>
                    </div>

                    {item.image_url && (
                      <img
                        src={item.image_url}
                        alt={item.name}
                        loading="lazy"
                        className="h-28 w-28 shrink-0 rounded-xl object-cover"
                      />
                    )}
                  </article>
                ))}
              </div>
            )}
          </div>
        )}

        {/* ==================== TAB 2: 10-STAGE LIVE ORDER TRACKER ==================== */}
        {activeTab === 'tracker' && (
          <div className="space-y-4">
            {orders.length === 0 ? (
              <div className="rounded-3xl border border-stone-200 bg-white p-10 text-center">
                <Clock className="mx-auto h-10 w-10 text-stone-300" />
                <h3 className="mt-3 font-display text-lg font-bold text-stone-900">
                  No orders placed yet
                </h3>
                <p className="mt-1 text-sm text-stone-500">
                  Select dishes from the menu to start tracking your kitchen progress live.
                </p>
              </div>
            ) : (
              orders.map((order) => {
                const currentStageIndex = CUSTOMER_TRACKER_STAGES.findIndex(
                  (s) => s.key === order.trackerStage
                );
                const isCancelledOrRejected =
                  order.status === 'CANCELLED' || order.status === 'REJECTED';

                return (
                  <div
                    key={order.id}
                    className="rounded-2xl border border-stone-200 bg-white p-5 shadow-sm"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-100 pb-3">
                      <div>
                        <span className="font-mono text-sm font-bold text-stone-900">
                          {order.order_number}
                        </span>
                        <p className="text-xs text-stone-500">
                          Placed at {new Date(order.placed_at).toLocaleTimeString()} • Est.{' '}
                          {order.estimated_prep_minutes} mins
                        </p>
                      </div>
                      <StatusBadge status={order.status} />
                    </div>

                    {isCancelledOrRejected ? (
                      <div className="mt-4 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-900">
                        <strong>Reason:</strong>{' '}
                        {order.rejection_reason || order.cancellation_reason || 'Cancelled by staff'}
                      </div>
                    ) : (
                      <div className="mt-4 grid gap-2 sm:grid-cols-2">
                        {CUSTOMER_TRACKER_STAGES.map((stage, idx) => {
                          const completed = idx <= currentStageIndex;
                          const current = idx === currentStageIndex;
                          return (
                            <div
                              key={stage.key}
                              className={`flex items-start gap-2.5 rounded-xl px-3 py-2 text-xs ${
                                current
                                  ? 'border border-ember-300 bg-ember-50 text-ember-950'
                                  : completed
                                    ? 'bg-emerald-50/70 text-emerald-900'
                                    : 'bg-stone-50 text-stone-400'
                              }`}
                            >
                              <span
                                className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[10px] font-bold ${
                                  completed
                                    ? 'bg-emerald-600 text-white'
                                    : 'bg-stone-200 text-stone-500'
                                }`}
                              >
                                {stage.step}
                              </span>
                              <div>
                                <div className="font-bold">{stage.label}</div>
                                {current && <div className="text-[11px] opacity-85">{stage.description}</div>}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {/* Item-level station kitchen statuses */}
                    <div className="mt-4 space-y-2 border-t border-stone-100 pt-3">
                      {order.items.map((item) => (
                        <div
                          key={item.id}
                          className="flex items-center justify-between text-xs text-stone-700"
                        >
                          <span>
                            <strong className="font-mono">{item.quantity}×</strong> {item.item_name}
                            {item.station_name && (
                              <span className="ml-1.5 text-stone-400">({item.station_name})</span>
                            )}
                          </span>
                          {item.kitchen_status && <StatusBadge status={item.kitchen_status} />}
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        )}

        {/* ==================== TAB 3: DIGITAL BILL & COUNTER SETTLEMENT ==================== */}
        {activeTab === 'bill' && (
          <div className="space-y-4">
            {/* Mandatory Counter-Only Payment Notice */}
            <div className="rounded-2xl border-2 border-amber-300 bg-amber-50 p-4 text-center shadow-sm">
              <p className="text-sm font-bold text-amber-950">{COUNTER_PAYMENT_NOTICE}</p>
              <p className="mt-1 text-xs text-amber-800">
                Cash, UPI, Google Pay, and PhonePe are accepted directly at our restaurant counter.
              </p>
            </div>

            {/* Unbilled Running Tab */}
            {billing && billing.unbilledRunningBreakdown.items.length > 0 && (
              <div className="rounded-2xl border border-stone-200 bg-white p-5 shadow-sm">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-100 pb-3">
                  <div>
                    <h3 className="font-display text-lg font-bold text-stone-900">
                      Running Table Bill
                    </h3>
                    <p className="text-xs text-stone-500">
                      Updates automatically whenever you place additional orders
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={requestBillMutation.isPending}
                    onClick={() => requestBillMutation.mutate()}
                    className="rounded-xl bg-stone-900 px-4 py-2 text-xs font-bold text-white hover:bg-stone-800 disabled:opacity-50"
                  >
                    {requestBillMutation.isPending ? 'Notifying...' : 'Request Final Bill'}
                  </button>
                </div>

                <div className="mt-3 divide-y divide-stone-100 text-sm">
                  {billing.unbilledRunningBreakdown.items.map((line, i) => (
                    <div key={i} className="flex justify-between py-2">
                      <div>
                        <span className="font-medium text-stone-900">
                          {line.quantity}× {line.itemName}
                        </span>
                        <p className="text-[11px] text-stone-400">
                          {formatCurrency(line.unitTotalPaise, currencySymbol)} each • GST{' '}
                          {(line.gstRateBps / 100).toFixed(1)}%
                        </p>
                      </div>
                      <span className="font-mono font-semibold text-stone-900">
                        {formatCurrency(line.lineSubtotalPaise, currencySymbol)}
                      </span>
                    </div>
                  ))}
                </div>

                <div className="mt-3 space-y-1 border-t border-stone-200 pt-3 text-xs">
                  <div className="flex justify-between text-stone-600">
                    <span>Subtotal</span>
                    <span className="font-mono">
                      {formatCurrency(billing.unbilledRunningBreakdown.subtotalPaise, currencySymbol)}
                    </span>
                  </div>
                  <div className="flex justify-between text-stone-600">
                    <span>CGST + SGST</span>
                    <span className="font-mono">
                      {formatCurrency(billing.unbilledRunningBreakdown.totalTaxPaise, currencySymbol)}
                    </span>
                  </div>
                  {billing.unbilledRunningBreakdown.serviceChargePaise > 0 && (
                    <div className="flex justify-between text-stone-600">
                      <span>Service Charge</span>
                      <span className="font-mono">
                        {formatCurrency(
                          billing.unbilledRunningBreakdown.serviceChargePaise,
                          currencySymbol
                        )}
                      </span>
                    </div>
                  )}
                  <div className="flex justify-between pt-2 text-base font-bold text-stone-900">
                    <span>Estimated Payable at Counter</span>
                    <span className="font-mono">
                      {formatCurrency(
                        billing.unbilledRunningBreakdown.grandTotalPaise,
                        currencySymbol
                      )}
                    </span>
                  </div>
                </div>
              </div>
            )}

            {/* Generated Final Invoices */}
            {billing?.invoices.map((inv) => (
              <div
                key={inv.id}
                className="rounded-2xl border border-stone-200 bg-white p-5 shadow-sm"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-sm font-bold text-stone-900">
                        {inv.invoice_number}
                      </span>
                      <StatusBadge status={inv.payment_status} />
                    </div>
                    <p className="mt-0.5 text-xs text-stone-500">
                      Grand Total:{' '}
                      <strong className="font-mono text-stone-900">
                        {formatCurrency(inv.grand_total_paise, currencySymbol)}
                      </strong>{' '}
                      • Balance:{' '}
                      <strong className="font-mono text-ember-700">
                        {formatCurrency(inv.balance_paise, currencySymbol)}
                      </strong>
                    </p>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setPreviewInvoice(inv)}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-stone-300 px-3 py-2 text-xs font-bold text-stone-800 hover:bg-stone-50"
                    >
                      <FileText className="h-3.5 w-3.5" /> View Bill
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        void downloadProtectedPdf(
                          `/customer/invoices/${inv.id}/pdf`,
                          `${inv.invoice_number}.pdf`,
                          { customerSessionToken: sessionToken }
                        )
                      }
                      className="inline-flex items-center gap-1.5 rounded-xl bg-ember-600 px-3 py-2 text-xs font-bold text-white hover:bg-ember-700"
                    >
                      <Download className="h-3.5 w-3.5" /> Download PDF
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </main>

      {/* Sticky Bottom Cart Bar */}
      {cart.length > 0 && (
        <div className="fixed bottom-4 left-0 right-0 z-40 mx-auto max-w-4xl px-4">
          <button
            type="button"
            onClick={() => setCartOpen(true)}
            className="flex w-full items-center justify-between rounded-2xl bg-stone-900 px-5 py-3.5 text-white shadow-2xl transition hover:bg-stone-800"
          >
            <div className="flex items-center gap-3">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-ember-600 font-mono text-sm font-bold">
                {cartBreakdown.totalQuantity}
              </div>
              <div className="text-left">
                <p className="text-sm font-bold">Review Order Summary</p>
                <p className="text-xs text-stone-300">
                  Incl. taxes {formatCurrency(cartBreakdown.totalTaxPaise, currencySymbol)}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2 font-mono text-base font-bold">
              {formatCurrency(cartBreakdown.grandTotalPaise, currencySymbol)}
              <ShoppingBag className="h-5 w-5 text-ember-400" />
            </div>
          </button>
        </div>
      )}

      {/* Cart & Checkout Summary Drawer */}
      {cartOpen && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 backdrop-blur-sm sm:items-center sm:p-4">
          <div className="max-h-[90vh] w-full max-w-lg overflow-hidden rounded-t-3xl bg-white shadow-2xl sm:rounded-3xl">
            <div className="flex items-center justify-between border-b border-stone-100 px-5 py-4">
              <h3 className="font-display text-lg font-bold text-stone-900">
                Order Summary • Table {sessionState?.session.tableNumber || tableCode}
              </h3>
              <button
                type="button"
                onClick={() => setCartOpen(false)}
                className="rounded-full p-2 text-stone-500 hover:bg-stone-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="max-h-[55vh] space-y-3 overflow-y-auto p-5">
              {priceChangesAlert && (
                <div className="rounded-2xl border border-amber-300 bg-amber-50 p-4 text-xs text-amber-950">
                  <p className="font-bold">Menu prices updated while in your cart:</p>
                  <ul className="mt-1.5 list-disc space-y-1 pl-4">
                    {priceChangesAlert.changes.map((c, idx) => (
                      <li key={idx}>
                        {c.itemName}:{' '}
                        {c.expectedUnitTotalPaise !== undefined &&
                        c.currentUnitTotalPaise !== undefined
                          ? `${formatCurrency(c.expectedUnitTotalPaise, currencySymbol)} → ${formatCurrency(c.currentUnitTotalPaise, currencySymbol)}`
                          : c.reason}
                      </li>
                    ))}
                  </ul>
                  <button
                    type="button"
                    onClick={() => placeOrderMutation.mutate(true)}
                    className="mt-3 w-full rounded-xl bg-amber-700 px-4 py-2 font-bold text-white hover:bg-amber-800"
                  >
                    Accept Updated Total & Place Order
                  </button>
                </div>
              )}

              {placeOrderMutation.error &&
                !(
                  placeOrderMutation.error instanceof ApiError &&
                  placeOrderMutation.error.code === 'PRICE_OR_AVAILABILITY_CHANGED'
                ) && (
                  <div className="rounded-xl bg-rose-50 p-3 text-xs font-semibold text-rose-800">
                    {placeOrderMutation.error instanceof Error
                      ? placeOrderMutation.error.message
                      : 'Unable to place order'}
                  </div>
                )}

              {cart.map((entry) => (
                <div
                  key={entry.cartKey}
                  className="flex items-start justify-between gap-3 rounded-xl border border-stone-200 p-3"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <DietaryBadge type={entry.item.dietary_type} />
                      <p className="truncate text-sm font-bold text-stone-900">{entry.item.name}</p>
                    </div>
                    {entry.selectedCustomizations.length > 0 && (
                      <p className="mt-0.5 text-xs text-stone-500">
                        {entry.selectedCustomizations.map((c) => c.option_name).join(', ')}
                      </p>
                    )}
                    {entry.specialInstructions && (
                      <p className="mt-0.5 text-xs italic text-stone-500">
                        “{entry.specialInstructions}”
                      </p>
                    )}
                    <p className="mt-1 font-mono text-xs font-semibold text-stone-700">
                      {formatCurrency(entry.expectedUnitPricePaise * entry.quantity, currencySymbol)}
                    </p>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        setCart((prev) =>
                          prev
                            .map((p) =>
                              p.cartKey === entry.cartKey ? { ...p, quantity: p.quantity - 1 } : p
                            )
                            .filter((p) => p.quantity > 0)
                        )
                      }
                      className="rounded-lg border border-stone-200 p-1.5 hover:bg-stone-100"
                    >
                      <Minus className="h-3.5 w-3.5" />
                    </button>
                    <span className="w-6 text-center font-mono text-xs font-bold">
                      {entry.quantity}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setCart((prev) =>
                          prev.map((p) =>
                            p.cartKey === entry.cartKey ? { ...p, quantity: p.quantity + 1 } : p
                          )
                        )
                      }
                      className="rounded-lg border border-stone-200 p-1.5 hover:bg-stone-100"
                    >
                      <Plus className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setCart((prev) => prev.filter((p) => p.cartKey !== entry.cartKey))
                      }
                      className="ml-1 rounded-lg p-1.5 text-rose-600 hover:bg-rose-50"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))}

              <textarea
                value={orderNotes}
                onChange={(e) => setOrderNotes(e.target.value)}
                placeholder="Table-level note (e.g. serve starters first)..."
                rows={2}
                className="w-full rounded-xl border border-stone-200 px-3.5 py-2 text-xs focus:border-ember-500 focus:outline-none"
              />

              <div className="space-y-1.5 rounded-xl bg-stone-50 p-3.5 text-xs">
                <div className="flex justify-between text-stone-600">
                  <span>Subtotal</span>
                  <span className="font-mono">
                    {formatCurrency(cartBreakdown.subtotalPaise, currencySymbol)}
                  </span>
                </div>
                <div className="flex justify-between text-stone-600">
                  <span>CGST + SGST</span>
                  <span className="font-mono">
                    {formatCurrency(cartBreakdown.totalTaxPaise, currencySymbol)}
                  </span>
                </div>
                {cartBreakdown.serviceChargePaise > 0 && (
                  <div className="flex justify-between text-stone-600">
                    <span>Service Charge</span>
                    <span className="font-mono">
                      {formatCurrency(cartBreakdown.serviceChargePaise, currencySymbol)}
                    </span>
                  </div>
                )}
                <div className="flex justify-between border-t border-stone-200 pt-2 text-sm font-bold text-stone-900">
                  <span>Order Total (Payable at Counter)</span>
                  <span className="font-mono">
                    {formatCurrency(cartBreakdown.grandTotalPaise, currencySymbol)}
                  </span>
                </div>
              </div>
            </div>

            <div className="border-t border-stone-100 p-4">
              <button
                type="button"
                disabled={placeOrderMutation.isPending}
                onClick={() => placeOrderMutation.mutate(false)}
                className="w-full rounded-xl bg-ember-600 py-3.5 text-sm font-bold text-white shadow-md hover:bg-ember-700 disabled:opacity-60"
              >
                {placeOrderMutation.isPending
                  ? 'Sending Order to Manager...'
                  : `Place Order • ${formatCurrency(cartBreakdown.grandTotalPaise, currencySymbol)}`}
              </button>
            </div>
          </div>
        </div>
      )}

      {customizingItem && (
        <CustomizationModal
          item={customizingItem}
          currencySymbol={currencySymbol}
          onClose={() => setCustomizingItem(null)}
          onConfirm={addToCart}
        />
      )}

      {sessionToken && (
        <AiConciergeDrawer
          open={aiOpen}
          sessionToken={sessionToken}
          currencySymbol={currencySymbol}
          menuItems={menuItems}
          onClose={() => setAiOpen(false)}
          onSelectDish={(item) => {
            setAiOpen(false);
            setCustomizingItem(item);
          }}
        />
      )}

      {previewInvoice && (
        <InvoicePreviewModal
          invoice={previewInvoice}
          onClose={() => setPreviewInvoice(null)}
          onDownloadPdf={() =>
            void downloadProtectedPdf(
              `/customer/invoices/${previewInvoice.id}/pdf`,
              `${previewInvoice.invoice_number}.pdf`,
              { customerSessionToken: sessionToken }
            )
          }
        />
      )}
    </div>
  );
}
