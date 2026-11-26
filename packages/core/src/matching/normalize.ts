/**
 * Canonical form of a typed list entry. Used as the per-store cache key (F3),
 * so changing this function invalidates cache hits — bump NORMALIZE_VERSION.
 */
export const NORMALIZE_VERSION = 1;

const UNITS = [
  'lb',
  'lbs',
  'pound',
  'pounds',
  'oz',
  'ounce',
  'ounces',
  'g',
  'kg',
  'gram',
  'grams',
  'l',
  'ml',
  'liter',
  'liters',
  'gal',
  'gallon',
  'gallons',
  'qt',
  'quart',
  'quarts',
  'pack',
  'packs',
  'pk',
  'can',
  'cans',
  'box',
  'boxes',
  'bag',
  'bags',
  'bottle',
  'bottles',
  'jar',
  'jars',
  'dozen',
  'doz',
  'bunch',
  'bunches',
  'x',
  'of',
];
const UNIT_SET = new Set(UNITS);

export function normalizeItemText(raw: string): string {
  const words = raw
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '') // strip accents: jalapeño -> jalapeno
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);

  // Drop a leading quantity phrase: "2 lbs of bananas", "3x yogurt", "1 dozen eggs".
  let i = 0;
  while (i < words.length - 1) {
    const w = words[i] ?? '';
    if (/^\d+x?$/.test(w) || UNIT_SET.has(w)) i++;
    else break;
  }
  return words.slice(i).join(' ');
}
