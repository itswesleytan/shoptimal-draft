import { describe, expect, it, vi } from 'vitest';
import {
  FIXTURE_NOW,
  fixtureCatalog,
  fixtureCategories,
  fixturePlacements,
} from '../testing/catalog.ts';
import {
  buildBaselineIndex,
  canonical,
  editDistance,
  matchBaseline,
  singularize,
} from './baseline.ts';
import { buildCategoryPrompt, validateModelAnswer } from './model.ts';
import { matchItem, type CachedMatch, type MatchDeps } from './pipeline.ts';
import { freshnessEvidence, resolveCategoryPlacement, resolvePlacement } from './placement.ts';

const index = buildBaselineIndex(fixtureCatalog);
const placement = (id: string) => fixturePlacements.find((p) => p.itemId === id)!;

describe('baseline helpers', () => {
  it.each([
    ['bananas', 'banana'],
    ['tomatoes', 'tomato'],
    ['berries', 'berry'],
    ['peaches', 'peach'],
    ['glass', 'glass'],
    ['eggs', 'egg'],
    ['gas', 'gas'],
  ])('singularize(%s) = %s', (a, b) => expect(singularize(a)).toBe(b));

  it('canonical strips quantities and plurals', () => {
    expect(canonical('2 lbs of Bananas')).toBe('banana');
  });

  it('editDistance counts a transposition as one edit', () => {
    expect(editDistance('milk', 'mlik')).toBe(1);
    expect(editDistance('kitten', 'sitting')).toBe(3);
    expect(editDistance('', 'abc')).toBe(3);
  });
});

describe('matchBaseline (F3)', () => {
  it('exact name match, ignoring case, plural and quantity', () => {
    expect(matchBaseline('2 bananas', index)).toEqual({
      kind: 'item',
      itemId: 'banana',
      source: 'exact',
      evidence: 100,
    });
    expect(matchBaseline('BANANA', index)).toMatchObject({ itemId: 'banana', source: 'exact' });
  });

  it('alternate names resolve to the same item (F17)', () => {
    expect(matchBaseline('garbanzo beans', index)).toMatchObject({
      itemId: 'chickpea',
      source: 'alias',
      evidence: 95,
    });
    expect(matchBaseline('whole milk', index)).toMatchObject({ itemId: 'milk', source: 'alias' });
  });

  // R2: the misspelling set will come from the held-out survey; these are representative.
  it.each([
    ['chikpeas', 'chickpea'],
    ['bananna', 'banana'],
    ['grek yogurt', 'yogurt'],
    ['peanutbutter', 'pb'],
    ['peanut buter', 'pb'],
    ['garbonzo beans', 'chickpea'],
    ['mlik', 'milk'],
  ])('tolerates the misspelling %j', (text, itemId) => {
    const r = matchBaseline(text, index);
    expect(r).toMatchObject({ kind: 'item', itemId, source: 'fuzzy' });
    if (r.kind === 'item') expect(r.evidence).toBeLessThan(85.01);
  });

  it.each(['za’atar', 'motor oil', 'xyz', '', '   '])('returns none for %j', (text) => {
    expect(matchBaseline(text, index).kind).toBe('none');
  });

  it('prefers a primary name over a colliding alias', () => {
    const idx = buildBaselineIndex([
      { id: 'a', name: 'Beans', altNames: [], categoryId: null, hint: null },
      { id: 'b', name: 'Green beans', altNames: ['Beans'], categoryId: null, hint: null },
    ]);
    expect(matchBaseline('beans', idx)).toMatchObject({ itemId: 'a', source: 'exact' });
  });
});

describe('model answer validation (F4)', () => {
  it.each([
    ['spices', 'spices'],
    ['  spices\n', 'spices'],
    ['"dairy"', 'dairy'],
    ['canned.', 'canned'],
  ])('accepts %j as %j', (answer, id) =>
    expect(validateModelAnswer(answer, fixtureCategories)).toBe(id),
  );

  it.each([
    'none',
    'NONE',
    '',
    null,
    undefined,
    'bakery',
    'Spices and seasonings',
    'spices, dairy',
    'Aisle 5',
  ])('treats %j as none (no invented categories)', (answer) =>
    expect(validateModelAnswer(answer, fixtureCategories)).toBeNull(),
  );

  it('prompt lists every category and quotes the entry', () => {
    const p = buildCategoryPrompt('za"atar', fixtureCategories);
    for (const c of fixtureCategories) expect(p).toContain(`- ${c.id}: ${c.label}`);
    expect(p).toContain('Entry: "za\\"atar"');
    expect(p).toContain('"none"');
  });
});

