import { describe, expect, it } from 'vitest';
import { RouteError, planRoute } from './route.ts';
import { gridStore, pick, randomGraph, rng } from './test-maps.ts';
import { HELD_KARP_MAX_STOPS, type StoreGraph } from './types.ts';

function permutations<T>(xs: T[]): T[][] {
  if (xs.length <= 1) return [xs];
  return xs.flatMap((x, i) =>
    permutations([...xs.slice(0, i), ...xs.slice(i + 1)]).map((p) => [x, ...p]),
  );
}

/** Path cost of an order, built from memoised single-leg distances so brute force stays cheap. */
function legCost(graph: StoreGraph) {
  const memo = new Map<string, number>();
  const leg = (a: string, b: string) => {
    const key = a < b ? `${a}|${b}` : `${b}|${a}`;
    let v = memo.get(key);
    if (v === undefined) {
      v = planRoute({ graph, entrance: a, checkout: b, stops: [] }).totalDistanceM;
      memo.set(key, v);
    }
    return v;
  };
  return (entrance: string, checkout: string, order: string[]) => {
    const legs = [entrance, ...order, checkout];
    let total = 0;
    legs.reduce((a, b) => {
      total += leg(a, b);
      return b;
    });
    return total;
  };
}

describe('planRoute (F6)', () => {
  const store = gridStore(10);

  it('returns an empty order when there are no stops', () => {
    const r = planRoute({ graph: store, entrance: 'entrance', checkout: 'checkout', stops: [] });
    expect(r.order).toEqual([]);
    expect(r.totalDistanceM).toBe(33); // entrance→F0 3, F0→F9 27, F9→checkout 3
    expect(r.algorithm).toBe('held-karp');
  });

  it('visits every stop exactly once — no aisle twice (R9)', () => {
    const stops = ['A7', 'A2', 'A5', 'A2', 'A0'];
    const r = planRoute({ graph: store, entrance: 'entrance', checkout: 'checkout', stops });
    expect(r.order).toHaveLength(4);
    expect(new Set(r.order)).toEqual(new Set(['A0', 'A2', 'A5', 'A7']));
  });

  it('sweeps a grid store left to right instead of zigzagging', () => {
    const r = planRoute({
      graph: store,
      entrance: 'entrance',
      checkout: 'checkout',
      stops: ['A6', 'A1', 'A3'],
    });
    expect(r.order).toEqual(['A1', 'A3', 'A6']);
  });

  it('matches brute force on random graphs with up to 8 stops', { timeout: 30_000 }, () => {
    const rand = rng(42);
    for (let trial = 0; trial < 25; trial++) {
      const graph = randomGraph(20, rand);
      const ids = graph.nodes.map((n) => n.id);
      const stopCount = 1 + (trial % 8);
      const pool = ids.slice(2);
      const stops = Array.from({ length: stopCount }, () => pick(pool, rand));
      const unique = [...new Set(stops)];

      const cost = legCost(graph);
      const r = planRoute({ graph, entrance: 'n0', checkout: 'n1', stops });
      let brute = Infinity;
      for (const p of permutations(unique)) brute = Math.min(brute, cost('n0', 'n1', p));
      expect(r.totalDistanceM).toBeCloseTo(brute, 6);
      expect(cost('n0', 'n1', r.order)).toBeCloseTo(r.totalDistanceM, 6);
    }
  });

  it('switches to the heuristic above HELD_KARP_MAX_STOPS stops', () => {
    const big = gridStore(30);
    const at = (k: number) => Array.from({ length: k }, (_, i) => `A${i}`);
    const exact = planRoute({
      graph: big,
      entrance: 'entrance',
      checkout: 'checkout',
      stops: at(HELD_KARP_MAX_STOPS),
    });
    const heur = planRoute({
      graph: big,
      entrance: 'entrance',
      checkout: 'checkout',
      stops: at(HELD_KARP_MAX_STOPS + 1),
    });
    expect(exact.algorithm).toBe('held-karp');
    expect(heur.algorithm).toBe('nearest-neighbor+2opt');
    expect(heur.order).toHaveLength(HELD_KARP_MAX_STOPS + 1);
  });

  it('heuristic stays within 10% of the exact answer on 12-stop random lists', () => {
    const rand = rng(7);
    for (let trial = 0; trial < 20; trial++) {
      const graph = randomGraph(40, rand);
      const pool = graph.nodes.map((n) => n.id).slice(2);
      const stops = Array.from({ length: 12 }, () => pick(pool, rand));
      const req = { graph, entrance: 'n0', checkout: 'n1', stops };
      const exact = planRoute(req);
      const heur = planRoute(req, { maxExactStops: 0 });
      expect(heur.algorithm).toBe('nearest-neighbor+2opt');
      expect(new Set(heur.order)).toEqual(new Set(exact.order));
      expect(heur.totalDistanceM).toBeGreaterThanOrEqual(exact.totalDistanceM - 1e-9);
      expect(heur.totalDistanceM).toBeLessThanOrEqual(exact.totalDistanceM * 1.1);
    }
  });

  it('throws a clear error when a stop is unreachable from the entrance', () => {
    const graph: StoreGraph = {
      nodes: [...store.nodes, { id: 'island', x: 99, y: 99 }],
      edges: store.edges,
    };
    expect(() =>
      planRoute({ graph, entrance: 'entrance', checkout: 'checkout', stops: ['A1', 'island'] }),
    ).toThrow(/island.*can't be reached/);
  });

  it('throws on a node that is not on the map', () => {
    expect(() =>
      planRoute({ graph: store, entrance: 'entrance', checkout: 'checkout', stops: ['A99'] }),
    ).toThrow(RouteError);
  });

  it('rejects negative edge distances', () => {
    const graph: StoreGraph = {
      nodes: store.nodes,
      edges: [...store.edges, { from: 'A1', to: 'A2', distanceM: -5 }],
    };
    expect(() =>
      planRoute({ graph, entrance: 'entrance', checkout: 'checkout', stops: ['A1'] }),
    ).toThrow(/invalid distance/);
  });

  it('routes 50 items in under 5 seconds (R6)', () => {
    const big = gridStore(60);
    const stops = Array.from({ length: 50 }, (_, i) => `A${(i * 7) % 60}`);
    const t0 = Date.now();
    const r = planRoute({ graph: big, entrance: 'entrance', checkout: 'checkout', stops });
    const ms = Date.now() - t0;
    expect(r.order).toHaveLength(new Set(stops).size);
    expect(ms).toBeLessThan(5000);
  });

  it('Held-Karp at the 15-stop limit stays fast', () => {
    const big = gridStore(30);
    const stops = Array.from({ length: HELD_KARP_MAX_STOPS }, (_, i) => `A${(i * 11) % 30}`);
    const t0 = Date.now();
    planRoute({ graph: big, entrance: 'entrance', checkout: 'checkout', stops });
    expect(Date.now() - t0).toBeLessThan(2000);
  });
});
