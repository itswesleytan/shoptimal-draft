import type { CategoryId, ItemId, StoreId } from '../domain/types.ts';
import { matchBaseline, type BaselineIndex } from './baseline.ts';
import { MODEL_CATEGORY_EVIDENCE, validateModelAnswer } from './model.ts';
import { normalizeItemText } from './normalize.ts';
import type { MatchResult, StoreCategory } from './types.ts';

/**
 * F3/F4 matching pipeline for one list entry:
 *   normalize → per-store cache → keyword baseline → model (on a miss) → validate → cache write.
 * All I/O is injected so the same code runs in the edge function and in tests.
 */

export interface CachedMatch {
  itemId: ItemId | null;
  categoryId: CategoryId | null;
  evidence: number;
}

export interface MatchDeps {
  storeId: StoreId;
  index: BaselineIndex;
  categories: readonly StoreCategory[];
  cacheGet(storeId: StoreId, key: string): Promise<CachedMatch | null>;
  cachePut(storeId: StoreId, key: string, value: CachedMatch): Promise<void>;
  /** Returns the raw model answer. Throws or rejects when the model is unavailable. */
  askModel?(itemText: string, categories: readonly StoreCategory[]): Promise<string>;
}

export async function matchItem(rawText: string, deps: MatchDeps): Promise<MatchResult> {
  const key = normalizeItemText(rawText);
  if (!key) return { kind: 'none', reason: 'no_match' };

  const cached = await safe(() => deps.cacheGet(deps.storeId, key));
  if (cached) {
    if (cached.itemId)
      return { kind: 'item', itemId: cached.itemId, source: 'cache', evidence: cached.evidence };
    if (cached.categoryId) {
      return {
        kind: 'category',
        categoryId: cached.categoryId,
        source: 'cache',
        evidence: cached.evidence,
      };
    }
    // A cached "none" is a real answer: don't pay for the model again.
    return { kind: 'none', reason: 'no_match' };
  }

  const baseline = matchBaseline(rawText, deps.index);
  if (baseline.kind === 'item') {
    await safe(() =>
      deps.cachePut(deps.storeId, key, {
        itemId: baseline.itemId,
        categoryId: null,
        evidence: baseline.evidence,
      }),
    );
    return baseline;
  }

  if (!deps.askModel) return { kind: 'none', reason: 'model_unavailable' };
  let answer: string;
  try {
    answer = await deps.askModel(rawText, deps.categories);
  } catch {
    // Model down (R5): don't cache, so a later list can retry.
    return { kind: 'none', reason: 'model_unavailable' };
  }

  const categoryId = validateModelAnswer(answer, deps.categories);
  await safe(() =>
    deps.cachePut(deps.storeId, key, {
      itemId: null,
      categoryId,
      evidence: categoryId ? MODEL_CATEGORY_EVIDENCE : 0,
    }),
  );
  return categoryId
    ? { kind: 'category', categoryId, source: 'model', evidence: MODEL_CATEGORY_EVIDENCE }
    : { kind: 'none', reason: 'no_match' };
}

/** Cache trouble must never fail a match. */
async function safe<T>(fn: () => Promise<T>): Promise<T | null> {
  try {
    return await fn();
  } catch {
    return null;
  }
}
