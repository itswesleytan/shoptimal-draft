-- Decision 0008: re-planning a list must not leave fake "in progress" trips in the study data.
--
-- plan-trip creates the trip row when a list is planned, before the shopper decides to start.
-- A list planned and then abandoned (Go back, re-plan, never opened) used to look exactly like
-- a trip under way. Now a trip is 'planned' until its first trip event reaches the server, then
-- 'in_progress', then 'finished'. Study queries count trips whose status is not 'planned'.

-- New trips (inserted by plan-trip, which doesn't set status) start as planned.
alter table public.trips alter column status set default 'planned';

-- Existing trips with no uploaded events were never started as far as the server knows.
update public.trips t
set status = 'planned'
where t.status = 'in_progress'
  and not exists (select 1 from public.trip_events e where e.trip_id = t.id);

-- Same as schema v1, plus: the first trip event moves a planned trip to in_progress.
create or replace function public.sync_outbox(entries jsonb)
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
        update public.trips set status = 'in_progress' where id = t.id and status = 'planned';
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
