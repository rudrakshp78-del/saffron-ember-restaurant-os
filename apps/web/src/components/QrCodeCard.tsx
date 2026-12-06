import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { Download, Printer, RefreshCw } from 'lucide-react';
import type { RestaurantTable } from '@restaurant/shared';

interface QrCodeCardProps {
  restaurantName: string;
  table: RestaurantTable;
  baseUrl: string;
  includeToken: boolean;
  onRegenerate?: () => void;
  isRegenerating?: boolean;
}

export function QrCodeCard({
  restaurantName,
  table,
  baseUrl,
  includeToken,
  onRegenerate,
  isRegenerating,
}: QrCodeCardProps) {
  const [dataUrl, setDataUrl] = useState<string>('');
  const targetUrl = includeToken
    ? `${baseUrl}/menu?table=${encodeURIComponent(table.table_code)}&qr=${encodeURIComponent(table.qr_secret)}`
    : `${baseUrl}/menu?table=${encodeURIComponent(table.table_code)}`;

  useEffect(() => {
    QRCode.toDataURL(targetUrl, {
      width: 600,
      margin: 2,
      color: { dark: '#1C1917', light: '#FFFFFF' },
      errorCorrectionLevel: 'H',
    })
      .then(setDataUrl)
      .catch(() => setDataUrl(''));
  }, [targetUrl]);

  const handleDownload = () => {
    if (!dataUrl) return;
    const link = document.createElement('a');
    link.href = dataUrl;
    link.download = `${table.table_code}-QR.png`;
    link.click();
  };

  return (
    <div className="flex flex-col items-center rounded-2xl border border-stone-200 bg-white p-5 shadow-sm print:break-inside-avoid print:border-stone-400">
      <p className="font-display text-sm font-bold uppercase tracking-wider text-ember-700">
        {restaurantName}
      </p>
      <div className="mt-1 flex items-center gap-2">
        <span className="text-xl font-bold text-stone-900">Table {table.table_number}</span>
        <span className="rounded bg-stone-100 px-2 py-0.5 font-mono text-xs text-stone-600">
          {table.table_code}
        </span>
      </div>
      <p className="text-xs text-stone-500">
        {table.zone} • {table.capacity} Seats
      </p>

      <div className="my-4 rounded-xl border border-stone-200 bg-white p-3">
        {dataUrl ? (
          <img
            src={dataUrl}
            alt={`QR Code for ${table.table_code}`}
            className="h-44 w-44 object-contain"
          />
        ) : (
          <div className="flex h-44 w-44 items-center justify-center text-xs text-stone-400">
            Generating QR...
          </div>
        )}
      </div>

      <p className="text-center text-xs font-medium text-stone-700">
        Scan with Google Lens or Phone Camera to order & view live bill
      </p>
      <p className="mt-1 max-w-full truncate font-mono text-[10px] text-stone-400" title={targetUrl}>
        {targetUrl}
      </p>

      <div className="no-print mt-4 flex w-full flex-wrap gap-2">
        <button
          type="button"
          onClick={handleDownload}
          className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-stone-900 px-3 py-2 text-xs font-semibold text-white hover:bg-stone-800"
        >
          <Download className="h-3.5 w-3.5" /> PNG
        </button>
        <button
          type="button"
          onClick={() => window.print()}
          className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-stone-300 bg-white px-3 py-2 text-xs font-semibold text-stone-700 hover:bg-stone-50"
        >
          <Printer className="h-3.5 w-3.5" /> Print
        </button>
        {onRegenerate && (
          <button
            type="button"
            disabled={isRegenerating}
            onClick={onRegenerate}
            title="Regenerate QR security token"
            className="inline-flex items-center justify-center gap-1 rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-2 text-xs font-semibold text-amber-800 hover:bg-amber-100 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isRegenerating ? 'animate-spin' : ''}`} />
          </button>
        )}
      </div>
    </div>
  );
}
