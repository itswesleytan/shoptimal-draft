import type { NodeId } from '../domain/types.ts';
import { RouteError, planRoute } from './route.ts';
import {
  HELD_KARP_MAX_STOPS,
  type RouteRequest,
  type RouteResult,
  type StoreGraph,
} from './types.ts';

/**
 * How far apart the two routing methods may be and still "agree" (PRD release plan, routing gate).
 * TEAM DECISION PENDING: the PRD lists the margin as an open question. 5% is a placeholder.
 */
export const ROUTE_AGREEMENT_MARGIN = 0.05;

export interface RouteAudit {
  ok: boolean;
  problems: string[];
}

/**
 * Independent check of a router answer, for the R9 acceptance test and the routing gate.
 * It re-derives everything from the graph instead of trusting the router's internals.
 */
export function auditRoute(req: RouteRequest, result: RouteResult): RouteAudit {
  const problems: string[] = [];
  const { path, order } = result;
  const wanted = new Set(req.stops);

  if (path[0] !== req.entrance)
    problems.push(`walk starts at "${path[0]}", not the entrance "${req.entrance}"`);
  if (path[path.length - 1] !== req.checkout) {
    problems.push(`walk ends at "${path[path.length - 1]}", not checkout "${req.checkout}"`);
  }

  // R9: every requested stop exactly once, nothing extra.
  const seen = new Set<NodeId>();
  for (const s of order) {
    if (seen.has(s)) problems.push(`stop "${s}" is visited twice`);
    if (!wanted.has(s)) problems.push(`stop "${s}" wasn't on the list`);
    seen.add(s);
  }
  for (const s of wanted) if (!seen.has(s)) problems.push(`stop "${s}" is missing from the route`);

  // The walk passes through the stops in the stated order.
  let next = 0;
  for (const node of path) if (node === order[next]) next++;
  if (next < order.length) problems.push(`walk doesn't pass stop "${order[next]}" in order`);

  // Every step is a real walkway, and the steps add up to the reported distance.
  const shortest = shortestEdges(req.graph);
  let walked = 0;
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1];
    const b = path[i];
    const w = a !== undefined && b !== undefined ? shortest.get(edgeKey(a, b)) : undefined;
    if (w === undefined) {
      problems.push(`step ${a} → ${b} isn't a walkway on the map`);
    } else {
      walked += w;
    }
  }
  if (problems.length === 0 && Math.abs(walked - result.totalDistanceM) > 1e-6) {
    problems.push(
      `walk adds up to ${walked.toFixed(2)} m but the router reported ${result.totalDistanceM.toFixed(2)} m`,
    );
  }

  return { ok: problems.length === 0, problems };
}

export interface MethodComparison {
  exactM: number;
  heuristicM: number;
  /** (heuristic − exact) / exact; 0 when both are 0. */
  gap: number;
  agree: boolean;
}

/**
 * Routing gate: "two methods agree on route length". Runs exact Held-Karp and the
 * nearest-neighbour + 2-opt heuristic on the same request and compares their lengths.
 * Only possible up to HELD_KARP_MAX_STOPS distinct stops, where the exact answer is affordable.
 */
export function compareMethods(
  req: RouteRequest,
  margin = ROUTE_AGREEMENT_MARGIN,
): MethodComparison {
  const distinct = new Set(req.stops).size;
  if (distinct > HELD_KARP_MAX_STOPS) {
    throw new RouteError(
      `Can't compare methods on ${distinct} stops; the exact method is limited to ${HELD_KARP_MAX_STOPS}`,
    );
  }
  const exactM = planRoute(req).totalDistanceM;
  const heuristicM = planRoute(req, { maxExactStops: -1 }).totalDistanceM;
  const gap = exactM === 0 ? (heuristicM === 0 ? 0 : Infinity) : (heuristicM - exactM) / exactM;
  return { exactM, heuristicM, gap, agree: gap <= margin + 1e-12 };
}

export interface StoreAudit {
  lists: number;
  passed: number;
  failures: Array<{ listIndex: number; problems: string[] }>;
  /** Lists small enough (<= HELD_KARP_MAX_STOPS stops) to compare the two methods on. */
  comparedLists: number;
  worstGap: number;
}

/**
 * R9 for one store: run each list (already grouped into aisle nodes) through the router,
 * audit the answer, and compare methods where possible. Use with 20 lists per store.
 */
export function auditStore(
  map: { graph: StoreGraph; entrance: NodeId; checkout: NodeId },
  lists: ReadonlyArray<ReadonlyArray<NodeId>>,
  margin = ROUTE_AGREEMENT_MARGIN,
): StoreAudit {
  const report: StoreAudit = {
    lists: lists.length,
    passed: 0,
    failures: [],
    comparedLists: 0,
    worstGap: 0,
  };
  lists.forEach((stops, listIndex) => {
    const req: RouteRequest = { ...map, stops };
    const problems: string[] = [];
    try {
      problems.push(...auditRoute(req, planRoute(req)).problems);
      if (new Set(stops).size <= HELD_KARP_MAX_STOPS) {
        const cmp = compareMethods(req, margin);
        report.comparedLists++;
        report.worstGap = Math.max(report.worstGap, cmp.gap);
        if (!cmp.agree) {
          problems.push(
            `methods disagree: exact ${cmp.exactM.toFixed(1)} m vs heuristic ${cmp.heuristicM.toFixed(1)} m (${(cmp.gap * 100).toFixed(1)}%)`,
          );
        }
      }
    } catch (err) {
      problems.push(err instanceof Error ? err.message : String(err));
    }
    if (problems.length === 0) report.passed++;
    else report.failures.push({ listIndex, problems });
  });
  return report;
}

function edgeKey(a: NodeId, b: NodeId): string {
  return a < b ? `${a}\u0000${b}` : `${b}\u0000${a}`;
}

/** Shortest walkway between each connected pair (maps may hold parallel edges). */
function shortestEdges(graph: StoreGraph): Map<string, number> {
  const out = new Map<string, number>();
  for (const e of graph.edges) {
    const k = edgeKey(e.from, e.to);
    out.set(k, Math.min(out.get(k) ?? Infinity, e.distanceM));
  }
  return out;
}