describe('placement resolution (F15, Goal 2)', () => {
  it('fresh, double-checked, exact match → located at 100', () => {
    expect(
      resolvePlacement({ matchEvidence: 100, record: placement('banana'), now: FIXTURE_NOW }),
    ).toEqual({
      kind: 'located',
      nodeId: 'a1',
      aisleLabel: 'Aisle 1',
      section: null,
      confidence: 100,
      flagged: false,
    });
  });

  it('a confirmed report drops 100 → 65 and flags the aisle, which still shows', () => {
    const p = resolvePlacement({ matchEvidence: 100, record: placement('egg'), now: FIXTURE_NOW });
    expect(p).toMatchObject({ kind: 'located', confidence: 65, flagged: true });
  });

  it('no verified aisle → unknown', () => {
    expect(
      resolvePlacement({ matchEvidence: 100, record: placement('cereal'), now: FIXTURE_NOW }),
    ).toEqual({
      kind: 'unknown',
      reason: 'no_verified_aisle',
    });
  });

  it('weak evidence falls below the cutoff → unknown', () => {
    const record = {
      ...placement('banana'),
      verification: 'shopper_note' as const,
      lastVerifiedAt: '2026-01-01T00:00:00Z',
    };
    // 0.5*60 + 0.3*40 + 0 = 42 < 50
    expect(resolvePlacement({ matchEvidence: 60, record, now: FIXTURE_NOW })).toEqual({
      kind: 'unknown',
      reason: 'low_confidence',
    });
  });

  it('respects a custom cutoff policy', () => {
    const p = resolvePlacement({
      matchEvidence: 100,
      record: placement('egg'),
      now: FIXTURE_NOW,
      policy: { unknownBelow: 70 },
    });
    expect(p.kind).toBe('unknown');
  });

  it('freshness is full for 30 days, linear to 0 at 180 days', () => {
    const day = (n: number) => new Date(FIXTURE_NOW.getTime() - n * 86_400_000).toISOString();
    expect(freshnessEvidence(day(0), FIXTURE_NOW)).toBe(100);
    expect(freshnessEvidence(day(30), FIXTURE_NOW)).toBe(100);
    expect(freshnessEvidence(day(105), FIXTURE_NOW)).toBe(50);
    expect(freshnessEvidence(day(180), FIXTURE_NOW)).toBe(0);
    expect(freshnessEvidence('garbage', FIXTURE_NOW)).toBe(0);
  });

  it('category-only match uses the category aisle; a category without an aisle is unknown', () => {
    const spices = fixtureCategories.find((c) => c.id === 'spices')!;
    const seasonal = fixtureCategories.find((c) => c.id === 'seasonal')!;
    // 0.5*70 + 0.3*60 + 0.2*100 = 73
    expect(resolveCategoryPlacement(spices, 70, '2027-01-10T00:00:00Z', FIXTURE_NOW)).toMatchObject(
      {
        kind: 'located',
        nodeId: 'a5',
        confidence: 73,
      },
    );
    expect(resolveCategoryPlacement(seasonal, 70, '2027-01-10T00:00:00Z', FIXTURE_NOW)).toEqual({
      kind: 'unknown',
      reason: 'no_verified_aisle',
    });
  });
});

describe('matchItem pipeline (F3, F4, R5)', () => {
  function setup(model?: MatchDeps['askModel']) {
    const cache = new Map<string, CachedMatch>();
    const deps: MatchDeps = {
      storeId: 's1',
      index,
      categories: fixtureCategories,
      cacheGet: vi.fn(async (s, k) => cache.get(`${s}:${k}`) ?? null),
      cachePut: vi.fn(async (s, k, v) => void cache.set(`${s}:${k}`, v)),
      askModel: model,
    };
    return { deps, cache };
  }

  it('baseline hit is cached and the model is not called', async () => {
    const askModel = vi.fn(async () => 'produce');
    const { deps, cache } = setup(askModel);
    expect(await matchItem('Bananas', deps)).toMatchObject({ kind: 'item', itemId: 'banana' });
    expect(askModel).not.toHaveBeenCalled();
    expect(cache.get('s1:bananas')).toEqual({ itemId: 'banana', categoryId: null, evidence: 100 });
  });

  it('second request comes from the cache', async () => {
    const { deps } = setup();
    await matchItem('bananas', deps);
    expect(await matchItem('  BANANAS ', deps)).toMatchObject({
      itemId: 'banana',
      source: 'cache',
    });
  });

  it('miss → model category, validated and cached', async () => {
    const askModel = vi.fn(async () => 'spices');
    const { deps, cache } = setup(askModel);
    expect(await matchItem('za’atar', deps)).toEqual({
      kind: 'category',
      categoryId: 'spices',
      source: 'model',
      evidence: 70,
    });
    expect(cache.get('s1:za atar')?.categoryId).toBe('spices');
    expect(await matchItem('za’atar', deps)).toMatchObject({
      source: 'cache',
      categoryId: 'spices',
    });
    expect(askModel).toHaveBeenCalledTimes(1);
  });

  it('a made-up model category becomes none, and the none is cached', async () => {
    const askModel = vi.fn(async () => 'automotive');
    const { deps } = setup(askModel);
    expect(await matchItem('motor oil', deps)).toEqual({ kind: 'none', reason: 'no_match' });
    expect(await matchItem('motor oil', deps)).toEqual({ kind: 'none', reason: 'no_match' });
    expect(askModel).toHaveBeenCalledTimes(1);
  });

  it('model down → model_unavailable, nothing cached so it can retry (R5)', async () => {
    const { deps, cache } = setup(async () => {
      throw new Error('timeout');
    });
    expect(await matchItem('motor oil', deps)).toEqual({
      kind: 'none',
      reason: 'model_unavailable',
    });
    expect(cache.size).toBe(0);
  });

  it('no model configured → baseline still works', async () => {
    const { deps } = setup(undefined);
    expect(await matchItem('chikpeas', deps)).toMatchObject({ itemId: 'chickpea' });
    expect(await matchItem('motor oil', deps)).toEqual({
      kind: 'none',
      reason: 'model_unavailable',
    });
  });

  it('a broken cache never fails the match', async () => {
    const { deps } = setup();
    deps.cacheGet = async () => {
      throw new Error('db down');
    };
    deps.cachePut = async () => {
      throw new Error('db down');
    };
    expect(await matchItem('milk', deps)).toMatchObject({ itemId: 'milk' });
  });

  it('blank input is none without any I/O', async () => {
    const { deps } = setup();
    expect(await matchItem('   ', deps)).toEqual({ kind: 'none', reason: 'no_match' });
    expect(deps.cacheGet).not.toHaveBeenCalled();
  });
});
