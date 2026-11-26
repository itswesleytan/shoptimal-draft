import { describe, expect, it } from 'vitest';
import { samplePlan } from '../testing/fixtures.ts';
import { startTrip, tripReducer } from '../trip/machine.ts';
import type { TripEvent, TripState } from '../trip/types.ts';
import { emptyOutbox, type Outbox } from './outbox.ts';
import { pendingSync, tripOutbox } from './from-trip.ts';
import { enqueueTap } from './trip-log.ts';

const at = '2027-01-15T10:00:00.000Z';
const taps: TripEvent[] = [
  { type: 'GOT_IT', at },
  { type: 'CANT_FIND', choice: 'help_card', at },
  { type: 'UNDO', at },
  { type: 'CANT_FIND', choice: 'report_empty', at },
  { type: 'CANT_FIND', choice: 'skip', at },
  { type: 'GOT_IT', at },
  { type: 'GOT_IT', at }, // ignored: the trip is already finished, so never logged
  { type: 'UNDO', at },
  { type: 'END_EARLY', at },
];

/** What the phone would have queued live, tap by tap (the reference behaviour). */
function liveRun(): { state: TripState; outbox: Outbox } {
  let state = startTrip('t1', samplePlan());
  let outbox = emptyOutbox();
  for (const e of taps) {
    const next = tripReducer(state, e);
    if (next !== state) outbox = enqueueTap(outbox, state, e, 0);
    state = next;
  }
  return { state, outbox };
}

describe('tripOutbox: the upload queue rebuilt from the saved trip (F11, F16)', () => {
  it('matches what live queueing would have produced, seq for seq', () => {
    const { state, outbox } = liveRun();
    expect(tripOutbox(state)).toEqual(outbox);
  });

  it('files a report for help_card and report_empty but not for skip (F8)', () => {
    const reports = tripOutbox(liveRun().state).entries.filter((e) => e.payload.kind === 'report');
    expect(reports.map((e) => (e.payload.kind === 'report' ? e.payload.choice : null))).toEqual([
      'help_card',
      'report_empty',
    ]);
  });

  it('keeps the report of a tap that was later undone (it was already filed)', () => {
    const { state } = liveRun();
    const first = tripOutbox(state).entries.find((e) => e.payload.kind === 'report');
    expect(first?.payload).toMatchObject({ choice: 'help_card', listItemId: 'a1-1' });
  });

  it('is stable: a longer log only appends entries, so earlier ids never change', () => {
    const { state } = liveRun();
    const shorter = { ...state, log: state.log.slice(0, 3) };
    const a = tripOutbox(shorter).entries;
    const b = tripOutbox(state).entries;
    expect(b.slice(0, a.length)).toEqual(a);
  });

  it('a new trip has nothing to send', () => {
    expect(tripOutbox(startTrip('t1', samplePlan())).entries).toEqual([]);
  });
});

describe('pendingSync', () => {
  it('drops the entries the server already accepted', () => {
    const { state } = liveRun();
    const all = tripOutbox(state).entries;
    expect(pendingSync(state, 0)).toEqual(all);
    expect(pendingSync(state, 3)).toEqual(all.slice(3));
    expect(pendingSync(state, all.length)).toEqual([]);
  });

  it('treats a bad or too-large sent count safely', () => {
    const { state } = liveRun();
    const all = tripOutbox(state).entries;
    expect(pendingSync(state, -2)).toEqual(all);
    expect(pendingSync(state, Number.NaN)).toEqual(all);
    expect(pendingSync(state, all.length + 10)).toEqual([]);
  });
});
