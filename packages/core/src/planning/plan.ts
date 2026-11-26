import type { ConfidencePolicy } from '../confidence/score.ts';
import { DEFAULT_CONFIDENCE_POLICY } from '../confidence/score.ts';
import type {
  ListItem,
  MapVersionId,
  NodeId,
  Placement,
  ResolvedItem,
  Stop,
  StoreId,
  TripPlan,
} from '../domain/types.ts';
import { resolveCategoryPlacement, resolvePlacement } from '../matching/placement.ts';
import type {
  CatalogItem,
  ItemPlacementRecord,
  MatchResult,
  StoreCategory,
} from '../matching/types.ts';
import { planRoute } from '../routing/route.ts';
import type { RouteResult, StoreGraph } from '../routing/types.ts';

/**
 * Pure core of `plan_trip` (F5): matched list → grouped stops in walking order.
 * The edge function loads the inputs from the database and calls this.
 */

export interface StoreMapSnapshot {
  storeId: StoreId;
  mapVersionId: MapVersionId;
  publishedAt: string;
  graph: StoreGraph;
  entrance: NodeId;
  checkout: NodeId;
}

export interface PlanTripInput {
  map: StoreMapSnapshot;
  list: readonly ListItem[];
  /** Keyed by ListItem.id. Missing entries count as no match. */
  matches: ReadonlyMap<string, MatchResult>;
  catalog: readonly CatalogItem[];
  /** Placements on `map.mapVersionId`. */
  placements: readonly ItemPlacementRecord[];
  categories: readonly StoreCategory[];
  now: Date;
  policy?: ConfidencePolicy;
}

export interface PlanTripOutput {
  plan: TripPlan;
  totalDistanceM: number;
  algorithm: RouteResult['algorithm'] | 'none';
}

/** Time model for the estimate. Deliberately slow: shoppers may walk and decide slowly. */
export const TIME_MODEL = {
  walkMetresPerMinute: 36, // 0.6 m/s
  minutesPerItem: 1.5,
  minutesPerStop: 0.5,
  checkoutMinutes: 5,
} as const;

export function estimateMinutes(distanceM: number, itemCount: number, stopCount: number): number {
  const t = TIME_MODEL;
  if (itemCount === 0) return 0;
  return Math.ceil(
    distanceM / t.walkMetresPerMinute +
      itemCount * t.minutesPerItem +
      stopCount * t.minutesPerStop +
      t.checkoutMinutes,
  );
}

export function resolveListItem(
  listItem: ListItem,
  match: MatchResult | undefined,
  ctx: {
    catalogById: ReadonlyMap<string, CatalogItem>;
    placementByItem: ReadonlyMap<string, ItemPlacementRecord>;
    categoryById: ReadonlyMap<string, StoreCategory>;
    nodeIds: ReadonlySet<NodeId>;
    publishedAt: string;
    now: Date;
    policy: ConfidencePolicy;
  },
): ResolvedItem {
  const typed = listItem.rawText.trim();
  const base = {
    listItemId: listItem.id,
    displayName: typed,
    altNames: [] as string[],
    hint: null as string | null,
    itemId: null as string | null,
  };

  let placement: Placement;
  if (!match || match.kind === 'none') {
    placement = { kind: 'unknown', reason: match?.reason ?? 'no_match' };
  } else if (match.kind === 'item') {
    const item = ctx.catalogById.get(match.itemId);
    const record = ctx.placementByItem.get(match.itemId);
    if (item) {
      base.itemId = item.id;
      base.hint = item.hint;
      // Show what the shopper typed, and every other name the shelf may use (F17).
      base.altNames = dedupe([item.name, ...item.altNames]).filter(
        (n) => n.toLowerCase() !== typed.toLowerCase(),
      );
    }
    placement = record
      ? resolvePlacement({
          matchEvidence: match.evidence,
          record,
          now: ctx.now,
          policy: ctx.policy,
        })
      : { kind: 'unknown', reason: 'no_verified_aisle' };
  } else {
    const category = ctx.categoryById.get(match.categoryId);
    placement = category
      ? resolveCategoryPlacement(category, match.evidence, ctx.publishedAt, ctx.now, ctx.policy)
      : { kind: 'unknown', reason: 'no_match' };
  }

  // A placement pointing at a node that's not on this map version can't be walked to.
  if (placement.kind === 'located' && !ctx.nodeIds.has(placement.nodeId)) {
    placement = { kind: 'unknown', reason: 'no_verified_aisle' };
  }
  return { ...base, placement };
}

