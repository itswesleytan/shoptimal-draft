import { beforeAll, describe, expect, it } from 'vitest';
import { createTestDb, type TestDb } from './harness.ts';

const ALICE = '00000000-0000-4000-8000-00000000000a'; // shopper
const BOB = '00000000-0000-4000-8000-00000000000b'; // shopper
const MAYA = '00000000-0000-4000-8000-0000000000aa'; // maintainer
const RUTH = '00000000-0000-4000-8000-0000000000bb'; // reviewer

let db: TestDb;
let storeId: string;
let v1: string;
let aliceTrip: string;
let bobTrip: string;
let milkId: string;

const one = async <T>(p: Promise<T[]>): Promise<T> => {
  const rows = await p;
  expect(rows).toHaveLength(1);
  return rows[0] as T;
};

/** Maintainer builds a two-aisle draft; label check by a second person. */
async function buildDraft(): Promise<string> {
  const { id } = await one(
    db.as<{ id: string }>(MAYA, 'select public.create_draft_map_version($1) as id', [storeId]),
  );
  const nodes = [
    ['entrance', 'entrance', 'Entrance', 0, 0],
    ['a1', 'aisle', 'Aisle 1', 5, 10],
    ['a2', 'aisle', 'Aisle 2', 10, 10],
    ['checkout', 'checkout', 'Checkout', 15, 0],
  ] as const;
  const existing = await db.as<{ n: number }>(
    MAYA,
    'select count(*)::int n from public.map_nodes where map_version_id = $1',
    [id],
  );
  if (existing[0]?.n === 0) {
    for (const [nid, kind, label, x, y] of nodes) {
      await db.as(
        MAYA,
        'insert into public.map_nodes (map_version_id, id, kind, label, x, y) values ($1,$2,$3,$4,$5,$6)',
        [id, nid, kind, label, x, y],
      );
      // Second person compares the label with the sign photo (R11).
      await db.as(RUTH, 'select public.confirm_aisle_label($1, $2)', [id, nid]);
    }
    for (const [f, t, d] of [
      ['entrance', 'a1', 11],
      ['a1', 'a2', 5],
      ['a2', 'checkout', 11],
    ] as const) {
      await db.as(MAYA, 'insert into public.map_edges values ($1,$2,$3,$4)', [id, f, t, d]);
    }
    await db.as(
      MAYA,
      `update public.map_versions set entrance_node='entrance', checkout_node='checkout' where id=$1`,
      [id],
    );
  }
  return id;
}

beforeAll(async () => {
  db = await createTestDb();
  await db.createUser(ALICE);
  await db.createUser(BOB);
  await db.createUser(MAYA, ['maintainer']);
  await db.createUser(RUTH, ['reviewer']);

  ({ id: storeId } = await one(
    db.as<{ id: string }>(
      MAYA,
      `insert into public.stores (name) values ('Fixture Foods') returning id`,
    ),
  ));
  await db.as(MAYA, `insert into public.categories values ($1, 'dairy', 'Milk and eggs')`, [
    storeId,
  ]);
  ({ id: milkId } = await one(
    db.as<{ id: string }>(
      MAYA,
      `insert into public.items (store_id, name, category_id) values ($1, 'Milk', 'dairy') returning id`,
      [storeId],
    ),
  ));
  await db.as(MAYA, `insert into public.item_aliases values ($1, '2% milk')`, [milkId]);

  v1 = await buildDraft();
  await db.as(
    MAYA,
    `insert into public.item_placements (map_version_id, item_id, node_id, verification) values ($1,$2,'a2','double_checked')`,
    [v1, milkId],
  );
  await db.as(RUTH, 'select public.publish_map_version($1)', [v1]);

  // Trips are created by the plan-trip function (service role).
  const mk = async (user: string) =>
    (
      await one(
        db.service<{ id: string }>(
          `insert into public.trips (user_id, store_id, map_version_id, plan) values ($1,$2,$3,'{}') returning id`,
          [user, storeId, v1],
        ),
      )
    ).id;
  aliceTrip = await mk(ALICE);
  bobTrip = await mk(BOB);
}, 60_000);

