-- Shoptimal schema v1.
-- Map data is versioned: a published map version is frozen, so a trip in progress keeps
-- exactly the map it started on (F14). Every table has row-level security on (F12).
--
-- Roles: every signed-in shopper (including anonymous sign-in) is `authenticated`.
-- Staff get extra rights through public.user_roles: 'maintainer' edits draft maps,
-- 'reviewer' handles "Can't find it" reports and publishes map versions.
-- Edge functions use the service role, which bypasses RLS.

-- ---------------------------------------------------------------------------
-- Staff roles
-- ---------------------------------------------------------------------------
create type public.staff_role as enum ('maintainer', 'reviewer');

create table public.user_roles (
  user_id uuid not null references auth.users (id) on delete cascade,
  role public.staff_role not null,
  primary key (user_id, role)
);

-- security definer so policies can call it without granting read on user_roles.
create function public.has_role(r public.staff_role)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.user_roles where user_id = auth.uid() and role = r
  );
$$;

create function public.is_staff()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.user_roles where user_id = auth.uid());
$$;

-- ---------------------------------------------------------------------------
-- Stores and map versions (F13, F14)
-- ---------------------------------------------------------------------------
create table public.stores (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  address text,
  -- Set only by publish_map_version().
  current_map_version_id uuid,
  created_at timestamptz not null default now()
);

create type public.map_status as enum ('draft', 'published', 'retired');

create table public.map_versions (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores (id) on delete cascade,
  version integer not null,
  status public.map_status not null default 'draft',
  entrance_node text,
  checkout_node text,
  notes text,
  created_by uuid default auth.uid() references auth.users (id),
  created_at timestamptz not null default now(),
  published_at timestamptz,
  unique (store_id, version)
);

alter table public.stores
  add constraint stores_current_map_fk
  foreign key (current_map_version_id) references public.map_versions (id);

create type public.node_kind as enum ('aisle', 'entrance', 'checkout', 'junction');

create table public.map_nodes (
  map_version_id uuid not null references public.map_versions (id) on delete cascade,
  id text not null,
  kind public.node_kind not null,
  -- Exactly what the aisle sign says, checked by a second person (R1c, R11).
  label text not null,
  x double precision not null,
  y double precision not null,
  label_checked_by uuid references auth.users (id),
  sign_photo_path text,
  primary key (map_version_id, id)
);

create table public.map_edges (
  map_version_id uuid not null,
  from_node text not null,
  to_node text not null,
  distance_m double precision not null check (distance_m > 0),
  primary key (map_version_id, from_node, to_node),
  foreign key (map_version_id, from_node) references public.map_nodes (map_version_id, id) on delete cascade,
  foreign key (map_version_id, to_node) references public.map_nodes (map_version_id, id) on delete cascade,
  check (from_node <> to_node)
);

-- ---------------------------------------------------------------------------
-- Categories and catalog (R2, F3, F4, F17)
-- ---------------------------------------------------------------------------
-- The frozen per-store category list the model must choose from.
create table public.categories (
  store_id uuid not null references public.stores (id) on delete cascade,
  id text not null check (id ~ '^[a-z0-9_]+$' and id <> 'none'),
  label text not null,
  primary key (store_id, id)
);

-- Which aisle each category lives in, per map version.
create table public.category_placements (
  map_version_id uuid not null,
  store_id uuid not null,
  category_id text not null,
  node_id text not null,
  primary key (map_version_id, category_id),
  foreign key (store_id, category_id) references public.categories (store_id, id) on delete cascade,
  foreign key (map_version_id, node_id) references public.map_nodes (map_version_id, id) on delete cascade
);

create table public.items (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores (id) on delete cascade,
  name text not null,
  hint text,
  category_id text,
  photo_path text,
  created_at timestamptz not null default now(),
  foreign key (store_id, category_id) references public.categories (store_id, id),
  unique (store_id, name)
);

create table public.item_aliases (
  item_id uuid not null references public.items (id) on delete cascade,
  alias text not null,
  primary key (item_id, alias)
);

create type public.aisle_verification as enum ('double_checked', 'single_check', 'shopper_note', 'none');

create table public.item_placements (
  map_version_id uuid not null,
  item_id uuid not null references public.items (id) on delete cascade,
  node_id text not null,
  section text,
  verification public.aisle_verification not null default 'none',
  last_verified_at timestamptz not null default now(),
  primary key (map_version_id, item_id),
  foreign key (map_version_id, node_id) references public.map_nodes (map_version_id, id) on delete cascade
);