export function planTrip(input: PlanTripInput): PlanTripOutput {
  const { map, policy = DEFAULT_CONFIDENCE_POLICY } = input;
  const ctx = {
    catalogById: new Map(input.catalog.map((c) => [c.id, c])),
    placementByItem: new Map(input.placements.map((p) => [p.itemId, p])),
    categoryById: new Map(input.categories.map((c) => [c.id, c])),
    nodeIds: new Set(map.graph.nodes.map((n) => n.id)),
    publishedAt: map.publishedAt,
    now: input.now,
    policy,
  };

  const resolved = input.list
    .filter((li) => li.rawText.trim() !== '')
    .map((li) => resolveListItem(li, input.matches.get(li.id), ctx));

  // Group located items by aisle node, keeping list order inside each group.
  const groups = new Map<NodeId, ResolvedItem[]>();
  const unknownItems: ResolvedItem[] = [];
  for (const item of resolved) {
    if (item.placement.kind !== 'located') {
      unknownItems.push(item);
      continue;
    }
    const g = groups.get(item.placement.nodeId) ?? [];
    g.push(item);
    groups.set(item.placement.nodeId, g);
  }

  let route: RouteResult | null = null;
  if (groups.size > 0) {
    route = planRoute({
      graph: map.graph,
      entrance: map.entrance,
      checkout: map.checkout,
      stops: [...groups.keys()],
    });
  }

  const stops: Stop[] = (route?.order ?? []).map((nodeId) => {
    const items = sortBySection(groups.get(nodeId) ?? []);
    const first = items[0]?.placement;
    return {
      nodeId,
      aisleLabel: first?.kind === 'located' ? first.aisleLabel : '',
      items,
      confidence: Math.min(
        ...items.map((i) => (i.placement.kind === 'located' ? i.placement.confidence : 0)),
      ),
    };
  });

  const itemCount = stops.reduce((n, s) => n + s.items.length, 0);
  const totalDistanceM = route?.totalDistanceM ?? 0;
  return {
    plan: {
      storeId: map.storeId,
      mapVersionId: map.mapVersionId,
      stops,
      unknownItems,
      estimatedMinutes: estimateMinutes(totalDistanceM, itemCount, stops.length),
    },
    totalDistanceM,
    algorithm: route?.algorithm ?? 'none',
  };
}

/** Within an aisle, keep items in the same section together; stable otherwise. */
function sortBySection(items: ResolvedItem[]): ResolvedItem[] {
  const firstSeen = new Map<string, number>();
  items.forEach((it, i) => {
    const s = it.placement.kind === 'located' ? (it.placement.section ?? '') : '';
    if (!firstSeen.has(s)) firstSeen.set(s, i);
  });
  const sectionOf = (it: ResolvedItem) =>
    it.placement.kind === 'located' ? (it.placement.section ?? '') : '';
  return items
    .map((it, i) => ({ it, i }))
    .sort(
      (a, b) =>
        (firstSeen.get(sectionOf(a.it)) ?? 0) - (firstSeen.get(sectionOf(b.it)) ?? 0) || a.i - b.i,
    )
    .map((x) => x.it);
}

function dedupe(names: string[]): string[] {
  const seen = new Set<string>();
  return names.filter((n) => {
    const k = n.toLowerCase();
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}
