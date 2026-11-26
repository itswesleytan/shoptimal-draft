import { handlePlanTrip, HttpError, type CachedMatch, type PlanTripDeps } from '@shoptimal/core';
import { FIXTURE_NOW, fixtureSnapshot } from '@shoptimal/core/testing';

import type { Invoke } from '@/features/plan/planTripClient';

/** Test-only. The fixture store's id, as the server knows it. */
export const FIXTURE_STORE_ID = fixtureSnapshot().storeId;
export const FIXTURE_TRIP_ID = '7a1f0000-0000-4000-8000-000000000001';

/** Server deps as the plan-trip edge function builds them, with the database and model faked. */
export function fakeServerDeps(over: Partial<PlanTripDeps> = {}): PlanTripDeps {
  const cache = new Map<string, CachedMatch>();
  return {
    userId: 'user-1',
    loadSnapshot: async (id) => (id === FIXTURE_STORE_ID ? fixtureSnapshot() : null),
    cacheGet: async (s, v, k) => cache.get(`${s}:${v}:${k}`) ?? null,
    cachePut: async (s, v, k, val) => void cache.set(`${s}:${v}:${k}`, val),
    askModel: async () => 'none',
    now: () => FIXTURE_NOW,
    insertTrip: async () => FIXTURE_TRIP_ID,
    ...over,
  };
}

/**
 * Stands in for supabase/functions/plan-trip: JSON over the wire into core's real handler,
 * with HttpError mapped to a status the way `_shared/http.ts` does. This is the seam between
 * the app and the backend, tested without a network.
 */
export function fakePlanTripServer(deps: PlanTripDeps = fakeServerDeps()): Invoke {
  return async (_fn, body) => {
    try {
      const out = await handlePlanTrip(JSON.parse(JSON.stringify(body)), deps);
      return { status: 200, body: JSON.parse(JSON.stringify(out)) };
    } catch (e) {
      if (e instanceof HttpError) return { status: e.status, body: { error: e.message } };
      return { status: 500, body: { error: 'Something went wrong. Please try again.' } };
    }
  };
}
