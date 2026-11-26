import { describe, expect, it } from 'vitest';
import { ROUTE_AGREEMENT_MARGIN, auditRoute, auditStore, compareMethods } from './audit.ts';
import { planRoute } from './route.ts';
import { gridStore, pick, randomGraph, rng } from './test-maps.ts';
import { HELD_KARP_MAX_STOPS, type RouteRequest } from './types.ts';

const store = gridStore(10);
const req = (stops: string[]): RouteRequest => ({
  graph: store,
  entrance: 'entrance',
  checkout: 'checkout',
  stops,
});

describe('RouteResult.path: walked nodes (F6, F19)', () => {
  it('runs from entrance to checkout through real walkways', () => {
    const r = planRoute(req(['A1', 'A3', 'A6']));
    expect(r.path[0]).toBe('entrance');
    expect(r.path.at(-1)).toBe('checkout');
    expect(r.path).toContain('A1');
    expect(auditRoute(req(['A1', 'A3', 'A6']), r)).toEqual({ ok: true, problems: [] });
  });

  it('is just the direct walk when there are no stops', () => {
    const r = planRoute(req([]));
    expect(r.path).toEqual([
      'entrance',
      'F0',
      'F1',
      'F2',
      'F3',
      'F4',
      'F5',
      'F6',
      'F7',
      'F8',
      'F9',
      'checkout',
    ]);
  });

  it('handles a stop at the entrance without a zero-length step', () => {
    const r = planRoute(req(['entrance', 'A2']));
    expect(r.path.filter((n) => n === 'entrance')).toHaveLength(1);
    expect(auditRoute(req(['entrance', 'A2']), r).ok).toBe(true);
  });

  it('passes the audit on 200 random graphs and lists, both methods', () => {
    const rand = rng(99);
    for (let trial = 0; trial < 200; trial++) {
      const graph = randomGraph(30, rand);
      const pool = graph.nodes.map((n) => n.id);
      const stops = Array.from({ length: 1 + (trial % 20) }, () => pick(pool, rand));
      const r: RouteRequest = { graph, entrance: 'n0', checkout: 'n1', stops };
      // Exact method capped at 10 stops here to keep 200 trials fast; route.test covers 15.
      expect(auditRoute(r, planRoute(r, { maxExactStops: 10 })).problems).toEqual([]);
      expect(auditRoute(r, planRoute(r, { maxExactStops: -1 })).problems).toEqual([]);
    }
  });
});

describe('auditRoute catches bad answers (R9)', () => {
  const good = planRoute(req(['A1', 'A3', 'A6']));

  it('a stop visited twice (R9)', () => {
    const bad = { ...good, order: ['A1', 'A3', 'A3', 'A6'] };
    expect(auditRoute(req(['A1', 'A3', 'A6']), bad).problems).toContain(
      'stop "A3" is visited twice',
    );
  });

  it('a missing stop', () => {
    const bad = { ...good, order: ['A1', 'A6'] };
    expect(auditRoute(req(['A1', 'A3', 'A6']), bad).problems).toContain(
      'stop "A3" is missing from the route',
    );
  });

  it('a step that is not a walkway', () => {
    const bad = { ...good, path: ['entrance', 'A1', 'checkout'] };
    expect(auditRoute(req(['A1']), { ...bad, order: ['A1'] }).problems).toEqual(
      expect.arrayContaining(["step entrance → A1 isn't a walkway on the map"]),
    );
  });

  it('a distance that does not match the walk', () => {
    const bad = { ...good, totalDistanceM: good.totalDistanceM - 1 };
    expect(auditRoute(req(['A1', 'A3', 'A6']), bad).problems[0]).toMatch(/adds up to/);
  });

  it('stops passed out of the stated order', () => {
    const bad = { ...good, order: ['A6', 'A3', 'A1'] };
    expect(auditRoute(req(['A1', 'A3', 'A6']), bad).problems).toContain(
      'walk doesn\'t pass stop "A3" in order',
    );
  });
});

describe('compareMethods (routing gate: two methods agree)', () => {
  it('agrees on a simple grid store', () => {
    const cmp = compareMethods(req(['A7', 'A2', 'A5', 'A0']));
    expect(cmp.gap).toBeGreaterThanOrEqual(0);
    expect(cmp.agree).toBe(true);
  });

  it('reports disagreement when the margin is tighter than the gap', () => {
    // Find a random case where the heuristic is strictly worse, then demand 0% margin.
    const rand = rng(3);
    let found = false;
    for (let trial = 0; trial < 200 && !found; trial++) {
      const graph = randomGraph(40, rand);
      const pool = graph.nodes.map((n) => n.id);
      const r: RouteRequest = {
        graph,
        entrance: 'n0',
        checkout: 'n1',
        stops: Array.from({ length: 12 }, () => pick(pool, rand)),
      };
      const cmp = compareMethods(r, 0);
      if (cmp.gap > 0) {
        expect(cmp.agree).toBe(false);
        expect(compareMethods(r, cmp.gap).agree).toBe(true);
        found = true;
      }
    }
    expect(found).toBe(true);
  });

  it('refuses lists too long for the exact method', () => {
    const big = gridStore(30);
    const stops = Array.from({ length: HELD_KARP_MAX_STOPS + 1 }, (_, i) => `A${i}`);
    expect(() =>
      compareMethods({ graph: big, entrance: 'entrance', checkout: 'checkout', stops }),
    ).toThrow(/limited to/);
  });

  it('uses a 5% placeholder margin until the team decides', () => {
    expect(ROUTE_AGREEMENT_MARGIN).toBe(0.05);
  });
});

describe('auditStore (R9: 20 lists per store)', () => {
  const map = { graph: gridStore(20), entrance: 'entrance', checkout: 'checkout' };

  it('passes 20 random lists on a sane map', () => {
    const rand = rng(11);
    const lists = Array.from({ length: 20 }, (_, i) =>
      Array.from({ length: 2 + i }, () => `A${Math.floor(rand() * 20)}`),
    );
    const report = auditStore(map, lists);
    expect(report.failures).toEqual([]);
    expect(report.passed).toBe(20);
    expect(report.comparedLists).toBeGreaterThan(0);
  });

  it('records a list that hits an unreachable aisle instead of throwing', () => {
    const broken = {
      ...map,
      graph: { ...map.graph, nodes: [...map.graph.nodes, { id: 'island', x: 0, y: 99 }] },
    };
    const report = auditStore(broken, [['A1'], ['A2', 'island']]);
    expect(report.passed).toBe(1);
    expect(report.failures).toHaveLength(1);
    expect(report.failures[0]?.listIndex).toBe(1);
    expect(report.failures[0]?.problems[0]).toMatch(/island.*can't be reached/);
  });
});