describe('shopper isolation (F12)', () => {
  it('a shopper sees only their own trips', async () => {
    const rows = await db.as<{ id: string }>(ALICE, 'select id from public.trips');
    expect(rows.map((r) => r.id)).toEqual([aliceTrip]);
  });

  it('a shopper cannot create a trip directly', async () => {
    await expect(
      db.as(
        ALICE,
        `insert into public.trips (store_id, map_version_id, plan) values ($1,$2,'{}')`,
        [storeId, v1],
      ),
    ).rejects.toThrow();
  });

  it("a shopper cannot log events or reports on someone else's trip", async () => {
    await expect(
      db.as(
        ALICE,
        `insert into public.trip_events (trip_id, seq, type, at) values ($1, 0, 'GOT_IT', now())`,
        [bobTrip],
      ),
    ).rejects.toThrow(/row-level security/);
    await expect(
      db.as(
        ALICE,
        `insert into public.reports (trip_id, seq, store_id, map_version_id, list_item_id, choice, at)
         values ($1, 0, $2, $3, 'l1', 'report_empty', now())`,
        [bobTrip, storeId, v1],
      ),
    ).rejects.toThrow(/row-level security/);
  });

  it("a shopper cannot finish someone else's trip", async () => {
    await db.as(ALICE, `update public.trips set status='finished' where id=$1`, [bobTrip]);
    const [t] = await db.service<{ status: string }>(
      'select status from public.trips where id=$1',
      [bobTrip],
    );
    expect(t?.status).toBe('planned'); // unchanged: Bob's trip was never started (0008)
  });

  it('shoppers cannot read the match cache, held-out set or staff roles of others', async () => {
    await expect(db.as(ALICE, 'select * from public.match_cache')).rejects.toThrow(
      /permission denied/,
    );
    await db.as(
      MAYA,
      `insert into public.heldout_items (store_id, typed_text, observed_aisle_label, observed_at) values ($1,'oat milk','Aisle 2','2026-12-05')`,
      [storeId],
    );
    expect(await db.as(ALICE, 'select * from public.heldout_items')).toEqual([]);
    expect(await db.as(ALICE, 'select * from public.user_roles')).toEqual([]);
    expect(await db.as(MAYA, 'select role from public.user_roles')).toEqual([
      { role: 'maintainer' },
    ]);
  });

  it('anon has no access at all', async () => {
    await expect(
      db.pg.transaction(async (tx) => {
        await tx.exec('set local role anon');
        return tx.query('select * from public.stores');
      }),
    ).rejects.toThrow(/permission denied/);
  });
});

describe('map data access', () => {
  it('shoppers read stores, published maps, catalog and aliases', async () => {
    expect(
      await db.as(ALICE, 'select id from public.map_nodes where map_version_id=$1 order by id', [
        v1,
      ]),
    ).toHaveLength(4);
    expect(await db.as(ALICE, 'select alias from public.item_aliases')).toEqual([
      { alias: '2% milk' },
    ]);
    const [s] = await db.as<{ current_map_version_id: string }>(
      ALICE,
      'select current_map_version_id from public.stores',
    );
    expect(s?.current_map_version_id).toBe(v1);
  });

  it('shoppers cannot write map data', async () => {
    await expect(
      db.as(ALICE, `insert into public.items (store_id, name) values ($1, 'Fake')`, [storeId]),
    ).rejects.toThrow(/row-level security/);
    await expect(
      db.as(ALICE, 'select public.create_draft_map_version($1)', [storeId]),
    ).rejects.toThrow(/maintainers/);
  });

  it('drafts are hidden from shoppers but visible to staff', async () => {
    const draft = await buildDraft();
    expect(await db.as(ALICE, 'select id from public.map_versions where id=$1', [draft])).toEqual(
      [],
    );
    expect(
      await db.as(ALICE, 'select id from public.map_nodes where map_version_id=$1', [draft]),
    ).toEqual([]);
    expect(
      await db.as(RUTH, 'select id from public.map_versions where id=$1', [draft]),
    ).toHaveLength(1);
  });
});

