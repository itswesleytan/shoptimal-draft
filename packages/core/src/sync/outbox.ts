import type { TripEvent } from '../trip/types.ts';

/**
 * Offline outbox (F11, F16). Every in-store tap is queued on the phone and uploaded
 * when there's a connection. Pure data + functions; the app persists the Outbox
 * next to the trip state and calls `flushOutbox` on reconnect or app foreground.
 *
 * Delivery is at-least-once. The server de-duplicates on (trip_id, seq), which is
 * also the entry id, so re-sending after a lost response is harmless.
 */

export type OutboxPayload =
  | { kind: 'trip_event'; event: TripEvent }
  | {
      kind: 'report';
      listItemId: string;
      itemId: string | null;
      nodeId: string | null;
      choice: 'help_card' | 'report_empty' | 'skip';
      at: string;
    };

export interface OutboxEntry {
  /** `${tripId}:${seq}` — the idempotency key. */
  id: string;
  tripId: string;
  seq: number;
  payload: OutboxPayload;
  attempts: number;
  /** Epoch ms; not retried before this. */
  nextAttemptAt: number;
}

export interface Outbox {
  entries: OutboxEntry[];
  /** Next sequence number per trip. */
  nextSeq: Record<string, number>;
}

export const RETRY = { baseMs: 2_000, maxMs: 5 * 60_000 } as const;

export const emptyOutbox = (): Outbox => ({ entries: [], nextSeq: {} });

export function enqueue(
  outbox: Outbox,
  tripId: string,
  payload: OutboxPayload,
  nowMs: number,
): Outbox {
  const seq = outbox.nextSeq[tripId] ?? 0;
  const entry: OutboxEntry = {
    id: `${tripId}:${seq}`,
    tripId,
    seq,
    payload,
    attempts: 0,
    nextAttemptAt: nowMs,
  };
  return { entries: [...outbox.entries, entry], nextSeq: { ...outbox.nextSeq, [tripId]: seq + 1 } };
}

export function backoffMs(attempts: number): number {
  return Math.min(RETRY.maxMs, RETRY.baseMs * 2 ** Math.max(0, attempts - 1));
}

/**
 * Entries ready to send, oldest first. Per trip, stops at the first entry still
 * waiting out a backoff so events are never applied out of order.
 */
export function dueEntries(outbox: Outbox, nowMs: number): OutboxEntry[] {
  const blocked = new Set<string>();
  const due: OutboxEntry[] = [];
  for (const e of [...outbox.entries].sort((a, b) => (a.tripId === b.tripId ? a.seq - b.seq : 0))) {
    if (blocked.has(e.tripId)) continue;
    if (e.nextAttemptAt > nowMs) {
      blocked.add(e.tripId);
      continue;
    }
    due.push(e);
  }
  return due;
}

export function markSent(outbox: Outbox, ids: Iterable<string>): Outbox {
  const done = new Set(ids);
  return { ...outbox, entries: outbox.entries.filter((e) => !done.has(e.id)) };
}

export function markFailed(outbox: Outbox, ids: Iterable<string>, nowMs: number): Outbox {
  const failed = new Set(ids);
  return {
    ...outbox,
    entries: outbox.entries.map((e) => {
      if (!failed.has(e.id)) return e;
      const attempts = e.attempts + 1;
      return { ...e, attempts, nextAttemptAt: nowMs + backoffMs(attempts) };
    }),
  };
}

/** Server reply: ids it stored (or already had). Anything missing is retried. */
export type SendBatch = (entries: OutboxEntry[]) => Promise<{ acceptedIds: string[] }>;

export interface FlushResult {
  outbox: Outbox;
  sent: number;
  failed: number;
}

/**
 * Sends everything due in one batch. A thrown error (offline, 5xx) marks the whole
 * batch failed. Within a trip, entries after a rejected one are also held back, so
 * the server never sees seq 5 before seq 4.
 */
export async function flushOutbox(
  outbox: Outbox,
  send: SendBatch,
  nowMs: number,
): Promise<FlushResult> {
  const due = dueEntries(outbox, nowMs);
  if (due.length === 0) return { outbox, sent: 0, failed: 0 };

  let accepted: Set<string>;
  try {
    accepted = new Set((await send(due)).acceptedIds);
  } catch {
    return {
      outbox: markFailed(
        outbox,
        due.map((e) => e.id),
        nowMs,
      ),
      sent: 0,
      failed: due.length,
    };
  }

  const sentIds: string[] = [];
  const failedIds: string[] = [];
  const brokenTrips = new Set<string>();
  for (const e of due) {
    if (!brokenTrips.has(e.tripId) && accepted.has(e.id)) {
      sentIds.push(e.id);
    } else {
      brokenTrips.add(e.tripId);
      failedIds.push(e.id);
    }
  }
  const next = markFailed(markSent(outbox, sentIds), failedIds, nowMs);
  return { outbox: next, sent: sentIds.length, failed: failedIds.length };
}
