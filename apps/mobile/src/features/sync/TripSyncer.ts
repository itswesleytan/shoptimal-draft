import {
  backoffMs,
  flushOutbox,
  pendingSync,
  restoreTrip,
  serializeTrip,
  type TripState,
} from '@shoptimal/core';

import type { SyncApi } from '@/lib/syncApi';

import type { UploadStore, Uploads } from './uploadStore';

/** Only trips created by the plan-trip function exist on the server; local trips never upload. */
const SERVER_TRIP_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isServerTrip = (tripId: string) => SERVER_TRIP_ID.test(tripId);

export interface SyncResult {
  sent: number;
  failed: number;
  /** Ms until the next retry is worthwhile, or null when nothing is waiting. */
  retryInMs: number | null;
}

/**
 * Uploads trip logs and "Can't find it" reports (F8, F11, F16). Taps never wait on it:
 * the trip runs entirely on the phone and this catches up whenever there's a connection.
 *
 * The queue itself is rebuilt from the saved trip (`pendingSync`), so the only thing
 * stored here is how far each trip has uploaded, plus finished trips not yet uploaded.
 */
export class TripSyncer {
  private running: Promise<SyncResult> | null = null;
  /** A sync was requested while one was running: go round once more with `latest`. */
  private again = false;
  private latest: TripState | null = null;
  private failures = 0;
  /** Every read-modify-write of the upload record goes through here, one at a time. */
  private lock: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly api: SyncApi | null,
    private readonly store: UploadStore,
    private readonly now: () => number = Date.now,
  ) {}

  private exclusive<T>(fn: () => Promise<T>): Promise<T> {
    const result = this.lock.then(fn);
    this.lock = result.catch(() => undefined);
    return result;
  }

  /**
   * Called at checkout, *before* the active trip is cleared, so a trip finished offline
   * still uploads later. Local trips are ignored. Throws if it could not be saved, in
   * which case the caller must not clear the trip.
   */
  archive(trip: TripState): Promise<void> {
    if (!isServerTrip(trip.tripId)) return Promise.resolve();
    return this.exclusive(async () => {
      const uploads = await this.store.load();
      uploads[trip.tripId] = {
        accepted: uploads[trip.tripId]?.accepted ?? 0,
        trip: serializeTrip(trip),
      };
      await this.store.save(uploads);
    });
  }

  /**
   * Uploads what it can. A call made while a sync is running is folded into one more
   * pass with the newest trip state, so a late tap is never left behind. Never throws.
   */
  sync(active: TripState | null): Promise<SyncResult> {
    this.latest = active;
    if (this.running) {
      this.again = true;
      return this.running;
    }
    this.running = (async () => {
      let result: SyncResult;
      do {
        this.again = false;
        result = await this.exclusive(() => this.run(this.latest)).catch(() => this.failed(0));
      } while (this.again && result.failed === 0);
      return result;
    })().finally(() => {
      this.running = null;
    });
    return this.running;
  }

  private failed(failed: number, sent = 0): SyncResult {
    this.failures++;
    return { sent, failed, retryInMs: backoffMs(this.failures) };
  }

  private async run(active: TripState | null): Promise<SyncResult> {
    if (!this.api) return { sent: 0, failed: 0, retryInMs: null };
    const uploads: Uploads = await this.store.load();

    // Drop progress records for trips that are neither active nor waiting to upload.
    let pruned = false;
    for (const [id, rec] of Object.entries(uploads)) {
      if (!rec.trip && id !== active?.tripId) {
        delete uploads[id];
        pruned = true;
      }
    }
    if (pruned) await this.store.save(uploads);

    const trips: { trip: TripState; archived: boolean }[] = [];
    for (const rec of Object.values(uploads)) {
      const t = rec.trip ? restoreTrip(rec.trip) : null;
      if (t) trips.push({ trip: t, archived: true });
    }
    if (active && isServerTrip(active.tripId) && !uploads[active.tripId]?.trip) {
      trips.push({ trip: active, archived: false });
    }

    let sent = 0;
    let failed = 0;
    for (const { trip, archived } of trips) {
      const id = trip.tripId;
      const accepted = uploads[id]?.accepted ?? 0;
      const entries = pendingSync(trip, accepted);
      if (entries.length > 0) {
        const r = await flushOutbox({ entries, nextSeq: {} }, this.api.send, this.now());
        sent += r.sent;
        failed += r.failed;
        uploads[id] = { ...uploads[id], accepted: accepted + r.sent };
        await this.store.save(uploads);
        if (r.failed > 0) continue;
      }
      if (archived) {
        try {
          await this.api.finishTrip(id);
        } catch {
          failed++;
          continue;
        }
        delete uploads[id];
        await this.store.save(uploads);
      } else if (!uploads[id]) {
        uploads[id] = { accepted };
        await this.store.save(uploads);
      }
    }

    if (failed > 0) return this.failed(failed, sent);
    this.failures = 0;
    return { sent, failed: 0, retryInMs: null };
  }
}