describe('map versions (F13, F14)', () => {
  it('a draft copies the published map, including placements', async () => {
    const draft = await buildDraft();
    const nodes = await db.as(MAYA, 'select id from public.map_nodes where map_version_id=$1', [
      draft,
    ]);
    const placements = await db.as(
      MAYA,
      'select item_id from public.item_placements where map_version_id=$1',
      [draft],
    );
    expect(nodes).toHaveLength(4);
    expect(placements).toEqual([{ item_id: milkId }]);
  });

  it('a published version is frozen, even for maintainers and the service role', async () => {
    await expect(
      db.as(
        MAYA,
        `update public.map_nodes set label='Aisle 9' where map_version_id=$1 and id='a1'`,
        [v1],
      ),
    ).rejects.toThrow(/published and cannot change/);
    await expect(
      db.service(`delete from public.map_edges where map_version_id=$1`, [v1]),
    ).rejects.toThrow(/published and cannot change/);
    await expect(
      db.service(`update public.map_versions set entrance_node='a1' where id=$1`, [v1]),
    ).rejects.toThrow(/published and cannot change/);
    await expect(
      db.service(`update public.map_versions set status='draft' where id=$1`, [v1]),
    ).rejects.toThrow(/cannot go from/);
  });

  it('only reviewers publish', async () => {
    const draft = await buildDraft();
    await expect(db.as(MAYA, 'select public.publish_map_version($1)', [draft])).rejects.toThrow(
      /only reviewers/,
    );
  });

  it('publishing requires every aisle label to be checked by a second person (R11)', async () => {
    const draft = await buildDraft();
    await db.as(
      MAYA,
      `update public.map_nodes set label_checked_by = null where map_version_id=$1 and id='a2'`,
      [draft],
    );
    await expect(db.as(RUTH, 'select public.publish_map_version($1)', [draft])).rejects.toThrow(
      /1 aisle label/,
    );
  });

  it('publishing a new version retires the old one; trips in progress keep theirs', async () => {
    const draft = await buildDraft();
    await db.as(
      MAYA,
      `update public.map_nodes set label='Aisle 2 (Dairy)' where map_version_id=$1 and id='a2'`,
      [draft],
    );
    await db.as(RUTH, 'select public.confirm_aisle_label($1, $2)', [draft, 'a2']);
    await db.as(RUTH, 'select public.publish_map_version($1)', [draft]);

    const versions = await db.as<{ id: string; status: string }>(
      RUTH,
      `select id, status from public.map_versions where status <> 'draft' order by version`,
    );
    expect(versions.filter((v) => v.status === 'published').map((v) => v.id)).toEqual([draft]);
    expect(versions.find((v) => v.id === v1)?.status).toBe('retired');

    const [trip] = await db.as<{ map_version_id: string }>(
      ALICE,
      'select map_version_id from public.trips where id=$1',
      [aliceTrip],
    );
    expect(trip?.map_version_id).toBe(v1);
    // Alice's trip can still read its (now retired) map, unchanged.
    const [a2] = await db.as<{ label: string }>(
      ALICE,
      `select label from public.map_nodes where map_version_id=$1 and id='a2'`,
      [v1],
    );
    expect(a2?.label).toBe('Aisle 2');
  });
});

