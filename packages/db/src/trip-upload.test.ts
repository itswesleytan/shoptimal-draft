import {
  handlePlanTrip,
  pendingSync,
  startTrip,
  tripOutbox,
  tripReducer,
  type PlanningSnapshot,
  type PlanTripDeps,
  type TripEvent,
  type TripPlan,
  type TripState,
} from '@shoptimal/core';
import { beforeAll, describe, expect, it } from 'vitest';
import { createTestDb, type TestDb } from './harness.ts';

/**
 * The phone's whole upload path against the real SQL, as anonymous shoppers (decisions
 * 0006, 0007): plan-trip creates the trip, the trip is played through core's reducer,
 * and the outbox the app rebuilds from it (`tripOutbox`) goes through `sync_outbox`
 * and `finish_trip` under RLS (F8, F11, F12, F16).
 */

const STORE = '5eed0000-0000-4000-8000-000000000001';
const ANON = '00000000-0000-4000-8000-0000000a0001';
const ANON_2 = '00000000-0000-4000-8000-0000000a0002';
const at = '2027-01-15T10:00:00.000Z';

let db: TestDb;

function planDeps(userId: string): PlanTripDeps {
  return {
    userId,
    now: () => new Date('2027-01-15T12:00:00Z'),
    loadSnapshot: async (id) =>
      (
        await db.service<{ s: PlanningSnapshot | null }>('select public.planning_snapshot($1) s', [
          id,
        ])
      )[0]?.s ?? null,
    cacheGet: async () => null,
    cachePut: async () => {},
    insertTrip: async ({ userId: u, storeId, mapVersionId, plan }) =>
      (
        await db.service<{ id: string }>(
          'insert into public.trips (user_id, store_id, map_version_id, plan) values ($1,$2,$3,$4) returning id',
          [u, storeId, mapVersionId, JSON.stringify(plan)],
        )
      )[0]!.id,
  };
}

async function planFor(userId: string, names: string[]): Promise<TripState> {
  const out = await handlePlanTrip(
    { storeId: STORE, list: names.map((rawText, i) => ({ id: `l${i}`, rawText })) },
    planDeps(userId),
  );
  return startTrip(out.tripId, out.plan as TripPlan);
}

const sync = (user: string, entries: unknown[]) =>
  db
    .as<{ ids: string[] }>(user, 'select public.sync_outbox($1::jsonb) as ids', [
      JSON.stringify(entries),
    ])
    .then((r) => r[0]?.ids ?? []);

/** What the app's syncApi sends: entries without local retry bookkeeping. */
const wire = (state: TripState, accepted = 0) =>
  pendingSync(state, accepted).map(({ id, tripId, seq, payload }) => ({
    id,
    tripId,
    seq,
    payload,
  }));

beforeAll(async () => {
  db = await createTestDb({ seed: true });
  for (const id of [ANON, ANON_2]) {
    await db.admin('insert into auth.users (id, is_anonymous) values ($1, true)', [id]);
  }
});

