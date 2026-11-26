import {
  handlePlanTrip,
  snapshotMap,
  validateStoreMap,
  type PlanningSnapshot,
} from '@shoptimal/core';
import { beforeAll, describe, expect, it } from 'vitest';
import { createTestDb, type TestDb } from './harness.ts';

/** supabase/seed.sql gives local dev a working store; make sure it stays valid. */
const STORE = '5eed0000-0000-4000-8000-000000000001';
const SHOPPER = '00000000-0000-4000-8000-00000000000a';

let db: TestDb;
let snapshot: PlanningSnapshot;

beforeAll(async () => {
  db = await createTestDb({ seed: true });
  await db.createUser(SHOPPER);
  snapshot = (
    await db.service<{ s: PlanningSnapshot }>('select public.planning_snapshot($1) s', [STORE])
  )[0]!.s;
}, 60_000);

describe('seed data', () => {
  it('publishes one store with a walkable map', () => {
    expect(snapshot.mapVersionId).toBe('5eed0000-0000-4000-8000-0000000000a1');
    const m = snapshotMap(snapshot);
    expect(validateStoreMap(m.graph, m.entrance, m.checkout)).toEqual([]);
    expect(snapshot.items).toHaveLength(19);
    expect(snapshot.placements.every((p) => p.verification === 'double_checked')).toBe(true);
  });

  it('would pass the publish checks (labels checked by a second person, all reachable)', async () => {
    const [r] = await db.admin<{ unchecked: number; unreachable: number }>(
      `select (select count(*)::int from public.map_nodes where map_version_id = $1 and kind = 'aisle'
                and (label_checked_by is null or label_checked_by = label_entered_by)) unchecked,
              (select count(*)::int from public.unreachable_map_nodes($1)) unreachable`,
      [snapshot.mapVersionId],
    );
    expect(r).toEqual({ unchecked: 0, unreachable: 0 });
  });

  it('plans a typical list into stops in aisle order', async () => {
    const out = await handlePlanTrip(
      {
        storeId: STORE,
        list: [
          '2% milk',
          'garbanzo beans',
          'bananas',
          'porridge oats',
          'ice cream',
          'motor oil',
        ].map((rawText, i) => ({
          id: `l${i}`,
          rawText,
        })),
      },
      {
        userId: SHOPPER,
        now: () => new Date(),
        loadSnapshot: async () => snapshot,
        cacheGet: async () => null,
        cachePut: async () => undefined,
        insertTrip: async () => 'trip',
      },
    );
    expect(out.plan.stops.map((s) => s.aisleLabel)).toEqual([
      'Aisle 1 Produce',
      'Aisle 3 Breakfast',
      'Aisle 4 Canned Goods',
      'Aisle 6 Frozen',
      'Aisle 7 Dairy',
    ]);
    expect(out.plan.unknownItems.map((i) => i.displayName)).toEqual(['motor oil']);
  });
});
