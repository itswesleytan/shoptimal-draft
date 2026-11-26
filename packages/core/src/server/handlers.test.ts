import { describe, expect, it, vi } from 'vitest';
import type { CachedMatch } from '../matching/pipeline.ts';
import { FIXTURE_NOW, fixtureSnapshot } from '../testing/catalog.ts';
import {
  handleMatchItems,
  handlePlanTrip,
  HttpError,
  LIMITS,
  mapPool,
  parseListRequest,
  type PlanTripDeps,
} from './handlers.ts';

const STORE = fixtureSnapshot().storeId;
const body = (...texts: string[]) => ({
  storeId: STORE,
  list: texts.map((rawText, i) => ({ id: `l${i}`, rawText })),
});

function deps(over: Partial<PlanTripDeps> = {}) {
  const cache = new Map<string, CachedMatch>();
  const trips: unknown[] = [];
  const d: PlanTripDeps = {
    userId: 'user-1',
    loadSnapshot: vi.fn(async (id: string) => (id === STORE ? fixtureSnapshot() : null)),
    cacheGet: async (s, v, k) => cache.get(`${s}:${v}:${k}`) ?? null,
    cachePut: async (s, v, k, val) => void cache.set(`${s}:${v}:${k}`, val),
    askModel: vi.fn(async () => 'none'),
    now: () => FIXTURE_NOW,
    insertTrip: vi.fn(async (row) => {
      trips.push(row);
      return 'trip-123';
    }),
    ...over,
  };
  return { d, cache, trips };
}

async function status(p: Promise<unknown>): Promise<number> {
  try {
    await p;
    return 200;
  } catch (e) {
    if (e instanceof HttpError) return e.status;
    throw e;
  }
}

describe('parseListRequest', () => {
  it('accepts a valid body and truncates very long entries', () => {
    const r = parseListRequest({ storeId: STORE, list: [{ id: 'a', rawText: 'x'.repeat(500) }] });
    expect(r.list[0]?.rawText).toHaveLength(LIMITS.maxTextLength);
  });

  it.each([
    [null],
    ['text'],
    [{ list: [] }],
    [{ storeId: 'not-a-uuid', list: [{ id: 'a', rawText: 'milk' }] }],
    [{ storeId: STORE, list: [] }],
    [{ storeId: STORE, list: 'milk' }],
    [{ storeId: STORE, list: [{ rawText: 'milk' }] }],
    [{ storeId: STORE, list: [{ id: 'a', rawText: 1 }] }],
    [
      {
        storeId: STORE,
        list: [
          { id: 'a', rawText: 'x' },
          { id: 'a', rawText: 'y' },
        ],
      },
    ],
    [
      {
        storeId: STORE,
        list: Array.from({ length: 101 }, (_, i) => ({ id: `${i}`, rawText: 'x' })),
      },
    ],
  ])('rejects %j with 400', (b) => {
    expect(() => parseListRequest(b)).toThrow(HttpError);
    try {
      parseListRequest(b);
    } catch (e) {
      expect((e as HttpError).status).toBe(400);
    }
  });
});

describe('handlePlanTrip', () => {
  it('matches, plans, and stores a trip on the current map version', async () => {
    const { d, trips } = deps();
    const out = await handlePlanTrip(body('milk', 'garbanzo beans', 'bananas', 'motor oil'), d);
    expect(out.tripId).toBe('trip-123');
    expect(out.plan.stops.map((s) => s.aisleLabel)).toEqual(['Aisle 1', 'Aisle 4', 'Aisle 7']);
    expect(out.plan.unknownItems.map((i) => i.displayName)).toEqual(['motor oil']);
    expect(trips).toEqual([
      { userId: 'user-1', storeId: STORE, mapVersionId: 'map-v1', plan: out.plan },
    ]);
    expect(out.mapPublishedAt).toBe(fixtureSnapshot().publishedAt);
  });

  it('only asks the model about entries the baseline missed', async () => {
    const askModel = vi.fn(async (text: string) => (text ? 'spices' : 'none'));
    const { d } = deps({ askModel });
    const out = await handlePlanTrip(body('milk', 'za’atar'), d);
    expect(askModel).toHaveBeenCalledTimes(1);
    expect(askModel.mock.calls[0]?.[0]).toBe('za’atar');
    expect(out.plan.stops.map((s) => s.aisleLabel)).toEqual(['Aisle 5', 'Aisle 7']);
  });

  it('caches by normalize version so a second list costs no model calls', async () => {
    const askModel = vi.fn(async () => 'spices');
    const { d, cache } = deps({ askModel });
    await handlePlanTrip(body('za’atar'), d);
    await handlePlanTrip(body('ZA’ATAR'), d);
    expect(askModel).toHaveBeenCalledTimes(1);
    expect([...cache.keys()]).toEqual([`${STORE}:1:za atar`]);
  });

  it('still plans when the model is down (R5)', async () => {
    const { d } = deps({
      askModel: async () => {
        throw new Error('503');
      },
    });
    const out = await handlePlanTrip(body('milk', 'za’atar'), d);
    expect(out.plan.stops).toHaveLength(1);
    expect(out.plan.unknownItems[0]?.placement).toEqual({
      kind: 'unknown',
      reason: 'model_unavailable',
    });
  });

  it('404 when the store has no published map', async () => {
    const { d } = deps({ loadSnapshot: async () => null });
    expect(await status(handlePlanTrip(body('milk'), d))).toBe(404);
  });

  it('503, and no trip stored, when the map cannot be routed', async () => {
    const broken = fixtureSnapshot();
    broken.edges = broken.edges.filter((e) => e.to !== 'a7');
    const { d } = deps({ loadSnapshot: async () => broken });
    expect(await status(handlePlanTrip(body('milk'), d))).toBe(503);
    expect(d.insertTrip).not.toHaveBeenCalled();
  });

  it('400 for a bad body, before touching the database', async () => {
    const { d } = deps();
    expect(await status(handlePlanTrip({ storeId: STORE }, d))).toBe(400);
    expect(d.loadSnapshot).not.toHaveBeenCalled();
  });
});

describe('handleMatchItems', () => {
  it('returns one resolved item per list entry, in list order, without creating a trip', async () => {
    const { d } = deps();
    const out = await handleMatchItems(body('milk', 'motor oil', 'bananas'), d);
    expect(out.items.map((i) => [i.displayName, i.placement.kind])).toEqual([
      ['milk', 'located'],
      ['motor oil', 'unknown'],
      ['bananas', 'located'],
    ]);
    expect(d.insertTrip).not.toHaveBeenCalled();
  });
});

describe('mapPool', () => {
  it('keeps order and never exceeds the limit', async () => {
    let inFlight = 0;
    let peak = 0;
    const out = await mapPool([5, 1, 4, 2, 3], 2, async (x) => {
      inFlight++;
      peak = Math.max(peak, inFlight);
      for (let i = 0; i < x; i++) await Promise.resolve();
      inFlight--;
      return x * 10;
    });
    expect(out).toEqual([50, 10, 40, 20, 30]);
    expect(peak).toBe(2);
  });

  it('handles an empty input', async () => {
    expect(await mapPool([], 3, async (x) => x)).toEqual([]);
  });
});
