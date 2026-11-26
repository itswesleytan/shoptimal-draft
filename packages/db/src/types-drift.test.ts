import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';
import { createTestDb, type TestDb } from './harness.ts';

/**
 * packages/core/src/db/database.types.ts is hand-written until the Supabase CLI can
 * generate it. This guards against drift: every public table, view, function and enum
 * value in the migrated schema must appear in that file.
 */
const TYPES = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), '../../core/src/db/database.types.ts'),
  'utf8',
);

/** Text of the `name: Table<...>` / `name: { ... }` block for one table or view. */
function block(name: string): string {
  const start = TYPES.search(new RegExp(`\\n\\s+${name}: `));
  if (start < 0) return '';
  const rest = TYPES.slice(start + 1);
  const next = rest.slice(1).search(/\n {6}[a-z_]+: /);
  return next < 0 ? rest : rest.slice(0, next + 1);
}

let db: TestDb;
beforeAll(async () => {
  db = await createTestDb();
}, 60_000);

describe('database.types.ts matches the migrations', () => {
  it('lists every column of every table and view', async () => {
    const cols = await db.admin<{ table_name: string; column_name: string }>(
      `select table_name, column_name from information_schema.columns where table_schema = 'public' order by 1, 2`,
    );
    const missing = cols.filter(
      (c) => !new RegExp(`\\b${c.column_name}\\??:`).test(block(c.table_name)),
    );
    expect(missing.map((c) => `${c.table_name}.${c.column_name}`)).toEqual([]);
  });

  it('lists every client-callable function', async () => {
    const fns = await db.admin<{ proname: string }>(
      `select distinct p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
       where n.nspname = 'public' and p.prorettype <> 'trigger'::regtype order by 1`,
    );
    const internal = new Set([
      'map_version_status',
      'forbid_published_map_change',
      'guard_map_version_update',
      'map_node_label_rules',
    ]);
    const missing = fns
      .map((f) => f.proname)
      .filter((f) => !internal.has(f) && !new RegExp(`\\b${f}: \\{`).test(TYPES));
    expect(missing).toEqual([]);
  });

  it('lists every enum value', async () => {
    const vals = await db.admin<{ typname: string; enumlabel: string }>(
      `select t.typname, e.enumlabel from pg_enum e join pg_type t on t.oid = e.enumtypid order by 1, e.enumsortorder`,
    );
    const missing = vals.filter((v) => !TYPES.includes(`'${v.enumlabel}'`));
    expect(missing.map((v) => `${v.typname}.${v.enumlabel}`)).toEqual([]);
  });
});