-- The 50-per-store held-out test set (R1a/R1b). Kept apart from items so it can never
-- leak into the catalog or the match cache. Staff only.
create table public.heldout_items (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores (id) on delete cascade,
  typed_text text not null,
  observed_aisle_label text not null,
  observed_section text,
  observed_at date not null,
  unique (store_id, typed_text)
);

-- Per-store match cache (F3). Written and read only by the match-items function.
create table public.match_cache (
  store_id uuid not null references public.stores (id) on delete cascade,
  normalize_version integer not null,
  key text not null,
  item_id uuid references public.items (id) on delete cascade,
  category_id text,
  evidence smallint not null check (evidence between 0 and 100),
  created_at timestamptz not null default now(),
  primary key (store_id, normalize_version, key),
  check (item_id is null or category_id is null)
);

-- ---------------------------------------------------------------------------
-- Trips, trip log and reports (F11, F14, F16)
-- ---------------------------------------------------------------------------
create type public.trip_status as enum ('in_progress', 'finished');

create table public.trips (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  store_id uuid not null references public.stores (id),
  map_version_id uuid not null references public.map_versions (id),
  plan jsonb not null,
  status public.trip_status not null default 'in_progress',
  started_at timestamptz not null default now(),
  finished_at timestamptz
);
create index trips_user_idx on public.trips (user_id, started_at desc);

create type public.trip_event_type as enum ('GOT_IT', 'CANT_FIND', 'UNDO', 'END_EARLY');

-- Append-only. (trip_id, seq) is the phone's idempotency key, so re-sends are no-ops.
create table public.trip_events (
  trip_id uuid not null references public.trips (id) on delete cascade,
  seq integer not null check (seq >= 0),
  type public.trip_event_type not null,
  payload jsonb not null default '{}'::jsonb,
  at timestamptz not null,
  received_at timestamptz not null default now(),
  primary key (trip_id, seq)
);

create type public.report_choice as enum ('help_card', 'report_empty');
create type public.report_status as enum ('open', 'accepted', 'rejected');

create table public.reports (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips (id) on delete cascade,
  -- Outbox entry seq of the report, for idempotent sync.
  seq integer not null,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  store_id uuid not null references public.stores (id),
  map_version_id uuid not null references public.map_versions (id),
  item_id uuid references public.items (id) on delete set null,
  node_id text,
  list_item_id text not null,
  choice public.report_choice not null,
  at timestamptz not null,
  status public.report_status not null default 'open',
  note text,
  unique (trip_id, seq)
);
create index reports_queue_idx on public.reports (store_id, status, at);
create index reports_item_idx on public.reports (item_id, at);

