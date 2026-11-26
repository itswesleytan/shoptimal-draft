import { describe, expect, it } from 'vitest';
import type { ListItem } from '../domain/types.ts';
import { buildBaselineIndex, matchBaseline } from '../matching/baseline.ts';
import type { MatchResult } from '../matching/types.ts';
import { RouteError } from '../routing/route.ts';
import {
  FIXTURE_NOW,
  fixtureCatalog,
  fixtureCategories,
  fixtureMap,
  fixturePlacements,
} from '../testing/catalog.ts';
import { estimateMinutes, planTrip, type PlanTripInput } from './plan.ts';
import { validateStoreMap } from './validate-map.ts';

const index = buildBaselineIndex(fixtureCatalog);

function input(
  texts: string[],
  extra: Partial<PlanTripInput> = {},
  overrides: Record<string, MatchResult> = {},
): PlanTripInput {
  const list: ListItem[] = texts.map((rawText, i) => ({ id: `l${i}`, rawText }));
  const matches = new Map(
    list.map((li) => [li.id, overrides[li.rawText] ?? matchBaseline(li.rawText, index)]),
  );
  return {
    map: fixtureMap(),
    list,
    matches,
    catalog: fixtureCatalog,
    placements: fixturePlacements,
    categories: fixtureCategories,
    now: FIXTURE_NOW,
    ...extra,
  };
}

const names = (items: { displayName: string }[]) => items.map((i) => i.displayName);

describe('planTrip (F5)', () => {
  it('groups items in the same aisle into one stop, in walking order', () => {
    const { plan } = planTrip(input(['milk', 'bananas', 'chickpeas', 'apples', 'eggs']));
    expect(plan.stops.map((s) => s.aisleLabel)).toEqual(['Aisle 1', 'Aisle 4', 'Aisle 7']);
    expect(names(plan.stops[0]!.items)).toEqual(['bananas', 'apples']);
    expect(names(plan.stops[2]!.items)).toEqual(['milk', 'eggs']);
    expect(plan.unknownItems).toEqual([]);
    expect(plan.mapVersionId).toBe('map-v1');
  });

  it('no aisle is visited twice (R9)', () => {
    const { plan } = planTrip(
      input(['milk', 'bananas', 'yogurt', 'apples', 'eggs', 'chickpeas', 'canned tomatoes']),
    );
    const aisles = plan.stops.map((s) => s.nodeId);
    expect(new Set(aisles).size).toBe(aisles.length);
  });

  it('stop confidence is the lowest item confidence (flagged eggs = 65)', () => {
    const { plan } = planTrip(input(['milk', 'eggs']));
    expect(plan.stops[0]!.confidence).toBe(65);
    const eggs = plan.stops[0]!.items[1]!;
    expect(eggs.placement).toMatchObject({ kind: 'located', flagged: true });
  });

  it('unknown items go to the unknown list and stay on the list (Goal 2)', () => {
    const { plan } = planTrip(input(['bananas', 'motor oil', 'cereal']));
    expect(names(plan.unknownItems)).toEqual(['motor oil', 'cereal']);
    expect(plan.unknownItems.map((i) => i.placement)).toEqual([
      { kind: 'unknown', reason: 'no_match' },
      { kind: 'unknown', reason: 'no_verified_aisle' },
    ]);
  });

  it('shows what the shopper typed, plus the catalog name and other names (F17)', () => {
    const { plan } = planTrip(input(['garbanzo beans']));
    const item = plan.stops[0]!.items[0]!;
    expect(item.displayName).toBe('garbanzo beans');
    expect(item.altNames).toEqual(['Chickpeas']);
    expect(item.hint).toBe('Bottom shelf');
    expect(item.itemId).toBe('chickpea');
  });

  it('a model category match is routed to the category aisle', () => {
    const { plan } = planTrip(
      input(
        ['za’atar'],
        {},
        { 'za’atar': { kind: 'category', categoryId: 'spices', source: 'model', evidence: 70 } },
      ),
    );
    expect(plan.stops.map((s) => s.aisleLabel)).toEqual(['Aisle 5']);
  });

  it('model unavailable keeps that reason on the unknown item (R5)', () => {
    const { plan } = planTrip(
      input(['motor oil'], {}, { 'motor oil': { kind: 'none', reason: 'model_unavailable' } }),
    );
    expect(plan.unknownItems[0]!.placement).toEqual({
      kind: 'unknown',
      reason: 'model_unavailable',
    });
  });

  it('a placement on a node missing from this map version becomes unknown', () => {
    const placements = fixturePlacements.map((p) =>
      p.itemId === 'banana' ? { ...p, nodeId: 'gone' } : p,
    );
    const { plan } = planTrip(input(['bananas', 'milk'], { placements }));
    expect(names(plan.unknownItems)).toEqual(['bananas']);
  });

  it('skips blank lines; an empty list gives an empty plan', () => {
    const out = planTrip(input(['', '   ']));
    expect(out.plan.stops).toEqual([]);
    expect(out.plan.unknownItems).toEqual([]);
    expect(out.plan.estimatedMinutes).toBe(0);
    expect(out.algorithm).toBe('none');
  });

  it('keeps items of the same section together within an aisle', () => {
    const placements = fixturePlacements.map((p) =>
      p.itemId === 'milk'
        ? { ...p, section: 'Fridge' }
        : p.itemId === 'yogurt'
          ? { ...p, section: 'Fridge' }
          : p,
    );
    const { plan } = planTrip(input(['milk', 'eggs', 'greek yogurt'], { placements }));
    expect(names(plan.stops[0]!.items)).toEqual(['milk', 'greek yogurt', 'eggs']);
  });

  it('reports route distance and an estimate in minutes', () => {
    const out = planTrip(input(['bananas', 'milk']));
    // entrance→f1→a1→f1→…→f7→a7→f7→checkout = 5+10+10+30+10+10+5 = 80 m
    expect(out.totalDistanceM).toBe(80);
    expect(out.algorithm).toBe('held-karp');
    expect(out.plan.estimatedMinutes).toBe(estimateMinutes(80, 2, 2));
  });

  it('a 50-item list plans in under 5 seconds (R6)', () => {
    const texts = Array.from(
      { length: 50 },
      (_, i) => fixtureCatalog[i % fixtureCatalog.length]!.name,
    );
    const t0 = Date.now();
    const { plan } = planTrip(input(texts));
    expect(Date.now() - t0).toBeLessThan(5000);
    expect(plan.stops.reduce((n, s) => n + s.items.length, 0) + plan.unknownItems.length).toBe(50);
  });

  it('surfaces a broken map as a RouteError', () => {
    const map = fixtureMap();
    const broken = {
      ...map,
      graph: { ...map.graph, edges: map.graph.edges.filter((e) => e.to !== 'a1') },
    };
    expect(() => planTrip(input(['bananas'], { map: broken }))).toThrow(RouteError);
  });
});

