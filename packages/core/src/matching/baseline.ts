import { normalizeItemText } from './normalize.ts';
import type { CatalogItem, MatchResult } from './types.ts';

/**
 * Keyword baseline matcher (F3). Runs before the model and is the fallback when the
 * model is down (R5). Tries, in order: exact name, exact alternate name, then a
 * typo-tolerant comparison (R2 misspellings).
 */

/** Evidence assigned per match type, on the 0–100 scale used by the confidence score. */
export const BASELINE_EVIDENCE = { exact: 100, alias: 95, fuzzyMax: 85 } as const;

/** Minimum similarity (0–1) to accept a fuzzy match. */
export const FUZZY_THRESHOLD = 0.8;

/** Crude singular form so "bananas" matches "banana" and "tomatoes" matches "tomato". */
export function singularize(word: string): string {
  if (word.length <= 3) return word;
  if (word.endsWith('ies')) return word.slice(0, -3) + 'y';
  if (/(oes|ches|shes|xes|sses)$/.test(word)) return word.slice(0, -2);
  if (word.endsWith('s') && !word.endsWith('ss')) return word.slice(0, -1);
  return word;
}

export function canonical(text: string): string {
  return normalizeItemText(text).split(' ').filter(Boolean).map(singularize).join(' ');
}

/** Optimal string alignment distance (Levenshtein plus adjacent transpositions). */
export function editDistance(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;
  // Flat (m+1)×(n+1) table; `at` reads a cell that is always initialised.
  const w = n + 1;
  const d = new Array<number>((m + 1) * w).fill(0);
  const at = (i: number, j: number) => d[i * w + j] ?? 0;
  for (let i = 0; i <= m; i++) d[i * w] = i;
  for (let j = 0; j <= n; j++) d[j] = j;
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let v = Math.min(at(i - 1, j) + 1, at(i, j - 1) + 1, at(i - 1, j - 1) + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        v = Math.min(v, at(i - 2, j - 2) + 1);
      }
      d[i * w + j] = v;
    }
  }
  return at(m, n);
}

/** Short words get an absolute allowance instead: one edit for 4–7 letters ("mlik" → "milk"). */
export function withinShortWordAllowance(a: string, b: string): boolean {
  const x = a.replace(/\s+/g, '');
  const y = b.replace(/\s+/g, '');
  const len = Math.min(x.length, y.length);
  return len >= 4 && len <= 7 && editDistance(x, y) <= 1;
}

/** Similarity in [0, 1]; spaces are ignored so "pea nut butter" ~ "peanut butter". */
export function similarity(a: string, b: string): number {
  const x = a.replace(/\s+/g, '');
  const y = b.replace(/\s+/g, '');
  const longest = Math.max(x.length, y.length);
  if (longest === 0) return 1;
  return 1 - editDistance(x, y) / longest;
}

interface IndexEntry {
  key: string;
  item: CatalogItem;
  isAlias: boolean;
}

export interface BaselineIndex {
  byKey: Map<string, IndexEntry>;
  entries: IndexEntry[];
}

/** Build once per store and reuse for every list. */
export function buildBaselineIndex(catalog: readonly CatalogItem[]): BaselineIndex {
  const byKey = new Map<string, IndexEntry>();
  const entries: IndexEntry[] = [];
  const add = (text: string, item: CatalogItem, isAlias: boolean) => {
    const key = canonical(text);
    if (!key) return;
    const entry = { key, item, isAlias };
    entries.push(entry);
    // A primary name beats an alias that collides with it.
    const existing = byKey.get(key);
    if (!existing || (existing.isAlias && !isAlias)) byKey.set(key, entry);
  };
  for (const item of catalog) {
    add(item.name, item, false);
    for (const alt of item.altNames) add(alt, item, true);
  }
  return { byKey, entries };
}

export function matchBaseline(rawText: string, index: BaselineIndex): MatchResult {
  const key = canonical(rawText);
  if (!key) return { kind: 'none', reason: 'no_match' };

  const exact = index.byKey.get(key);
  if (exact) {
    return {
      kind: 'item',
      itemId: exact.item.id,
      source: exact.isAlias ? 'alias' : 'exact',
      evidence: exact.isAlias ? BASELINE_EVIDENCE.alias : BASELINE_EVIDENCE.exact,
    };
  }

  let best: { entry: IndexEntry; sim: number } | null = null;
  for (const entry of index.entries) {
    // Cheap length filter before the O(mn) distance.
    if (
      Math.abs(entry.key.length - key.length) >
      Math.ceil(key.length * (1 - FUZZY_THRESHOLD)) + 1
    ) {
      continue;
    }
    const sim = similarity(key, entry.key);
    if (!best || sim > best.sim || (sim === best.sim && best.entry.isAlias && !entry.isAlias)) {
      best = { entry, sim };
    }
  }
  if (best && (best.sim >= FUZZY_THRESHOLD || withinShortWordAllowance(key, best.entry.key))) {
    return {
      kind: 'item',
      itemId: best.entry.item.id,
      source: 'fuzzy',
      evidence: Math.round(BASELINE_EVIDENCE.fuzzyMax * best.sim),
    };
  }
  return { kind: 'none', reason: 'no_match' };
}
