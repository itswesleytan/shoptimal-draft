// Wires core's server handlers to Supabase and the model. Runs in Deno (Supabase Edge Functions).
// All logic lives in packages/core and is tested there; keep this file to plumbing only.
import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2';
import {
  createChatCategoryModel,
  HttpError,
  type PlanningSnapshot,
  type PlanTripDeps,
  type ServerDeps,
} from '../../../packages/core/src/index.ts';

const env = (name: string) => Deno.env.get(name) ?? '';

export function serviceClient(): SupabaseClient {
  return createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'), {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

/** Resolves the signed-in shopper from the request's JWT. */
export async function requireUser(req: Request, db: SupabaseClient): Promise<string> {
  const token = req.headers.get('authorization')?.replace(/^Bearer\s+/i, '');
  if (!token) throw new HttpError(401, 'Please sign in.');
  const { data, error } = await db.auth.getUser(token);
  if (error || !data.user) throw new HttpError(401, 'Please sign in again.');
  return data.user.id;
}

function askModel() {
  const apiKey = env('OPENAI_API_KEY');
  const model = env('OPENAI_MODEL');
  if (!apiKey || !model) return undefined; // baseline-only mode (R5)
  return createChatCategoryModel({
    apiKey,
    model,
    baseUrl: env('OPENAI_BASE_URL') || undefined,
    reasoningEffort: env('OPENAI_REASONING_EFFORT') || undefined,
    fetch: (url, init) => fetch(url, init as RequestInit),
    timeoutSignal: (ms) => AbortSignal.timeout(ms),
  });
}

export function serverDeps(db: SupabaseClient): ServerDeps {
  return {
    now: () => new Date(),
    askModel: askModel(),
    async loadSnapshot(storeId) {
      const { data, error } = await db.rpc('planning_snapshot', { p_store_id: storeId });
      if (error) throw error;
      return (data as PlanningSnapshot | null) ?? null;
    },
    async cacheGet(storeId, normalizeVersion, key) {
      const { data } = await db
        .from('match_cache')
        .select('item_id, category_id, evidence')
        .match({ store_id: storeId, normalize_version: normalizeVersion, key })
        .maybeSingle();
      return data
        ? { itemId: data.item_id, categoryId: data.category_id, evidence: data.evidence }
        : null;
    },
    async cachePut(storeId, normalizeVersion, key, v) {
      await db.from('match_cache').upsert(
        {
          store_id: storeId,
          normalize_version: normalizeVersion,
          key,
          item_id: v.itemId,
          category_id: v.categoryId,
          evidence: v.evidence,
        },
        { onConflict: 'store_id,normalize_version,key', ignoreDuplicates: true },
      );
    },
  };
}

export function planTripDeps(db: SupabaseClient, userId: string): PlanTripDeps {
  return {
    ...serverDeps(db),
    userId,
    async insertTrip({ userId: u, storeId, mapVersionId, plan }) {
      const { data, error } = await db
        .from('trips')
        .insert({ user_id: u, store_id: storeId, map_version_id: mapVersionId, plan })
        .select('id')
        .single();
      if (error) throw error;
      return data.id as string;
    },
  };
}
