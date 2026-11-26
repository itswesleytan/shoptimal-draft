import type { NodeId } from '../domain/types.ts';
import {
  HELD_KARP_MAX_STOPS,
  type RouteRequest,
  type RouteResult,
  type StoreGraph,
} from './types.ts';

/** Thrown for bad input: unknown nodes, negative edges, or stops the shopper can't walk to. */
export class RouteError extends Error {
  override name = 'RouteError';
}

/**
 * F6: shortest walk from entrance through every stop to checkout.
 * Dijkstra for pairwise distances, then Held-Karp (<= HELD_KARP_MAX_STOPS stops)
 * or nearest-neighbour with 2-opt swaps above that. Owner: Azizul.
 *
 * `opts.maxExactStops` exists so tests can force the heuristic; callers should omit it.
 */
export function planRoute(req: RouteRequest, opts: { maxExactStops?: number } = {}): RouteResult {
  const maxExact = opts.maxExactStops ?? HELD_KARP_MAX_STOPS;
  const { graph, entrance, checkout } = req;
  const index = indexGraph(graph);
  for (const id of [entrance, checkout, ...req.stops]) {
    if (!index.ids.has(id)) throw new RouteError(`Unknown node "${id}" (not on this map version)`);
  }

  // Duplicate stops collapse to one visit.
  const stops = [...new Set(req.stops)];
  // Matrix indices: 0 = entrance, 1..n = stops, n+1 = checkout.
  const terminals = [entrance, ...stops, checkout];
  const size = terminals.length;
  const matrix = new Float64Array(size * size);
  const trees = terminals.map((from) => dijkstra(index, from));
  trees.forEach((tree, i) => {
    terminals.forEach((to, j) => {
      matrix[i * size + j] = tree.dist.get(to) ?? Infinity;
    });
  });
  const d: Dist = (a, b) => at(matrix, a * size + b);

  terminals.forEach((id, i) => {
    if (!Number.isFinite(d(0, i))) {
      throw new RouteError(`Node "${id}" can't be reached from the entrance "${entrance}"`);
    }
  });

  const n = stops.length;
  const exact = n <= maxExact;
  const path = exact ? heldKarp(n, d) : twoOpt(nearestNeighbor(n, d), n, d);

  let total = 0;
  let prev = 0;
  const walked: NodeId[] = [entrance];
  for (const s of [...path, n + 1]) {
    total += d(prev, s);
    walked.push(...legNodes(at(trees, prev), at(terminals, prev), at(terminals, s)).slice(1));
    prev = s;
  }
  return {
    order: path.map((s) => at(stops, s - 1)),
    path: walked,
    totalDistanceM: total,
    algorithm: exact ? 'held-karp' : 'nearest-neighbor+2opt',
  };
}

/** Indexed read that fails loudly instead of yielding undefined (satisfies noUncheckedIndexedAccess). */
function at<T>(xs: ArrayLike<T>, i: number): T {
  const v = xs[i];
  if (v === undefined) throw new RangeError(`index ${i} out of range (length ${xs.length})`);
  return v;
}

interface Edge {
  to: NodeId;
  w: number;
}

interface GraphIndex {
  ids: Set<NodeId>;
  adj: Map<NodeId, Edge[]>;
}

function indexGraph(graph: StoreGraph): GraphIndex {
  const ids = new Set(graph.nodes.map((n) => n.id));
  const adj = new Map<NodeId, Edge[]>();
  for (const id of ids) adj.set(id, []);
  for (const e of graph.edges) {
    const fromList = adj.get(e.from);
    const toList = adj.get(e.to);
    if (!fromList || !toList) {
      throw new RouteError(`Edge ${e.from}–${e.to} refers to a node that isn't on the map`);
    }
    if (!Number.isFinite(e.distanceM) || e.distanceM < 0) {
      throw new RouteError(`Edge ${e.from}–${e.to} has invalid distance ${e.distanceM}`);
    }
    fromList.push({ to: e.to, w: e.distanceM });
    toList.push({ to: e.from, w: e.distanceM });
  }
  return { ids, adj };
}

interface ShortestPathTree {
  dist: Map<NodeId, number>;
  /** Predecessor of each reached node on its shortest path from the source. */
  prev: Map<NodeId, NodeId>;
}

/** Nodes walked from `from` to `to` (both included), read off `from`'s shortest-path tree. */
function legNodes(tree: ShortestPathTree, from: NodeId, to: NodeId): NodeId[] {
  const nodes = [to];
  for (let cur = to; cur !== from;) {
    const p = tree.prev.get(cur);
    if (p === undefined) throw new RouteError(`No path from "${from}" to "${to}"`);
    nodes.push(p);
    cur = p;
  }
  return nodes.reverse();
}

