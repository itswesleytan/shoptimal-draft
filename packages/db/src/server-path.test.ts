import { handlePlanTrip, type PlanningSnapshot, type PlanTripDeps } from '@shoptimal/core';
import { beforeAll, describe, expect, it } from 'vitest';
import { createTestDb, type TestDb } from './harness.ts';

/**
 * The plan-trip edge function's data path, minus HTTP and supabase-js: the SQL snapshot
 * feeds core's handler, the trip is written with the service role, and the shopper reads
 * it back under RLS. Also checks confirmed reports flow back into confidence (F15).
 */

const ALICE = '00000000-0000-4000-8000-00000000000a';
const BOB = '00000000-0000-4000-8000-00000000000b';
const MAYA = '00000000-0000-4000-8000-0000000000aa';
const RUTH = '00000000-0000-4000-8000-0000000000bb';
const NOW = new Date('2027-01-15T12:00:00Z');

let db: TestDb;
let storeId: string;
let versionId: string;
const itemIds: Record<string, string> = {};

function serverDeps(userId: string): PlanTripDeps {
  return {
    userId,
    now: () => NOW,
    loadSnapshot: async (id) =>
      (
        await db.service<{ s: PlanningSnapshot | null }>('select public.planning_snapshot($1) s', [
          id,
        ])
      )[0]?.s ?? null,
    cacheGet: async (s, v, k) => {
      const [row] = await db.service<{
        item_id: string | null;
        category_id: string | null;
        evidence: number;
      }>(
        'select item_id, category_id, evidence from public.match_cache where store_id=$1 and normalize_version=$2 and key=$3',
        [s, v, k],
      );
      return row
        ? { itemId: row.item_id, categoryId: row.category_id, evidence: row.evidence }
        : null;
    },
    cachePut: async (s, v, k, val) => {
      await db.service(
        `insert into public.match_cache (store_id, normalize_version, key, item_id, category_id, evidence)
         values ($1,$2,$3,$4,$5,$6) on conflict do nothing`,
        [s, v, k, val.itemId, val.categoryId, val.evidence],
      );
    },
    askModel: async (text) => (text.includes('atar') ? 'spices' : 'none'),
    insertTrip: async ({ userId: u, storeId: s, mapVersionId, plan }) =>
      (
        await db.service<{ id: string }>(
          'insert into public.trips (user_id, store_id, map_version_id, plan) values ($1,$2,$3,$4) returning id',
          [u, s, mapVersionId, JSON.stringify(plan)],
        )
      )[0]!.id,
  };
}

