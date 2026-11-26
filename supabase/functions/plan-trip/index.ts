// POST { storeId, list: [{ id, rawText }] } → { tripId, plan, totalDistanceM, algorithm, mapPublishedAt }
// Matches the list, plans the route on the store's current map version and creates the trip (F5, F14).
import { handlePlanTrip } from '../../../packages/core/src/index.ts';
import { planTripDeps, requireUser, serviceClient } from '../_shared/deps.ts';
import { endpoint } from '../_shared/http.ts';

Deno.serve(
  endpoint(async (req, body) => {
    const db = serviceClient();
    const userId = await requireUser(req, db);
    return handlePlanTrip(body, planTripDeps(db, userId));
  }),
);
