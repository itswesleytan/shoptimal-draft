import type { CategoryId } from '../domain/types.ts';
import type { StoreCategory } from './types.ts';

/**
 * The language model only picks a category from the store's frozen list, or "none" (F4).
 * It never invents an aisle. Anything that isn't an exact list entry is treated as "none".
 */

export const MODEL_NONE = 'none';

/** Evidence given to a validated model category answer (lower than a catalog hit). */
export const MODEL_CATEGORY_EVIDENCE = 70;

export function buildCategoryPrompt(
  itemText: string,
  categories: readonly StoreCategory[],
): string {
  const list = categories.map((c) => `- ${c.id}: ${c.label}`).join('\n');
  return [
    'You classify a grocery shopping-list entry into exactly one store category.',
    'Answer with only the category id from the list below, or "none" if no category clearly fits.',
    'Do not guess. Do not explain.',
    '',
    'Categories:',
    list,
    '',
    `Entry: ${JSON.stringify(itemText)}`,
  ].join('\n');
}

/** Returns a category id from the list, or null for "none" / anything not on the list. */
export function validateModelAnswer(
  answer: string | null | undefined,
  categories: readonly StoreCategory[],
): CategoryId | null {
  if (!answer) return null;
  const cleaned = answer
    .trim()
    .replace(/^["'`]+|["'`.]+$/g, '')
    .trim();
  if (cleaned.toLowerCase() === MODEL_NONE) return null;
  return categories.find((c) => c.id === cleaned)?.id ?? null;
}