beforeAll(async () => {
  db = await createTestDb();
  for (const [id, roles] of [
    [ALICE, []],
    [BOB, []],
    [MAYA, ['maintainer']],
    [RUTH, ['reviewer']],
  ] as const) {
    await db.createUser(id, [...roles]);
  }
  storeId = (
    await db.as<{ id: string }>(
      MAYA,
      `insert into public.stores (name) values ('Fixture Foods') returning id`,
    )
  )[0]!.id;
  versionId = (
    await db.as<{ id: string }>(MAYA, 'select public.create_draft_map_version($1) id', [storeId])
  )[0]!.id;

  // Corridor f1..f3 from entrance to checkout; aisle a<i> off f<i>.
  const nodes: Array<[string, string, string, number, number]> = [
    ['entrance', 'entrance', 'Entrance', 0, 0],
    ['checkout', 'checkout', 'Checkout', 20, 0],
  ];
  const edges: Array<[string, string, number]> = [];
  for (let i = 1; i <= 3; i++) {
    nodes.push(
      [`f${i}`, 'junction', `Front ${i}`, 5 * i, 0],
      [`a${i}`, 'aisle', `Aisle ${i}`, 5 * i, 10],
    );
    edges.push([i === 1 ? 'entrance' : `f${i - 1}`, `f${i}`, 5], [`f${i}`, `a${i}`, 10]);
  }
  edges.push(['f3', 'checkout', 5]);
  for (const [id, kind, label, x, y] of nodes) {
    await db.as(
      MAYA,
      'insert into public.map_nodes (map_version_id, id, kind, label, x, y) values ($1,$2,$3,$4,$5,$6)',
      [versionId, id, kind, label, x, y],
    );
    await db.as(RUTH, 'select public.confirm_aisle_label($1,$2)', [versionId, id]);
  }
  for (const [f, t, d] of edges)
    await db.as(MAYA, 'insert into public.map_edges values ($1,$2,$3,$4)', [versionId, f, t, d]);
  await db.as(
    MAYA,
    `update public.map_versions set entrance_node='entrance', checkout_node='checkout' where id=$1`,
    [versionId],
  );

  await db.as(
    MAYA,
    `insert into public.categories values ($1,'produce','Fruit and veg'), ($1,'spices','Spices'), ($1,'dairy','Dairy')`,
    [storeId],
  );
  await db.as(MAYA, `insert into public.category_placements values ($1,$2,'spices','a2')`, [
    versionId,
    storeId,
  ]);
  for (const [name, cat, node, alias] of [
    ['Bananas', 'produce', 'a1', null],
    ['Chickpeas', null, 'a2', 'Garbanzo beans'],
    ['Milk', 'dairy', 'a3', '2% milk'],
  ] as const) {
    const id = (
      await db.as<{ id: string }>(
        MAYA,
        'insert into public.items (store_id, name, category_id) values ($1,$2,$3) returning id',
        [storeId, name, cat],
      )
    )[0]!.id;
    itemIds[name] = id;
    if (alias) await db.as(MAYA, 'insert into public.item_aliases values ($1,$2)', [id, alias]);
    await db.as(
      MAYA,
      `insert into public.item_placements (map_version_id, item_id, node_id, verification, last_verified_at) values ($1,$2,$3,'double_checked','2027-01-10T00:00:00Z')`,
      [versionId, id, node],
    );
  }
  await db.as(RUTH, 'select public.publish_map_version($1)', [versionId]);
}, 60_000);

describe('planning_snapshot', () => {
  it('is service-role only', async () => {
    await expect(db.as(ALICE, 'select public.planning_snapshot($1)', [storeId])).rejects.toThrow(
      /permission denied/,
    );
  });

  it('returns the published map in core shape', async () => {
    const s = await serverDeps(ALICE).loadSnapshot(storeId);
    expect(s).toMatchObject({
      storeId,
      mapVersionId: versionId,
      entrance: 'entrance',
      checkout: 'checkout',
    });
    expect(s?.nodes).toHaveLength(8);
    expect(s?.edges).toHaveLength(7);
    expect(s?.items.find((i) => i.name === 'Chickpeas')).toMatchObject({
      altNames: ['Garbanzo beans'],
      categoryId: null,
    });
    expect(s?.placements.find((p) => p.itemId === itemIds.Milk)).toMatchObject({
      nodeId: 'a3',
      aisleLabel: 'Aisle 3',
      verification: 'double_checked',
      confirmedReports: 0,
    });
    expect(s?.categories).toEqual([
      { id: 'dairy', label: 'Dairy', nodeId: null, aisleLabel: null },
      { id: 'produce', label: 'Fruit and veg', nodeId: null, aisleLabel: null },
      { id: 'spices', label: 'Spices', nodeId: 'a2', aisleLabel: 'Aisle 2' },
    ]);
  });

  it('is null for a store without a published map', async () => {
    const other = (
      await db.as<{ id: string }>(
        MAYA,
        `insert into public.stores (name) values ('Empty') returning id`,
      )
    )[0]!.id;
    expect(await serverDeps(ALICE).loadSnapshot(other)).toBeNull();
  });
});

