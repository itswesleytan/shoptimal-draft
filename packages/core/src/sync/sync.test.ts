import { describe, expect, it, vi } from 'vitest';
import { samplePlan } from '../testing/fixtures.ts';
import { startTrip, tripReducer } from '../trip/machine.ts';
import type { TripEvent, TripState } from '../trip/types.ts';
import {
  backoffMs,
  dueEntries,
  emptyOutbox,
  enqueue,
  flushOutbox,
  RETRY,
  type Outbox,
  type OutboxEntry,
  type SendBatch,
} from './outbox.ts';
import { enqueueTap, tripLogRows, tripSummary } from './trip-log.ts';

const at = '2027-01-15T10:00:00.000Z';
const ev = (type: 'GOT_IT' | 'UNDO'): TripEvent => ({ type, at });

function queue(n: number, tripId = 't1', now = 0): Outbox {
  let o = emptyOutbox();
  for (let i = 0; i < n; i++)
    o = enqueue(o, tripId, { kind: 'trip_event', event: ev('GOT_IT') }, now);
  return o;
}

/** Fake server that stores entries idempotently by id. */
function fakeServer() {
  const stored = new Map<string, OutboxEntry>();
  const send = vi.fn<SendBatch>(async (entries) => {
    for (const e of entries) stored.set(e.id, e);
    return { acceptedIds: entries.map((e) => e.id) };
  });
  return { stored, send };
}

describe('outbox (F11)', () => {
  it('assigns increasing seq per trip and uses tripId:seq as the id', () => {
    let o = queue(2, 't1');
    o = enqueue(o, 't2', { kind: 'trip_event', event: ev('GOT_IT') }, 0);
    expect(o.entries.map((e) => e.id)).toEqual(['t1:0', 't1:1', 't2:0']);
  });

  it('offline taps pile up, then all upload in order on reconnect', async () => {
    let o = queue(5);
    const offline: SendBatch = async () => {
      throw new Error('network');
    };
    const r1 = await flushOutbox(o, offline, 1_000);
    expect(r1).toMatchObject({ sent: 0, failed: 5 });
    o = r1.outbox;
    expect(o.entries.every((e) => e.attempts === 1)).toBe(true);

    const { stored, send } = fakeServer();
    // Too early: still backing off, nothing sent.
    expect((await flushOutbox(o, send, 1_500)).sent).toBe(0);
    const r2 = await flushOutbox(o, send, 1_000 + RETRY.baseMs);
    expect(r2.sent).toBe(5);
    expect(r2.outbox.entries).toEqual([]);
    expect([...stored.keys()]).toEqual(['t1:0', 't1:1', 't1:2', 't1:3', 't1:4']);
  });

  it('re-sending after a lost response does not duplicate (idempotent ids)', async () => {
    const { stored, send } = fakeServer();
    const o = queue(3);
    await flushOutbox(o, send, 0); // server stored them but pretend the app never heard back
    await flushOutbox(o, send, 0);
    expect(stored.size).toBe(3);
  });

  it('partial failure: holds back later entries of the same trip, keeps other trips going', async () => {
    let o = queue(3, 't1');
    o = enqueue(o, 't2', { kind: 'trip_event', event: ev('GOT_IT') }, 0);
    const send: SendBatch = async (entries) => ({
      acceptedIds: entries.map((e) => e.id).filter((id) => id !== 't1:1'),
    });
    const r = await flushOutbox(o, send, 0);
    expect(r.sent).toBe(2); // t1:0 and t2:0
    expect(r.outbox.entries.map((e) => e.id)).toEqual(['t1:1', 't1:2']);
    expect(r.outbox.entries.every((e) => e.attempts === 1)).toBe(true);
  });

  it('dueEntries never skips ahead of a backing-off entry in the same trip', () => {
    const o = queue(3);
    const first = o.entries[0]!;
    const blocked: Outbox = {
      ...o,
      entries: [{ ...first, nextAttemptAt: 10_000 }, ...o.entries.slice(1)],
    };
    expect(dueEntries(blocked, 0)).toEqual([]);
  });

  it('backoff doubles and caps at 5 minutes', () => {
    expect(backoffMs(1)).toBe(2_000);
    expect(backoffMs(2)).toBe(4_000);
    expect(backoffMs(3)).toBe(8_000);
    expect(backoffMs(30)).toBe(RETRY.maxMs);
  });

  it('flushing an empty outbox does not call the server', async () => {
    const send = vi.fn();
    expect(await flushOutbox(emptyOutbox(), send, 0)).toMatchObject({ sent: 0, failed: 0 });
    expect(send).not.toHaveBeenCalled();
  });

  it('outbox survives a JSON round trip', () => {
    const o = queue(2);
    expect(JSON.parse(JSON.stringify(o))).toEqual(o);
  });
});

describe('enqueueTap', () => {
  const tap = (s: TripState, o: Outbox, e: TripEvent) => ({
    s: tripReducer(s, e),
    o: enqueueTap(o, s, e, 0),
  });

  it('queues every tap, and a report for "can\'t find" help card / empty shelf', () => {
    let s = startTrip('t1', samplePlan());
    let o = emptyOutbox();
    ({ s, o } = tap(s, o, { type: 'CANT_FIND', choice: 'report_empty', at }));
    ({ s, o } = tap(s, o, { type: 'CANT_FIND', choice: 'skip', at }));
    ({ s, o } = tap(s, o, ev('UNDO')));
    expect(o.entries.map((e) => e.payload.kind)).toEqual([
      'trip_event',
      'report',
      'trip_event',
      'trip_event',
    ]);
    expect(o.entries[1]!.payload).toEqual({
      kind: 'report',
      listItemId: 'a1-0',
      itemId: 'item-a1-0',
      nodeId: 'a1',
      choice: 'report_empty',
      at,
    });
    expect(s.cursor).toEqual({ stopIndex: 0, itemIndex: 1 });
  });

  it('a tap on a finished trip queues the event but no report', () => {
    let s = startTrip('t1', samplePlan());
    for (let i = 0; i < 5; i++) s = tripReducer(s, ev('GOT_IT'));
    const o = enqueueTap(emptyOutbox(), s, { type: 'CANT_FIND', choice: 'help_card', at }, 0);
    expect(o.entries.map((e) => e.payload.kind)).toEqual(['trip_event']);
  });
});

describe('trip log (F16)', () => {
  it('one row per item: outcomes, not reached, and location unknown', () => {
    let s = startTrip('t1', samplePlan());
    s = tripReducer(s, ev('GOT_IT'));
    s = tripReducer(s, { type: 'CANT_FIND', choice: 'help_card', at });
    s = tripReducer(s, { type: 'END_EARLY', at });
    const rows = tripLogRows(s);
    expect(rows.map((r) => [r.listItemId, r.outcome, r.stopIndex])).toEqual([
      ['a1-0', 'got_it', 0],
      ['a1-1', 'cant_find_help_card', 0],
      ['a4-0', 'not_reached', 1],
      ['a7-0', 'not_reached', 2],
      ['a7-1', 'not_reached', 2],
      ['u-0', 'location_unknown', null],
    ]);
    expect(tripSummary(s)).toEqual({
      total: 6,
      gotIt: 1,
      cantFind: 1,
      skipped: 0,
      notReached: 3,
      locationUnknown: 1,
    });
  });
});
