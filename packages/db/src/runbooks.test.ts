import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';
import { createTestDb, type TestDb } from './harness.ts';

/**
 * Runs every SQL block tagged `<!-- sql:name -->` in docs/runbooks/*.md against the real
 * migrations, so the runbooks fail CI when they drift from the schema. (Written by the docs session.)
 */
const DOCS = join(dirname(fileURLToPath(import.meta.url)), '../../../docs/runbooks/');
const blocks = new Map<string, string>();
for (const f of ['map-maintainer.md', 'reviewer-guide.md', 'backend-setup.md']) {
  for (const m of readFileSync(DOCS + f, 'utf8').matchAll(
    /<!-- sql:([\w-]+) -->\s*```sql\n([\s\S]*?)```/g,
  )) {
    if (blocks.has(m[1]!)) throw new Error('duplicate block ' + m[1]);
    blocks.set(m[1]!, m[2]!);
  }
}
const MAYA = '00000000-0000-4000-8000-0000000000aa'; // maintainer, enters labels
const CHAD = '00000000-0000-4000-8000-0000000000cc'; // maintainer, second-person checker
const RUTH = '00000000-0000-4000-8000-0000000000bb'; // reviewer
const ALICE = '00000000-0000-4000-8000-00000000000a'; // shopper
let db: TestDb;
let p: Record<string, string> = {};

/** Runs a doc block (may hold several statements) as a user; returns the last statement's rows. */
async function run(name: string, user: string | null, extra: Record<string, string> = {}) {
  let sql = blocks.get(name);
  if (!sql) throw new Error('no block ' + name);
  for (const [k, v] of Object.entries({ ...p, ...extra })) sql = sql.split(`<${k}>`).join(v);
  sql = sql.replace(/'null'/g, 'null');
  const left = sql.match(/<[a-z][\w -]*>/);
  if (left) throw new Error(`${name}: unfilled placeholder ${left[0]}`);
  if (user === null) {
    const res = await db.pg.exec(sql);
    return (res.at(-1)?.rows ?? []) as Record<string, unknown>[];
  }
  return db.pg.transaction(async (tx) => {
    await tx.query(`select set_config('request.jwt.claim.sub', $1, true)`, [user]);
    await tx.exec('set local role authenticated');
    const res = await tx.exec(sql!);
    return (res.at(-1)?.rows ?? []) as Record<string, unknown>[];
  });
}
const firstVal = (rows: Record<string, unknown>[]) => Object.values(rows[0]!)[0] as string;

beforeAll(async () => {
  db = await createTestDb();
  for (const u of [MAYA, CHAD, RUTH, ALICE])
    await db.pg.query('insert into auth.users (id) values ($1)', [u]);
  await run('grant-role', null, { 'user-id': MAYA });
  await run('grant-role', null, { 'user-id': CHAD });
  await db.admin(`insert into public.user_roles values ($1, 'reviewer')`, [RUTH]);
}, 60_000);

