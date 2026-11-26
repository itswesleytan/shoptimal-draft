import { PGlite } from '@electric-sql/pglite';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Runs supabase/migrations on an in-process Postgres (PGlite) with a minimal stand-in
 * for what Supabase provides: the anon/authenticated/service_role roles, auth.users and
 * auth.uid(). Lets access rules be tested without Docker or the Supabase CLI.
 */

export const MIGRATIONS_DIR = join(
  dirname(fileURLToPath(import.meta.url)),
  '../../../supabase/migrations',
);

const SUPABASE_SHIM = `
  create role anon nologin noinherit;
  create role authenticated nologin noinherit;
  create role service_role nologin noinherit bypassrls;
  create schema auth;
  create table auth.users (id uuid primary key, email text, is_anonymous boolean not null default false);
  create function auth.uid() returns uuid language sql stable as $$
    select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
  $$;
  grant usage on schema auth to anon, authenticated, service_role;
  grant execute on function auth.uid() to anon, authenticated, service_role;
  grant usage on schema public to anon, authenticated, service_role;
`;

const SERVICE_GRANTS = `
  grant all on all tables in schema public to service_role;
  grant execute on all functions in schema public to service_role;
`;

export function migrationFiles(): string[] {
  return readdirSync(MIGRATIONS_DIR)
    .filter((f) => f.endsWith('.sql'))
    .sort();
}

export interface TestDb {
  pg: PGlite;
  /** Run a query as a signed-in user (role `authenticated`, auth.uid() = userId). */
  as<T = Record<string, unknown>>(userId: string, sql: string, params?: unknown[]): Promise<T[]>;
  /** Run as the service role (edge functions): bypasses RLS. */
  service<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T[]>;
  /** Run as the database owner (setup only). */
  admin<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T[]>;
  createUser(id: string, roles?: Array<'maintainer' | 'reviewer'>): Promise<void>;
}

export const SEED_FILE = join(MIGRATIONS_DIR, '../seed.sql');

/** `seed: true` also loads supabase/seed.sql, as `supabase db reset` does. */
export async function createTestDb(opts: { seed?: boolean } = {}): Promise<TestDb> {
  const pg = new PGlite();
  await pg.exec(SUPABASE_SHIM);
  for (const f of migrationFiles()) {
    try {
      await pg.exec(readFileSync(join(MIGRATIONS_DIR, f), 'utf8'));
    } catch (e) {
      throw new Error(`migration ${f} failed: ${(e as Error).message}`);
    }
  }
  await pg.exec(SERVICE_GRANTS);
  if (opts.seed) await pg.exec(readFileSync(SEED_FILE, 'utf8'));

  async function runAs<T>(
    role: string,
    sub: string | null,
    sql: string,
    params: unknown[] = [],
  ): Promise<T[]> {
    return pg.transaction(async (tx) => {
      await tx.query(`select set_config('request.jwt.claim.sub', $1, true)`, [sub ?? '']);
      await tx.exec(`set local role ${role}`);
      const res = await tx.query<T>(sql, params);
      return res.rows;
    });
  }

  return {
    pg,
    as: (userId, sql, params) => runAs('authenticated', userId, sql, params),
    service: (sql, params) => runAs('service_role', null, sql, params),
    admin: async (sql, params = []) => (await pg.query(sql, params)).rows as never,
    async createUser(id, roles = []) {
      await pg.query('insert into auth.users (id) values ($1)', [id]);
      for (const r of roles)
        await pg.query('insert into public.user_roles (user_id, role) values ($1, $2)', [id, r]);
    },
  };
}
