import { Link } from 'react-router-dom';
import {
  ChefHat,
  ClipboardCheck,
  QrCode,
  ShieldCheck,
  Sparkles,
  TrendingUp,
  UtensilsCrossed,
} from 'lucide-react';

const SAMPLE_TABLES = ['TABLE_01', 'TABLE_02', 'TABLE_03', 'TABLE_04', 'TABLE_05', 'TABLE_06'];

export function LandingPage() {
  return (
    <div className="min-h-screen bg-alabaster text-espresso">
      <header className="border-b border-stone-200/80 bg-white/80 backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-ember-600 text-white shadow-sm">
              <UtensilsCrossed className="h-5 w-5" />
            </div>
            <div>
              <h1 className="font-display text-lg font-bold tracking-tight text-stone-900">
                Saffron & Ember Kitchen
              </h1>
              <p className="text-xs text-stone-500">QR Dining & Counter-Billing OS</p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <Link
              to="/menu?table=TABLE_01"
              className="rounded-xl bg-ember-600 px-4 py-2 text-xs font-bold text-white shadow-sm hover:bg-ember-700 sm:text-sm"
            >
              Open Table 01 Menu
            </Link>
            <Link
              to="/login"
              className="rounded-xl border border-stone-300 bg-white px-4 py-2 text-xs font-bold text-stone-800 hover:bg-stone-50 sm:text-sm"
            >
              Staff Portal
            </Link>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 py-12">
        <section className="grid gap-10 lg:grid-cols-12 lg:items-center">
          <div className="space-y-6 lg:col-span-7">
            <div className="inline-flex items-center gap-2 rounded-full border border-ember-200 bg-ember-50 px-3.5 py-1.5 text-xs font-bold text-ember-700">
              <Sparkles className="h-3.5 w-3.5" /> Mobile-First QR Ordering • Real-Time Kitchen • Counter Billing
            </div>
            <h2 className="font-display text-4xl font-bold leading-tight text-stone-900 sm:text-5xl">
              Scan at your table. Track live from the kitchen. Settle at the counter.
            </h2>
            <p className="max-w-2xl text-base leading-relaxed text-stone-600">
              A complete restaurant operating platform connecting table-scoped QR menus, AI dish
              guidance, manager approval, station-routed kitchen displays, automated GST billing, and
              staff-confirmed counter collections.
            </p>

            <div className="rounded-2xl border border-amber-200 bg-amber-50/80 p-4 text-sm text-amber-950">
              <strong>Counter-Only Settlement Policy:</strong> Guests order digitally and receive
              itemized PDF GST bills on their phones. All payments (Cash, UPI, GPay, PhonePe) happen
              at the restaurant counter and are manually confirmed by the manager.
            </div>
          </div>

          <div className="rounded-3xl border border-stone-200 bg-white p-6 shadow-lg lg:col-span-5">
            <div className="flex items-center gap-2 text-sm font-bold text-stone-900">
              <QrCode className="h-5 w-5 text-ember-600" /> Quick Table QR Launch
            </div>
            <p className="mt-1 text-xs text-stone-500">
              Simulate scanning a table QR code or open an employee workspace below.
            </p>

            <div className="mt-4 grid grid-cols-3 gap-2.5">
              {SAMPLE_TABLES.map((code) => (
                <Link
                  key={code}
                  to={`/menu?table=${code}`}
                  className="flex flex-col items-center rounded-xl border border-stone-200 bg-stone-50 px-3 py-3 text-center transition hover:border-ember-500 hover:bg-ember-50"
                >
                  <QrCode className="h-5 w-5 text-stone-700" />
                  <span className="mt-1.5 font-mono text-xs font-bold text-stone-900">{code}</span>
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

        <section className="mt-14 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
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