describe('Trip upload as an anonymous shopper (F11, F16, decision 0007)', () => {
  it('uploads every tap and report, tolerates re-sends, and finishes the trip', async () => {
    let trip = await planFor(ANON, ['bananas', 'garbanzo beans', 'milk', 'eggs', 'zaatar']);
    expect(trip.plan.unknownItems.map((i) => i.displayName)).toEqual(['zaatar']);

    const taps: TripEvent[] = [
      { type: 'GOT_IT', at },
      { type: 'CANT_FIND', choice: 'report_empty', at },
      { type: 'CANT_FIND', choice: 'help_card', at },
      { type: 'UNDO', at },
      { type: 'CANT_FIND', choice: 'skip', at },
      { type: 'GOT_IT', at },
    ];
    for (const t of taps) trip = tripReducer(trip, t);
    expect(trip.status).toBe('finished');

    // First upload stops partway (the phone went offline), then the rest, plus a re-send.
    const all = tripOutbox(trip).entries;
    const first = await sync(ANON, wire(trip).slice(0, 3));
    expect(first).toHaveLength(3);
    const rest = await sync(ANON, wire(trip, 2)); // re-sends entry 2, which the server already has
    // A re-sent entry is acknowledged again (so the phone stops sending it) but stored once.
    expect(rest).toContain(all[2]!.id);
    expect(new Set([...first, ...rest])).toEqual(new Set(all.map((e) => e.id)));

    const events = await db.as<{ type: string }>(
      ANON,
      'select type from public.trip_events where trip_id = $1 order by seq',
      [trip.tripId],
    );
    expect(events.map((e) => e.type)).toEqual(trip.log.map((e) => e.type));

    const reports = await db.as<{ choice: string; item_id: string | null; status: string }>(
      ANON,
      'select choice, item_id, status from public.reports where trip_id = $1 order by seq',
      [trip.tripId],
    );
    expect(reports.map((r) => r.choice)).toEqual(['report_empty', 'help_card']);
    expect(reports.every((r) => r.item_id !== null && r.status === 'open')).toBe(true);

    await db.as(ANON, 'select public.finish_trip($1)', [trip.tripId]);
    const [row] = await db.as<{ status: string }>(
      ANON,
      'select status from public.trips where id = $1',
      [trip.tripId],
    );
    expect(row?.status).toBe('finished');
  });

  it("another anonymous shopper can't read, write or finish someone else's trip (F12)", async () => {
    let trip = await planFor(ANON, ['bread']);
    trip = tripReducer(trip, { type: 'CANT_FIND', choice: 'report_empty', at });

    expect(await sync(ANON_2, wire(trip))).toEqual([]);
    await db.as(ANON_2, 'select public.finish_trip($1)', [trip.tripId]);
    expect(await db.as(ANON_2, 'select id from public.trips where id = $1', [trip.tripId])).toEqual(
      [],
    );

    const [own] = await db.as<{ status: string; n: number }>(
      ANON,
      `select t.status, (select count(*)::int from public.trip_events e where e.trip_id = t.id) n
       from public.trips t where t.id = $1`,
      [trip.tripId],
    );
    // Nothing of the owner's reached the server, so the trip is still only planned (0008).
    expect(own).toEqual({ status: 'planned', n: 0 });

    // The owner's own upload still works afterwards.
    expect(await sync(ANON, wire(trip))).toHaveLength(2);
  });
});

describe('Planned trips stay out of the in-progress count (decision 0008, F16)', () => {
  const status = async (tripId: string) =>
    (
      await db.service<{ status: string }>('select status::text from public.trips where id = $1', [
        tripId,
      ])
    )[0]?.status;

  it('a planned list is "planned" until its first tap is uploaded, then "in_progress"', async () => {
    let trip = await planFor(ANON, ['bananas', 'milk']);
    expect(await status(trip.tripId)).toBe('planned');

    trip = tripReducer(trip, { type: 'GOT_IT', at });
    await sync(ANON, wire(trip));
    expect(await status(trip.tripId)).toBe('in_progress');

    trip = tripReducer(trip, { type: 'GOT_IT', at });
    await sync(ANON, wire(trip, 1));
    await db.as(ANON, 'select public.finish_trip($1)', [trip.tripId]);
    expect(await status(trip.tripId)).toBe('finished');
  });

  it('re-planning leaves the abandoned plan as "planned", not a fake trip in progress', async () => {
    const abandoned = await planFor(ANON, ['fish', 'cabbage']);
    let replanned = await planFor(ANON, ['fish', 'cabbage', 'milk']);
    replanned = tripReducer(replanned, { type: 'GOT_IT', at });
    await sync(ANON, wire(replanned));

    expect(await status(abandoned.tripId)).toBe('planned');
    expect(await status(replanned.tripId)).toBe('in_progress');
  });

  it('ending early straight away still finishes the trip', async () => {
    let trip = await planFor(ANON, ['bread']);
    trip = tripReducer(trip, { type: 'END_EARLY', at });
    await sync(ANON, wire(trip));
    expect(await status(trip.tripId)).toBe('finished');
  });

  it('a report on its own does not start the trip; only a trip event does', async () => {
    const trip = await planFor(ANON, ['bread']);
    const reportOnly = wire(
      tripReducer(trip, { type: 'CANT_FIND', choice: 'help_card', at }),
    ).filter((e) => (e.payload as { kind: string }).kind === 'report');
    expect(reportOnly).toHaveLength(1);
    await sync(ANON, reportOnly);
    expect(await status(trip.tripId)).toBe('planned');
  });
});
