import type { DietaryType } from '@restaurant/shared';

export function DietaryBadge({ type, showLabel = false }: { type: DietaryType; showLabel?: boolean }) {
  const color =
    type === 'veg'
      ? { border: 'border-emerald-700', fill: 'bg-emerald-700', text: 'text-emerald-800', label: 'Veg' }
      : type === 'egg'
        ? { border: 'border-amber-600', fill: 'bg-amber-600', text: 'text-amber-700', label: 'Egg' }
        : { border: 'border-red-700', fill: 'bg-red-700', text: 'text-red-800', label: 'Non-Veg' };

  return (
    <span className="inline-flex items-center gap-1.5" title={color.label}>
      <span
        className={`inline-flex h-4 w-4 items-center justify-center rounded-[3px] border-[1.5px] ${color.border} bg-white`}
      >
        <span className={`h-2 w-2 rounded-full ${color.fill}`} />
      </span>
      {showLabel && <span className={`text-xs font-semibold ${color.text}`}>{color.label}</span>}
    </span>
  );
}
