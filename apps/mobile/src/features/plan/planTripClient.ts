import type { ListItem, ResolvedItem, Stop, TripPlan } from '@shoptimal/core';

/**
 * Client for the plan-trip edge function (F5). Transport is injected so tests run without
 * a network; the app passes `invokeEdgeFunction` from `@/lib/supabase`.
 *
 * Safety rule (Goal 2): a response we can't fully check is an error, never a partial plan,
 * because a garbled plan could send the shopper to the wrong aisle.
 */

/** What came back from the server, or `null` when the request never reached it. */
export type InvokeResponse = { status: number; body: unknown } | null;
export type Invoke = (fn: 'plan-trip', body: unknown) => Promise<InvokeResponse>;

export type PlanTripErrorReason =
  'offline' | 'signed_out' | 'store_not_ready' | 'bad_list' | 'server' | 'bad_response';

export type PlanTripResult =
  | { kind: 'ok'; tripId: string; plan: TripPlan }
  | { kind: 'error'; reason: PlanTripErrorReason; message: string };

/** Plain-language messages for the shopper. Server messages are used when it sends one for 400/404/503. */
export const PLAN_TRIP_MESSAGES: Record<PlanTripErrorReason, string> = {
  offline: 'No internet connection. Planning a trip needs a connection. Please try again.',
  // Shoppers never sign in by hand (decision 0007), so don't ask them to.
  signed_out: 'Shoptimal could not connect this phone to the server. Please try again later.',
  store_not_ready: 'This store is not ready yet.',
  bad_list: 'Something is wrong with this list. Please check it and try again.',
  server: 'Something went wrong. Please try again.',
  bad_response: 'Something went wrong. Please try again.',
};

const fail = (
  reason: PlanTripErrorReason,
  message = PLAN_TRIP_MESSAGES[reason],
): PlanTripResult => ({
  kind: 'error',
  reason,
  message,
});

export async function requestPlanTrip(
  invoke: Invoke,
  storeId: string,
  list: readonly ListItem[],
): Promise<PlanTripResult> {
  let res: InvokeResponse;
  try {
    res = await invoke('plan-trip', { storeId, list });
  } catch {
    res = null;
  }
  if (!res) return fail('offline');

  if (res.status >= 200 && res.status < 300) {
    const parsed = parsePlanTripResponse(res.body);
    if (!parsed) return fail('bad_response');
    // A plan for another store would point at the wrong aisles.
    if (parsed.plan.storeId !== storeId) return fail('bad_response');
    return { kind: 'ok', ...parsed };
  }

  const serverMessage = errorMessage(res.body);
  if (res.status === 401) return fail('signed_out');
  if (res.status === 400) return fail('bad_list', serverMessage ?? PLAN_TRIP_MESSAGES.bad_list);
  if (res.status === 404 || res.status === 503)
    return fail('store_not_ready', serverMessage ?? PLAN_TRIP_MESSAGES.store_not_ready);
  return fail('server');
}

function errorMessage(body: unknown): string | null {
  if (!isObj(body) || typeof body.error !== 'string' || body.error === '') return null;
  return body.error;
}

/** Checks every field the trip screens read. Returns null if anything is off. */
export function parsePlanTripResponse(body: unknown): { tripId: string; plan: TripPlan } | null {
  if (!isObj(body) || !isNonEmpty(body.tripId) || !isObj(body.plan)) return null;
  const p = body.plan;
  if (
    !isNonEmpty(p.storeId) ||
    !isNonEmpty(p.mapVersionId) ||
    !isFiniteNum(p.estimatedMinutes) ||
    !Array.isArray(p.stops) ||
    !Array.isArray(p.unknownItems) ||
    !p.stops.every(isStop) ||
    !p.unknownItems.every((i) => isItem(i) && i.placement.kind === 'unknown')
  ) {
    return null;
  }
  return { tripId: body.tripId, plan: body.plan as unknown as TripPlan };
}

function isStop(s: unknown): s is Stop {
  return (
    isObj(s) &&
    isNonEmpty(s.nodeId) &&
    isNonEmpty(s.aisleLabel) &&
    isFiniteNum(s.confidence) &&
    Array.isArray(s.items) &&
    s.items.length > 0 &&
    // Every item in a stop must be located in that stop's aisle.
    s.items.every(
      (i) => isItem(i) && i.placement.kind === 'located' && i.placement.nodeId === s.nodeId,
    )
  );
}

function isItem(i: unknown): i is ResolvedItem {
  if (!isObj(i) || !isNonEmpty(i.listItemId) || !isNonEmpty(i.displayName)) return false;
  if (!Array.isArray(i.altNames) || !i.altNames.every((n) => typeof n === 'string')) return false;
  if (i.hint !== null && typeof i.hint !== 'string') return false;
  const pl = i.placement;
  if (!isObj(pl)) return false;
  if (pl.kind === 'unknown') return typeof pl.reason === 'string';
  return (
    pl.kind === 'located' &&
    isNonEmpty(pl.nodeId) &&
    isNonEmpty(pl.aisleLabel) &&
    (pl.section === null || typeof pl.section === 'string') &&
    isFiniteNum(pl.confidence) &&
    typeof pl.flagged === 'boolean'
  );
}

function isObj(x: unknown): x is Record<string, unknown> {
  return typeof x === 'object' && x !== null && !Array.isArray(x);
}
function isNonEmpty(x: unknown): x is string {
  return typeof x === 'string' && x !== '';
}
function isFiniteNum(x: unknown): x is number {
  return typeof x === 'number' && Number.isFinite(x);
}

/** Turns the typed list into request items: one per non-empty line, trimmed. */
export function toListItems(lines: readonly string[]): ListItem[] {
  return lines
    .map((l) => l.trim())
    .filter((l) => l !== '')
    .map((rawText, i) => ({ id: `l${i}`, rawText }));
}
