import type { CatalogItem, ItemPlacementRecord, StoreCategory } from '../matching/types.ts';
import type { StoreMapSnapshot } from '../planning/plan.ts';

/**
 * JSON returned by the `planning_snapshot(store_id)` SQL function
 * (supabase/migrations/*_planning_snapshot.sql). Keep the two in step.
 */
export interface PlanningSnapshot {
  storeId: string;
  mapVersionId: string;
  publishedAt: string;
  entrance: string;
  checkout: string;
  nodes: Array<{
    id: string;
    kind: 'aisle' | 'entrance' | 'checkout' | 'junction';
    label: string;
    x: number;
    y: number;
  }>;
  edges: Array<{ from: string; to: string; distanceM: number }>;
  items: CatalogItem[];
  placements: ItemPlacementRecord[];
  categories: StoreCategory[];
}

export function snapshotMap(s: PlanningSnapshot): StoreMapSnapshot {
  return {
    storeId: s.storeId,
    mapVersionId: s.mapVersionId,
    publishedAt: s.publishedAt,
    entrance: s.entrance,
    checkout: s.checkout,
    graph: {
      nodes: s.nodes.map(({ id, x, y }) => ({ id, x, y })),
      edges: s.edges.map(({ from, to, distanceM }) => ({ from, to, distanceM })),
    },
  };
}
