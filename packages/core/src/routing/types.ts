import type { NodeId } from '../domain/types.ts';

/** A store map as a weighted undirected graph (F13). Coordinates are metres from an arbitrary origin. */
export interface StoreGraph {
  nodes: ReadonlyArray<{ id: NodeId; x: number; y: number }>;
  edges: ReadonlyArray<{ from: NodeId; to: NodeId; distanceM: number }>;
}

export interface RouteRequest {
  graph: StoreGraph;
  entrance: NodeId;
  checkout: NodeId;
  /** Unique aisle nodes to visit — the caller has already grouped items into stops. */
  stops: ReadonlyArray<NodeId>;
}

export interface RouteResult {
  /** `stops` reordered into walking order (entrance and checkout excluded). */
  order: NodeId[];
  /**
   * Every node walked, entrance first and checkout last, for the map view (F19) and
   * route arrows. Junctions and aisles may repeat when the walk doubles back; stops
   * appear in `order` once each (R9).
   */
  path: NodeId[];
  totalDistanceM: number;
  algorithm: 'held-karp' | 'nearest-neighbor+2opt';
}

/** Above this many stops, exact Held-Karp gives way to the heuristic (PRD system design). */
export const HELD_KARP_MAX_STOPS = 15;
