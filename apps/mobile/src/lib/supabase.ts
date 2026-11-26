import { createClient, FunctionsHttpError } from '@supabase/supabase-js';
import { Storage } from 'expo-sqlite/kv-store';

import type { Database } from '@shoptimal/core/db';

import { createSessionGuard, type SessionStatus } from '@/features/auth/sessionGuard';

/**
 * The app's only door to the backend. Uses the public anon key; row-level security (F12)
 * is what protects data, so never ship a service-role key or AI keys in the app.
 */
const url = process.env.EXPO_PUBLIC_SUPABASE_URL;
const anonKey = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY;

export const isBackendConfigured = Boolean(url && anonKey);

export const supabase = isBackendConfigured
  ? createClient<Database>(url!, anonKey!, {
      auth: {
        storage: Storage,
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: false,
      },
    })
  : null;

const guard = supabase ? createSessionGuard(supabase.auth) : null;

/**
 * Makes sure the phone has a session, signing in anonymously the first time (decision 0007).
 * Call before anything that runs as the shopper: edge functions, `sync_outbox`, `finish_trip`.
 */
export function ensureSession(): Promise<SessionStatus> {
  return guard ? guard() : Promise.resolve('failed');
}

/**
 * Calls an edge function and reports the HTTP status and JSON body, or `null` when the
 * request never reached the function (no connection, relay failure, backend not configured).
 * Signs in first if needed; supabase-js then attaches the shopper's JWT, which functions require.
 */
export async function invokeEdgeFunction(
  name: string,
  body: unknown,
): Promise<{ status: number; body: unknown } | null> {
  if (!supabase) return null;
  const session = await ensureSession();
  // Refused: the function would answer 401 anyway. Failed: most likely no connection.
  if (session === 'refused') return { status: 401, body: null };
  if (session === 'failed') return null;
  const { data, error } = await supabase.functions.invoke(name, { body: body as object });
  if (!error) return { status: 200, body: data };
  if (error instanceof FunctionsHttpError) {
    const res = error.context as Response;
    let parsed: unknown = null;
    try {
      parsed = await res.json();
    } catch {
      // Non-JSON error body: the status alone decides the message.
    }
    return { status: res.status, body: parsed };
  }
  return null;
}
