-- Second-person label check (R1c, R11) and graph validation before publishing (F13).
--
-- 1. Changing an aisle label clears its check, so a changed label can't publish on an old check.
-- 2. The checker must be a different person from whoever entered the label, and records the
--    check themselves through confirm_aisle_label(); clients can't write label_checked_by.
-- 3. publish_map_version refuses a map where any point can't be walked to from the entrance.
-- 4. review_queue: open reports, items with the most reports first (F14).

alter table public.map_nodes
  add column label_entered_by uuid default auth.uid() references auth.users (id);

alter table public.map_nodes
  add constraint map_nodes_second_person_check
  check (label_checked_by is null or label_checked_by is distinct from label_entered_by);

create function public.map_node_label_rules()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  -- Any label change needs a fresh check, unless the same statement records one (bulk import).
  if tg_op = 'UPDATE' and new.label is distinct from old.label
     and new.label_checked_by is not distinct from old.label_checked_by then
    new.label_checked_by := null;
  end if;

  -- Signed-in staff editing directly. Functions (security definer) and the service role are trusted.
  if current_user = 'authenticated' then
    if tg_op = 'INSERT' then
      new.label_entered_by := auth.uid();
      if new.label_checked_by is not null then
        raise exception 'record label checks with confirm_aisle_label()' using errcode = 'insufficient_privilege';
      end if;
    else
      if new.label is distinct from old.label then
        new.label_entered_by := auth.uid();
      else
        new.label_entered_by := old.label_entered_by;
      end if;
      if new.label_checked_by is not null and new.label_checked_by is distinct from old.label_checked_by then
        raise exception 'record label checks with confirm_aisle_label()' using errcode = 'insufficient_privilege';
      end if;
    end if;
  end if;
  return new;
end;
$$;

create trigger map_nodes_label_rules before insert or update on public.map_nodes
  for each row execute function public.map_node_label_rules();

-- Called by the second person after comparing the label with the sign photo.
create function public.confirm_aisle_label(p_map_version_id uuid, p_node_id text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  entered uuid;
begin
  if not public.is_staff() then
    raise exception 'only staff can check aisle labels' using errcode = 'insufficient_privilege';
  end if;
  select label_entered_by into entered from public.map_nodes
    where map_version_id = p_map_version_id and id = p_node_id;
  if not found then
    raise exception 'point % is not on map version %', p_node_id, p_map_version_id using errcode = 'no_data_found';
  end if;
  if entered = auth.uid() then
    raise exception 'a label must be checked by someone other than the person who entered it'
      using errcode = 'check_violation';
  end if;
  update public.map_nodes set label_checked_by = auth.uid()
    where map_version_id = p_map_version_id and id = p_node_id;
end;
$$;

-- Points that can't be reached from the entrance (edges are walkable both ways).
create function public.unreachable_map_nodes(p_map_version_id uuid)
returns setof text
language sql
stable
security definer
set search_path = ''
as $$
  with recursive mv as (
    select entrance_node from public.map_versions where id = p_map_version_id
  ),
  adj as (
    select from_node as a, to_node as b from public.map_edges where map_version_id = p_map_version_id
    union all
    select to_node, from_node from public.map_edges where map_version_id = p_map_version_id
  ),
  reach(node) as (
    select entrance_node from mv
    union
    select adj.b from reach join adj on adj.a = reach.node
  )
  select n.id from public.map_nodes n
  where n.map_version_id = p_map_version_id and n.id not in (select node from reach where node is not null)
  order by n.id;
$$;

create or replace function public.publish_map_version(p_version_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  mv public.map_versions;
  prev uuid;
  unchecked integer;
  unreachable text;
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
  select string_agg(u, ', ') into unreachable from public.unreachable_map_nodes(mv.id) as u;
  if unreachable is not null then
    raise exception 'these points can''t be walked to from the entrance: %', unreachable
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

-- Reviewer's queue. security_invoker: reports RLS still applies, so only reviewers see all.
create view public.review_queue with (security_invoker = true) as
select
  r.id, r.store_id, r.map_version_id, r.item_id, i.name as item_name, r.node_id, r.choice, r.at, r.trip_id,
  count(*) over (partition by r.store_id, r.item_id) as open_reports_for_item
from public.reports r
left join public.items i on i.id = r.item_id
where r.status = 'open';

revoke all on public.review_queue from anon, authenticated;
grant select on public.review_queue to authenticated;
revoke execute on function public.confirm_aisle_label(uuid, text), public.unreachable_map_nodes(uuid)
  from public, anon;
grant execute on function public.confirm_aisle_label(uuid, text), public.unreachable_map_nodes(uuid) to authenticated;
