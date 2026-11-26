import type { OutboxEntry } from '@shoptimal/core';
import type { Json } from '@shoptimal/core/db';

import { ensureSession, supabase } from './supabase';

/** Server calls the trip uploader needs (F11, F16). Both run as the signed-in shopper under RLS (F12). */
export interface SyncApi {
  /** Posts outbox entries; resolves with the ids the server stored (or already had). */
  send(entries: OutboxEntry[]): Promise<{ acceptedIds: string[] }>;
  /** Marks the trip finished on the server. Safe to repeat. */
  finishTrip(tripId: string): Promise<void>;
}

/** Thrown when there's no session, so the uploader backs off and tries again later. */
export class NoSessionError extends Error {
  constructor(readonly status: 'refused' | 'failed') {
    super(`No session (${status})`);
    this.name = 'NoSessionError';
  }
}

/**
 * Builds the uploader's server calls. Each call first makes sure the phone is signed in
 * (anonymously, the first time), because sync_outbox only accepts the caller's own trips.
 * Exported for tests; the app uses `syncApi`.
 */
export function createSyncApi(
  rpc: (
    fn: 'sync_outbox' | 'finish_trip',
    args: object,
  ) => Promise<{ data: unknown; error: unknown }>,
  session: () => Promise<'ok' | 'refused' | 'failed'>,
): SyncApi {
  const signedIn = async () => {
    const s = await session();
    if (s !== 'ok') throw new NoSessionError(s);
  };
  return {
    async send(entries) {
      await signedIn();
      const body = entries.map(({ id, tripId, seq, payload }) => ({ id, tripId, seq, payload }));
      const { data, error } = await rpc('sync_outbox', { entries: body as unknown as Json });
      if (error) throw error;
      return { acceptedIds: Array.isArray(data) ? (data as string[]) : [] };
    },
    async finishTrip(tripId) {
      await signedIn();
      const { error } = await rpc('finish_trip', { p_trip_id: tripId });
      if (error) throw error;
    },
  };
}

/** `null` when the backend isn't configured (developer builds on sample data). */
export const syncApi: SyncApi | null = supabase
  ? createSyncApi(
      // rpc() returns an awaitable query builder, not a Promise; await it here.
      async (fn, args) =>
        fn === 'sync_outbox'
          ? await supabase!.rpc('sync_outbox', args as { entries: Json })
          : await supabase!.rpc('finish_trip', args as { p_trip_id: string }),
      ensureSession,
    )
  : null;
