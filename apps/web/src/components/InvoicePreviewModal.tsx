import { Download, Printer, X } from 'lucide-react';
import { COUNTER_PAYMENT_NOTICE, formatCurrency } from '@restaurant/shared';
import type { InvoiceDto } from '../types/api';
import { StatusBadge } from './StatusBadge';

interface InvoicePreviewModalProps {
  invoice: InvoiceDto;
  onClose: () => void;
  onDownloadPdf: () => void;
}

export function InvoicePreviewModal({
  invoice,
  onClose,
  onDownloadPdf,
}: InvoicePreviewModalProps) {
  const sym = invoice.business_snapshot.currency_symbol || '₹';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm">
      <div className="max-h-[92vh] w-full max-w-xl overflow-y-auto rounded-2xl bg-white p-6 shadow-2xl">
        <div className="no-print mb-4 flex items-center justify-between border-b border-stone-100 pb-3">
          <div className="flex items-center gap-2">
            <h3 className="font-display text-lg font-bold text-stone-900">
              {invoice.business_snapshot.gstin ? 'Tax Invoice' : 'Bill Receipt'}
            </h3>
            <StatusBadge status={invoice.payment_status} />
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onDownloadPdf}
              className="inline-flex items-center gap-1.5 rounded-lg bg-stone-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-stone-800"
            >
              <Download className="h-3.5 w-3.5" /> PDF
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-stone-300 px-3 py-1.5 text-xs font-semibold text-stone-700 hover:bg-stone-50"
            >
              <Printer className="h-3.5 w-3.5" /> Print
            </button>
            <button type="button" onClick={onClose} className="rounded-lg p-1.5 text-stone-500 hover:bg-stone-100">
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        <div className="space-y-4 text-sm">
          <div className="text-center">
            <h4 className="font-display text-xl font-bold text-stone-900">
              {invoice.business_snapshot.name}
            </h4>
            {invoice.business_snapshot.address && (
              <p className="text-xs text-stone-500">{invoice.business_snapshot.address}</p>
            )}
            <p className="text-xs text-stone-500">
              {invoice.business_snapshot.phone}
              {invoice.business_snapshot.gstin ? ` • GSTIN: ${invoice.business_snapshot.gstin}` : ''}
            </p>
          </div>

          <div className="flex justify-between rounded-xl bg-stone-50 px-4 py-2.5 font-mono text-xs text-stone-700">
            <div>
              <div>INV: {invoice.invoice_number}</div>
              <div>Date: {new Date(invoice.generated_at).toLocaleString()}</div>
            </div>
            <div className="text-right">
              <div>Table: {invoice.table_number}</div>
              <div>Session: {invoice.session_code}</div>
            </div>
          </div>

          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-stone-200 text-stone-500">
                <th className="py-2">Item</th>
                <th className="py-2 text-center">Qty</th>
                <th className="py-2 text-right">Rate</th>
                <th className="py-2 text-right">Total</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100">
              {invoice.items.map((item) => (
                <tr key={item.id}>
                  <td className="py-2 pr-2 font-medium text-stone-900">
                    {item.description}
                    <div className="text-[10px] text-stone-400">
                      GST {(item.gst_rate_bps / 100).toFixed(1)}%
                    </div>
                  </td>
                  <td className="py-2 text-center font-mono">{item.quantity}</td>
                  <td className="py-2 text-right font-mono">
                    {formatCurrency(item.unit_price_paise, sym)}
                  </td>
                  <td className="py-2 text-right font-mono font-semibold">
                    {formatCurrency(item.total_paise, sym)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>

          <div className="space-y-1.5 border-t border-stone-200 pt-3 text-xs">
            <div className="flex justify-between text-stone-600">
              <span>Subtotal</span>
              <span className="font-mono">{formatCurrency(invoice.subtotal_paise, sym)}</span>
            </div>
            {invoice.discount_paise > 0 && (
              <div className="flex justify-between text-emerald-700">
                <span>Discount {invoice.discount_reason ? `(${invoice.discount_reason})` : ''}</span>
                <span className="font-mono">- {formatCurrency(invoice.discount_paise, sym)}</span>
              </div>
            )}
            <div className="flex justify-between text-stone-600">
              <span>CGST</span>
              <span className="font-mono">{formatCurrency(invoice.cgst_paise, sym)}</span>
            </div>
            <div className="flex justify-between text-stone-600">
              <span>SGST</span>
              <span className="font-mono">{formatCurrency(invoice.sgst_paise, sym)}</span>
            </div>
            {invoice.service_charge_paise > 0 && (
              <div className="flex justify-between text-stone-600">
                <span>Service Charge</span>
                <span className="font-mono">{formatCurrency(invoice.service_charge_paise, sym)}</span>
              </div>
            )}
            <div className="flex justify-between border-t border-stone-200 pt-2 text-base font-bold text-stone-900">
              <span>Grand Total</span>
              <span className="font-mono">{formatCurrency(invoice.grand_total_paise, sym)}</span>
            </div>
            <div className="flex justify-between text-emerald-700">
              <span>Paid at Counter</span>
              <span className="font-mono">{formatCurrency(invoice.paid_paise, sym)}</span>
            </div>
            <div className="flex justify-between text-sm font-bold text-ember-700">
              <span>Balance Payable at Counter</span>
              <span className="font-mono">{formatCurrency(invoice.balance_paise, sym)}</span>
            </div>
          </div>

          {invoice.payments.length > 0 && (
            <div className="rounded-xl border border-stone-200 bg-stone-50 p-3">
              <p className="mb-1.5 text-xs font-bold text-stone-800">Counter Payment History</p>
              <div className="space-y-1 text-xs text-stone-600">
                {invoice.payments.map((p) => (
                  <div key={p.id} className="flex justify-between">
                    <span>
                      {p.method_label || p.payment_method} •{' '}
                      {new Date(p.received_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                    </span>
                    <span className="font-mono font-semibold text-stone-900">
                      {formatCurrency(p.amount_paise, sym)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {invoice.balance_paise > 0 ? (
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-center text-xs font-semibold text-amber-900">
              {COUNTER_PAYMENT_NOTICE}
            </div>
          ) : (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-center text-xs font-semibold text-emerald-900">
              Payment Completed at Counter • Thank you for dining with us!
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