create table public.review_decisions (
  id uuid primary key default gen_random_uuid(),
  report_id uuid not null references public.reports (id) on delete cascade,
  reviewer_id uuid not null default auth.uid() references auth.users (id),
  decision public.report_status not null check (decision <> 'open'),
  note text,
  -- The draft version that will carry the fix, if any.
  fix_map_version_id uuid references public.map_versions (id),
  decided_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Published map versions are frozen (F14)
-- ---------------------------------------------------------------------------
create function public.map_version_status(v uuid)
returns public.map_status
language sql
stable
security definer
set search_path = ''
as $$
  select status from public.map_versions where id = v;
$$;

create function public.forbid_published_map_change()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v uuid := coalesce(new.map_version_id, old.map_version_id);
begin
  if tg_op = 'UPDATE' and new.map_version_id <> old.map_version_id then
    if public.map_version_status(old.map_version_id) <> 'draft' then
      raise exception 'map version % is published and cannot change', old.map_version_id
        using errcode = 'check_violation';
    end if;
  end if;
  if public.map_version_status(v) <> 'draft' then
    raise exception 'map version % is published and cannot change', v
      using errcode = 'check_violation';
  end if;
  return coalesce(new, old);
end;
$$;

create trigger map_nodes_frozen before insert or update or delete on public.map_nodes
  for each row execute function public.forbid_published_map_change();
create trigger map_edges_frozen before insert or update or delete on public.map_edges
  for each row execute function public.forbid_published_map_change();
create trigger item_placements_frozen before insert or update or delete on public.item_placements
  for each row execute function public.forbid_published_map_change();
create trigger category_placements_frozen before insert or update or delete on public.category_placements
  for each row execute function public.forbid_published_map_change();

-- A version only moves draft -> published -> retired, through the functions below.
create function public.guard_map_version_update()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.status <> 'draft' and (
    new.entrance_node is distinct from old.entrance_node
    or new.checkout_node is distinct from old.checkout_node
    or new.store_id <> old.store_id
    or new.version <> old.version
  ) then
    raise exception 'map version % is published and cannot change', old.id
      using errcode = 'check_violation';
  end if;
  if not (
    new.status = old.status
    or (old.status = 'draft' and new.status = 'published')
    or (old.status = 'published' and new.status = 'retired')
  ) then
    raise exception 'map version cannot go from % to %', old.status, new.status
      using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

create trigger map_versions_guard before update on public.map_versions
  for each row execute function public.guard_map_version_update();

-- ---------------------------------------------------------------------------
-- Staff functions
-- ---------------------------------------------------------------------------

-- New draft copied from the store's current published map (or empty if none).
create function public.create_draft_map_version(p_store_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  src uuid;
  dst uuid;
  next_version integer;
begin
  if not public.has_role('maintainer') then
    raise exception 'only map maintainers can create drafts' using errcode = 'insufficient_privilege';
  end if;
  select current_map_version_id into src from public.stores where id = p_store_id;
  select coalesce(max(version), 0) + 1 into next_version from public.map_versions where store_id = p_store_id;

  insert into public.map_versions (store_id, version, entrance_node, checkout_node, notes, created_by)
  select p_store_id, next_version, mv.entrance_node, mv.checkout_node, null, auth.uid()
  from (select 1) one left join public.map_versions mv on mv.id = src
  returning id into dst;

  if src is not null then
    insert into public.map_nodes (map_version_id, id, kind, label, x, y, label_checked_by, sign_photo_path)
      select dst, id, kind, label, x, y, label_checked_by, sign_photo_path from public.map_nodes where map_version_id = src;
    insert into public.map_edges (map_version_id, from_node, to_node, distance_m)
      select dst, from_node, to_node, distance_m from public.map_edges where map_version_id = src;
    insert into public.item_placements (map_version_id, item_id, node_id, section, verification, last_verified_at)
      select dst, item_id, node_id, section, verification, last_verified_at from public.item_placements where map_version_id = src;
    insert into public.category_placements (map_version_id, store_id, category_id, node_id)
      select dst, store_id, category_id, node_id from public.category_placements where map_version_id = src;
  end if;
  return dst;
end;
$$;

-- Publish a draft: freezes it, retires the previous version, points the store at it.
-- Trips already in progress keep their own map_version_id and are unaffected.
create function public.publish_map_version(p_version_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  mv public.map_versions;
  prev uuid;
  unchecked integer;
begin
  if not public.has_role('reviewer') then
    raise exception 'only reviewers can publish map versions' using errcode = 'insufficient_privilege';
  end if;
  select * into mv from public.map_versions where id = p_version_id for update;
  if mv.id is null then
    raise exception 'map version % not found', p_version_id using errcode = 'no_data_found';
  end if;
  if mv.status <> 'draft' then
    raise exception 'map version % is already %', p_version_id, mv.status using errcode = 'check_violation';
  end if;
  if mv.entrance_node is null or mv.checkout_node is null
     or not exists (select 1 from public.map_nodes where map_version_id = mv.id and id = mv.entrance_node)
     or not exists (select 1 from public.map_nodes where map_version_id = mv.id and id = mv.checkout_node) then
    raise exception 'map version needs an entrance and a checkout on the map' using errcode = 'check_violation';
  end if;
  select count(*) into unchecked from public.map_nodes
    where map_version_id = mv.id and kind = 'aisle' and label_checked_by is null;
  if unchecked > 0 then
    raise exception '% aisle label(s) have not been checked by a second person', unchecked
      using errcode = 'check_violation';
  end if;

  select current_map_version_id into prev from public.stores where id = mv.store_id for update;
  update public.map_versions set status = 'published', published_at = now() where id = mv.id;
  if prev is not null then
    update public.map_versions set status = 'retired' where id = prev and status = 'published';
  end if;
  update public.stores set current_map_version_id = mv.id where id = mv.store_id;
end;
$$;

create function public.decide_report(
  p_report_id uuid,
  p_decision public.report_status,
  p_note text default null,
  p_fix_map_version_id uuid default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  decision_id uuid;
begin
  if not public.has_role('reviewer') then
    raise exception 'only reviewers can decide reports' using errcode = 'insufficient_privilege';
  end if;
  if p_decision = 'open' then
    raise exception 'decision must be accepted or rejected' using errcode = 'check_violation';
  end if;
  update public.reports set status = p_decision where id = p_report_id;
  if not found then
    raise exception 'report % not found', p_report_id using errcode = 'no_data_found';
  end if;
  insert into public.review_decisions (report_id, reviewer_id, decision, note, fix_map_version_id)
    values (p_report_id, auth.uid(), p_decision, p_note, p_fix_map_version_id)
    returning id into decision_id;
  return decision_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- Shopper sync (F11, F16): the phone's outbox posts here.
-- Runs as the caller, so RLS decides what is accepted. Returns the ids accepted,
-- including ones stored by an earlier attempt.
-- entries: [{ id, tripId, seq, payload: { kind: 'trip_event', event } | { kind: 'report', ... } }]
-- ---------------------------------------------------------------------------
create function public.sync_outbox(entries jsonb)
returns text[]
language plpgsql
security invoker
set search_path = ''
as $$
declare
  e jsonb;
  p jsonb;
  accepted text[] := '{}';
  t public.trips;
begin
  for e in select * from jsonb_array_elements(entries) loop
    begin
      select * into t from public.trips where id = (e->>'tripId')::uuid;
      if t.id is null then
        continue; -- not this caller's trip (RLS hides it) or unknown
      end if;
      p := e->'payload';
      if p->>'kind' = 'trip_event' then
        insert into public.trip_events (trip_id, seq, type, payload, at)
          values (t.id, (e->>'seq')::int, (p->'event'->>'type')::public.trip_event_type, p->'event', (p->'event'->>'at')::timestamptz)
          on conflict (trip_id, seq) do nothing;
        if p->'event'->>'type' = 'END_EARLY' then
          update public.trips set status = 'finished', finished_at = (p->'event'->>'at')::timestamptz where id = t.id;
        end if;
      elsif p->>'kind' = 'report' then
        if p->>'choice' in ('help_card', 'report_empty') then
          insert into public.reports (trip_id, seq, store_id, map_version_id, item_id, node_id, list_item_id, choice, at)
            values (t.id, (e->>'seq')::int, t.store_id, t.map_version_id, (p->>'itemId')::uuid, p->>'nodeId',
                    p->>'listItemId', (p->>'choice')::public.report_choice, (p->>'at')::timestamptz)
            on conflict (trip_id, seq) do nothing;
        end if;
      else
        continue;
      end if;
      accepted := accepted || (e->>'id');
    exception when others then
      -- A malformed entry is skipped (and retried by the phone) without failing the batch.
      continue;
    end;
  end loop;
  return accepted;
end;
$$;

create function public.finish_trip(p_trip_id uuid)
returns void
language sql
security invoker
set search_path = ''
as $$
  update public.trips set status = 'finished', finished_at = coalesce(finished_at, now())
  where id = p_trip_id;
$$;

-- ---------------------------------------------------------------------------
-- Row-level security (F12)
-- ---------------------------------------------------------------------------
alter table public.user_roles enable row level security;
alter table public.stores enable row level security;
alter table public.map_versions enable row level security;
alter table public.map_nodes enable row level security;
alter table public.map_edges enable row level security;
alter table public.categories enable row level security;
alter table public.category_placements enable row level security;
alter table public.items enable row level security;
alter table public.item_aliases enable row level security;
alter table public.item_placements enable row level security;
alter table public.heldout_items enable row level security;
alter table public.match_cache enable row level security;
alter table public.trips enable row level security;
alter table public.trip_events enable row level security;
alter table public.reports enable row level security;
alter table public.review_decisions enable row level security;

-- Staff can see their own roles (the app uses this to show staff screens).
create policy "own roles" on public.user_roles for select to authenticated
  using (user_id = auth.uid());

-- Store data: everyone signed in can read stores and published maps; staff also see drafts.
create policy "read stores" on public.stores for select to authenticated using (true);
create policy "maintainers add stores" on public.stores for insert to authenticated
  with check (public.has_role('maintainer'));

create policy "read non-draft or staff" on public.map_versions for select to authenticated
  using (status <> 'draft' or public.is_staff());
create policy "maintainers edit drafts" on public.map_versions for update to authenticated
  using (public.has_role('maintainer') and status = 'draft')
  with check (public.has_role('maintainer') and status = 'draft');

-- Map contents follow their version's visibility; writes only by maintainers (drafts only, via trigger).
create policy "read" on public.map_nodes for select to authenticated
  using (public.map_version_status(map_version_id) <> 'draft' or public.is_staff());
create policy "maintainers write" on public.map_nodes for all to authenticated
  using (public.has_role('maintainer')) with check (public.has_role('maintainer'));

create policy "read" on public.map_edges for select to authenticated
  using (public.map_version_status(map_version_id) <> 'draft' or public.is_staff());
create policy "maintainers write" on public.map_edges for all to authenticated
  using (public.has_role('maintainer')) with check (public.has_role('maintainer'));

create policy "read" on public.item_placements for select to authenticated
  using (public.map_version_status(map_version_id) <> 'draft' or public.is_staff());
create policy "maintainers write" on public.item_placements for all to authenticated
  using (public.has_role('maintainer')) with check (public.has_role('maintainer'));

create policy "read" on public.category_placements for select to authenticated
  using (public.map_version_status(map_version_id) <> 'draft' or public.is_staff());
create policy "maintainers write" on public.category_placements for all to authenticated
  using (public.has_role('maintainer')) with check (public.has_role('maintainer'));

create policy "read" on public.categories for select to authenticated using (true);
create policy "maintainers write" on public.categories for all to authenticated
  using (public.has_role('maintainer')) with check (public.has_role('maintainer'));

create policy "read" on public.items for select to authenticated using (true);
create policy "maintainers write" on public.items for all to authenticated
  using (public.has_role('maintainer')) with check (public.has_role('maintainer'));

create policy "read" on public.item_aliases for select to authenticated using (true);
create policy "maintainers write" on public.item_aliases for all to authenticated
  using (public.has_role('maintainer')) with check (public.has_role('maintainer'));

-- Held-out set: staff only, never shoppers.
create policy "staff only" on public.heldout_items for all to authenticated
  using (public.is_staff()) with check (public.has_role('maintainer'));

-- match_cache: no policies, so no client access; the service role bypasses RLS.

-- Trips: a shopper sees and changes only their own. Trips are created by plan-trip
-- (service role), so there is no client insert policy.
create policy "own trips" on public.trips for select to authenticated
  using (user_id = auth.uid());
create policy "finish own trips" on public.trips for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- Trip events: insert/read on own trips only; append-only (no update/delete policies).
create policy "own trip events" on public.trip_events for select to authenticated
  using (exists (select 1 from public.trips t where t.id = trip_id and t.user_id = auth.uid()));
create policy "log own trip events" on public.trip_events for insert to authenticated
  with check (exists (select 1 from public.trips t where t.id = trip_id and t.user_id = auth.uid()));

-- Reports: shoppers file and see their own; reviewers see all (decisions via decide_report).
create policy "own reports" on public.reports for select to authenticated
  using (user_id = auth.uid() or public.has_role('reviewer'));
create policy "file own reports" on public.reports for insert to authenticated
  with check (
    user_id = auth.uid()
    and status = 'open'
    and exists (select 1 from public.trips t where t.id = trip_id and t.user_id = auth.uid())
  );

create policy "reviewers read" on public.review_decisions for select to authenticated
  using (public.has_role('reviewer'));

-- ---------------------------------------------------------------------------
-- Grants. Supabase grants broadly by default; be explicit and narrow.
-- ---------------------------------------------------------------------------
revoke all on all tables in schema public from anon, authenticated;
revoke execute on all functions in schema public from public, anon, authenticated;

grant select on public.user_roles, public.stores, public.map_versions, public.map_nodes, public.map_edges,
  public.categories, public.category_placements, public.items, public.item_aliases, public.item_placements,
  public.heldout_items, public.trips, public.trip_events, public.reports, public.review_decisions
  to authenticated;
grant insert on public.stores to authenticated;
grant insert, update, delete on public.map_nodes, public.map_edges, public.item_placements,
  public.category_placements, public.categories, public.items, public.item_aliases, public.heldout_items
  to authenticated;
grant update (entrance_node, checkout_node, notes) on public.map_versions to authenticated;
grant update (status, finished_at) on public.trips to authenticated;
grant insert on public.trip_events, public.reports to authenticated;

grant execute on function public.has_role(public.staff_role), public.is_staff(),
  public.map_version_status(uuid), public.create_draft_map_version(uuid),
  public.publish_map_version(uuid), public.decide_report(uuid, public.report_status, text, uuid),
  public.sync_outbox(jsonb), public.finish_trip(uuid)
  to authenticated;