/** Single-source shortest paths with a binary min-heap. */
function dijkstra(g: GraphIndex, source: NodeId): ShortestPathTree {
  const best = new Map<NodeId, number>([[source, 0]]);
  const prev = new Map<NodeId, NodeId>();
  const heap = new MinHeap();
  heap.push(0, source);
  const done = new Set<NodeId>();
  for (let top = heap.pop(); top; top = heap.pop()) {
    const [du, u] = top;
    if (done.has(u)) continue;
    done.add(u);
    for (const { to, w } of g.adj.get(u) ?? []) {
      const nd = du + w;
      if (nd < (best.get(to) ?? Infinity)) {
        best.set(to, nd);
        prev.set(to, u);
        heap.push(nd, to);
      }
    }
  }
  return { dist: best, prev };
}

class MinHeap {
  private h: Array<[number, NodeId]> = [];

  push(key: number, id: NodeId): void {
    const h = this.h;
    h.push([key, id]);
    let i = h.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (at(h, p)[0] <= at(h, i)[0]) break;
      this.swap(p, i);
      i = p;
    }
  }

  pop(): [number, NodeId] | undefined {
    const h = this.h;
    const top = h[0];
    const last = h.pop();
    if (top === undefined || last === undefined || h.length === 0) return top;
    h[0] = last;
    let i = 0;
    for (;;) {
      const l = 2 * i + 1;
      const r = l + 1;
      let m = i;
      if (l < h.length && at(h, l)[0] < at(h, m)[0]) m = l;
      if (r < h.length && at(h, r)[0] < at(h, m)[0]) m = r;
      if (m === i) break;
      this.swap(m, i);
      i = m;
    }
    return top;
  }

  private swap(a: number, b: number): void {
    const tmp = at(this.h, a);
    this.h[a] = at(this.h, b);
    this.h[b] = tmp;
  }
}

type Dist = (a: number, b: number) => number;

/**
 * Exact open-path TSP: start at 0 (entrance), visit stops 1..n, end at n+1 (checkout).
 * dp[mask * n + j] = shortest walk from the entrance covering `mask` and ending at stop j+1.
 */
function heldKarp(n: number, d: Dist): number[] {
  if (n === 0) return [];
  const full = (1 << n) - 1;
  const dp = new Float64Array((1 << n) * n).fill(Infinity);
  const parent = new Int8Array((1 << n) * n).fill(-1);
  for (let j = 0; j < n; j++) dp[(1 << j) * n + j] = d(0, j + 1);

  for (let mask = 1; mask <= full; mask++) {
    for (let j = 0; j < n; j++) {
      if (!(mask & (1 << j))) continue;
      const cur = at(dp, mask * n + j);
      if (cur === Infinity) continue;
      for (let k = 0; k < n; k++) {
        if (mask & (1 << k)) continue;
        const slot = (mask | (1 << k)) * n + k;
        const cand = cur + d(j + 1, k + 1);
        if (cand < at(dp, slot)) {
          dp[slot] = cand;
          parent[slot] = j;
        }
      }
    }
  }

  let last = 0;
  let bestCost = Infinity;
  for (let j = 0; j < n; j++) {
    const cost = at(dp, full * n + j) + d(j + 1, n + 1);
    if (cost < bestCost) {
      bestCost = cost;
      last = j;
    }
  }
  const path: number[] = [];
  let mask = full;
  let j = last;
  while (j !== -1) {
    path.push(j + 1);
    const p = at(parent, mask * n + j);
    mask &= ~(1 << j);
    j = p;
  }
  return path.reverse();
}

function nearestNeighbor(n: number, d: Dist): number[] {
  const left = new Set(Array.from({ length: n }, (_, i) => i + 1));
  const path: number[] = [];
  let cur = 0;
  while (left.size > 0) {
    let best = -1;
    let bestD = Infinity;
    for (const s of left) {
      if (d(cur, s) < bestD) {
        bestD = d(cur, s);
        best = s;
      }
    }
    path.push(best);
    left.delete(best);
    cur = best;
  }
  return path;
}

/** Reverse segments while that shortens the walk. Entrance and checkout stay fixed. */
function twoOpt(path: number[], n: number, d: Dist): number[] {
  const p = [0, ...path, n + 1];
  let improved = true;
  while (improved) {
    improved = false;
    for (let i = 1; i < p.length - 2; i++) {
      for (let k = i + 1; k < p.length - 1; k++) {
        const a = at(p, i - 1);
        const b = at(p, i);
        const c = at(p, k);
        const e = at(p, k + 1);
        if (d(a, c) + d(b, e) - d(a, b) - d(c, e) < -1e-9) {
          p.splice(i, k - i + 1, ...p.slice(i, k + 1).reverse());
          improved = true;
        }
      }
    }
  }
  return p.slice(1, -1);
}
