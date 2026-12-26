import type { InventoryCategory } from '../types/models';

const CATEGORY_ICON: Record<InventoryCategory, string> = {
  electronics: '🔌',
  documents: '📄',
  'weather-gear': '🧥',
  other: '🎒',
};

// First match wins, so accessories come before the device they belong to:
// "Laptop charger" is a charger, not a laptop.
const NAME_ICONS: [RegExp, string][] = [
  [/charger|adapter|cable|\bplug\b/i, '🔌'],
  [/power ?bank|battery/i, '🔋'],
  [/laptop|macbook/i, '💻'],
  [/headphone|earphone|earbud|airpod/i, '🎧'],
  [/\bphone\b/i, '📱'],
  [/camera/i, '📷'],
  [/umbrella/i, '☂️'],
  [/sunscreen/i, '☀️'],
  [/sunglasses|glasses/i, '🕶️'],
  [/bottle|\bwater\b/i, '💧'],
  [/snack|lunch|food/i, '🍎'],
  [/passport/i, '🛂'],
  [/boarding|ticket|voucher/i, '🎫'],
  [/wallet|\bcards?\b/i, '💳'],
  [/\bkeys?\b/i, '🔑'],
  [/medicine|\bmeds\b|tablets|pills/i, '💊'],
  [/shoe|sneaker/i, '👟'],
  [/jacket|coat|windbreaker|layers/i, '🧥'],
  [/cloth|attire|shirt|sleepwear/i, '👕'],
];

/** The icon for a packed item: by what it is, falling back to its category. */
export function itemIcon(name: string, category: InventoryCategory): string {
  return NAME_ICONS.find(([pattern]) => pattern.test(name))?.[1] ?? CATEGORY_ICON[category];
}
