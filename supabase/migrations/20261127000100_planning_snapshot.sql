-- Everything plan-trip needs for one store, in one round trip, as JSON shaped like the
-- core types (camelCase). Service role only. Returns null if the store has no published map.
--
-- confirmedReports counts open or accepted "Can't find it" reports for the item since
-- its aisle was last checked; any such report lowers confidence and flags the aisle
-- ("may have moved") until a maintainer re-checks it.

create function public.planning_snapshot(p_store_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with mv as (
    select m.* from public.stores s
    join public.map_versions m on m.id = s.current_map_version_id
    where s.id = p_store_id and m.status = 'published'
  )
  select case when not exists (select 1 from mv) then null else jsonb_build_object(
    'storeId', p_store_id,
    'mapVersionId', (select id from mv),
    'publishedAt', (select to_jsonb(published_at) from mv),
    'entrance', (select entrance_node from mv),
    'checkout', (select checkout_node from mv),
    'nodes', coalesce((
      select jsonb_agg(jsonb_build_object('id', n.id, 'kind', n.kind, 'label', n.label, 'x', n.x, 'y', n.y) order by n.id)
      from public.map_nodes n where n.map_version_id = (select id from mv)
    ), '[]'::jsonb),
    'edges', coalesce((
      select jsonb_agg(jsonb_build_object('from', e.from_node, 'to', e.to_node, 'distanceM', e.distance_m)
                       order by e.from_node, e.to_node)
      from public.map_edges e where e.map_version_id = (select id from mv)
    ), '[]'::jsonb),
    'items', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', i.id, 'name', i.name, 'categoryId', i.category_id, 'hint', i.hint,
        'altNames', coalesce((select jsonb_agg(a.alias order by a.alias) from public.item_aliases a where a.item_id = i.id), '[]'::jsonb)
      ) order by i.name)
      from public.items i where i.store_id = p_store_id
    ), '[]'::jsonb),
    'placements', coalesce((
      select jsonb_agg(jsonb_build_object(
        'itemId', p.item_id, 'nodeId', p.node_id, 'aisleLabel', n.label, 'section', p.section,
        'verification', p.verification, 'lastVerifiedAt', to_jsonb(p.last_verified_at),
        'confirmedReports', (
          select count(*) from public.reports r
          where r.item_id = p.item_id and r.store_id = p_store_id
            and r.status in ('open', 'accepted') and r.at > p.last_verified_at
        )
      ) order by p.item_id)
      from public.item_placements p
      join public.map_nodes n on n.map_version_id = p.map_version_id and n.id = p.node_id
      where p.map_version_id = (select id from mv)
    ), '[]'::jsonb),
    'categories', coalesce((
      select jsonb_agg(jsonb_build_object('id', c.id, 'label', c.label, 'nodeId', cp.node_id, 'aisleLabel', n.label) order by c.id)
      from public.categories c
      left join public.category_placements cp
        on cp.category_id = c.id and cp.store_id = c.store_id and cp.map_version_id = (select id from mv)
      left join public.map_nodes n on n.map_version_id = cp.map_version_id and n.id = cp.node_id
      where c.store_id = p_store_id
    ), '[]'::jsonb)
  ) end;
$$;

revoke execute on function public.planning_snapshot(uuid) from public, anon, authenticated;
grant execute on function public.planning_snapshot(uuid) to service_role;
