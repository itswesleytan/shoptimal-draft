import { describe, expect, it } from 'vitest';
import { samplePlan } from '../testing/fixtures.ts';
import {
  canUndo,
  currentStep,
  remainingItems,
  startTrip,
  tripProgress,
  tripReducer,
} from './machine.ts';
import { restoreTrip, serializeTrip } from './persist.ts';
import type { TripEvent, TripState } from './types.ts';

const at = '2027-01-15T10:00:00.000Z';
const GOT: TripEvent = { type: 'GOT_IT', at };
const UNDO: TripEvent = { type: 'UNDO', at };
const cant = (choice: 'help_card' | 'report_empty' | 'skip'): TripEvent => ({
  type: 'CANT_FIND',
  choice,
  at,
});
const run = (s: TripState, ...events: TripEvent[]) => events.reduce(tripReducer, s);
const fresh = () => startTrip('trip-1', samplePlan());

describe('trip state machine (F7–F10)', () => {
  it('starts on the first item of the first stop', () => {
    const s = fresh();
    expect(s.status).toBe('in_progress');
    expect(s.cursor).toEqual({ stopIndex: 0, itemIndex: 0 });
    expect(currentStep(s)?.item.displayName).toBe('Bananas');
    expect(tripProgress(s)).toEqual({ answered: 0, total: 5, stopNumber: 1, stopCount: 3 });
  });

  it('a plan with no stops starts finished', () => {
    const s = startTrip('t', { ...samplePlan(), stops: [] });
    expect(s.status).toBe('finished');
    expect(currentStep(s)).toBeNull();
  });

  it('GOT_IT records the outcome and advances to the next item, then the next stop', () => {
    let s = run(fresh(), GOT);
    expect(s.outcomes['a1-0']?.outcome).toBe('got_it');
    expect(s.cursor).toEqual({ stopIndex: 0, itemIndex: 1 });
    expect(currentStep(s)?.itemNumberInStop).toBe(2);
    s = run(s, GOT);
    expect(s.cursor).toEqual({ stopIndex: 1, itemIndex: 0 });
    expect(currentStep(s)?.stop.aisleLabel).toBe('Aisle 4');
  });

  it.each([
    ['help_card', 'cant_find_help_card'],
    ['report_empty', 'cant_find_reported_empty'],
    ['skip', 'skipped'],
  ] as const)('CANT_FIND %s records %s and advances (F8)', (choice, outcome) => {
    const s = run(fresh(), cant(choice));
    expect(s.outcomes['a1-0']?.outcome).toBe(outcome);
    expect(s.cursor).toEqual({ stopIndex: 0, itemIndex: 1 });
  });

  it('UNDO restores the previous cursor and removes the outcome (F9)', () => {
    const s = run(fresh(), GOT, GOT, UNDO);
    expect(s.cursor).toEqual({ stopIndex: 0, itemIndex: 1 });
    expect(s.outcomes['a1-1']).toBeUndefined();
    expect(s.outcomes['a1-0']?.outcome).toBe('got_it');
    expect(s.history).toHaveLength(1);
  });

  it('UNDO can step back repeatedly, across stops', () => {
    const s = run(fresh(), GOT, GOT, cant('skip'), UNDO, UNDO, UNDO);
    expect(s.cursor).toEqual({ stopIndex: 0, itemIndex: 0 });
    expect(s.outcomes).toEqual({});
  });

  it('UNDO on a fresh trip is a no-op', () => {
    const s = fresh();
    expect(run(s, UNDO)).toBe(s);
    expect(canUndo(s)).toBe(false);
  });

  it('finishes after the last item of the last stop', () => {
    const s = run(fresh(), GOT, GOT, GOT, GOT, GOT);
    expect(s.status).toBe('finished');
    expect(s.endedEarly).toBe(false);
    expect(currentStep(s)).toBeNull();
    expect(tripProgress(s).answered).toBe(5);
  });

  it('ignores GOT_IT / CANT_FIND after the trip is finished', () => {
    const done = run(fresh(), GOT, GOT, GOT, GOT, GOT);
    expect(run(done, GOT)).toBe(done);
    expect(run(done, cant('skip'))).toBe(done);
  });

  it('UNDO after finishing reopens the last item', () => {
    const s = run(fresh(), GOT, GOT, GOT, GOT, GOT, UNDO);
    expect(s.status).toBe('in_progress');
    expect(currentStep(s)?.item.displayName).toBe('Eggs');
  });

  it('END_EARLY finishes and leaves unanswered items remaining; UNDO resumes', () => {
    const ended = run(fresh(), GOT, { type: 'END_EARLY', at });
    expect(ended.status).toBe('finished');
    expect(ended.endedEarly).toBe(true);
    expect(remainingItems(ended).map((i) => i.displayName)).toEqual([
      'Apples',
      'Chickpeas',
      'Milk',
      'Eggs',
      'Za’atar',
    ]);
    const resumed = run(ended, UNDO);
    expect(resumed.status).toBe('in_progress');
    expect(currentStep(resumed)?.item.displayName).toBe('Apples');
    expect(resumed.outcomes['a1-0']?.outcome).toBe('got_it');
  });

  it('the log keeps every event, including undos, for the trip log (F16)', () => {
    const s = run(fresh(), GOT, UNDO, cant('skip'));
    expect(s.log.map((e) => e.type)).toEqual(['GOT_IT', 'UNDO', 'CANT_FIND']);
    expect(s.history.map((e) => e.type)).toEqual(['CANT_FIND']);
  });

  it('does not mutate the previous state', () => {
    const s = fresh();
    const snapshot = JSON.stringify(s);
    run(s, GOT, cant('report_empty'), UNDO);
    expect(JSON.stringify(s)).toBe(snapshot);
  });
});

describe('trip persistence (F10, R4)', () => {
  it('state survives a JSON round trip unchanged and keeps working', () => {
    const s = run(fresh(), GOT, cant('help_card'));
    const restored = restoreTrip(serializeTrip(s));
    expect(restored).toEqual(s);
    expect(currentStep(restored!)?.item.displayName).toBe('Chickpeas');
    expect(run(restored!, UNDO).cursor).toEqual({ stopIndex: 0, itemIndex: 1 });
  });

  it('resumes at the same stop after a "crash" at every point in the trip', () => {
    const events = [GOT, cant('skip'), GOT, UNDO, GOT, GOT, GOT];
    let s = fresh();
    for (const e of events) {
      s = tripReducer(s, e);
      const resumed = restoreTrip(serializeTrip(s))!;
      expect(resumed.cursor).toEqual(s.cursor);
      expect(currentStep(resumed)).toEqual(currentStep(s));
    }
  });

  it.each([null, undefined, '', 'not json', '{}', '[]', '{"schemaVersion":2}'])(
    'returns null for an unusable save: %j',
    (saved) => {
      expect(restoreTrip(saved)).toBeNull();
    },
  );
});
