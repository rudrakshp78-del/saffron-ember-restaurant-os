import { useState } from 'react';
import { Bot, Plus, Send, Sparkles, X } from 'lucide-react';
import { formatCurrency, type MenuItem } from '@restaurant/shared';
import { apiFetch } from '../lib/api';
import { DietaryBadge } from './DietaryBadge';

interface SuggestedDish {
  id: string;
  name: string;
  pricePaise: number;
  dietaryType: MenuItem['dietary_type'];
  prepTimeMinutes: number;
  imageUrl: string | null;
  allergens: string[];
}

interface AiMessage {
  role: 'user' | 'assistant';
  content: string;
  suggestions?: SuggestedDish[];
}

interface AiConciergeDrawerProps {
  open: boolean;
  sessionToken: string;
  currencySymbol: string;
  menuItems: MenuItem[];
  onClose: () => void;
  onSelectDish: (item: MenuItem) => void;
}

const QUICK_PROMPTS = [
  'What are your chef special pure veg dishes?',
  'Recommend quick dishes under 15 min',
  'Suggest a great Indian dinner combo',
  'Any nut-free eggless desserts?',
];

export function AiConciergeDrawer({
  open,
  sessionToken,
  currencySymbol,
  menuItems,
  onClose,
  onSelectDish,
}: AiConciergeDrawerProps) {
  const [messages, setMessages] = useState<AiMessage[]>([
    {
      role: 'assistant',
      content:
        'Hello! I am your Pure Veg Menu Concierge. All dishes in our kitchen are 100% Vegetarian & Eggless. Ask me about signature curries, sourdough pizzas, spice levels, ingredients, or allergens!',
    },
  ]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);

  if (!open) return null;

  const sendMessage = async (text: string) => {
    const trimmed = text.trim();
    if (!trimmed || loading) return;

    const nextHistory = [...messages, { role: 'user' as const, content: trimmed }];
    setMessages(nextHistory);
    setInput('');
    setLoading(true);

    try {
      const res = await apiFetch<{
        reply: string;
        suggestedItems: SuggestedDish[];
      }>('/customer/ai-assistant', {
        method: 'POST',
        customerSessionToken: sessionToken,
        body: {
          message: trimmed,
          history: nextHistory.slice(-6).map((m) => ({ role: m.role, content: m.content })),
        },
      });

      setMessages((prev) => [
        ...prev,
        {
          role: 'assistant',
          content: res.reply,
          suggestions: res.suggestedItems,
        },
      ]);
    } catch {
      setMessages((prev) => [
        ...prev,
        {
          role: 'assistant',
          content: 'Unable to reach the menu concierge right now. Please browse the menu directly.',
        },
      ]);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/40 backdrop-blur-sm">
      <div className="flex h-full w-full max-w-md flex-col bg-alabaster shadow-2xl">
        <div className="flex items-center justify-between border-b border-stone-200 bg-white px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-ember-100 text-ember-700">
              <Sparkles className="h-5 w-5" />
            </div>
            <div>
              <h3 className="font-display text-base font-bold text-stone-900">Ask Chef AI</h3>
              <p className="text-xs text-stone-500">Live verified menu & allergen assistant</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-full p-2 text-stone-500 hover:bg-stone-100"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-4">
          <div className="flex flex-wrap gap-1.5">
            {QUICK_PROMPTS.map((q) => (
              <button
                key={q}
                type="button"
                onClick={() => void sendMessage(q)}
                className="rounded-full border border-stone-200 bg-white px-3 py-1.5 text-xs font-medium text-stone-700 hover:border-ember-400 hover:text-ember-700"
              >
                {q}
              </button>
            ))}
          </div>

          {messages.map((msg, idx) => (
            <div
              key={idx}
              className={`flex flex-col ${msg.role === 'user' ? 'items-end' : 'items-start'}`}
            >
              <div
                className={`max-w-[88%] whitespace-pre-line rounded-2xl px-4 py-3 text-sm leading-relaxed ${
                  msg.role === 'user'
                    ? 'bg-stone-900 text-white'
                    : 'border border-stone-200 bg-white text-stone-800 shadow-sm'
                }`}
              >
                {msg.role === 'assistant' && (
                  <div className="mb-1 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-ember-600">
                    <Bot className="h-3.5 w-3.5" /> Chef Concierge
                  </div>
                )}
                {msg.content}
              </div>

              {msg.suggestions && msg.suggestions.length > 0 && (
                <div className="mt-2 w-full space-y-2">
                  {msg.suggestions.map((sug) => {
                    const liveItem = menuItems.find((m) => m.id === sug.id && m.is_available);
                    if (!liveItem) return null;
                    return (
                      <div
                        key={sug.id}
                        className="flex items-center justify-between gap-3 rounded-xl border border-stone-200 bg-white p-3 shadow-sm"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            <DietaryBadge type={sug.dietaryType} />
                            <p className="truncate text-sm font-bold text-stone-900">{sug.name}</p>
                          </div>
                          <p className="mt-0.5 font-mono text-xs font-semibold text-ember-700">
                            {formatCurrency(sug.pricePaise, currencySymbol)} • ~{sug.prepTimeMinutes}m
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => onSelectDish(liveItem)}
                          className="inline-flex items-center gap-1 rounded-lg bg-ember-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-ember-700"
                        >
                          <Plus className="h-3.5 w-3.5" /> Add
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          ))}

          {loading && (
            <div className="inline-flex items-center gap-2 rounded-2xl border border-stone-200 bg-white px-4 py-2.5 text-xs text-stone-500">
              Checking live kitchen availability...
            </div>
          )}
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void sendMessage(input);
          }}
          className="flex items-center gap-2 border-t border-stone-200 bg-white p-3"
        >
          <input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Ask about dishes, spice, allergens..."
            className="flex-1 rounded-xl border border-stone-200 px-3.5 py-2.5 text-sm focus:border-ember-500 focus:outline-none"
          />
          <button
            type="submit"
            disabled={loading || !input.trim()}
            className="rounded-xl bg-ember-600 p-2.5 text-white hover:bg-ember-700 disabled:opacity-50"
          >
            <Send className="h-4 w-4" />
          </button>
        </form>
      </div>
    </div>
  );
}
