import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  BarChart3,
  ChefHat,
  ClipboardCheck,
  Download,
  LogOut,
  Package,
  Plus,
  Printer,
  QrCode,
  Settings,
  ShieldAlert,
  Trash2,
  Users,
  Utensils,
} from 'lucide-react';
import {
  formatCurrency,
  ROLE_PERMISSIONS,
  type Category,
  type DietaryType,
  type KitchenStation,
  type MenuItem,
  type OrderPolicy,
  type Restaurant,
  type RestaurantSettings,
  type StaffRole,
} from '@restaurant/shared';
import { apiFetch, downloadProtectedPdf } from '../../lib/api';
import { useStaffSession } from '../../lib/useStaffSession';
import { supabase } from '../../lib/supabase';
import type { TableWithSessionDto } from '../../types/api';
import { QrCodeCard } from '../../components/QrCodeCard';
import { StatusBadge } from '../../components/StatusBadge';
import { DietaryBadge } from '../../components/DietaryBadge';

type OwnerTab = 'analytics' | 'tables' | 'menu' | 'inventory' | 'staff' | 'settings';

export function OwnerDashboardPage() {
  const queryClient = useQueryClient();
  const { staff, loading, forbidden, signOut } = useStaffSession(
    ROLE_PERMISSIONS.VIEW_ANALYTICS
  );
  const isOwnerOrAdmin = Boolean(
    staff?.roles.includes('owner') || staff?.roles.includes('admin')
  );

  const [tab, setTab] = useState<OwnerTab>('analytics');

  const todayStr = new Date().toISOString().slice(0, 10);
  const thirtyDaysAgoStr = new Date(Date.now() - 30 * 86_400_000).toISOString().slice(0, 10);
  const [fromDate, setFromDate] = useState(thirtyDaysAgoStr);
  const [toDate, setToDate] = useState(todayStr);

  // Table Form State
  const [newTableCode, setNewTableCode] = useState('');
  const [newTableNumber, setNewTableNumber] = useState('');
  const [newTableCapacity, setNewTableCapacity] = useState('4');
  const [newTableZone, setNewTableZone] = useState('Indoor Dining');

  // Menu Item Form State
  const [newDishName, setNewDishName] = useState('');
  const [newDishDesc, setNewDishDesc] = useState('');
  const [newDishPrice, setNewDishPrice] = useState('299');
  const [newDishCat, setNewDishCat] = useState('');
  const [newDishStation, setNewDishStation] = useState('');
  const [newDishDietary, setNewDishDietary] = useState<DietaryType>('veg');
  const [newDishPrep, setNewDishPrep] = useState('15');
  const [newDishGst, setNewDishGst] = useState('500');
  const [newDishImage, setNewDishImage] = useState('');

  // Inventory Form State
  const [ingName, setIngName] = useState('');
  const [ingUnit, setIngUnit] = useState('kg');
  const [ingStock, setIngStock] = useState('10');
  const [ingThreshold, setIngThreshold] = useState('2');
  const [ingCost, setIngCost] = useState('250');

  const [txIngId, setTxIngId] = useState('');
  const [txType, setTxType] = useState<'PURCHASE' | 'WASTAGE' | 'ADJUSTMENT'>('PURCHASE');
  const [txQty, setTxQty] = useState('5');
  const [txNotes, setTxNotes] = useState('');

  // Staff Form State
  const [staffEmail, setStaffEmail] = useState('');
  const [staffPassword, setStaffPassword] = useState('');
  const [staffName, setStaffName] = useState('');
  const [staffRole, setStaffRole] = useState<StaffRole>('manager');

  // Analytics Query
  const analyticsQuery = useQuery({
    queryKey: ['owner-analytics', fromDate, toDate],
    enabled: Boolean(staff && !forbidden),
    queryFn: () =>
      apiFetch<{
        analytics: {
          fromDate: string;
          toDate: string;
          collectedRevenuePaise: number;
          outstandingAmountPaise: number;
          totalOrders: number;
          cancelledOrders: number;
          averageOrderValuePaise: number;
          totalTaxPaise: number;
          totalDiscountsPaise: number;
          unpaidBillsCount: number;
          partiallyPaidBillsCount: number;
          paidBillsCount: number;
          cashCollectedPaise: number;
          upiCollectedPaise: number;
          otherCollectedPaise: number;
          paymentMethodBreakdown: Array<{ method: string; totalPaise: number; count: number }>;
          bestSellingDishes: Array<{ menuItemId: string; name: string; quantity: number; revenuePaise: number }>;
          leastSellingDishes: Array<{ menuItemId: string; name: string; quantity: number; revenuePaise: number }>;
          tableSales: Array<{ tableNumber: string; ordersCount: number; billedPaise: number }>;
        };
      }>(`/owner/analytics?from=${fromDate}&to=${toDate}`, { useStaffAuth: true }),
  });

  const tablesQuery = useQuery({
    queryKey: ['owner-tables'],
    enabled: Boolean(staff && !forbidden),
    queryFn: () => apiFetch<{ tables: TableWithSessionDto[] }>('/owner/tables', { useStaffAuth: true }),
  });

  const menuQuery = useQuery({
    queryKey: ['owner-menu'],
    enabled: Boolean(staff && !forbidden),
    queryFn: () =>
      apiFetch<{
        catalog: {
          categories: Category[];
          stations: KitchenStation[];
          items: MenuItem[];
        };
      }>('/owner/menu', { useStaffAuth: true }),
  });

  const inventoryQuery = useQuery({
    queryKey: ['owner-inventory'],
    enabled: Boolean(staff && !forbidden),
    queryFn: () =>
      apiFetch<{
        ingredients: Array<{
          id: string;
          name: string;
          unit: string;
          current_stock: number;
          min_threshold: number;
          cost_per_unit_paise: number;
        }>;
      }>('/owner/inventory', { useStaffAuth: true }),
  });

  const settingsQuery = useQuery({
    queryKey: ['owner-settings'],
    enabled: Boolean(staff && isOwnerOrAdmin),
    queryFn: () =>
      apiFetch<{ restaurant: Restaurant; settings: RestaurantSettings }>('/owner/settings', {
        useStaffAuth: true,
      }),
  });

  const [custModalDish, setCustModalDish] = useState<MenuItem | null>(null);
  const [custGroup, setCustGroup] = useState('Add-ons');
  const [custOption, setCustOption] = useState('');
  const [custType, setCustType] = useState<'single' | 'multiple'>('multiple');
  const [custPrice, setCustPrice] = useState('40');

  const [recipeModalDish, setRecipeModalDish] = useState<MenuItem | null>(null);
  const [recipeIngId, setRecipeIngId] = useState('');
  const [recipeQty, setRecipeQty] = useState('0.20');

  const addCustomizationMutation = useMutation({
    mutationFn: () => {
      if (!custModalDish) throw new Error('No dish selected');
      return apiFetch(`/owner/menu/${custModalDish.id}/customizations`, {
        method: 'POST',
        useStaffAuth: true,
        body: {
          groupName: custGroup.trim(),
          optionName: custOption.trim(),
          selectionType: custType,
          isRequired: false,
          priceDeltaPaise: Math.round(Number(custPrice) * 100),
        },
      });
    },
    onSuccess: () => {
      setCustOption('');
      setCustModalDish(null);
      void queryClient.invalidateQueries({ queryKey: ['owner-menu'] });
    },
  });

  const deleteDishMutation = useMutation({
    mutationFn: (id: string) =>
      apiFetch(`/owner/menu/${id}`, { method: 'DELETE', useStaffAuth: true }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['owner-menu'] }),
  });

  const saveRecipeMutation = useMutation({
    mutationFn: () => {
      if (!recipeModalDish) throw new Error('No dish selected');
      const ingId = recipeIngId || inventoryQuery.data?.ingredients[0]?.id;
      if (!ingId) throw new Error('Create an ingredient first');
      return apiFetch(`/owner/inventory/recipes/${recipeModalDish.id}`, {
        method: 'PUT',
        useStaffAuth: true,
        body: {
          items: [{ ingredientId: ingId, quantityRequired: Number(recipeQty) }],
        },
      });
    },
    onSuccess: () => {
      setRecipeModalDish(null);
      void queryClient.invalidateQueries({ queryKey: ['owner-inventory'] });
    },
  });

  const staffQuery = useQuery({
    queryKey: ['owner-staff'],
    enabled: Boolean(staff && isOwnerOrAdmin && tab === 'staff'),
    queryFn: () =>
      apiFetch<{
        staff: Array<{
          userId: string;
          fullName: string;
          email: string;
          primaryRole: StaffRole;
          isActive: boolean;
        }>;
      }>('/owner/staff', { useStaffAuth: true }),
  });

  const auditQuery = useQuery({
    queryKey: ['owner-audit'],
    enabled: Boolean(staff && isOwnerOrAdmin && tab === 'staff'),
    queryFn: () =>
      apiFetch<{
        logs: Array<{
          id: string;
          action: string;
          entity_type: string;
          actor_role: string | null;
          created_at: string;
        }>;
      }>('/owner/audit-logs?limit=30', { useStaffAuth: true }),
  });

  // Mutations
  const createTableMutation = useMutation({
    mutationFn: () =>
      apiFetch('/owner/tables', {
        method: 'POST',
        useStaffAuth: true,
        body: {
          tableCode: newTableCode.trim(),
          tableNumber: newTableNumber.trim(),
          capacity: Number(newTableCapacity),
          zone: newTableZone.trim(),
          isActive: true,
        },
      }),
    onSuccess: () => {
      setNewTableCode('');
      setNewTableNumber('');
      void queryClient.invalidateQueries({ queryKey: ['owner-tables'] });
    },
  });

  const toggleTableActiveMutation = useMutation({
    mutationFn: ({ id, isActive }: { id: string; isActive: boolean }) =>
      apiFetch(`/owner/tables/${id}`, {
        method: 'PATCH',
        useStaffAuth: true,
        body: { isActive },
      }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['owner-tables'] }),
  });

  const regenerateQrMutation = useMutation({
    mutationFn: (id: string) =>
      apiFetch(`/owner/tables/${id}/regenerate-qr`, { method: 'POST', useStaffAuth: true }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['owner-tables'] }),
  });

  const deleteTableMutation = useMutation({
    mutationFn: (id: string) =>
      apiFetch(`/owner/tables/${id}`, { method: 'DELETE', useStaffAuth: true }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['owner-tables'] }),
  });

  const createMenuMutation = useMutation({
    mutationFn: () =>
      apiFetch('/owner/menu', {
        method: 'POST',
        useStaffAuth: true,
        body: {
          categoryId: newDishCat || menuQuery.data?.catalog.categories[0]?.id,
          kitchenStationId: newDishStation || menuQuery.data?.catalog.stations[0]?.id,
          name: newDishName.trim(),
          description: newDishDesc.trim(),
          pricePaise: Math.round(Number(newDishPrice) * 100),
          dietaryType: newDishDietary,
          prepTimeMinutes: Number(newDishPrep),
          gstRateBps: Number(newDishGst),
          taxCategory: 'RESTAURANT_FOOD',
          imageUrl: newDishImage.trim() || null,
          allergens: [],
          isPopular: false,
          isAvailable: true,
        },
      }),
    onSuccess: () => {
      setNewDishName('');
      setNewDishDesc('');
      void queryClient.invalidateQueries({ queryKey: ['owner-menu'] });
    },
  });

  const toggleMenuAvailability = useMutation({
    mutationFn: ({ id, isAvailable }: { id: string; isAvailable: boolean }) =>
      apiFetch(`/owner/menu/${id}`, {
        method: 'PATCH',
        useStaffAuth: true,
        body: { isAvailable },
      }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['owner-menu'] }),
  });

  const quickUpdatePrice = useMutation({
    mutationFn: ({ id, pricePaise }: { id: string; pricePaise: number }) =>
      apiFetch(`/owner/menu/${id}`, {
        method: 'PATCH',
        useStaffAuth: true,
        body: { pricePaise },
      }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['owner-menu'] }),
  });

  const saveIngredientMutation = useMutation({
    mutationFn: () =>
      apiFetch('/owner/inventory/ingredients', {
        method: 'POST',
        useStaffAuth: true,
        body: {
          name: ingName.trim(),
          unit: ingUnit.trim(),
          currentStock: Number(ingStock),
          minThreshold: Number(ingThreshold),
          costPerUnitPaise: Math.round(Number(ingCost) * 100),
          isActive: true,
        },
      }),
    onSuccess: () => {
      setIngName('');
      void queryClient.invalidateQueries({ queryKey: ['owner-inventory'] });
    },
  });

  const recordInvTxMutation = useMutation({
    mutationFn: () =>
      apiFetch('/owner/inventory/transactions', {
        method: 'POST',
        useStaffAuth: true,
        body: {
          ingredientId: txIngId || inventoryQuery.data?.ingredients[0]?.id,
          transactionType: txType,
          quantity: Number(txQty),
          notes: txNotes.trim() || undefined,
        },
      }),
    onSuccess: () => {
      setTxNotes('');
      void queryClient.invalidateQueries({ queryKey: ['owner-inventory'] });
      void queryClient.invalidateQueries({ queryKey: ['owner-menu'] });
    },
  });

  const createStaffMutation = useMutation({
    mutationFn: () =>
      apiFetch('/owner/staff', {
        method: 'POST',
        useStaffAuth: true,
        body: {
          email: staffEmail.trim(),
          password: staffPassword,
          fullName: staffName.trim(),
          role: staffRole,
        },
      }),
    onSuccess: () => {
      setStaffEmail('');
      setStaffPassword('');
      setStaffName('');
      void queryClient.invalidateQueries({ queryKey: ['owner-staff'] });
    },
  });

  // Settings form component state initialized from server
  const [settingsDraft, setSettingsDraft] = useState<{
    name: string;
    address: string;
    phone: string;
    email: string;
    gstin: string;
    defaultGstBps: number;
    serviceChargeBps: number;
    orderPolicy: OrderPolicy;
    requireQrToken: boolean;
    autoSyncInventory: boolean;
    businessDetailsVerified: boolean;
    taxConfigured: boolean;
    sessionTtlMinutes: number;
  } | null>(null);

  const activeSettingsForm = settingsDraft ?? (settingsQuery.data
    ? {
        name: settingsQuery.data.restaurant.name,
        address: settingsQuery.data.restaurant.address || '',
        phone: settingsQuery.data.restaurant.phone || '',
        email: settingsQuery.data.restaurant.email || '',
        gstin: settingsQuery.data.restaurant.gstin || '',
        defaultGstBps: settingsQuery.data.settings.default_gst_bps,
        serviceChargeBps: settingsQuery.data.settings.service_charge_bps,
        orderPolicy: settingsQuery.data.settings.order_policy,
        requireQrToken: settingsQuery.data.settings.require_qr_token,
        autoSyncInventory: settingsQuery.data.settings.auto_sync_inventory,
        businessDetailsVerified: settingsQuery.data.settings.business_details_verified,
        taxConfigured: settingsQuery.data.settings.tax_configured,
        sessionTtlMinutes: settingsQuery.data.settings.session_ttl_minutes,
      }
    : null);

  const saveSettingsMutation = useMutation({
    mutationFn: () =>
      apiFetch('/owner/settings', {
        method: 'PUT',
        useStaffAuth: true,
        body: {
          ...activeSettingsForm,
          gstin: activeSettingsForm?.gstin.trim() || null,
        },
      }),
    onSuccess: () => {
      setSettingsDraft(null);
      void queryClient.invalidateQueries({ queryKey: ['owner-settings'] });
    },
  });

  const handleUploadDishPhoto = async (file: File) => {
    if (!supabase) return;
    const ext = file.name.split('.').pop() || 'jpg';
    const path = `dishes/${Date.now()}-${Math.random().toString(36).slice(2)}.${ext}`;
    const { error } = await supabase.storage.from('menu-images').upload(path, file);
    if (!error) {
      const { data } = supabase.storage.from('menu-images').getPublicUrl(path);
      setNewDishImage(data.publicUrl);
    }
  };

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 text-slate-600">
        Loading Owner Analytics Suite...
      </div>
    );
  }

  if (forbidden) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 p-6">
        <div className="max-w-md rounded-2xl border border-rose-200 bg-white p-6 text-center shadow">
          <ShieldAlert className="mx-auto h-10 w-10 text-rose-600" />
          <h2 className="mt-3 text-lg font-bold text-slate-900">Access Restricted</h2>
          <p className="mt-1 text-sm text-slate-600">
            This dashboard is restricted to Owner, Admin, and Manager roles.
          </p>
        </div>
      </div>
    );
  }

  const analytics = analyticsQuery.data?.analytics;
  const appBaseUrl =
    (import.meta.env.VITE_APP_URL as string | undefined) || window.location.origin;

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <header className="no-print sticky top-0 z-30 border-b border-slate-200 bg-white/95 px-4 py-3 backdrop-blur-md">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="font-display text-xl font-bold text-slate-900">
              Owner Command & Analytics
            </h1>
            <p className="text-xs text-slate-500">
              {staff?.fullName} ({staff?.primaryRole.toUpperCase()}) • Revenue counts confirmed counter collections only
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Link
              to="/manager"
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50"
            >
              <ClipboardCheck className="h-4 w-4 text-sky-600" /> Manager
            </Link>
            <Link
              to="/kitchen"
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50"
            >
              <ChefHat className="h-4 w-4 text-orange-600" /> Kitchen
            </Link>
            <button
              type="button"
              onClick={() => void signOut()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-3 py-2 text-xs font-bold text-white"
            >
              <LogOut className="h-4 w-4" /> Logout
            </button>
          </div>
        </div>

        <nav className="mx-auto mt-3 flex max-w-7xl gap-2 overflow-x-auto pb-1">
          {[
            { id: 'analytics', label: 'Analytics & Reports', icon: BarChart3, show: true },
            { id: 'tables', label: 'Tables & QR Studio', icon: QrCode, show: true },
            { id: 'menu', label: 'Menu & Prices', icon: Utensils, show: true },
            { id: 'inventory', label: 'Inventory', icon: Package, show: true },
            { id: 'staff', label: 'Staff & Audit Logs', icon: Users, show: isOwnerOrAdmin },
            { id: 'settings', label: 'Business & Tax Settings', icon: Settings, show: isOwnerOrAdmin },
          ]
            .filter((t) => t.show)
            .map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id as OwnerTab)}
                className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-xl px-4 py-2 text-xs font-bold transition ${
                  tab === t.id
                    ? 'bg-ember-600 text-white shadow-sm'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                <t.icon className="h-4 w-4" /> {t.label}
              </button>
            ))}
        </nav>
      </header>

      <main className="mx-auto max-w-7xl p-4">
        {/* ==================== ANALYTICS & REPORTS ==================== */}
        {tab === 'analytics' && (
          <div className="space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="font-bold text-slate-600">Date Range:</span>
                <input
                  type="date"
                  value={fromDate}
                  onChange={(e) => setFromDate(e.target.value)}
                  className="rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono"
                />
                <span>to</span>
                <input
                  type="date"
                  value={toDate}
                  onChange={(e) => setToDate(e.target.value)}
                  className="rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono"
                />
                <button
                  type="button"
                  onClick={() => {
                    setFromDate(todayStr);
                    setToDate(todayStr);
                  }}
                  className="rounded-lg bg-slate-100 px-2.5 py-1.5 font-bold hover:bg-slate-200"
                >
                  Today
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setFromDate(new Date(Date.now() - 7 * 86_400_000).toISOString().slice(0, 10));
                    setToDate(todayStr);
                  }}
                  className="rounded-lg bg-slate-100 px-2.5 py-1.5 font-bold hover:bg-slate-200"
                >
                  7D
                </button>
              </div>

              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() =>
                    void downloadProtectedPdf(
                      `/owner/analytics/export/csv?from=${fromDate}&to=${toDate}`,
                      `analytics-${fromDate}-to-${toDate}.csv`,
                      { useStaffAuth: true }
                    )
                  }
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 px-3 py-2 text-xs font-bold hover:bg-slate-50"
                >
                  <Download className="h-3.5 w-3.5" /> CSV
                </button>
                <button
                  type="button"
                  onClick={() =>
                    void downloadProtectedPdf(
                      `/owner/analytics/export/pdf?from=${fromDate}&to=${toDate}`,
                      `analytics-${fromDate}-to-${toDate}.pdf`,
                      { useStaffAuth: true }
                    )
                  }
                  className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-3 py-2 text-xs font-bold text-white hover:bg-slate-800"
                >
                  <Download className="h-3.5 w-3.5" /> PDF Report
                </button>
              </div>
            </div>

            {analytics && (
              <>
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                  <div className="rounded-2xl border border-emerald-200 bg-white p-5 shadow-sm">
                    <p className="text-xs font-bold uppercase text-emerald-700">
                      Confirmed Revenue Collected
                    </p>
                    <p className="mt-1 font-mono text-2xl font-bold text-slate-900">
                      {formatCurrency(analytics.collectedRevenuePaise)}
                    </p>
                    <p className="mt-1 text-xs text-slate-500">
                      Cash: {formatCurrency(analytics.cashCollectedPaise)} • UPI:{' '}
                      {formatCurrency(analytics.upiCollectedPaise)}
                    </p>
                  </div>

                  <div className="rounded-2xl border border-rose-200 bg-white p-5 shadow-sm">
                    <p className="text-xs font-bold uppercase text-rose-700">
                      Outstanding Unpaid / Partial
                    </p>
                    <p className="mt-1 font-mono text-2xl font-bold text-rose-700">
                      {formatCurrency(analytics.outstandingAmountPaise)}
                    </p>
                    <p className="mt-1 text-xs text-slate-500">
                      {analytics.unpaidBillsCount} Unpaid • {analytics.partiallyPaidBillsCount} Partial
                    </p>
                  </div>

                  <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                    <p className="text-xs font-bold uppercase text-slate-500">Orders & AOV</p>
                    <p className="mt-1 font-mono text-2xl font-bold text-slate-900">
                      {analytics.totalOrders} Orders
                    </p>
                    <p className="mt-1 text-xs text-slate-500">
                      AOV: {formatCurrency(analytics.averageOrderValuePaise)} • Cancelled:{' '}
                      {analytics.cancelledOrders}
                    </p>
                  </div>

                  <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                    <p className="text-xs font-bold uppercase text-slate-500">GST & Discounts</p>
                    <p className="mt-1 font-mono text-2xl font-bold text-slate-900">
                      {formatCurrency(analytics.totalTaxPaise)}
                    </p>
                    <p className="mt-1 text-xs text-slate-500">
                      Discounts Given: {formatCurrency(analytics.totalDiscountsPaise)}
                    </p>
                  </div>
                </div>

                {/* Cash vs UPI Visual Breakdown */}
                <div className="grid gap-6 lg:grid-cols-2">
                  <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                    <h3 className="font-display text-base font-bold text-slate-900">
                      Cash vs UPI Counter Collections
                    </h3>
                    <div className="mt-4 space-y-3">
                      {[
                        { label: 'Cash Collections', val: analytics.cashCollectedPaise, color: 'bg-emerald-600' },
                        { label: 'UPI / GPay / PhonePe', val: analytics.upiCollectedPaise, color: 'bg-sky-600' },
                        { label: 'Other Counter', val: analytics.otherCollectedPaise, color: 'bg-amber-600' },
                      ].map((row) => {
                        const pct =
                          analytics.collectedRevenuePaise > 0
                            ? Math.round((row.val / analytics.collectedRevenuePaise) * 100)
                            : 0;
                        return (
                          <div key={row.label} className="space-y-1 text-xs">
                            <div className="flex justify-between font-semibold">
                              <span>{row.label}</span>
                              <span className="font-mono">
                                {formatCurrency(row.val)} ({pct}%)
                              </span>
                            </div>
                            <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-100">
                              <div className={`h-full ${row.color}`} style={{ width: `${pct}%` }} />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                    <h3 className="font-display text-base font-bold text-slate-900">
                      Best-Selling vs Least-Selling Dishes
                    </h3>
                    <div className="mt-3 grid gap-4 sm:grid-cols-2 text-xs">
                      <div>
                        <p className="font-bold uppercase text-emerald-700">Top Performers</p>
                        <ul className="mt-2 space-y-1.5">
                          {analytics.bestSellingDishes.slice(0, 5).map((d) => (
                            <li key={d.menuItemId} className="flex justify-between">
                              <span className="truncate pr-2">{d.name}</span>
                              <span className="font-mono font-bold">{d.quantity} sold</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                      <div>
                        <p className="font-bold uppercase text-slate-500">Lowest Volume</p>
                        <ul className="mt-2 space-y-1.5">
                          {analytics.leastSellingDishes.slice(0, 5).map((d) => (
                            <li key={d.menuItemId} className="flex justify-between">
                              <span className="truncate pr-2">{d.name}</span>
                              <span className="font-mono text-slate-500">{d.quantity} sold</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    </div>
                  </div>
                </div>
              </>
            )}
          </div>
        )}

        {/* ==================== TABLES & QR STUDIO ==================== */}
        {tab === 'tables' && (
          <div className="space-y-6">
            <div className="no-print flex flex-wrap items-end justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-5">
              <div className="grid flex-1 gap-3 sm:grid-cols-4">
                <input
                  value={newTableCode}
                  onChange={(e) => setNewTableCode(e.target.value)}
                  placeholder="Code (e.g. TABLE_11)"
                  className="rounded-xl border border-slate-300 px-3 py-2 text-sm font-mono"
                />
                <input
                  value={newTableNumber}
                  onChange={(e) => setNewTableNumber(e.target.value)}
                  placeholder="Number (e.g. 11)"
                  className="rounded-xl border border-slate-300 px-3 py-2 text-sm font-mono"
                />
                <input
                  type="number"
                  value={newTableCapacity}
                  onChange={(e) => setNewTableCapacity(e.target.value)}
                  placeholder="Seats"
                  className="rounded-xl border border-slate-300 px-3 py-2 text-sm font-mono"
                />
                <input
                  value={newTableZone}
                  onChange={(e) => setNewTableZone(e.target.value)}
                  placeholder="Zone"
                  className="rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </div>

              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={!newTableCode.trim() || !newTableNumber.trim()}
                  onClick={() => createTableMutation.mutate()}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-ember-600 px-4 py-2 text-xs font-bold text-white hover:bg-ember-700 disabled:opacity-50"
                >
                  <Plus className="h-4 w-4" /> Add Table
                </button>
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-xs font-bold text-white"
                >
                  <Printer className="h-4 w-4" /> Print All QRs
                </button>
              </div>
            </div>

            <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
              {tablesQuery.data?.tables.map((t) => (
                <div key={t.id} className="space-y-2">
                  <QrCodeCard
                    restaurantName={settingsQuery.data?.restaurant.name || 'Saffron & Ember Kitchen'}
                    table={t}
                    baseUrl={appBaseUrl}
                    includeToken={Boolean(settingsQuery.data?.settings.require_qr_token)}
                    onRegenerate={() => regenerateQrMutation.mutate(t.id)}
                    isRegenerating={regenerateQrMutation.isPending}
                  />
                  <div className="no-print flex items-center justify-between rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs">
                    <StatusBadge status={t.status} />
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          toggleTableActiveMutation.mutate({ id: t.id, isActive: !t.is_active })
                        }
                        className="font-semibold text-slate-700 underline"
                      >
                        {t.is_active ? 'Disable' : 'Enable'}
                      </button>
                      <button
                        type="button"
                        onClick={() => deleteTableMutation.mutate(t.id)}
                        className="text-rose-600 hover:text-rose-800"
                        title="Delete Table"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* ==================== MENU & PRICES ==================== */}
        {tab === 'menu' && (
          <div className="space-y-6">
            <div className="rounded-2xl border border-slate-200 bg-white p-5">
              <h3 className="font-display text-base font-bold text-slate-900">Add New Dish</h3>
              <div className="mt-3 grid gap-3 sm:grid-cols-3">
                <input
                  value={newDishName}
                  onChange={(e) => setNewDishName(e.target.value)}
                  placeholder="Dish Name"
                  className="rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
                <input
                  type="number"
                  value={newDishPrice}
                  onChange={(e) => setNewDishPrice(e.target.value)}
                  placeholder="Price (₹)"
                  className="rounded-xl border border-slate-300 px-3 py-2 text-sm font-mono"
                />
                <select
                  value={newDishDietary}
                  onChange={(e) => setNewDishDietary(e.target.value as DietaryType)}
                  className="rounded-xl border border-slate-300 px-3 py-2 text-sm"
                >
                  <option value="veg">Veg</option>
                  <option value="non_veg">Non-Veg</option>
                  <option value="egg">Egg</option>
                </select>
                <select
                  value={newDishCat || menuQuery.data?.catalog.categories[0]?.id || ''}
                  onChange={(e) => setNewDishCat(e.target.value)}
                  className="rounded-xl border border-slate-300 px-3 py-2 text-sm"
                >
                  {menuQuery.data?.catalog.categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
                <select
                  value={newDishStation || menuQuery.data?.catalog.stations[0]?.id || ''}
                  onChange={(e) => setNewDishStation(e.target.value)}
                  className="rounded-xl border border-slate-300 px-3 py-2 text-sm"
                >
                  {menuQuery.data?.catalog.stations.map((s) => (
                    <option key={s.id} value={s.id}>
                      Station: {s.name}
                    </option>
                  ))}
                </select>
                <div className="flex gap-2">
                  <input
                    type="number"
                    value={newDishPrep}
                    onChange={(e) => setNewDishPrep(e.target.value)}
                    placeholder="Prep Min"
                    className="w-1/2 rounded-xl border border-slate-300 px-3 py-2 text-sm font-mono"
                  />
                  <select
                    value={newDishGst}
                    onChange={(e) => setNewDishGst(e.target.value)}
                    className="w-1/2 rounded-xl border border-slate-300 px-3 py-2 text-sm"
                  >
                    <option value="500">GST 5%</option>
                    <option value="1200">GST 12%</option>
                    <option value="1800">GST 18%</option>
                    <option value="0">GST 0%</option>
                  </select>
                </div>
              </div>
              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                <input
                  value={newDishDesc}
                  onChange={(e) => setNewDishDesc(e.target.value)}
                  placeholder="Dish description & ingredients..."
                  className="rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
                <div className="flex items-center gap-2">
                  <input
                    value={newDishImage}
                    onChange={(e) => setNewDishImage(e.target.value)}
                    placeholder="Food image URL (or upload to Supabase Storage)"
                    className="flex-1 rounded-xl border border-slate-300 px-3 py-2 text-sm"
                  />
                  {supabase && (
                    <label className="cursor-pointer rounded-xl border border-slate-300 px-3 py-2 text-xs font-bold hover:bg-slate-50">
                      Upload
                      <input
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          if (f) void handleUploadDishPhoto(f);
                        }}
                      />
                    </label>
                  )}
                </div>
              </div>
              <button
                type="button"
                disabled={!newDishName.trim() || !newDishDesc.trim()}
                onClick={() => createMenuMutation.mutate()}
                className="mt-3 rounded-xl bg-ember-600 px-5 py-2 text-xs font-bold text-white hover:bg-ember-700 disabled:opacity-50"
              >
                Create Menu Item
              </button>
            </div>

            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {menuQuery.data?.catalog.items.map((item) => (
                <div
                  key={item.id}
                  className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-4"
                >
                  <div>
                    <div className="flex items-center justify-between">
                      <DietaryBadge type={item.dietary_type} showLabel />
                      <span className="rounded bg-slate-100 px-2 py-0.5 text-[11px] font-semibold">
                        {item.station_name}
                      </span>
                    </div>
                    <h4 className="mt-2 font-bold text-slate-900">{item.name}</h4>
                    <p className="mt-0.5 text-xs text-slate-500">
                      {item.category_name} • GST {(item.gst_rate_bps / 100).toFixed(0)}% • v
                      {item.price_version}
                    </p>
                  </div>

                  <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-3">
                    <div className="flex items-center gap-1.5">
                      <span className="font-mono text-sm font-bold">
                        {formatCurrency(item.price_paise)}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          const nextStr = window.prompt(
                            `New price in rupees for ${item.name}:`,
                            (item.price_paise / 100).toFixed(2)
                          );
                          if (nextStr && Number(nextStr) > 0) {
                            quickUpdatePrice.mutate({
                              id: item.id,
                              pricePaise: Math.round(Number(nextStr) * 100),
                            });
                          }
                        }}
                        className="text-xs font-semibold text-sky-700 underline"
                      >
                        Edit ₹
                      </button>
                      <button
                        type="button"
                        onClick={() => setCustModalDish(item)}
                        className="text-xs font-semibold text-stone-600 underline"
                      >
                        + Add-on
                      </button>
                      <button
                        type="button"
                        onClick={() => setRecipeModalDish(item)}
                        className="text-xs font-semibold text-stone-600 underline"
                      >
                        Recipe
                      </button>
                      <button
                        type="button"
                        onClick={() => deleteDishMutation.mutate(item.id)}
                        className="text-rose-600 hover:text-rose-800"
                        title="Delete dish"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        toggleMenuAvailability.mutate({
                          id: item.id,
                          isAvailable: !item.is_available,
                        })
                      }
                      className={`rounded-lg px-3 py-1 text-xs font-bold ${
                        item.is_available
                          ? 'bg-emerald-100 text-emerald-800'
                          : 'bg-rose-100 text-rose-800'
                      }`}
                    >
                      {item.is_available ? 'Available' : 'Unavailable'}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* ==================== INVENTORY ==================== */}
        {tab === 'inventory' && (
          <div className="space-y-6">
            <div className="grid gap-6 lg:grid-cols-2">
              <div className="rounded-2xl border border-slate-200 bg-white p-5">
                <h3 className="font-display text-base font-bold">Add Ingredient</h3>
                <div className="mt-3 grid gap-2.5 sm:grid-cols-2">
                  <input
                    value={ingName}
                    onChange={(e) => setIngName(e.target.value)}
                    placeholder="Ingredient Name"
                    className="rounded-xl border border-slate-300 px-3 py-2 text-sm"
                  />
                  <input
                    value={ingUnit}
                    onChange={(e) => setIngUnit(e.target.value)}
                    placeholder="Unit (kg, litre, pcs)"
                    className="rounded-xl border border-slate-300 px-3 py-2 text-sm"
                  />
                  <input
                    type="number"
                    value={ingStock}
                    onChange={(e) => setIngStock(e.target.value)}
                    placeholder="Opening Stock"
                    className="rounded-xl border border-slate-300 px-3 py-2 text-sm font-mono"
                  />
                  <input
                    type="number"
                    value={ingThreshold}
                    onChange={(e) => setIngThreshold(e.target.value)}
                    placeholder="Min Threshold"
                    className="rounded-xl border border-slate-300 px-3 py-2 text-sm font-mono"
                  />
                  <input
                    type="number"
                    value={ingCost}
                    onChange={(e) => setIngCost(e.target.value)}
                    placeholder="Cost/Unit (₹)"
                    className="rounded-xl border border-slate-300 px-3 py-2 text-sm font-mono"
                  />
                  <button
                    type="button"
                    disabled={!ingName.trim()}
                    onClick={() => saveIngredientMutation.mutate()}
                    className="rounded-xl bg-slate-900 px-4 py-2 text-xs font-bold text-white"
                  >
                    Save Ingredient
                  </button>
                </div>
              </div>

              <div className="rounded-2xl border border-slate-200 bg-white p-5">
                <div className="flex items-center justify-between">
                  <h3 className="font-display text-base font-bold">Record Purchase / Wastage</h3>
                  <button
                    type="button"
                    onClick={() =>
                      void downloadProtectedPdf('/owner/inventory/export/csv', 'inventory.csv', {
                        useStaffAuth: true,
                      })
                    }
                    className="text-xs font-bold text-sky-700 underline"
                  >
                    Export CSV
                  </button>
                </div>
                <div className="mt-3 grid gap-2.5 sm:grid-cols-2">
                  <select
                    value={txIngId || inventoryQuery.data?.ingredients[0]?.id || ''}
                    onChange={(e) => setTxIngId(e.target.value)}
                    className="rounded-xl border border-slate-300 px-3 py-2 text-sm"
                  >
                    {inventoryQuery.data?.ingredients.map((i) => (
                      <option key={i.id} value={i.id}>
                        {i.name} ({i.current_stock} {i.unit})
                      </option>
                    ))}
                  </select>
                  <select
                    value={txType}
                    onChange={(e) => setTxType(e.target.value as typeof txType)}
                    className="rounded-xl border border-slate-300 px-3 py-2 text-sm"
                  >
                    <option value="PURCHASE">Stock Purchase (+)</option>
                    <option value="WASTAGE">Wastage (-)</option>
                    <option value="ADJUSTMENT">Manual Adjustment (+/-)</option>
                  </select>
                  <input
                    type="number"
                    step="0.01"
                    value={txQty}
                    onChange={(e) => setTxQty(e.target.value)}
                    placeholder="Quantity"
                    className="rounded-xl border border-slate-300 px-3 py-2 text-sm font-mono"
                  />
                  <input
                    value={txNotes}
                    onChange={(e) => setTxNotes(e.target.value)}
                    placeholder="Notes / Invoice ref"
                    className="rounded-xl border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => recordInvTxMutation.mutate()}
                  className="mt-3 rounded-xl bg-ember-600 px-4 py-2 text-xs font-bold text-white"
                >
                  Apply Inventory Transaction
                </button>
              </div>
            </div>

            <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                  <tr>
                    <th className="p-3.5">Ingredient</th>
                    <th className="p-3.5">Current Stock</th>
                    <th className="p-3.5">Min Threshold</th>
                    <th className="p-3.5">Cost / Unit</th>
                    <th className="p-3.5">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {inventoryQuery.data?.ingredients.map((i) => {
                    const low = i.current_stock <= i.min_threshold;
                    return (
                      <tr key={i.id}>
                        <td className="p-3.5 font-semibold">{i.name}</td>
                        <td className="p-3.5 font-mono">
                          {i.current_stock} {i.unit}
                        </td>
                        <td className="p-3.5 font-mono text-slate-500">
                          {i.min_threshold} {i.unit}
                        </td>
                        <td className="p-3.5 font-mono">
                          {formatCurrency(i.cost_per_unit_paise)}
                        </td>
                        <td className="p-3.5">
                          <span
                            className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${
                              low ? 'bg-rose-100 text-rose-800' : 'bg-emerald-100 text-emerald-800'
                            }`}
                          >
                            {low ? 'LOW STOCK' : 'HEALTHY'}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* ==================== STAFF & AUDIT LOGS ==================== */}
        {tab === 'staff' && isOwnerOrAdmin && (
          <div className="grid gap-6 lg:grid-cols-2">
            <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5">
              <h3 className="font-display text-base font-bold">Staff Accounts & Roles</h3>
              <div className="grid gap-2.5 sm:grid-cols-2">
                <input
                  value={staffName}
                  onChange={(e) => setStaffName(e.target.value)}
                  placeholder="Full Name"
                  className="rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
                <input
                  type="email"
                  value={staffEmail}
                  onChange={(e) => setStaffEmail(e.target.value)}
                  placeholder="Email"
                  className="rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
                <input
                  type="password"
                  value={staffPassword}
                  onChange={(e) => setStaffPassword(e.target.value)}
                  placeholder="Initial Password (8+ chars)"
                  className="rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
                <select
                  value={staffRole}
                  onChange={(e) => setStaffRole(e.target.value as StaffRole)}
                  className="rounded-xl border border-slate-300 px-3 py-2 text-sm"
                >
                  <option value="manager">Manager</option>
                  <option value="chef">Chef</option>
                  <option value="kitchen_staff">Kitchen Staff</option>
                  <option value="admin">Admin</option>
                  <option value="owner">Owner</option>
                </select>
              </div>
              <button
                type="button"
                disabled={!staffEmail || staffPassword.length < 8}
                onClick={() => createStaffMutation.mutate()}
                className="rounded-xl bg-slate-900 px-4 py-2 text-xs font-bold text-white"
              >
                Create Staff Account
              </button>

              <div className="divide-y divide-slate-100 border-t border-slate-100 pt-3 text-xs">
                {staffQuery.data?.staff.map((u) => (
                  <div key={u.userId} className="flex items-center justify-between py-2">
                    <div>
                      <p className="font-bold text-slate-900">{u.fullName}</p>
                      <p className="text-slate-500">{u.email}</p>
                    </div>
                    <span className="rounded-full bg-slate-100 px-2.5 py-0.5 font-bold uppercase">
                      {u.primaryRole}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-5">
              <h3 className="font-display text-base font-bold">Security & Financial Audit Trail</h3>
              <div className="mt-3 max-h-[420px] space-y-2 overflow-y-auto text-xs">
                {auditQuery.data?.logs.map((log) => (
                  <div key={log.id} className="rounded-xl border border-slate-100 bg-slate-50 p-3">
                    <div className="flex justify-between font-bold text-slate-800">
                      <span>{log.action}</span>
                      <span className="font-mono text-slate-500">
                        {new Date(log.created_at).toLocaleString()}
                      </span>
                    </div>
                    <p className="mt-0.5 text-slate-500">
                      Entity: {log.entity_type} • Role: {log.actor_role || 'staff'}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* ==================== BUSINESS & TAX SETTINGS ==================== */}
        {tab === 'settings' && isOwnerOrAdmin && activeSettingsForm && (
          <div className="max-w-3xl rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
            <h3 className="font-display text-lg font-bold text-slate-900">
              Restaurant Business & GST Tax Configuration
            </h3>
            <p className="mt-1 text-xs text-slate-500">
              Legally appropriate invoices require verified business details and tax settings.
            </p>

            <div className="mt-5 grid gap-4 sm:grid-cols-2">
              <div>
                <label className="text-xs font-bold text-slate-600">Restaurant Name</label>
                <input
                  value={activeSettingsForm.name}
                  onChange={(e) =>
                    setSettingsDraft({ ...activeSettingsForm, name: e.target.value })
                  }
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="text-xs font-bold text-slate-600">GSTIN (15-char)</label>
                <input
                  value={activeSettingsForm.gstin}
                  onChange={(e) =>
                    setSettingsDraft({ ...activeSettingsForm, gstin: e.target.value })
                  }
                  placeholder="29AABCS1429B1Z5"
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 font-mono text-sm"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="text-xs font-bold text-slate-600">Registered Address</label>
                <input
                  value={activeSettingsForm.address}
                  onChange={(e) =>
                    setSettingsDraft({ ...activeSettingsForm, address: e.target.value })
                  }
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="text-xs font-bold text-slate-600">Phone</label>
                <input
                  value={activeSettingsForm.phone}
                  onChange={(e) =>
                    setSettingsDraft({ ...activeSettingsForm, phone: e.target.value })
                  }
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="text-xs font-bold text-slate-600">Email</label>
                <input
                  value={activeSettingsForm.email}
                  onChange={(e) =>
                    setSettingsDraft({ ...activeSettingsForm, email: e.target.value })
                  }
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="text-xs font-bold text-slate-600">Order Billing Policy</label>
                <select
                  value={activeSettingsForm.orderPolicy}
                  onChange={(e) =>
                    setSettingsDraft({
                      ...activeSettingsForm,
                      orderPolicy: e.target.value as OrderPolicy,
                    })
                  }
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                >
                  <option value="RUNNING_TAB">Combine Orders into Running Table Bill</option>
                  <option value="SEPARATE_ORDER">Bill Each Order Separately</option>
                </select>
              </div>
              <div>
                <label className="text-xs font-bold text-slate-600">Service Charge (%)</label>
                <input
                  type="number"
                  step="0.5"
                  value={activeSettingsForm.serviceChargeBps / 100}
                  onChange={(e) =>
                    setSettingsDraft({
                      ...activeSettingsForm,
                      serviceChargeBps: Math.round(Number(e.target.value) * 100),
                    })
                  }
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 font-mono text-sm"
                />
              </div>
            </div>

            <div className="mt-4 space-y-2 text-xs font-semibold text-slate-700">
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={activeSettingsForm.requireQrToken}
                  onChange={(e) =>
                    setSettingsDraft({ ...activeSettingsForm, requireQrToken: e.target.checked })
                  }
                />
                Require rotated QR security token in table scan URLs
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={activeSettingsForm.autoSyncInventory}
                  onChange={(e) =>
                    setSettingsDraft({
                      ...activeSettingsForm,
                      autoSyncInventory: e.target.checked,
                    })
                  }
                />
                Auto-deduct recipe inventory on kitchen dispatch & sync dish availability
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={activeSettingsForm.businessDetailsVerified}
                  onChange={(e) =>
                    setSettingsDraft({
                      ...activeSettingsForm,
                      businessDetailsVerified: e.target.checked,
                    })
                  }
                />
                Business details verified for invoice generation
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={activeSettingsForm.taxConfigured}
                  onChange={(e) =>
                    setSettingsDraft({ ...activeSettingsForm, taxConfigured: e.target.checked })
                  }
                />
                GST / tax configuration verified
              </label>
            </div>

            {saveSettingsMutation.error && (
              <p className="mt-3 text-xs font-semibold text-rose-700">
                {saveSettingsMutation.error instanceof Error
                  ? saveSettingsMutation.error.message
                  : 'Unable to save settings'}
              </p>
            )}

            <button
              type="button"
              disabled={saveSettingsMutation.isPending}
              onClick={() => saveSettingsMutation.mutate()}
              className="mt-5 rounded-xl bg-ember-600 px-6 py-2.5 text-sm font-bold text-white hover:bg-ember-700"
            >
              {saveSettingsMutation.isPending ? 'Saving...' : 'Save Configuration'}
            </button>
          </div>
        )}
      </main>

      {custModalDish && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl">
            <h3 className="text-base font-bold text-slate-900">
              Add Customization • {custModalDish.name}
            </h3>
            <div className="mt-3 space-y-3">
              <input
                value={custGroup}
                onChange={(e) => setCustGroup(e.target.value)}
                placeholder="Group (e.g. Spice Level, Crust, Add-ons)"
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
              <input
                value={custOption}
                onChange={(e) => setCustOption(e.target.value)}
                placeholder="Option Name (e.g. Extra Cheese)"
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
              <div className="grid grid-cols-2 gap-2">
                <select
                  value={custType}
                  onChange={(e) => setCustType(e.target.value as 'single' | 'multiple')}
                  className="rounded-xl border border-slate-300 px-3 py-2 text-sm"
                >
                  <option value="single">Single Select</option>
                  <option value="multiple">Multi Select</option>
                </select>
                <input
                  type="number"
                  value={custPrice}
                  onChange={(e) => setCustPrice(e.target.value)}
                  placeholder="Extra ₹"
                  className="rounded-xl border border-slate-300 px-3 py-2 font-mono text-sm"
                />
              </div>
            </div>
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setCustModalDish(null)}
                className="rounded-xl border border-slate-300 px-4 py-2 text-xs font-bold"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={!custOption.trim()}
                onClick={() => addCustomizationMutation.mutate()}
                className="rounded-xl bg-slate-900 px-4 py-2 text-xs font-bold text-white"
              >
                Add Option
              </button>
            </div>
          </div>
        </div>
      )}

      {recipeModalDish && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl">
            <h3 className="text-base font-bold text-slate-900">
              Link Recipe Ingredient • {recipeModalDish.name}
            </h3>
            <p className="mt-1 text-xs text-slate-500">
              Automatically deducts stock when orders are dispatched to the kitchen.
            </p>
            <div className="mt-3 space-y-3">
              <select
                value={recipeIngId || inventoryQuery.data?.ingredients[0]?.id || ''}
                onChange={(e) => setRecipeIngId(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              >
                {inventoryQuery.data?.ingredients.map((i) => (
                  <option key={i.id} value={i.id}>
                    {i.name} ({i.unit})
                  </option>
                ))}
              </select>
              <input
                type="number"
                step="0.01"
                value={recipeQty}
                onChange={(e) => setRecipeQty(e.target.value)}
                placeholder="Quantity required per dish"
                className="w-full rounded-xl border border-slate-300 px-3 py-2 font-mono text-sm"
              />
            </div>
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRecipeModalDish(null)}
                className="rounded-xl border border-slate-300 px-4 py-2 text-xs font-bold"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => saveRecipeMutation.mutate()}
                className="rounded-xl bg-ember-600 px-4 py-2 text-xs font-bold text-white"
              >
                Save Recipe Link
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
