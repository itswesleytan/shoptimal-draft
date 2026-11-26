import type { ListItem, StoreId } from '../domain/types.ts';
import { buildBaselineIndex } from '../matching/baseline.ts';
import { NORMALIZE_VERSION } from '../matching/normalize.ts';
import { matchItem, type CachedMatch } from '../matching/pipeline.ts';
import type { MatchResult, StoreCategory } from '../matching/types.ts';
import { planTrip, type PlanTripOutput } from '../planning/plan.ts';
import { RouteError } from '../routing/route.ts';
import { snapshotMap, type PlanningSnapshot } from './snapshot.ts';

/**
 * Request handlers for the edge functions, with all I/O injected. The Deno entry files
 * in supabase/functions only parse the HTTP request, build these deps and call these.
 */

export class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = 'HttpError';
  }
}

export const LIMITS = { maxItems: 100, maxTextLength: 200, modelConcurrency: 4 } as const;

export interface ServerDeps {
  loadSnapshot(storeId: StoreId): Promise<PlanningSnapshot | null>;
  /** Keyed by normalize version too, so a normalizer change starts a fresh cache. */
  cacheGet(storeId: StoreId, normalizeVersion: number, key: string): Promise<CachedMatch | null>;
  cachePut(
    storeId: StoreId,
    normalizeVersion: number,
    key: string,
    value: CachedMatch,
  ): Promise<void>;
  askModel?: (itemText: string, categories: readonly StoreCategory[]) => Promise<string>;
  now(): Date;
}

export interface PlanTripDeps extends ServerDeps {
  userId: string;
  insertTrip(row: {
    userId: string;
    storeId: StoreId;
    mapVersionId: string;
    plan: PlanTripOutput['plan'];
  }): Promise<string>;
}

export interface ListRequest {
  storeId: StoreId;
  list: ListItem[];
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function parseListRequest(body: unknown): ListRequest {
  if (typeof body !== 'object' || body === null)
    throw new HttpError(400, 'Body must be a JSON object.');
  const { storeId, list } = body as Record<string, unknown>;
  if (typeof storeId !== 'string' || !UUID.test(storeId))
    throw new HttpError(400, 'storeId must be a store id.');
  if (!Array.isArray(list)) throw new HttpError(400, 'list must be an array.');
  if (list.length === 0) throw new HttpError(400, 'The list is empty.');
  if (list.length > LIMITS.maxItems)
    throw new HttpError(400, `A list can have at most ${LIMITS.maxItems} items.`);
  const seen = new Set<string>();
  const items = list.map((raw, i): ListItem => {
    const it = raw as Record<string, unknown> | null;
    if (!it || typeof it.id !== 'string' || it.id === '' || typeof it.rawText !== 'string') {
      throw new HttpError(400, `list[${i}] needs an id and rawText.`);
    }
    if (seen.has(it.id)) throw new HttpError(400, `list[${i}] repeats id "${it.id}".`);
    seen.add(it.id);
    return { id: it.id, rawText: it.rawText.slice(0, LIMITS.maxTextLength) };
  });
  return { storeId, list: items };
}

async function loadOrThrow(deps: ServerDeps, storeId: StoreId): Promise<PlanningSnapshot> {
  const snapshot = await deps.loadSnapshot(storeId);
  if (!snapshot) throw new HttpError(404, 'This store has no published map yet.');
  return snapshot;
}

async function matchList(
  list: ListItem[],
  snapshot: PlanningSnapshot,
  deps: ServerDeps,
): Promise<Map<string, MatchResult>> {
  const index = buildBaselineIndex(snapshot.items);
  const matchDeps = {
    storeId: snapshot.storeId,
    index,
    categories: snapshot.categories,
    cacheGet: (s: StoreId, k: string) => deps.cacheGet(s, NORMALIZE_VERSION, k),
    cachePut: (s: StoreId, k: string, v: CachedMatch) => deps.cachePut(s, NORMALIZE_VERSION, k, v),
    askModel: deps.askModel,
  };
  const results = await mapPool(list, LIMITS.modelConcurrency, (li) =>
    matchItem(li.rawText, matchDeps),
  );
  return new Map(list.map((li, i) => [li.id, results[i] ?? { kind: 'none', reason: 'no_match' }]));
}

/** match-items: live feedback while the shopper types their list. */
export async function handleMatchItems(body: unknown, deps: ServerDeps) {
  const req = parseListRequest(body);
  const snapshot = await loadOrThrow(deps, req.storeId);
  const matches = await matchList(req.list, snapshot, deps);
  const { plan } = planTrip({
    map: snapshotMap(snapshot),
    list: req.list,
    matches,
    catalog: snapshot.items,
    placements: snapshot.placements,
    categories: snapshot.categories,
    now: deps.now(),
  });
  const resolved = [...plan.stops.flatMap((s) => s.items), ...plan.unknownItems];
  const byId = new Map(resolved.map((r) => [r.listItemId, r]));
  return { items: req.list.flatMap((li) => byId.get(li.id) ?? []) };
}

/** plan-trip: match, plan, and create the trip row on the store's current map version (F5, F14). */
export async function handlePlanTrip(body: unknown, deps: PlanTripDeps) {
  const req = parseListRequest(body);
  const snapshot = await loadOrThrow(deps, req.storeId);
  const matches = await matchList(req.list, snapshot, deps);
  let out: PlanTripOutput;
  try {
    out = planTrip({
      map: snapshotMap(snapshot),
      list: req.list,
      matches,
      catalog: snapshot.items,
      placements: snapshot.placements,
      categories: snapshot.categories,
      now: deps.now(),
    });
  } catch (e) {
    // A map that can't be routed is a data problem for staff, not something the shopper did.
    if (e instanceof RouteError)
      throw new HttpError(503, 'This store map has a problem. Please try again later.');
    throw e;
  }
  const tripId = await deps.insertTrip({
    userId: deps.userId,
    storeId: snapshot.storeId,
    mapVersionId: snapshot.mapVersionId,
    plan: out.plan,
  });
  return { tripId, ...out, mapPublishedAt: snapshot.publishedAt };
}

/** Map with at most `limit` promises in flight; keeps input order. */
export async function mapPool<T, R>(
  xs: readonly T[],
  limit: number,
  fn: (x: T) => Promise<R>,
): Promise<R[]> {
  const out = new Array<R>(xs.length);
  let next = 0;
  const worker = async () => {
    while (next < xs.length) {
      const i = next++;
      out[i] = await fn(xs[i] as T);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, xs.length) }, worker));
  return out;
}