describe('estimateMinutes', () => {
  it('is 0 for no items and grows with distance and items', () => {
    expect(estimateMinutes(0, 0, 0)).toBe(0);
    expect(estimateMinutes(36, 1, 1)).toBe(Math.ceil(1 + 1.5 + 0.5 + 5));
    expect(estimateMinutes(360, 10, 5)).toBeGreaterThan(estimateMinutes(36, 1, 1));
  });
});

describe('validateStoreMap (F13)', () => {
  it('accepts the fixture map', () => {
    const m = fixtureMap();
    expect(validateStoreMap(m.graph, m.entrance, m.checkout)).toEqual([]);
  });

  it('reports unreachable points, bad distances, unknown endpoints and duplicates', () => {
    const m = fixtureMap();
    const graph = {
      nodes: [...m.graph.nodes, { id: 'island', x: 1, y: 1 }, { id: 'a1', x: 0, y: 0 }],
      edges: [
        ...m.graph.edges,
        { from: 'f1', to: 'nowhere', distanceM: 3 },
        { from: 'f2', to: 'a2', distanceM: 0 },
      ],
    };
    const problems = validateStoreMap(graph, 'entrance', 'exit');
    expect(problems).toContain('Point "island" can\'t be walked to from the entrance.');
    expect(problems).toContain('Point "a1" appears twice.');
    expect(problems).toContain('Checkout "exit" is not on the map.');
    expect(problems).toContain('Path f1 → nowhere uses a point that is not on the map.');
    expect(problems).toContain('Path f2 → a2 needs a distance above 0 m.');
  });
});
