import type { NodeId } from '../domain/types.ts';
import type { StoreGraph } from '../routing/types.ts';

/**
 * Checks a map before it's published (F13, F14), so a bad map never reaches a shopper.
 * Returns a list of problems in plain language; empty means OK to publish.
 */
export function validateStoreMap(graph: StoreGraph, entrance: NodeId, checkout: NodeId): string[] {
  const problems: string[] = [];
  const ids = new Set<NodeId>();
  for (const n of graph.nodes) {
    if (ids.has(n.id)) problems.push(`Point "${n.id}" appears twice.`);
    ids.add(n.id);
    if (!Number.isFinite(n.x) || !Number.isFinite(n.y))
      problems.push(`Point "${n.id}" has no coordinates.`);
  }
  if (!ids.has(entrance)) problems.push(`Entrance "${entrance}" is not on the map.`);
  if (!ids.has(checkout)) problems.push(`Checkout "${checkout}" is not on the map.`);

  const adj = new Map<NodeId, NodeId[]>();
  for (const e of graph.edges) {
    if (!ids.has(e.from) || !ids.has(e.to)) {
      problems.push(`Path ${e.from} → ${e.to} uses a point that is not on the map.`);
      continue;
    }
    if (!(e.distanceM > 0) || !Number.isFinite(e.distanceM)) {
      problems.push(`Path ${e.from} → ${e.to} needs a distance above 0 m.`);
    }
    adj.set(e.from, [...(adj.get(e.from) ?? []), e.to]);
    adj.set(e.to, [...(adj.get(e.to) ?? []), e.from]);
  }

  if (ids.has(entrance)) {
    const seen = new Set<NodeId>([entrance]);
    const queue = [entrance];
    for (let current = queue.shift(); current !== undefined; current = queue.shift()) {
      for (const next of adj.get(current) ?? []) {
        if (!seen.has(next)) {
          seen.add(next);
          queue.push(next);
        }
      }
    }
    for (const id of ids) {
      if (!seen.has(id)) problems.push(`Point "${id}" can't be walked to from the entrance.`);
    }
  }
  return problems;
}
