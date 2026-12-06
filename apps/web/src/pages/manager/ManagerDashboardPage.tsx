import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertCircle,
  Banknote,
  Bell,
  Check,
  ChefHat,
  ClipboardCheck,
  Download,
  Edit3,
  FileText,
  LogOut,
  Plus,
  Receipt,
  Send,
  TrendingUp,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  COUNTER_PAYMENT_METHODS,
  formatCurrency,
  ORDER_EDITABLE_STATUSES,
  ROLE_PERMISSIONS,
  type CounterPaymentMethod,
  type MenuItem,
} from '@restaurant/shared';
import { apiFetch, downloadProtectedPdf } from '../../lib/api';
import { useStaffSession } from '../../lib/useStaffSession';
import { supabase } from '../../lib/supabase';
import { playAlertTone, requestBrowserNotificationPermission, showBrowserNotification } from '../../lib/sound';
import type {
  InvoiceDto,
  OrderDto,
  TableWithSessionDto,
} from '../../types/api';
import { StatusBadge } from '../../components/StatusBadge';
import { InvoicePreviewModal } from '../../components/InvoicePreviewModal';

export function ManagerDashboardPage() {
  const queryClient = useQueryClient();
  const { staff, token, loading, forbidden, signOut } = useStaffSession(
    ROLE_PERMISSIONS.MANAGE_ORDERS
  );

  const [tab, setTab] = useState<'orders' | 'tables' | 'payments'>('orders');
  const [orderFilter, setOrderFilter] = useState<string>('ALL');
  const [invoiceFilter, setInvoiceFilter] = useState<string>('ALL');
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [alertBanner, setAlertBanner] = useState<string | null>(null);

  // Modals
  const [rejectModalOrder, setRejectModalOrder] = useState<{
    order: OrderDto;
    mode: 'reject' | 'cancel';
  } | null>(null);
  const [reasonText, setReasonText] = useState('');

  const [editingOrder, setEditingOrder] = useState<OrderDto | null>(null);
  const [editQuantities, setEditQuantities] = useState<Record<string, number>>({});
  const [editReason, setEditReason] = useState('');

  const [generateBillSession, setGenerateBillSession] = useState<TableWithSessionDto | null>(null);
  const [discountType, setDiscountType] = useState<'PERCENT' | 'FLAT'>('PERCENT');
  const [discountValue, setDiscountValue] = useState('');
  const [discountReason, setDiscountReason] = useState('');

  const [paymentModalInv, setPaymentModalInv] = useState<InvoiceDto | null>(null);
  const [payAmountRupees, setPayAmountRupees] = useState('');
  const [payMethod, setPayMethod] = useState<CounterPaymentMethod>('CASH');
  const [payMethodLabel, setPayMethodLabel] = useState('');
  const [payReference, setPayReference] = useState('');
  const [payNotes, setPayNotes] = useState('');
  const [payIdemKey, setPayIdemKey] = useState(() => crypto.randomUUID());

  const [previewInvoice, setPreviewInvoice] = useState<InvoiceDto | null>(null);

  const overviewQuery = useQuery({
    queryKey: ['manager-overview'],
    enabled: Boolean(staff && !forbidden),
    queryFn: () =>
      apiFetch<{
        stats: {
          todaySalesPaise: number;
          todayOrders: number;
          activeOrders: number;
          pendingApprovalOrders: number;
          completedOrders: number;
          cancelledOrders: number;
          unpaidBills: number;
          partiallyPaidBills: number;
          paidBills: number;
          occupiedTables: number;
          availableTables: number;
        };
      }>('/manager/overview', { useStaffAuth: true }),
    refetchInterval: 10_000,
  });

  const ordersQuery = useQuery({
    queryKey: ['manager-orders', orderFilter],
    enabled: Boolean(staff && !forbidden),
    queryFn: () =>
      apiFetch<{ orders: OrderDto[]; total: number }>(
        `/manager/orders?status=${encodeURIComponent(orderFilter)}`,
        { useStaffAuth: true }
      ),
    refetchInterval: 8_000,
  });

  const tablesQuery = useQuery({
    queryKey: ['manager-tables'],
    enabled: Boolean(staff && !forbidden),
    queryFn: () => apiFetch<{ tables: TableWithSessionDto[] }>('/manager/tables', { useStaffAuth: true }),
    refetchInterval: 10_000,
  });

  const invoicesQuery = useQuery({
    queryKey: ['manager-invoices', invoiceFilter],
    enabled: Boolean(staff && !forbidden),
    queryFn: () =>
      apiFetch<{ invoices: InvoiceDto[] }>(
        `/manager/invoices?paymentStatus=${encodeURIComponent(invoiceFilter)}`,
        { useStaffAuth: true }
      ),
    refetchInterval: 12_000,
  });

  const menuQuery = useQuery({
    queryKey: ['manager-menu-ref'],
    enabled: Boolean(staff && !forbidden),
    queryFn: () =>
      apiFetch<{ catalog: { items: MenuItem[] } }>('/owner/menu', { useStaffAuth: true }),
  });

  // Real-time order & notification alerts
  useEffect(() => {
    if (!staff || !token || forbidden) return;
    const apiBase = (import.meta.env.VITE_API_BASE_URL as string | undefined) || '/api';
    const es = new EventSource(`${apiBase}/manager/stream?access_token=${encodeURIComponent(token)}`);

    const refreshAll = (notice?: string) => {
      void queryClient.invalidateQueries({ queryKey: ['manager-overview'] });
      void queryClient.invalidateQueries({ queryKey: ['manager-orders'] });
      void queryClient.invalidateQueries({ queryKey: ['manager-tables'] });
      void queryClient.invalidateQueries({ queryKey: ['manager-invoices'] });
      if (notice) {
        setAlertBanner(notice);
        if (soundEnabled) playAlertTone('new_order');
        showBrowserNotification('Restaurant Floor Alert', notice);
        setTimeout(() => setAlertBanner(null), 6000);
      }
    };

    es.addEventListener('update', (ev) => {
      try {
        const payload = JSON.parse((ev as MessageEvent).data) as { type: string; data?: { orderNumber?: string; message?: string } };
        if (payload.type === 'ORDER_PLACED') refreshAll(`New customer order ${payload.data?.orderNumber || ''} received!`);
        else if (payload.type === 'BILL_REQUESTED') refreshAll('A table requested their final bill!');
        else if (payload.type === 'KITCHEN_ALERT') refreshAll(payload.data?.message || 'Kitchen alert received');
        else refreshAll();
      } catch {
        refreshAll();
      }
    });

    const channel = supabase
      ?.channel('manager-realtime')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'orders' }, () => refreshAll())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'invoices' }, () => refreshAll())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'restaurant_tables' }, () => refreshAll())
      .subscribe();

    return () => {
      es.close();
      if (channel && supabase) void supabase.removeChannel(channel);
    };
  }, [staff, token, forbidden, soundEnabled, queryClient]);

  const invalidateAll = () => {
    void queryClient.invalidateQueries({ queryKey: ['manager-overview'] });
    void queryClient.invalidateQueries({ queryKey: ['manager-orders'] });
    void queryClient.invalidateQueries({ queryKey: ['manager-tables'] });
    void queryClient.invalidateQueries({ queryKey: ['manager-invoices'] });
  };

  const acceptMutation = useMutation({
    mutationFn: (orderId: string) =>
      apiFetch(`/manager/orders/${orderId}/accept`, { method: 'POST', useStaffAuth: true }),
    onSuccess: invalidateAll,
  });

  const sendKitchenMutation = useMutation({
    mutationFn: (orderId: string) =>
      apiFetch(`/manager/orders/${orderId}/send-to-kitchen`, { method: 'POST', useStaffAuth: true }),
    onSuccess: invalidateAll,
  });

  const rejectOrCancelMutation = useMutation({
    mutationFn: ({ orderId, mode, reason }: { orderId: string; mode: 'reject' | 'cancel'; reason: string }) =>
      apiFetch(`/manager/orders/${orderId}/${mode}`, {
        method: 'POST',
        useStaffAuth: true,
        body: { reason },
      }),
    onSuccess: () => {
      setRejectModalOrder(null);
      setReasonText('');
      invalidateAll();
    },
  });

  const editOrderMutation = useMutation({
    mutationFn: () => {
      if (!editingOrder) throw new Error('No order');
      const items = editingOrder.items
        .map((i) => ({
          menuItemId: i.menu_item_id,
          quantity: editQuantities[i.id] ?? i.quantity,
          customizationIds: i.selected_customizations.map((c) => c.id),
          specialInstructions: i.special_instructions || undefined,
        }))
        .filter((i) => i.quantity > 0);
      return apiFetch(`/manager/orders/${editingOrder.id}`, {
        method: 'PATCH',
        useStaffAuth: true,
        body: { items, editReason },
      });
    },
    onSuccess: () => {
      setEditingOrder(null);
      setEditReason('');
      invalidateAll();
    },
  });

  const generateInvoiceMutation = useMutation({
    mutationFn: () => {
      if (!generateBillSession?.activeSession) throw new Error('No active session');
      const numericDiscount = Number(discountValue);
      return apiFetch<{ invoice: InvoiceDto }>('/manager/invoices/generate', {
        method: 'POST',
        useStaffAuth: true,
        body: {
          tableSessionId: generateBillSession.activeSession.id,
          ...(numericDiscount > 0
            ? {
                discountType,
                discountValue:
                  discountType === 'FLAT' ? Math.round(numericDiscount * 100) : numericDiscount,
                discountReason: discountReason.trim() || 'Manager Discount',
              }
            : {}),
        },
      });
    },
    onSuccess: (res) => {
      setGenerateBillSession(null);
      setDiscountValue('');
      setDiscountReason('');
      setTab('payments');
      setPreviewInvoice(res.invoice);
      invalidateAll();
    },
  });

  const recordPaymentMutation = useMutation({
    mutationFn: () => {
      if (!paymentModalInv) throw new Error('No invoice');
      const paise = Math.round(Number(payAmountRupees) * 100);
      return apiFetch<{ invoice: InvoiceDto }>('/manager/payments', {
        method: 'POST',
        useStaffAuth: true,
        body: {
          invoiceId: paymentModalInv.id,
          idempotencyKey: payIdemKey,
          amountPaise: paise,
          paymentMethod: payMethod,
          methodLabel: payMethod === 'OTHER' ? payMethodLabel.trim() || 'Counter' : undefined,
          referenceNote: payReference.trim() || undefined,
          notes: payNotes.trim() || undefined,
        },
      });
    },
    onSuccess: () => {
      setPaymentModalInv(null);
      setPayAmountRupees('');
      setPayReference('');
      setPayNotes('');
      setPayIdemKey(crypto.randomUUID());
      invalidateAll();
    },
  });

  const closeTableMutation = useMutation({
    mutationFn: (sessionId: string) =>
      apiFetch(`/manager/tables/${sessionId}/close`, {
        method: 'POST',
        useStaffAuth: true,
        body: {},
      }),
    onSuccess: invalidateAll,
  });

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 text-slate-600">
        Loading Manager Console...
      </div>
    );
  }

  if (forbidden) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 p-6">
        <div className="max-w-md rounded-2xl border border-rose-200 bg-white p-6 text-center shadow">
          <h2 className="text-lg font-bold text-rose-800">Manager Access Required</h2>
          <p className="mt-2 text-sm text-slate-600">
            Chefs and kitchen staff cannot access billing or counter payment confirmation.
          </p>
        </div>
      </div>
    );
  }

  const stats = overviewQuery.data?.stats;
  const orders = ordersQuery.data?.orders ?? [];
  const tables = tablesQuery.data?.tables ?? [];
  const invoices = invoicesQuery.data?.invoices ?? [];
  void menuQuery;

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-slate-900 px-4 py-3 text-white">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-ember-600">
              <ClipboardCheck className="h-5 w-5" />
            </div>
            <div>
              <h1 className="font-display text-lg font-bold">Manager Operations & Counter Billing</h1>
              <p className="text-xs text-slate-300">
                {staff?.fullName} ({staff?.primaryRole}) • Counter-Only Payment Confirmation
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Link
              to="/kitchen"
              className="inline-flex items-center gap-1.5 rounded-xl bg-slate-800 px-3 py-2 text-xs font-semibold hover:bg-slate-700"
            >
              <ChefHat className="h-4 w-4 text-orange-400" /> Kitchen
            </Link>
            {(staff?.roles.includes('owner') || staff?.roles.includes('admin')) && (
              <Link
                to="/owner"
                className="inline-flex items-center gap-1.5 rounded-xl bg-slate-800 px-3 py-2 text-xs font-semibold hover:bg-slate-700"
              >
                <TrendingUp className="h-4 w-4 text-emerald-400" /> Owner Suite
              </Link>
            )}
            <button
              type="button"
              onClick={() => void requestBrowserNotificationPermission()}
              className="rounded-xl bg-slate-800 p-2 hover:bg-slate-700"
              title="Enable browser alerts"
            >
              <Bell className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => setSoundEnabled((v) => !v)}
              className="rounded-xl bg-slate-800 p-2 hover:bg-slate-700"
              title="Toggle chime"
            >
              {soundEnabled ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
            </button>
            <button
              type="button"
              onClick={() => void signOut()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-slate-800 px-3 py-2 text-xs font-semibold hover:bg-slate-700"
            >
              <LogOut className="h-4 w-4" /> Logout
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl space-y-5 p-4">
        {alertBanner && (
          <div className="flex items-center justify-between rounded-2xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm font-bold text-amber-950 shadow-sm">
            <span className="flex items-center gap-2">
              <AlertCircle className="h-5 w-5 text-amber-600" /> {alertBanner}
            </span>
            <button type="button" onClick={() => setAlertBanner(null)}>
              <X className="h-4 w-4" />
            </button>
          </div>
        )}

        {/* Live Stats Strip */}
        {stats && (
          <section className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            {[
              { label: "Today's Confirmed Sales", val: formatCurrency(stats.todaySalesPaise), tone: 'text-emerald-700' },
              { label: 'Pending Approval', val: String(stats.pendingApprovalOrders), tone: 'text-amber-700' },
              { label: 'Active Orders', val: String(stats.activeOrders), tone: 'text-sky-700' },
              { label: 'Unpaid / Partial Bills', val: `${stats.unpaidBills} / ${stats.partiallyPaidBills}`, tone: 'text-rose-700' },
              { label: 'Occupied / Free Tables', val: `${stats.occupiedTables} / ${stats.availableTables}`, tone: 'text-slate-900' },
              { label: 'Completed / Cancelled', val: `${stats.completedOrders} / ${stats.cancelledOrders}`, tone: 'text-slate-700' },
            ].map((kpi) => (
              <div key={kpi.label} className="rounded-2xl border border-slate-200 bg-white p-3.5 shadow-sm">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                  {kpi.label}
                </p>
                <p className={`mt-1 font-mono text-xl font-bold ${kpi.tone}`}>{kpi.val}</p>
              </div>
            ))}
          </section>
        )}

        {/* Workspace Tabs */}
        <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-3">
          {[
            { id: 'orders', label: 'Live Order Queue', icon: ClipboardCheck },
            { id: 'tables', label: 'Tables & Running Bills', icon: Receipt },
            { id: 'payments', label: 'Counter Payments & Invoices', icon: Banknote },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id as typeof tab)}
              className={`inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-xs font-bold transition ${
                tab === t.id
                  ? 'bg-slate-900 text-white shadow-sm'
                  : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
              }`}
            >
              <t.icon className="h-4 w-4" />
              {t.label}
            </button>
          ))}
        </div>

        {/* ==================== TAB 1: ORDERS ==================== */}
        {tab === 'orders' && (
          <div className="space-y-4">
            <div className="flex flex-wrap gap-2">
              {['ALL', 'PLACED', 'CONFIRMED', 'SENT_TO_KITCHEN', 'PREPARING', 'READY', 'SERVED', 'CANCELLED'].map(
                (st) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => setOrderFilter(st)}
                    className={`rounded-full px-3.5 py-1.5 text-xs font-bold ${
                      orderFilter === st
                        ? 'bg-ember-600 text-white'
                        : 'border border-slate-200 bg-white text-slate-700'
                    }`}
                  >
                    {st.replace(/_/g, ' ')}
                  </button>
                )
              )}
            </div>

            <div className="grid gap-4 lg:grid-cols-2">
              {orders.map((order) => {
                const canEdit = ORDER_EDITABLE_STATUSES.has(order.status);
                return (
                  <div
                    key={order.id}
                    className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2 border-b border-slate-100 pb-3">
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="rounded-lg bg-slate-900 px-2.5 py-1 font-mono text-xs font-bold text-white">
                            Table {order.table_number}
                          </span>
                          <span className="font-mono text-sm font-bold text-slate-900">
                            {order.order_number}
                          </span>
                        </div>
                        <p className="mt-1 text-xs text-slate-500">
                          {order.session_code} • {new Date(order.placed_at).toLocaleTimeString()}
                        </p>
                      </div>
                      <div className="text-right">
                        <StatusBadge status={order.status} />
                        <p className="mt-1 font-mono text-sm font-bold text-slate-900">
                          {formatCurrency(order.total_paise)}
                        </p>
                      </div>
                    </div>

                    <div className="mt-3 space-y-1.5 text-xs">
                      {order.items.map((item) => (
                        <div key={item.id} className="flex justify-between">
                          <span>
                            <strong className="font-mono">{item.quantity}×</strong> {item.item_name}
                            {item.selected_customizations.length > 0 && (
                              <span className="text-slate-500">
                                {' '}
                                ({item.selected_customizations.map((c) => c.option_name).join(', ')})
                              </span>
                            )}
                          </span>
                          <span className="font-mono text-slate-600">
                            {formatCurrency(item.line_subtotal_paise)}
                          </span>
                        </div>
                      ))}
                      {order.special_instructions && (
                        <p className="rounded-lg bg-amber-50 px-2.5 py-1.5 text-amber-900">
                          Note: {order.special_instructions}
                        </p>
                      )}
                    </div>

                    <div className="mt-4 flex flex-wrap gap-2 border-t border-slate-100 pt-3">
                      {order.status === 'PLACED' && (
                        <button
                          type="button"
                          onClick={() => acceptMutation.mutate(order.id)}
                          className="inline-flex items-center gap-1 rounded-xl bg-sky-600 px-3 py-2 text-xs font-bold text-white hover:bg-sky-700"
                        >
                          <Check className="h-3.5 w-3.5" /> Accept
                        </button>
                      )}

                      {canEdit && (
                        <>
                          <button
                            type="button"
                            onClick={() => sendKitchenMutation.mutate(order.id)}
                            className="inline-flex items-center gap-1 rounded-xl bg-ember-600 px-3 py-2 text-xs font-bold text-white hover:bg-ember-700"
                          >
                            <Send className="h-3.5 w-3.5" /> Send to Kitchen
                          </button>

                          <button
                            type="button"
                            onClick={() => {
                              setEditingOrder(order);
                              setEditQuantities(
                                Object.fromEntries(order.items.map((i) => [i.id, i.quantity]))
                              );
                            }}
                            className="inline-flex items-center gap-1 rounded-xl border border-slate-300 px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50"
                          >
                            <Edit3 className="h-3.5 w-3.5" /> Edit
                          </button>

                          <button
                            type="button"
                            onClick={() => setRejectModalOrder({ order, mode: 'reject' })}
                            className="rounded-xl border border-rose-300 px-3 py-2 text-xs font-bold text-rose-700 hover:bg-rose-50"
                          >
                            Reject
                          </button>
                        </>
                      )}

                      {!['CANCELLED', 'REJECTED', 'SERVED'].includes(order.status) && !canEdit && (
                        <button
                          type="button"
                          onClick={() => setRejectModalOrder({ order, mode: 'cancel' })}
                          className="rounded-xl border border-rose-300 px-3 py-2 text-xs font-bold text-rose-700 hover:bg-rose-50"
                        >
                          Cancel with Reason
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* ==================== TAB 2: TABLES & RUNNING BILLS ==================== */}
        {tab === 'tables' && (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {tables.map((table) => (
              <div
                key={table.id}
                className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"
              >
                <div>
                  <div className="flex items-start justify-between">
                    <div>
                      <h3 className="text-lg font-bold text-slate-900">
                        Table {table.table_number}
                      </h3>
                      <p className="text-xs text-slate-500">
                        {table.zone} • {table.capacity} Seats
                      </p>
                    </div>
                    <StatusBadge status={table.status} />
                  </div>

                  {table.activeSession ? (
                    <div className="mt-4 rounded-xl bg-slate-50 p-3 text-xs">
                      <div className="flex justify-between">
                        <span className="text-slate-500">Active Session</span>
                        <span className="font-mono font-bold text-slate-900">
                          {table.activeSession.session_code}
                        </span>
                      </div>
                      <div className="mt-1.5 flex justify-between">
                        <span className="text-slate-500">Running Tab</span>
                        <span className="font-mono text-sm font-bold text-ember-700">
                          {formatCurrency(table.runningTotalPaise)}
                        </span>
                      </div>
                    </div>
                  ) : (
                    <p className="mt-4 text-xs text-slate-400">No active dining session.</p>
                  )}
                </div>

                {table.activeSession && (
                  <div className="mt-4 flex flex-wrap gap-2 border-t border-slate-100 pt-3">
                    <button
                      type="button"
                      onClick={() => setGenerateBillSession(table)}
                      className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-slate-900 px-3 py-2 text-xs font-bold text-white hover:bg-slate-800"
                    >
                      <Receipt className="h-3.5 w-3.5" /> Generate Invoice
                    </button>
                    <button
                      type="button"
                      disabled={closeTableMutation.isPending}
                      onClick={() => {
                        if (table.activeSession) closeTableMutation.mutate(table.activeSession.id);
                      }}
                      className="rounded-xl border border-emerald-300 bg-emerald-50 px-3 py-2 text-xs font-bold text-emerald-800 hover:bg-emerald-100 disabled:opacity-50"
                    >
                      Close Table
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}

        {/* ==================== TAB 3: COUNTER PAYMENTS & INVOICES ==================== */}
        {tab === 'payments' && (
          <div className="space-y-4">
            <div className="flex flex-wrap gap-2">
              {['ALL', 'UNPAID', 'PARTIALLY_PAID', 'PAID'].map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setInvoiceFilter(st)}
                  className={`rounded-full px-3.5 py-1.5 text-xs font-bold ${
                    invoiceFilter === st
                      ? 'bg-slate-900 text-white'
                      : 'border border-slate-200 bg-white text-slate-700'
                  }`}
                >
                  {st.replace(/_/g, ' ')}
                </button>
              ))}
            </div>

            <div className="space-y-3">
              {invoices.map((inv) => (
                <div
                  key={inv.id}
                  className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-sm font-bold text-slate-900">
                        {inv.invoice_number}
                      </span>
                      <span className="rounded bg-slate-100 px-2 py-0.5 font-mono text-xs font-bold">
                        Table {inv.table_number}
                      </span>
                      <StatusBadge status={inv.payment_status} />
                    </div>
                    <div className="mt-1.5 flex flex-wrap gap-4 text-xs text-slate-600">
                      <span>
                        Total: <strong className="font-mono">{formatCurrency(inv.grand_total_paise)}</strong>
                      </span>
                      <span className="text-emerald-700">
                        Paid: <strong className="font-mono">{formatCurrency(inv.paid_paise)}</strong>
                      </span>
                      <span className="text-rose-700">
                        Balance: <strong className="font-mono">{formatCurrency(inv.balance_paise)}</strong>
                      </span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setPreviewInvoice(inv)}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50"
                    >
                      <FileText className="h-3.5 w-3.5" /> Receipt
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        void downloadProtectedPdf(
                          `/manager/invoices/${inv.id}/pdf`,
                          `${inv.invoice_number}.pdf`,
                          { useStaffAuth: true }
                        )
                      }
                      className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50"
                    >
                      <Download className="h-3.5 w-3.5" /> PDF
                    </button>
                    {inv.balance_paise > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          setPaymentModalInv(inv);
                          setPayAmountRupees((inv.balance_paise / 100).toFixed(2));
                          setPayIdemKey(crypto.randomUUID());
                        }}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-700"
                      >
                        <Plus className="h-3.5 w-3.5" /> Confirm Counter Payment
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </main>

      {/* Reject / Cancel Modal */}
      {rejectModalOrder && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl">
            <h3 className="text-base font-bold text-slate-900">
              {rejectModalOrder.mode === 'reject' ? 'Reject Order' : 'Cancel Order'} •{' '}
              {rejectModalOrder.order.order_number}
            </h3>
            <textarea
              value={reasonText}
              onChange={(e) => setReasonText(e.target.value)}
              rows={3}
              placeholder="Enter reason (required for audit log and customer notice)..."
              className="mt-3 w-full rounded-xl border border-slate-300 p-3 text-sm"
            />
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRejectModalOrder(null)}
                className="rounded-xl border border-slate-300 px-4 py-2 text-xs font-bold"
              >
                Close
              </button>
              <button
                type="button"
                disabled={reasonText.trim().length < 3 || rejectOrCancelMutation.isPending}
                onClick={() =>
                  rejectOrCancelMutation.mutate({
                    orderId: rejectModalOrder.order.id,
                    mode: rejectModalOrder.mode,
                    reason: reasonText.trim(),
                  })
                }
                className="rounded-xl bg-rose-600 px-4 py-2 text-xs font-bold text-white hover:bg-rose-700 disabled:opacity-50"
              >
                Confirm {rejectModalOrder.mode === 'reject' ? 'Rejection' : 'Cancellation'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Controlled Pre-Kitchen Edit Modal */}
      {editingOrder && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl">
            <h3 className="text-base font-bold text-slate-900">
              Edit Pre-Kitchen Order • {editingOrder.order_number}
            </h3>
            <p className="mt-1 text-xs text-slate-500">
              Controlled edit allowed only before kitchen dispatch. Logged in audit trail.
            </p>
            <div className="mt-4 space-y-2.5">
              {editingOrder.items.map((item) => (
                <div key={item.id} className="flex items-center justify-between text-sm">
                  <span className="font-medium">{item.item_name}</span>
                  <input
                    type="number"
                    min={0}
                    max={50}
                    value={editQuantities[item.id] ?? item.quantity}
                    onChange={(e) =>
                      setEditQuantities((prev) => ({
                        ...prev,
                        [item.id]: Number(e.target.value),
                      }))
                    }
                    className="w-20 rounded-lg border border-slate-300 px-2.5 py-1 text-center font-mono"
                  />
                </div>
              ))}
            </div>
            <input
              value={editReason}
              onChange={(e) => setEditReason(e.target.value)}
              placeholder="Reason for modification (required)..."
              className="mt-4 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditingOrder(null)}
                className="rounded-xl border border-slate-300 px-4 py-2 text-xs font-bold"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={editReason.trim().length < 3 || editOrderMutation.isPending}
                onClick={() => editOrderMutation.mutate()}
                className="rounded-xl bg-slate-900 px-4 py-2 text-xs font-bold text-white"
              >
                Save Changes
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Generate Invoice Modal */}
      {generateBillSession && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl">
            <h3 className="text-base font-bold text-slate-900">
              Generate Final Bill • Table {generateBillSession.table_number}
            </h3>
            <p className="mt-1 text-xs text-slate-500">
              Automatically calculates GST, service charge, and combines all unbilled session orders.
            </p>
            <div className="mt-4 grid grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-bold text-slate-600">Discount Type</label>
                <select
                  value={discountType}
                  onChange={(e) => setDiscountType(e.target.value as 'PERCENT' | 'FLAT')}
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                >
                  <option value="PERCENT">Percentage (%)</option>
                  <option value="FLAT">Flat Amount (₹)</option>
                </select>
              </div>
              <div>
                <label className="text-xs font-bold text-slate-600">Discount Value</label>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  value={discountValue}
                  onChange={(e) => setDiscountValue(e.target.value)}
                  placeholder="0"
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-mono"
                />
              </div>
            </div>
            <input
              value={discountReason}
              onChange={(e) => setDiscountReason(e.target.value)}
              placeholder="Discount reason (optional)"
              className="mt-3 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
            {generateInvoiceMutation.error && (
              <p className="mt-2 text-xs font-semibold text-rose-700">
                {generateInvoiceMutation.error instanceof Error
                  ? generateInvoiceMutation.error.message
                  : 'Failed to generate bill'}
              </p>
            )}
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setGenerateBillSession(null)}
                className="rounded-xl border border-slate-300 px-4 py-2 text-xs font-bold"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={generateInvoiceMutation.isPending}
                onClick={() => generateInvoiceMutation.mutate()}
                className="rounded-xl bg-slate-900 px-4 py-2 text-xs font-bold text-white"
              >
                {generateInvoiceMutation.isPending ? 'Generating...' : 'Generate Invoice'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Manual Counter Payment Confirmation Modal */}
      {paymentModalInv && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl">
            <h3 className="text-base font-bold text-slate-900">
              Confirm Counter Payment • {paymentModalInv.invoice_number}
            </h3>
            <p className="mt-1 text-xs text-slate-500">
              Remaining Balance:{' '}
              <strong className="font-mono text-rose-700">
                {formatCurrency(paymentModalInv.balance_paise)}
              </strong>{' '}
              (Supports partial or full counter payments)
            </p>

            <div className="mt-4 space-y-3">
              <div>
                <label className="text-xs font-bold text-slate-600">Counter Payment Method</label>
                <select
                  value={payMethod}
                  onChange={(e) => setPayMethod(e.target.value as CounterPaymentMethod)}
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                >
                  {COUNTER_PAYMENT_METHODS.map((m) => (
                    <option key={m.value} value={m.value}>
                      {m.label}
                    </option>
                  ))}
                </select>
              </div>

              {payMethod === 'OTHER' && (
                <input
                  value={payMethodLabel}
                  onChange={(e) => setPayMethodLabel(e.target.value)}
                  placeholder="Specify counter method label..."
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              )}

              <div>
                <label className="text-xs font-bold text-slate-600">Amount Received (₹)</label>
                <input
                  type="number"
                  min="0.01"
                  step="0.01"
                  max={(paymentModalInv.balance_paise / 100).toFixed(2)}
                  value={payAmountRupees}
                  onChange={(e) => setPayAmountRupees(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 font-mono text-sm font-bold"
                />
              </div>

              <input
                value={payReference}
                onChange={(e) => setPayReference(e.target.value)}
                placeholder="UPI UTR / Cash drawer ref (optional)"
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />

              <input
                value={payNotes}
                onChange={(e) => setPayNotes(e.target.value)}
                placeholder="Staff verification note (optional)"
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>

            {recordPaymentMutation.error && (
              <p className="mt-2 text-xs font-semibold text-rose-700">
                {recordPaymentMutation.error instanceof Error
                  ? recordPaymentMutation.error.message
                  : 'Unable to record payment'}
              </p>
            )}

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setPaymentModalInv(null)}
                className="rounded-xl border border-slate-300 px-4 py-2 text-xs font-bold"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={recordPaymentMutation.isPending || Number(payAmountRupees) <= 0}
                onClick={() => recordPaymentMutation.mutate()}
                className="rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-700"
              >
                {recordPaymentMutation.isPending ? 'Recording...' : 'Confirm Payment Received'}
              </button>
            </div>
          </div>
        </div>
      )}

      {previewInvoice && (
        <InvoicePreviewModal
          invoice={previewInvoice}
          onClose={() => setPreviewInvoice(null)}
          onDownloadPdf={() =>
            void downloadProtectedPdf(
              `/manager/invoices/${previewInvoice.id}/pdf`,
              `${previewInvoice.invoice_number}.pdf`,
              { useStaffAuth: true }
            )
          }
        />
      )}
    </div>
  );
}
