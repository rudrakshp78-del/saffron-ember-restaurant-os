import { formatCurrency, type MenuItem } from '@restaurant/shared';
import type { AppConfig } from '../config/env.js';

export interface AiAssistantResult {
  reply: string;
  suggestedItems: Array<{
    id: string;
    name: string;
    pricePaise: number;
    dietaryType: MenuItem['dietary_type'];
    prepTimeMinutes: number;
    imageUrl: string | null;
    allergens: string[];
  }>;
  source: 'ai_gateway' | 'verified_catalog';
}

function toSuggestedCard(item: MenuItem) {
  return {
    id: item.id,
    name: item.name,
    pricePaise: item.price_paise,
    dietaryType: item.dietary_type,
    prepTimeMinutes: item.prep_time_minutes,
    imageUrl: item.image_url,
    allergens: item.allergens,
  };
}

function buildDeterministicMenuResponse(params: {
  message: string;
  dietaryPreference?: 'all' | 'veg' | 'non_veg' | 'egg';
  menuItems: MenuItem[];
  currencySymbol: string;
}): AiAssistantResult {
  const query = params.message.toLowerCase();
  const available = params.menuItems.filter((item) => item.is_available && item.dietary_type === 'veg');

  const askedNonVegOrEgg =
    params.dietaryPreference === 'non_veg' ||
    params.dietaryPreference === 'egg' ||
    /\b(non[\s-]?veg|chicken|salmon|meat|pepperoni|fish|seafood|lobster|mutton|egg|omelette)\b/.test(
      query
    );

  let pool = available;

  // Allergen exclusions explicitly requested by customer
  const excludedAllergens: string[] = [];
  if (/no dairy|dairy[\s-]?free|lactose/.test(query)) excludedAllergens.push('dairy');
  if (/no nut|nut[\s-]?free|peanut|tree nut/.test(query)) excludedAllergens.push('tree nuts');
  if (/gluten[\s-]?free|no gluten/.test(query)) excludedAllergens.push('gluten');
  if (excludedAllergens.length > 0) {
    pool = pool.filter(
      (item) =>
        !item.allergens.some((a) =>
          excludedAllergens.some((ex) => a.toLowerCase().includes(ex))
        )
    );
  }

  // Score by keyword match, popularity, and dietary match
  const keywords = query
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 3 && !['the', 'and', 'for', 'best', 'what', 'your', 'with', 'have', 'some'].includes(w));

  const scored = pool.map((item) => {
    let score = item.is_popular ? 3 : 0;
    const haystack = `${item.name} ${item.description} ${item.category_name ?? ''} ${item.ingredients_summary ?? ''} ${item.spice_level ?? ''}`.toLowerCase();
    for (const kw of keywords) {
      if (haystack.includes(kw)) score += 5;
    }
    if (/spicy|hot|fiery/.test(query) && /spicy|medium/i.test(item.spice_level ?? '')) score += 4;
    if (/mild|light|sweet|kids/.test(query) && /mild|none/i.test(item.spice_level ?? '')) score += 3;
    if (/quick|fast/.test(query) && item.prep_time_minutes <= 12) score += 4;
    if (/cheap|budget|affordable|under/.test(query)) {
      score += item.price_paise <= 35000 ? 4 : 0;
    }
    return { item, score };
  });

  scored.sort((a, b) => b.score - a.score || a.item.price_paise - b.item.price_paise);

  // Check if user asked directly about an unavailable dish
  const unavailableMatch = params.menuItems.find(
    (item) => !item.is_available && query.includes(item.name.toLowerCase().slice(0, 10))
  );

  const picks = scored.slice(0, 3).map((s) => s.item);

  if (picks.length === 0) {
    return {
      reply:
        'I checked our live menu and could not find currently available dishes matching all of those constraints. Please let me know if you would like to relax a filter or view our available Starters or Main Course items.',
      suggestedItems: [],
      source: 'verified_catalog',
    };
  }

  const lines = picks.map((p) => {
    const allergens = p.allergens.length > 0 ? `Allergens: ${p.allergens.join(', ')}` : 'No listed common allergens';
    return `• ${p.name} (${formatCurrency(p.price_paise, params.currencySymbol)}, ~${p.prep_time_minutes} min) — ${p.description} [${allergens}]`;
  });

  const prefix = askedNonVegOrEgg
    ? 'Note: We are a 100% Pure Vegetarian (Eggless) kitchen and do not serve non-veg or egg dishes. Here are our popular pure veg favorites currently available:'
    : unavailableMatch
      ? `Note: ${unavailableMatch.name} is currently marked unavailable. Here are verified available pure veg alternatives from our live menu:`
      : 'Here are verified 100% Pure Veg dishes currently available on our live menu:';

  return {
    reply: `${prefix}\n\n${lines.join('\n')}\n\nTap any suggested dish card below if you would like to customize and add it to your cart.`,
    suggestedItems: picks.map(toSuggestedCard),
    source: 'verified_catalog',
  };
}