describe('sync_outbox (F11, F16)', () => {
  const event = (tripId: string, seq: number, type = 'GOT_IT') => ({
    id: `${tripId}:${seq}`,
    tripId,
    seq,
    payload: { kind: 'trip_event', event: { type, at: '2027-01-15T10:00:00Z' } },
  });
  const sync = (user: string, entries: unknown[]) =>
    db
      .as<{ ids: string[] }>(user, 'select public.sync_outbox($1::jsonb) as ids', [
        JSON.stringify(entries),
      ])
      .then((r) => r[0]?.ids);

  it('stores events and reports and returns their ids', async () => {
    const report = {
      id: `${aliceTrip}:1`,
      tripId: aliceTrip,
      seq: 1,
      payload: {
        kind: 'report',
        listItemId: 'l1',
        itemId: milkId,
        nodeId: 'a2',
        choice: 'report_empty',
        at: '2027-01-15T10:01:00Z',
      },
    };
    expect(await sync(ALICE, [event(aliceTrip, 0), report])).toEqual([
      `${aliceTrip}:0`,
      `${aliceTrip}:1`,
    ]);
    const reports = await db.as<{ status: string; store_id: string }>(
      ALICE,
      'select status, store_id from public.reports',
    );
    expect(reports).toEqual([{ status: 'open', store_id: storeId }]);
  });

  it('is idempotent: re-sending is accepted and stores nothing twice', async () => {
    expect(await sync(ALICE, [event(aliceTrip, 0)])).toEqual([`${aliceTrip}:0`]);
    const rows = await db.as(ALICE, 'select seq from public.trip_events where trip_id=$1', [
      aliceTrip,
    ]);
    expect(rows).toEqual([{ seq: 0 }]);
  });

  it("silently refuses entries for someone else's trip", async () => {
    expect(await sync(ALICE, [event(bobTrip, 0)])).toEqual([]);
    expect(
      await db.service('select * from public.trip_events where trip_id=$1', [bobTrip]),
    ).toEqual([]);
  });

  it('skips malformed entries without failing the batch', async () => {
    const bad = {
      id: `${aliceTrip}:5`,
      tripId: aliceTrip,
      seq: 5,
      payload: { kind: 'trip_event', event: { type: 'DANCE', at: 'x' } },
    };
    expect(await sync(ALICE, [bad, event(aliceTrip, 6, 'UNDO')])).toEqual([`${aliceTrip}:6`]);
  });

  it('END_EARLY finishes the trip', async () => {
    await sync(BOB, [event(bobTrip, 0, 'END_EARLY')]);
    const [t] = await db.as<{ status: string }>(
      BOB,
      'select status from public.trips where id=$1',
      [bobTrip],
    );
    expect(t?.status).toBe('finished');
  });

  it('shoppers cannot rewrite the trip log', async () => {
    await db
      .as(ALICE, `update public.trip_events set type='UNDO' where trip_id=$1`, [aliceTrip])
      .catch(() => undefined);
    await db
      .as(ALICE, `delete from public.trip_events where trip_id=$1`, [aliceTrip])
      .catch(() => undefined);
    const rows = await db.service<{ type: string }>(
      'select type from public.trip_events where trip_id=$1 order by seq',
      [aliceTrip],
    );
    expect(rows.map((r) => r.type)).toEqual(['GOT_IT', 'UNDO']);
  });
});

describe('review queue (F14)', () => {
  it('reviewers see every report; shoppers only their own', async () => {
    expect(await db.as(RUTH, 'select id from public.reports')).toHaveLength(1);
    expect(await db.as(BOB, 'select id from public.reports')).toEqual([]);
  });

  it('only reviewers decide; a decision updates the report and is recorded', async () => {
    const [r] = await db.as<{ id: string }>(RUTH, 'select id from public.reports');
    await expect(
      db.as(MAYA, `select public.decide_report($1, 'accepted')`, [r?.id]),
    ).rejects.toThrow(/only reviewers/);
    await expect(db.as(RUTH, `select public.decide_report($1, 'open')`, [r?.id])).rejects.toThrow(
      /accepted or rejected/,
    );
    await db.as(RUTH, `select public.decide_report($1, 'accepted', 'Moved to aisle 3')`, [r?.id]);
    const [report] = await db.as<{ status: string }>(ALICE, 'select status from public.reports');
    expect(report?.status).toBe('accepted');
    const decisions = await db.as<{ decision: string; reviewer_id: string }>(
      RUTH,
      'select decision, reviewer_id from public.review_decisions',
    );
    expect(decisions).toEqual([{ decision: 'accepted', reviewer_id: RUTH }]);
    expect(await db.as(ALICE, 'select * from public.review_decisions')).toEqual([]);
  });
});

