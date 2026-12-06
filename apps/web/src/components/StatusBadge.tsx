const TONES: Record<string, string> = {
  PLACED: 'bg-amber-100 text-amber-900 border-amber-200',
  CONFIRMED: 'bg-sky-100 text-sky-900 border-sky-200',
  SENT_TO_KITCHEN: 'bg-indigo-100 text-indigo-900 border-indigo-200',
  PREPARING: 'bg-orange-100 text-orange-900 border-orange-200',
  READY: 'bg-emerald-100 text-emerald-900 border-emerald-200',
  SERVED: 'bg-teal-100 text-teal-900 border-teal-200',
  CANCELLED: 'bg-rose-100 text-rose-900 border-rose-200',
  REJECTED: 'bg-rose-100 text-rose-900 border-rose-200',
  UNPAID: 'bg-rose-100 text-rose-900 border-rose-200',
  PARTIALLY_PAID: 'bg-amber-100 text-amber-900 border-amber-200',
  PAID: 'bg-emerald-100 text-emerald-900 border-emerald-200',
  AVAILABLE: 'bg-emerald-100 text-emerald-900 border-emerald-200',
  OCCUPIED: 'bg-sky-100 text-sky-900 border-sky-200',
  ORDER_PENDING: 'bg-amber-100 text-amber-900 border-amber-200',
  FOOD_PREPARING: 'bg-orange-100 text-orange-900 border-orange-200',
  BILL_REQUESTED: 'bg-purple-100 text-purple-900 border-purple-200',
  PAYMENT_PENDING: 'bg-rose-100 text-rose-900 border-rose-200',
  NEW: 'bg-amber-100 text-amber-900 border-amber-200',
  ACCEPTED: 'bg-sky-100 text-sky-900 border-sky-200',
};

export function StatusBadge({ status }: { status: string }) {
  const cls = TONES[status] ?? 'bg-stone-100 text-stone-800 border-stone-200';
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wide ${cls}`}
    >
      {status.replace(/_/g, ' ')}
    </span>
  );
}