export async function queryMenuAssistant(params: {
  config: AppConfig;
  message: string;
  dietaryPreference?: 'all' | 'veg' | 'non_veg' | 'egg';
  history?: Array<{ role: 'user' | 'assistant'; content: string }>;
  menuItems: MenuItem[];
  currencySymbol: string;
}): Promise<AiAssistantResult> {
  const { config, menuItems, currencySymbol } = params;
  const availableItems = menuItems.filter((m) => m.is_available && m.dietary_type === 'veg');
  const availableMap = new Map(availableItems.map((m) => [m.id, m]));

  const gatewayToken = config.aiGatewayApiKey || config.vercelOidcToken;
  const endpoint = gatewayToken
    ? 'https://ai-gateway.vercel.sh/v1/chat/completions'
    : config.openaiApiKey
      ? 'https://api.openai.com/v1/chat/completions'
      : null;

  const authToken = gatewayToken || config.openaiApiKey;
  if (!endpoint || !authToken) {
    return buildDeterministicMenuResponse(params);
  }

  const catalogSummary = menuItems
    .filter((m) => m.dietary_type === 'veg')
    .map((m) => ({
      id: m.id,
      name: m.name,
      category: m.category_name,
      price: formatCurrency(m.price_paise, currencySymbol),
      dietary: m.dietary_type,
      available: m.is_available,
      prepMinutes: m.prep_time_minutes,
      spiceLevel: m.spice_level,
      popular: m.is_popular,
      allergens: m.allergens,
      ingredients: m.ingredients_summary,
    }));

  const systemPrompt = [
    'You are the Menu Concierge AI for a 100% Pure Vegetarian (Eggless) restaurant. Answer ONLY using the verified JSON menu catalog provided below.',
    'STRICT RULES:',
    '1. NEVER invent dish names, prices, ingredients, or availability.',
    '2. NEVER claim an item with available=false is available.',
    '3. NEVER place or modify an order directly or quote a final bill total (all bills are computed deterministically at checkout).',
    '4. If a guest asks for non-veg or egg items, politely state that this is a 100% Pure Vegetarian (Eggless) kitchen and suggest our best pure veg dishes from the catalog.',
    '5. Respond with valid JSON only: {"reply": string, "suggestedItemIds": string[]} where suggestedItemIds contains at most 4 exact UUIDs from available=true items.',
    `Verified Live Pure Veg Menu Catalog:\n${JSON.stringify(catalogSummary)}`,
  ].join('\n');

  try {
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${authToken}`,
      },
      body: JSON.stringify({
        model: gatewayToken ? config.aiGatewayModel : 'gpt-4o-mini',
        temperature: 0.2,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: systemPrompt },
          ...(params.history ?? []).slice(-4),
          {
            role: 'user',
            content: params.dietaryPreference && params.dietaryPreference !== 'all'
              ? `[Dietary filter: ${params.dietaryPreference}] ${params.message}`
              : params.message,
          },
        ],
      }),
      signal: AbortSignal.timeout(12000),
    });

    if (!response.ok) {
      return buildDeterministicMenuResponse(params);
    }

    const json = (await response.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const rawContent = json.choices?.[0]?.message?.content;
    if (!rawContent) {
      return buildDeterministicMenuResponse(params);
    }

    const parsed = JSON.parse(rawContent) as {
      reply?: string;
      suggestedItemIds?: string[];
    };

    // Strictly filter suggestedItemIds to verified available database items
    const verifiedSuggestions = (parsed.suggestedItemIds ?? [])
      .map((id) => availableMap.get(id))
      .filter((item): item is MenuItem => Boolean(item))
      .slice(0, 4)
      .map(toSuggestedCard);

    if (!parsed.reply || typeof parsed.reply !== 'string') {
      return buildDeterministicMenuResponse(params);
    }

    return {
      reply: parsed.reply,
      suggestedItems: verifiedSuggestions,
      source: 'ai_gateway',
    };
  } catch {
    return buildDeterministicMenuResponse(params);
  }
}