describe('runbook SQL runs against schema v1', () => {
  it('every tagged block was found', () => {
    expect([...blocks.keys()].sort()).toEqual([
      'add-nodes',
      'check-anonymous-uploads',
      'check-label',
      'check-unchecked',
      'check-unreachable',
      'check-unverified',
      'create-draft',
      'create-store',
      'decide',
      'diff',
      'grant-role',
      'move-item',
      'publish',
      'queue',
      'relabel-aisle',
      'stale-version',
      'store-ids',
      'unplace-item',
    ]);
  });

  it('first map: create, enter, check, publish', async () => {
    p['store-id'] = firstVal(
      await run('create-store', MAYA, { 'store-name': 'Fixture Foods', address: '1 Main St' }),
    );
    p['version-id'] = firstVal(await run('create-draft', MAYA));
    await run('add-nodes', MAYA);
    expect((await run('check-unchecked', MAYA)).map((r) => r.id)).toEqual(['a1']);
    // The person who typed the label can't check it.
    await expect(run('check-label', MAYA, { 'node-id': 'a1' })).rejects.toThrow(
      /someone other than/,
    );
    await run('check-label', CHAD, { 'node-id': 'a1' });
    expect(await run('check-unchecked', MAYA)).toEqual([]);
    expect(await run('check-unreachable', MAYA)).toEqual([]);
    // Catalog item placed on the draft.
    await db.as(MAYA, `insert into public.categories values ($1,'bread','Bread')`, [p['store-id']]);
    p['item-id'] = (
      await db.as<{ id: string }>(
        MAYA,
        `insert into public.items (store_id,name,category_id) values ($1,'Bagels','bread') returning id`,
        [p['store-id']],
      )
    )[0]!.id;
    await db.as(
      MAYA,
      `insert into public.item_placements (map_version_id,item_id,node_id,verification) values ($1,$2,'a1','none')`,
      [p['version-id'], p['item-id']],
    );
    expect((await run('check-unverified', MAYA)).map((r) => r.name)).toEqual(['Bagels']);
    await expect(run('publish', MAYA, { 'draft-version-id': p['version-id']! })).rejects.toThrow(
      /only reviewers/,
    );
    await run('publish', RUTH, { 'draft-version-id': p['version-id']! });
    p.v1 = p['version-id']!;
  });

  it('check-unreachable finds an isolated point', async () => {
    const draft = firstVal(await run('create-draft', MAYA));
    await db.as(
      MAYA,
      `insert into public.map_nodes (map_version_id,id,kind,label,x,y) values ($1,'island','junction','Island',50,50)`,
      [draft],
    );
    expect(
      (await run('check-unreachable', MAYA, { 'version-id': draft })).map(
        (r) => Object.values(r)[0],
      ),
    ).toEqual(['island']);
  });

  it('report → queue → fix in a draft → decide → diff → publish', async () => {
    const trip = (
      await db.service<{ id: string }>(
        `insert into public.trips (user_id,store_id,map_version_id,plan) values ($1,$2,$3,'{}') returning id`,
        [ALICE, p['store-id'], p.v1],
      )
    )[0]!.id;
    for (const seq of [1, 2])
      await db.as(
        ALICE,
        `insert into public.reports (trip_id,seq,store_id,map_version_id,item_id,node_id,list_item_id,choice,at) values ($1,$2,$3,$4,$5,'a1','li1','report_empty',now())`,
        [trip, seq, p['store-id'], p.v1, p['item-id']],
      );
    const q = await run('queue', RUTH);
    expect(q).toHaveLength(2);
    expect(q.every((r) => Number(r.open_reports_for_item) === 2)).toBe(true);
    expect(await run('queue', ALICE)).toEqual(expect.anything()); // shoppers see only their own; no error
    expect(await run('stale-version', RUTH)).toEqual([]);

    // Fix: new draft, add aisle 2, move item, relabel aisle 1 (clears check), re-check.
    p['version-id'] = firstVal(await run('create-draft', MAYA));
    await db.as(
      MAYA,
      `insert into public.map_nodes (map_version_id,id,kind,label,x,y) values ($1,'a2','aisle','Aisle 2',6,12)`,
      [p['version-id']],
    );
    await run('check-label', RUTH, { 'node-id': 'a2' }); // a reviewer can be the second person
    await db.as(MAYA, `insert into public.map_edges values ($1,'a1','a2',2)`, [p['version-id']]);
    await run('move-item', MAYA, { 'new-node-id': 'a2', 'section or null': 'null' });
    await run('relabel-aisle', MAYA, {
      'node-id': 'a1',
      'exact new sign text': 'Aisle 1 Bread',
      'new photo': 'signs/a1-v2.jpg',
    });
    expect((await run('check-unchecked', MAYA)).map((r) => r.id)).toEqual(['a1']);
    await expect(run('publish', RUTH, { 'draft-version-id': p['version-id']! })).rejects.toThrow(
      /1 aisle label/,
    );
    await run('check-label', CHAD, { 'node-id': 'a1' });

    const snap = async () =>
      (
        await db.service<{ s: { placements: { confirmedReports: number }[] } }>(
          'select public.planning_snapshot($1) s',
          [p['store-id']],
        )
      )[0]!.s;
    expect((await snap()).placements[0]!.confirmedReports).toBe(2); // open reports count (100 -> 65)
    const ids = q.map((r) => r.id as string);
    for (const id of ids)
      await run('decide', RUTH, { 'report-id': id, 'draft-version-id or null': p['version-id']! });
    expect(await run('queue', RUTH)).toEqual([]);
    const diff = await run('diff', RUTH, { 'draft-version-id': p['version-id']! });
    expect(diff).toEqual([{ item_id: p['item-id'], was: 'a1', now: 'a2' }]);
    await run('publish', RUTH, { 'draft-version-id': p['version-id']! });
    // move-item refreshed last_verified_at, so the accepted reports stop counting.
    expect((await snap()).placements[0]!.confirmedReports).toBe(0);

    // A late-syncing report filed on the old version shows up as stale.
    await db.as(
      ALICE,
      `insert into public.reports (trip_id,seq,store_id,map_version_id,item_id,node_id,list_item_id,choice,at) values ($1,3,$2,$3,$4,'a1','li1','help_card',now())`,
      [trip, p['store-id'], p.v1, p['item-id']],
    );
    expect((await run('stale-version', RUTH)).map((r) => r.status)).toEqual(['retired']);
  });

  it('unplace-item removes a placement in a draft only', async () => {
    p['version-id'] = firstVal(await run('create-draft', MAYA));
    await run('unplace-item', MAYA);
    expect(
      await db.as(MAYA, 'select 1 from public.item_placements where map_version_id=$1', [
        p['version-id'],
      ]),
    ).toEqual([]);
    // On a published version the same statement is refused.
    const published = (
      await db.admin<{ id: string }>(`select current_map_version_id id from public.stores`)
    )[0]!.id;
    await expect(run('unplace-item', MAYA, { 'version-id': published })).rejects.toThrow(
      /published and cannot change/,
    );
  });

  it('rejecting a report stops it counting; accepting without a date refresh keeps the flag', async () => {
    const pub = (
      await db.admin<{ id: string }>(`select current_map_version_id id from public.stores`)
    )[0]!.id;
    const trip = (
      await db.service<{ id: string }>(
        `insert into public.trips (user_id,store_id,map_version_id,plan) values ($1,$2,$3,'{}') returning id`,
        [ALICE, p['store-id'], pub],
      )
    )[0]!.id;
    const file = async (seq: number) =>
      (
        await db.as<{ id: string }>(
          ALICE,
          `insert into public.reports (trip_id,seq,store_id,map_version_id,item_id,node_id,list_item_id,choice,at) values ($1,$2,$3,$4,$5,'a2','li1','report_empty',now() + interval '1 second') returning id`,
          [trip, seq, p['store-id'], pub, p['item-id']],
        )
      )[0]!.id;
    const count = async () =>
      (
        await db.service<{ s: { placements: { confirmedReports: number }[] } }>(
          'select public.planning_snapshot($1) s',
          [p['store-id']],
        )
      )[0]!.s.placements[0]!.confirmedReports;
    const base = await count(); // the late report from the previous test names aisle a1, so it doesn't count against a2
    const r1 = await file(10);
    expect(await count()).toBe(base + 1);
    await run('decide', RUTH, { 'report-id': r1, 'draft-version-id or null': 'null' }); // accepted, per the doc block
    const r2 = await file(11);
    expect(await count()).toBe(base + 2);
    await db.as(RUTH, `select public.decide_report($1, 'rejected', 'found in place', null)`, [r2]);
    expect(await count()).toBe(base + 1); // r1 accepted, still counts; r2 rejected, doesn't
    // Rejecting the stale report (reviewer guide step 2) clears its contribution too.
    const stale = await run('stale-version', RUTH);
    for (const r of stale)
      await db.as(
        RUTH,
        `select public.decide_report($1, 'rejected', 'fixed in a later version', null)`,
        [r.id],
      );
    expect(stale).toHaveLength(1);
    expect(await count()).toBe(base + 1);
  });

  it('backend setup: store ids and the anonymous-upload check run (decision 0007)', async () => {
    const stores = await run('store-ids', null);
    expect(stores.length).toBeGreaterThan(0);
    expect(Object.keys(stores[0]!)).toEqual(['id', 'name', 'has_published_map']);

    const ANON = '00000000-0000-4000-8000-0000000a0099';
    await db.pg.query('insert into auth.users (id, is_anonymous) values ($1, true)', [ANON]);
    const rows = await run('check-anonymous-uploads', null);
    // Only anonymous shoppers are listed; ALICE (a normal account) is not.
    expect(rows).toEqual([{ shopper: ANON, trips: 0, uploaded_taps: 0, reports: 0 }]);
  });
});
