import { startTrip, tripReducer } from '../trip/machine.ts';
import type { TripState } from '../trip/types.ts';
import { emptyOutbox, type Outbox, type OutboxEntry } from './outbox.ts';
import { enqueueTap } from './trip-log.ts';

/**
 * The trip's whole upload queue, rebuilt from its saved state (F11, F16).
 *
 * `TripState.log` already holds every tap that took effect, and `enqueueTap` is
 * deterministic, so the queue never needs saving separately from the trip. That
 * removes the crash window between "trip saved" and "tap queued": whatever trip state
 * survived on the phone is exactly what gets uploaded. Entry ids (`tripId:seq`) are
 * stable as the log grows, so the server's idempotency on (trip_id, seq) still holds.
 */
export function tripOutbox(state: TripState): Outbox {
  let replay = startTrip(state.tripId, state.plan);
  let outbox = emptyOutbox();
  for (const event of state.log) {
    outbox = enqueueTap(outbox, replay, event, 0);
    replay = tripReducer(replay, event);
  }
  return outbox;
}

/**
 * Entries still to send, given how many the server has accepted so far. The server
 * accepts each trip's entries in seq order (`flushOutbox` holds back everything after
 * a rejection), so "accepted" is always a prefix and a count is enough to remember.
 * Losing or understating the count only causes harmless re-sends.
 */
export function pendingSync(state: TripState, acceptedCount: number): OutboxEntry[] {
  const n = Number.isFinite(acceptedCount) ? Math.max(0, Math.floor(acceptedCount)) : 0;
  return tripOutbox(state).entries.slice(n);
}
