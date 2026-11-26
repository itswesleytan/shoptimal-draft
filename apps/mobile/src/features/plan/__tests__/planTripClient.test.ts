import { describe, expect, it, jest } from '@jest/globals';

import { currentStep, startTrip } from '@shoptimal/core';
import { fixtureSnapshot, samplePlan } from '@shoptimal/core/testing';

import {
  FIXTURE_STORE_ID as STORE,
  fakePlanTripServer as serverInvoke,
  fakeServerDeps as serverDeps,
} from '@/testing/planTripServer';

import {
  parsePlanTripResponse,
  PLAN_TRIP_MESSAGES,
  requestPlanTrip,
  toListItems,
  type Invoke,
} from '../planTripClient';

describe('plan-trip client against the real handler (F5)', () => {
  it('sends a body the server accepts and gets back a plan the trip machine can start', async () => {
    const res = await requestPlanTrip(
      serverInvoke(serverDeps()),
      STORE,
      toListItems(['milk', 'bananas', 'motor oil']),
    );
    expect(res.kind).toBe('ok');
    if (res.kind !== 'ok') return;
    expect(res.tripId).toBe('7a1f0000-0000-4000-8000-000000000001');
    expect(res.plan.stops.map((s) => s.aisleLabel)).toEqual(['Aisle 1', 'Aisle 7']);
    // F4: an item the store can't place stays on the list as unknown.
    expect(res.plan.unknownItems.map((i) => i.displayName)).toEqual(['motor oil']);

    const trip = startTrip(res.tripId, res.plan);
    expect(currentStep(trip)?.item.displayName).toBe('bananas');
  });

  it('shows the server message when the store has no published map (404)', async () => {
    const res = await requestPlanTrip(
      serverInvoke(serverDeps({ loadSnapshot: async () => null })),
      STORE,
      toListItems(['milk']),
    );
    expect(res).toEqual({
      kind: 'error',
      reason: 'store_not_ready',
      message: 'This store has no published map yet.',
    });
  });

  it('reports a broken map (503) as the store not being ready, not as the shopper’s fault', async () => {
    const broken = fixtureSnapshot();
    broken.edges = broken.edges.filter((e) => e.to !== 'a7');
    const res = await requestPlanTrip(
      serverInvoke(serverDeps({ loadSnapshot: async () => broken })),
      STORE,
      toListItems(['milk']),
    );
    expect(res.kind === 'error' && res.reason).toBe('store_not_ready');
  });

  it('turns a 400 from the server into a list problem', async () => {
    const res = await requestPlanTrip(serverInvoke(serverDeps()), 'not-a-uuid', [
      { id: 'a', rawText: 'milk' },
    ]);
    expect(res.kind === 'error' && res.reason).toBe('bad_list');
  });

  it('still plans when the model is down: cached and baseline items resolve, others are unknown (R5)', async () => {
    const res = await requestPlanTrip(
      serverInvoke(
        serverDeps({
          askModel: async () => {
            throw new Error('model down');
          },
        }),
      ),
      STORE,
      toListItems(['milk', 'za’atar']),
    );
    expect(res.kind).toBe('ok');
    if (res.kind !== 'ok') return;
    expect(res.plan.unknownItems[0]?.placement).toEqual({
      kind: 'unknown',
      reason: 'model_unavailable',
    });
  });
});

describe('requestPlanTrip transport errors', () => {
  const list = toListItems(['milk']);

  it.each([
    ['no response', async () => null],
    [
      'a thrown error',
      async () => {
        throw new Error('network');
      },
    ],
  ])('is offline on %s', async (_label, invoke) => {
    const res = await requestPlanTrip(invoke as Invoke, STORE, list);
    expect(res).toEqual({ kind: 'error', reason: 'offline', message: PLAN_TRIP_MESSAGES.offline });
  });

  it('asks the shopper to sign in on 401', async () => {
    const res = await requestPlanTrip(
      async () => ({ status: 401, body: { error: 'Please sign in.' } }),
      STORE,
      list,
    );
    expect(res.kind === 'error' && res.reason).toBe('signed_out');
  });

  it('never shows server internals on a 500', async () => {
    const res = await requestPlanTrip(
      async () => ({ status: 500, body: { error: 'relation "trips" does not exist' } }),
      STORE,
      list,
    );
    expect(res).toEqual({ kind: 'error', reason: 'server', message: PLAN_TRIP_MESSAGES.server });
  });

  it('sends the store id and list exactly once', async () => {
    const invoke = jest.fn<Invoke>(async () => null);
    await requestPlanTrip(invoke, STORE, list);
    expect(invoke).toHaveBeenCalledTimes(1);
    expect(invoke).toHaveBeenCalledWith('plan-trip', { storeId: STORE, list });
  });
});

describe('parsePlanTripResponse: a plan we cannot check is an error, never a guess (Goal 2)', () => {
  const good = () => ({ tripId: 't-1', plan: samplePlan() });

  it('accepts a well-formed plan', () => {
    expect(parsePlanTripResponse(good())).toEqual(good());
  });

  it('rejects a plan for a different store than the one asked for', async () => {
    const res = await requestPlanTrip(
      async () => ({ status: 200, body: good() }),
      STORE,
      toListItems(['milk']),
    );
    expect(res.kind === 'error' && res.reason).toBe('bad_response');
  });

  it.each([
    ['no trip id', (b: ReturnType<typeof good>) => ({ ...b, tripId: '' })],
    ['stops not an array', (b: any) => ({ ...b, plan: { ...b.plan, stops: null } })],
    [
      'an item located in a different aisle than its stop',
      (b: any) => {
        b.plan.stops[0].items[0].placement.nodeId = 'a9';
        return b;
      },
    ],
    [
      'an unknown item inside a stop',
      (b: any) => {
        b.plan.stops[0].items[0].placement = { kind: 'unknown', reason: 'no_match' };
        return b;
      },
    ],
    [
      'a located item in the unknown list',
      (b: any) => {
        b.plan.unknownItems.push(b.plan.stops[0].items[0]);
        return b;
      },
    ],
    [
      'a confidence that is not a number',
      (b: any) => {
        b.plan.stops[1].confidence = 'high';
        return b;
      },
    ],
    ['an empty stop', (b: any) => ((b.plan.stops[0].items = []), b)],
  ])('rejects %s', (_label, mutate) => {
    expect(parsePlanTripResponse(mutate(good()))).toBeNull();
  });
});

describe('toListItems', () => {
  it('drops blank lines, trims, and gives each entry a unique id', () => {
    expect(toListItems(['  milk ', '', '   ', 'eggs'])).toEqual([
      { id: 'l0', rawText: 'milk' },
      { id: 'l1', rawText: 'eggs' },
    ]);
  });
});
