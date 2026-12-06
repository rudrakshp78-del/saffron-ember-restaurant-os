import { useMemo, useState } from 'react';
import { Minus, Plus, X } from 'lucide-react';
import { formatCurrency, type MenuCustomization, type MenuItem } from '@restaurant/shared';
import { DietaryBadge } from './DietaryBadge';

interface CustomizationModalProps {
  item: MenuItem;
  currencySymbol: string;
  onClose: () => void;
  onConfirm: (payload: {
    item: MenuItem;
    quantity: number;
    selectedCustomizations: MenuCustomization[];
    specialInstructions: string;
  }) => void;
}

export function CustomizationModal({
  item,
  currencySymbol,
  onClose,
  onConfirm,
}: CustomizationModalProps) {
  const [quantity, setQuantity] = useState(1);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [specialInstructions, setSpecialInstructions] = useState('');

  const grouped = useMemo(() => {
    const map = new Map<string, MenuCustomization[]>();
    for (const c of item.customizations ?? []) {
      if (!c.is_available) continue;
      const list = map.get(c.group_name) ?? [];
      list.push(c);
      map.set(c.group_name, list);
    }
    return [...map.entries()];
  }, [item.customizations]);

  const selectedCustomizations = useMemo(
    () => (item.customizations ?? []).filter((c) => selectedIds.includes(c.id)),
    [item.customizations, selectedIds]
  );

  const deltaPaise = selectedCustomizations.reduce((s, c) => s + c.price_delta_paise, 0);
  const unitTotalPaise = item.price_paise + deltaPaise;

  const toggleOption = (opt: MenuCustomization, groupOptions: MenuCustomization[]) => {
    if (opt.selection_type === 'single') {
      const groupIds = new Set(groupOptions.map((g) => g.id));
      setSelectedIds((prev) => [
        ...prev.filter((id) => !groupIds.has(id)),
        ...(prev.includes(opt.id) ? [] : [opt.id]),
      ]);
    } else {
      setSelectedIds((prev) =>
        prev.includes(opt.id) ? prev.filter((id) => id !== opt.id) : [...prev, opt.id]
      );
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 backdrop-blur-sm sm:items-center sm:p-4">
      <div className="max-h-[90vh] w-full max-w-lg overflow-hidden rounded-t-3xl bg-white shadow-2xl sm:rounded-3xl">
        <div className="flex items-start justify-between border-b border-stone-100 p-5">
          <div>
            <div className="flex items-center gap-2">
              <DietaryBadge type={item.dietary_type} showLabel />
              <span className="text-xs text-stone-500">• ~{item.prep_time_minutes} min</span>
            </div>
            <h3 className="mt-1 font-display text-xl font-bold text-stone-900">{item.name}</h3>
            <p className="mt-1 text-sm text-stone-600">{item.description}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-full p-2 text-stone-500 hover:bg-stone-100"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="max-h-[55vh] space-y-5 overflow-y-auto p-5">
          {item.allergens.length > 0 && (
            <div className="rounded-xl bg-amber-50 px-3.5 py-2 text-xs text-amber-900">
              <strong>Allergens:</strong> {item.allergens.join(', ')}
            </div>
          )}

          {grouped.map(([groupName, options]) => (
            <div key={groupName} className="space-y-2">
              <div className="flex items-center justify-between">
                <h4 className="text-sm font-bold text-stone-900">{groupName}</h4>
                <span className="text-xs text-stone-500">
                  {options[0]?.selection_type === 'single' ? 'Choose up to 1' : 'Optional add-ons'}
                </span>
              </div>
              <div className="space-y-2">
                {options.map((opt) => {
                  const active = selectedIds.includes(opt.id);
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => toggleOption(opt, options)}
                      className={`flex w-full items-center justify-between rounded-xl border px-3.5 py-2.5 text-left text-sm transition ${
                        active
                          ? 'border-ember-600 bg-ember-50 font-semibold text-ember-900'
                          : 'border-stone-200 bg-white text-stone-700 hover:border-stone-300'
                      }`}
                    >
                      <span>{opt.option_name}</span>
                      <span className="font-mono text-xs">
                        {opt.price_delta_paise > 0
                          ? `+${formatCurrency(opt.price_delta_paise, currencySymbol)}`
                          : 'Included'}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          ))}

          <div>
            <label className="block text-sm font-bold text-stone-900">
              Special Cooking Instructions
            </label>
            <textarea
              value={specialInstructions}
              onChange={(e) => setSpecialInstructions(e.target.value)}
              maxLength={300}
              rows={2}
              placeholder="e.g. Less oil, no raw onions, extra crispy..."
              className="mt-1.5 w-full rounded-xl border border-stone-200 px-3.5 py-2.5 text-sm focus:border-ember-500 focus:outline-none"
            />
          </div>
        </div>

        <div className="flex items-center justify-between gap-4 border-t border-stone-100 bg-stone-50 p-4">
          <div className="flex items-center rounded-xl border border-stone-300 bg-white">
            <button
              type="button"
              onClick={() => setQuantity((q) => Math.max(1, q - 1))}
              className="p-2.5 text-stone-700 hover:bg-stone-100"
            >
              <Minus className="h-4 w-4" />
            </button>
            <span className="w-8 text-center font-mono text-sm font-bold">{quantity}</span>
            <button
              type="button"
              onClick={() => setQuantity((q) => Math.min(50, q + 1))}
              className="p-2.5 text-stone-700 hover:bg-stone-100"
            >
              <Plus className="h-4 w-4" />
            </button>
          </div>

          <button
            type="button"
            onClick={() =>
              onConfirm({
                item,
                quantity,
                selectedCustomizations,
                specialInstructions: specialInstructions.trim(),
              })
            }
            className="flex-1 rounded-xl bg-ember-600 px-5 py-3 text-sm font-bold text-white shadow-md hover:bg-ember-700"
          >
            Add Item • {formatCurrency(unitTotalPaise * quantity, currencySymbol)}
          </button>
        </div>
      </div>
    </div>
  );
}
