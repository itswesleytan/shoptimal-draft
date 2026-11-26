// POST { storeId, list: [{ id, rawText }] } → { items: ResolvedItem[] }
// Live feedback while the shopper types: where each entry is, or "location unknown". No trip is created.
import { handleMatchItems } from '../../../packages/core/src/index.ts';
import { requireUser, serverDeps, serviceClient } from '../_shared/deps.ts';
import { endpoint } from '../_shared/http.ts';

Deno.serve(
  endpoint(async (req, body) => {
    const db = serviceClient();
    await requireUser(req, db);
    return handleMatchItems(body, serverDeps(db));
  }),
);