describe('plan-trip data path', () => {
  let tripId: string;

  it('plans a list end to end and the shopper can read only their trip', async () => {
    const out = await handlePlanTrip(
      {
        storeId,
        list: [
          { id: 'l1', rawText: '2% milk' },
          { id: 'l2', rawText: 'garbonzo beans' },
          { id: 'l3', rawText: 'bananas' },
          { id: 'l4', rawText: 'za’atar' },
          { id: 'l5', rawText: 'motor oil' },
        ],
      },
      serverDeps(ALICE),
    );
    tripId = out.tripId;
    expect(out.plan.stops.map((s) => [s.aisleLabel, s.items.map((i) => i.displayName)])).toEqual([
      ['Aisle 1', ['bananas']],
      ['Aisle 2', ['garbonzo beans', 'za’atar']],
      ['Aisle 3', ['2% milk']],
    ]);
    expect(out.plan.unknownItems.map((i) => i.displayName)).toEqual(['motor oil']);
    expect(out.totalDistanceM).toBe(80);

    const mine = await db.as<{ id: string; map_version_id: string }>(
      ALICE,
      'select id, map_version_id from public.trips',
    );
    expect(mine).toEqual([{ id: tripId, map_version_id: versionId }]);
    expect(await db.as(BOB, 'select id from public.trips')).toEqual([]);
  });

  it('wrote the match cache, including the model answer and the "none"', async () => {
    const rows = await db.service<{
      key: string;
      category_id: string | null;
      item_id: string | null;
    }>('select key, category_id, item_id from public.match_cache order by key');
    expect(rows.map((r) => r.key)).toEqual([
      'bananas',
      'garbonzo beans',
      'milk',
      'motor oil',
      'za atar',
    ]);
    expect(rows.find((r) => r.key === 'za atar')?.category_id).toBe('spices');
    expect(rows.find((r) => r.key === 'motor oil')).toMatchObject({
      category_id: null,
      item_id: null,
    });
  });

  it('a "Can\'t find it" report lowers confidence and flags the aisle on the next plan (F15)', async () => {
    await db.as(ALICE, 'select public.sync_outbox($1::jsonb)', [
      JSON.stringify([
        {
          id: `${tripId}:0`,
          tripId,
          seq: 0,
          payload: {
            kind: 'report',
            listItemId: 'l1',
            itemId: itemIds.Milk,
            nodeId: 'a3',
            choice: 'report_empty',
            at: '2027-01-15T11:00:00Z',
          },
        },
      ]),
    ]);
    const out = await handlePlanTrip(
      { storeId, list: [{ id: 'x', rawText: 'milk' }] },
      serverDeps(BOB),
    );
    expect(out.plan.stops[0]?.items[0]?.placement).toMatchObject({
      kind: 'located',
      aisleLabel: 'Aisle 3',
      confidence: 65,
      flagged: true,
    });
  });

  it('the review queue puts items with more reports first, for reviewers only', async () => {
    const bobTrip = (await db.as<{ id: string }>(BOB, 'select id from public.trips'))[0]!.id;
    const report = (seq: number, item: string, node: string) => ({
      id: `${bobTrip}:${seq}`,
      tripId: bobTrip,
      seq,
      payload: {
        kind: 'report',
        listItemId: `b${seq}`,
        itemId: item,
        nodeId: node,
        choice: 'help_card',
        at: '2027-01-15T11:30:00Z',
      },
    });
    await db.as(BOB, 'select public.sync_outbox($1::jsonb)', [
      JSON.stringify([report(0, itemIds.Bananas!, 'a1'), report(1, itemIds.Milk!, 'a3')]),
    ]);

    const queue = await db.as<{ item_name: string; open_reports_for_item: number }>(
      RUTH,
      'select item_name, open_reports_for_item::int from public.review_queue order by open_reports_for_item desc, at',
    );
    expect(queue.map((q) => [q.item_name, q.open_reports_for_item])).toEqual([
      ['Milk', 2],
      ['Milk', 2],
      ['Bananas', 1],
    ]);
    expect(await db.as(ALICE, 'select id from public.review_queue')).toHaveLength(1); // only her own report
  });
});
