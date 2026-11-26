import { describe, expect, it, jest } from '@jest/globals';

import {
  startTrip,
  tripOutbox,
  tripReducer,
  type TripEvent,
  type TripState,
} from '@shoptimal/core';
import { samplePlan } from '@shoptimal/core/testing';

import { fakeSyncServer as fakeServer, holdNextSend } from '@/testing/fakeSyncServer';

import { TripSyncer } from '../TripSyncer';
import { memoryUploadStore } from '../uploadStore';

jest.mock('expo-sqlite/kv-store', () => ({ Storage: {} }));

const TRIP = '0b5e9c1a-1111-4111-8111-111111111111';
const OTHER = '0b5e9c1a-2222-4222-8222-222222222222';
const at = '2027-01-15T10:00:00.000Z';

function play(tripId: string, events: TripEvent[]): TripState {
  return events.reduce(tripReducer, startTrip(tripId, samplePlan()));
}
const gotIt: TripEvent = { type: 'GOT_IT', at };
const helpCard: TripEvent = { type: 'CANT_FIND', choice: 'help_card', at };
const skip: TripEvent = { type: 'CANT_FIND', choice: 'skip', at };

const tick = () => new Promise((r) => setTimeout(r, 0));

describe('TripSyncer (F11, F16)', () => {
  it('uploads the trip log and the reports, then has nothing left to send', async () => {
    const server = fakeServer();
    const store = memoryUploadStore();
    const syncer = new TripSyncer(server.api, store);
    const trip = play(TRIP, [gotIt, helpCard]);

    expect(await syncer.sync(trip)).toEqual({ sent: 3, failed: 0, retryInMs: null });
    expect([...server.stored.values()].map((e) => e.payload.kind)).toEqual([
      'trip_event',
      'trip_event',
      'report',
    ]);
    expect(store.value[TRIP]).toEqual({ accepted: 3 });

    server.send.mockClear();
    expect((await syncer.sync(trip)).sent).toBe(0);
    expect(server.send).not.toHaveBeenCalled();
  });

  it('sends only new taps on the next sync', async () => {
    const server = fakeServer();
    const syncer = new TripSyncer(server.api, memoryUploadStore());
    await syncer.sync(play(TRIP, [gotIt]));
    await syncer.sync(play(TRIP, [gotIt, skip]));
    const lastBatch = server.send.mock.calls.at(-1)?.[0] ?? [];
    expect(lastBatch.map((e) => e.id)).toEqual([`${TRIP}:1`]);
    expect(server.stored.size).toBe(2);
  });

  it('never uploads a local trip', async () => {
    const server = fakeServer();
    const syncer = new TripSyncer(server.api, memoryUploadStore());
    await syncer.sync(play('local-123', [gotIt]));
    await syncer.archive(play('local-123', [gotIt]));
    expect(server.send).not.toHaveBeenCalled();
  });

  it('does nothing when the backend is not configured', async () => {
    const store = memoryUploadStore();
    const syncer = new TripSyncer(null, store);
    expect(await syncer.sync(play(TRIP, [gotIt]))).toEqual({
      sent: 0,
      failed: 0,
      retryInMs: null,
    });
  });

  it('offline: reports a retry with growing backoff, then catches up once online', async () => {
    const server = fakeServer();
    const syncer = new TripSyncer(server.api, memoryUploadStore());
    const trip = play(TRIP, [gotIt, helpCard]);
    server.state.offline = true;
    const first = await syncer.sync(trip);
    const second = await syncer.sync(trip);
    expect(first.failed).toBe(3);
    expect(second.retryInMs!).toBeGreaterThan(first.retryInMs!);

    server.state.offline = false;
    expect(await syncer.sync(trip)).toEqual({ sent: 3, failed: 0, retryInMs: null });
    expect(server.stored.size).toBe(3);
  });

  it('a rejected entry holds back everything after it, and is resent next time', async () => {
    const server = fakeServer();
    const store = memoryUploadStore();
    const syncer = new TripSyncer(server.api, store);
    const trip = play(TRIP, [gotIt, gotIt, gotIt]);
    server.state.reject.add(`${TRIP}:1`);
    const r = await syncer.sync(trip);
    expect(r).toMatchObject({ sent: 1, failed: 2 });
    expect(store.value[TRIP]?.accepted).toBe(1);

    server.state.reject.clear();
    expect((await syncer.sync(trip)).sent).toBe(2);
    expect(store.value[TRIP]?.accepted).toBe(3);
  });

  it('a trip finished offline uploads later, then is marked finished and forgotten', async () => {
    const server = fakeServer();
    const store = memoryUploadStore();
    const syncer = new TripSyncer(server.api, store);
    const trip = play(TRIP, [gotIt, helpCard, gotIt, gotIt, gotIt]);
    expect(trip.status).toBe('finished');

    server.state.offline = true;
    await syncer.sync(trip);
    await syncer.archive(trip); // checkout, then the active trip is cleared
    await syncer.sync(null);
    expect(store.value[TRIP]?.trip).toBeDefined();

    server.state.offline = false;
    await syncer.sync(null);
    expect(server.stored.size).toBe(tripOutbox(trip).entries.length);
    expect(server.finished).toEqual([TRIP]);
    expect(store.value).toEqual({});
  });

  it('keeps a finished trip when marking it finished fails, and retries', async () => {
    const server = fakeServer();
    const store = memoryUploadStore();
    const syncer = new TripSyncer(server.api, store);
    const trip = play(TRIP, [gotIt]);
    await syncer.archive(trip);
    server.state.failFinish = true;
    expect((await syncer.sync(null)).failed).toBe(1);
    expect(store.value[TRIP]?.trip).toBeDefined();

    server.state.failFinish = false;
    await syncer.sync(null);
    expect(server.finished).toEqual([TRIP]);
    expect(store.value).toEqual({});
  });

  it('does not lose a trip archived while a sync is in flight', async () => {
    const server = fakeServer();
    const store = memoryUploadStore();
    const syncer = new TripSyncer(server.api, store);
    const release = holdNextSend(server);
    const trip = play(OTHER, [gotIt]);
    const syncing = syncer.sync(trip);
    await tick();
    const archiving = syncer.archive(play(TRIP, [gotIt, gotIt]));
    release.now();
    await Promise.all([syncing, archiving]);
    expect(store.value[TRIP]?.trip).toBeDefined();

    await syncer.sync(null);
    expect(server.finished).toEqual([TRIP]);
  });

  it('a tap made during a sync is sent in a follow-up pass', async () => {
    const server = fakeServer();
    const syncer = new TripSyncer(server.api, memoryUploadStore());
    const release = holdNextSend(server);
    const first = syncer.sync(play(TRIP, [gotIt]));
    await Promise.resolve();
    const second = syncer.sync(play(TRIP, [gotIt, gotIt]));
    await tick();
    release.now();
    await Promise.all([first, second]);
    expect([...server.stored.keys()]).toEqual([`${TRIP}:0`, `${TRIP}:1`]);
  });

  it('forgets upload progress for a trip that is no longer active and not archived', async () => {
    const server = fakeServer();
    const store = memoryUploadStore({ [OTHER]: { accepted: 4 } });
    const syncer = new TripSyncer(server.api, store);
    await syncer.sync(null);
    expect(store.value).toEqual({});
  });
});
