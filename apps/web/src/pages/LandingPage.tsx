import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  AlertTriangle,
  CheckCircle2,
  ChefHat,
  ClipboardCheck,
  ExternalLink,
  Printer,
  QrCode,
  ShieldCheck,
  Sparkles,
  TrendingUp,
  UtensilsCrossed,
} from 'lucide-react';
import type { RestaurantTable } from '@restaurant/shared';
import { QrCodeCard } from '../components/QrCodeCard';

const SIX_TABLES: RestaurantTable[] = [1, 2, 3, 4, 5, 6].map((num) => {
  const padded = String(num).padStart(2, '0');
  return {
    id: `table-preview-${padded}`,
    restaurant_id: '11111111-1111-4111-8111-111111111111',
    table_code: `TABLE_${padded}`,
    table_number: padded,
    capacity: num <= 4 ? 2 : 4,
    zone: 'Indoor Dining',
    qr_secret: '',
    status: 'AVAILABLE',
    is_active: true,
  };
});

interface HealthResponse {
  ok: boolean;
  configured: boolean;
  missingEnvVars?: string[];
  paymentMode: string;
}

export function LandingPage() {
  const apiBase = import.meta.env.VITE_API_BASE_URL || '/api';
  const appBaseUrl = import.meta.env.VITE_APP_URL || window.location.origin;

  const healthQuery = useQuery({
    queryKey: ['api-health-banner'],
    queryFn: async (): Promise<HealthResponse> => {
      const res = await fetch(`${apiBase}/health`);
      return (await res.json()) as HealthResponse;
    },
    retry: false,
  });

  const health = healthQuery.data;

  return (
    <div className="min-h-screen bg-alabaster text-espresso">
      <header className="no-print border-b border-stone-200/80 bg-white/80 backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-ember-600 text-white shadow-sm">
              <UtensilsCrossed className="h-5 w-5" />
            </div>
            <div>
              <h1 className="font-display text-lg font-bold tracking-tight text-stone-900">
                Saffron & Ember Kitchen
              </h1>
              <p className="text-xs font-medium text-emerald-700">100% Pure Veg • QR Dining & Counter-Billing OS</p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <a
              href="#table-qr-codes"
              className="rounded-xl bg-ember-600 px-4 py-2 text-xs font-bold text-white shadow-sm hover:bg-ember-700 sm:text-sm"
            >
              6 Table QR Codes
            </a>
            <Link
              to="/login"
              className="rounded-xl border border-stone-300 bg-white px-4 py-2 text-xs font-bold text-stone-800 hover:bg-stone-50 sm:text-sm"
            >
              Staff Portal
            </Link>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 py-10">
        {/* Live Backend / Supabase Connection Status Banner */}
        {health && !health.configured && (
          <div className="no-print mb-8 rounded-2xl border-2 border-amber-300 bg-amber-50 p-5 shadow-sm">
            <div className="flex items-start gap-3">
              <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-700" />
              <div className="text-sm text-amber-950">
                <p className="font-bold">
                  Database Not Connected Yet — Setup Required Before Placing Orders
                </p>
                <p className="mt-1 text-xs leading-relaxed text-amber-900">
                  The QR codes below open each table&apos;s menu URL, and the Express backend is live,
                  but orders require your Supabase PostgreSQL database to be connected. Missing
                  environment variables:{' '}
                  <code className="rounded bg-amber-100 px-1.5 py-0.5 font-mono font-semibold">
                    {(health.missingEnvVars ?? []).join(', ')}
                  </code>
                </p>
                <ol className="mt-2 list-decimal space-y-1 pl-4 text-xs text-amber-900">
                  <li>
                    Create a free Supabase project and run{' '}
                    <code>supabase/migrations/001_schema.sql</code>,{' '}
                    <code>002_rpc_functions.sql</code>, <code>003_rls_and_storage.sql</code>, and{' '}
                    <code>supabase/seed.sql</code> in Supabase SQL Editor.
                  </li>
                  <li>
                    Add <code>SUPABASE_URL</code>, <code>SUPABASE_ANON_KEY</code>,{' '}
                    <code>SUPABASE_SERVICE_ROLE_KEY</code>, <code>VITE_SUPABASE_URL</code>,{' '}
                    <code>VITE_SUPABASE_ANON_KEY</code>, and <code>SESSION_HMAC_SECRET</code> in
                    Vercel Project Settings → Environment Variables, then Redeploy.
                  </li>
                </ol>
              </div>
            </div>
          </div>
        )}

        {health?.configured && (
          <div className="no-print mb-6 inline-flex items-center gap-2 rounded-full border border-emerald-200 bg-emerald-50 px-3.5 py-1.5 text-xs font-bold text-emerald-800">
            <CheckCircle2 className="h-4 w-4 text-emerald-600" /> Live Supabase Database Connected •
            Ready to Scan & Order
          </div>
        )}

        <section className="no-print grid gap-10 lg:grid-cols-12 lg:items-center">
          <div className="space-y-6 lg:col-span-7">
            <div className="inline-flex items-center gap-2 rounded-full border border-emerald-200 bg-emerald-50 px-3.5 py-1.5 text-xs font-bold text-emerald-800">
              <Sparkles className="h-3.5 w-3.5 text-emerald-600" /> 100% Pure Veg Kitchen • Mobile-First QR Ordering •
              Counter Billing
            </div>
            <h2 className="font-display text-4xl font-bold leading-tight text-stone-900 sm:text-5xl">
              Scan at your table. Track live from the kitchen. Settle at the counter.
            </h2>
            <p className="max-w-2xl text-base leading-relaxed text-stone-600">
              Every table has its own unique QR code (<code>TABLE_01</code> through{' '}
              <code>TABLE_06</code>). Scanning a table&apos;s QR code locks the dining session to
              that exact table number so the manager and kitchen know which table placed each order.
            </p>

            <div className="rounded-2xl border border-amber-200 bg-amber-50/80 p-4 text-sm text-amber-950">
              <strong>Counter-Only Settlement Policy:</strong> Guests order digitally and receive
              itemized PDF GST bills on their phones. All payments (Cash, UPI, GPay, PhonePe) happen
              at the restaurant counter and are manually confirmed by the manager.
            </div>
          </div>

          <div className="rounded-3xl border border-stone-200 bg-white p-6 shadow-lg lg:col-span-5">
            <div className="flex items-center gap-2 text-sm font-bold text-stone-900">
              <QrCode className="h-5 w-5 text-ember-600" /> Quick Table Launch & Staff Portals
            </div>
            <p className="mt-1 text-xs text-stone-500">
              Open any table menu directly or sign in to Manager / Kitchen / Owner dashboards.
            </p>

            <div className="mt-4 grid grid-cols-3 gap-2.5">
              {SIX_TABLES.map((tbl) => (
                <Link
                  key={tbl.table_code}
                  to={`/menu?table=${tbl.table_code}`}
                  className="flex flex-col items-center rounded-xl border border-stone-200 bg-stone-50 px-3 py-3 text-center transition hover:border-ember-500 hover:bg-ember-50"
                >
                  <QrCode className="h-5 w-5 text-stone-700" />
                  <span className="mt-1.5 font-mono text-xs font-bold text-stone-900">
                    {tbl.table_code}
                  </span>
                </Link>
              ))}
            </div>

            <div className="mt-6 space-y-2 border-t border-stone-100 pt-5">
              <p className="text-xs font-bold uppercase tracking-wider text-stone-400">
                Staff Dashboards (Protected)
              </p>
              <div className="grid grid-cols-3 gap-2">
                <Link
                  to="/manager"
                  className="flex flex-col items-center rounded-xl border border-stone-200 p-3 text-center text-xs font-semibold text-stone-800 hover:bg-stone-50"
                >
                  <ClipboardCheck className="mb-1 h-4 w-4 text-sky-600" />
                  Manager
                </Link>
                <Link
                  to="/kitchen"
                  className="flex flex-col items-center rounded-xl border border-stone-200 p-3 text-center text-xs font-semibold text-stone-800 hover:bg-stone-50"
                >
                  <ChefHat className="mb-1 h-4 w-4 text-orange-600" />
                  Kitchen
                </Link>
                <Link
                  to="/owner"
                  className="flex flex-col items-center rounded-xl border border-stone-200 p-3 text-center text-xs font-semibold text-stone-800 hover:bg-stone-50"
                >
                  <TrendingUp className="mb-1 h-4 w-4 text-emerald-600" />
                  Owner
                </Link>
              </div>
            </div>
          </div>
        </section>

        {/* 6 Scannable Printable Table QR Codes */}
        <section id="table-qr-codes" className="mt-14 space-y-5">
          <div className="no-print flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="font-display text-2xl font-bold text-stone-900">
                6 Unique Table QR Codes (Table 01 – Table 06)
              </h3>
              <p className="mt-1 text-sm text-stone-600">
                Scan any QR code below with Google Lens or your phone camera. Each QR encodes its own
                table identifier so orders appear under that exact table in the Manager Dashboard.
              </p>
            </div>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-2 rounded-xl bg-stone-900 px-4 py-2.5 text-xs font-bold text-white hover:bg-stone-800"
            >
              <Printer className="h-4 w-4" /> Print All 6 QR Standees
            </button>
          </div>

          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {SIX_TABLES.map((tbl) => (
              <div key={tbl.table_code} className="space-y-2">
                <QrCodeCard
                  restaurantName="Saffron & Ember Kitchen"
                  table={tbl}
                  baseUrl={appBaseUrl}
                  includeToken={false}
                />
                <Link
                  to={`/menu?table=${tbl.table_code}`}
                  className="no-print flex w-full items-center justify-center gap-1.5 rounded-xl border border-ember-200 bg-ember-50 py-2 text-xs font-bold text-ember-700 hover:bg-ember-100"
                >
                  Open {tbl.table_code} Menu <ExternalLink className="h-3.5 w-3.5" />
                </Link>
              </div>
            ))}
          </div>
        </section>

        <section className="no-print mt-14 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[
            {
              icon: QrCode,
              title: 'Isolated Table Sessions',
              desc: 'Every table QR initializes a server-signed session preventing cross-table order access.',
            },
            {
              icon: ChefHat,
              title: 'Multi-Station KDS',
              desc: 'Dishes automatically route to Main Kitchen, Tandoor, Beverages, or Desserts.',
            },
            {
              icon: ShieldCheck,
              title: 'Deterministic GST Engine',
              desc: 'Backend calculates integer-paise CGST/SGST, discounts, running bills, and PDFs.',
            },
            {
              icon: Sparkles,
              title: 'Verified AI Concierge',
              desc: 'Answers dietary & allergen questions grounded strictly in live DB availability.',
            },
          ].map((feat) => (
            <div key={feat.title} className="rounded-2xl border border-stone-200 bg-white p-5">
              <feat.icon className="h-6 w-6 text-ember-600" />
              <h3 className="mt-3 font-display text-base font-bold text-stone-900">{feat.title}</h3>
              <p className="mt-1 text-xs leading-relaxed text-stone-600">{feat.desc}</p>
            </div>
          ))}
        </section>
      </main>
    </div>
  );
}