describe('second-person label check (R1c, R11)', () => {
  const checkedBy = async (version: string, node: string) =>
    (
      await db.as<{ c: string | null }>(
        RUTH,
        'select label_checked_by c from public.map_nodes where map_version_id=$1 and id=$2',
        [version, node],
      )
    )[0]?.c;

  it('changing a label clears its check, so it cannot publish on an old check', async () => {
    const draft = await buildDraft();
    expect(await checkedBy(draft, 'a1')).toBe(RUTH);
    await db.as(
      MAYA,
      `update public.map_nodes set label='Aisle 1A' where map_version_id=$1 and id='a1'`,
      [draft],
    );
    expect(await checkedBy(draft, 'a1')).toBeNull();
    await expect(db.as(RUTH, 'select public.publish_map_version($1)', [draft])).rejects.toThrow(
      /1 aisle label/,
    );
  });

  it('moving a point without changing its label keeps the check', async () => {
    const draft = await buildDraft();
    await db.as(MAYA, `update public.map_nodes set x = x + 1 where map_version_id=$1 and id='a2'`, [
      draft,
    ]);
    expect(await checkedBy(draft, 'a2')).toBe(RUTH);
  });

  it('the person who entered a label cannot check it', async () => {
    const draft = await buildDraft();
    await db.as(
      MAYA,
      `update public.map_nodes set label='Aisle 1B' where map_version_id=$1 and id='a1'`,
      [draft],
    );
    await expect(
      db.as(MAYA, 'select public.confirm_aisle_label($1, $2)', [draft, 'a1']),
    ).rejects.toThrow(/someone other than/);
  });

  it('nobody can write label_checked_by directly, even naming someone else', async () => {
    const draft = await buildDraft();
    await db.as(
      MAYA,
      `update public.map_nodes set label='Aisle 1C' where map_version_id=$1 and id='a1'`,
      [draft],
    );
    await expect(
      db.as(
        MAYA,
        `update public.map_nodes set label_checked_by=$2 where map_version_id=$1 and id='a1'`,
        [draft, RUTH],
      ),
    ).rejects.toThrow(/confirm_aisle_label/);
    await expect(
      db.as(
        MAYA,
        `insert into public.map_nodes (map_version_id, id, kind, label, x, y, label_checked_by) values ($1,'a9','aisle','Aisle 9',0,0,$2)`,
        [draft, RUTH],
      ),
    ).rejects.toThrow(/confirm_aisle_label/);
  });

  it('shoppers cannot check labels', async () => {
    const draft = await buildDraft();
    await expect(
      db.as(ALICE, 'select public.confirm_aisle_label($1, $2)', [draft, 'a1']),
    ).rejects.toThrow(/only staff/);
  });
});

describe('publish validation (F13)', () => {
  it('refuses a map with a point that cannot be walked to', async () => {
    const draft = await buildDraft();
    await db.as(
      MAYA,
      `delete from public.map_edges where map_version_id=$1 and to_node='checkout'`,
      [draft],
    );
    await expect(db.as(RUTH, 'select public.publish_map_version($1)', [draft])).rejects.toThrow(
      /can't be walked to from the entrance: checkout/,
    );
    expect(await db.as(RUTH, 'select public.unreachable_map_nodes($1) as id', [draft])).toEqual([
      { id: 'checkout' },
    ]);
  });

  it('refuses a map with no paths at all', async () => {
    const draft = await buildDraft();
    await db.as(MAYA, `delete from public.map_edges where map_version_id=$1`, [draft]);
    await expect(db.as(RUTH, 'select public.publish_map_version($1)', [draft])).rejects.toThrow(
      /a1, a2, checkout/,
    );
  });
});
