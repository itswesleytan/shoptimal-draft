-- Demo data for local development (`supabase db reset` runs this after the migrations).
-- A fake store, "Demo Grocer", shaped like the core test fixture: a front corridor from
-- the entrance to the checkout with seven aisles off it. NOT real store data.
--
-- Staff accounts (sign in with these ids only in local dev):
--   maintainer  00000000-0000-4000-8000-0000000000d1
--   reviewer    00000000-0000-4000-8000-0000000000d2

insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-0000000000d1', 'maintainer@demo.invalid'),
  ('00000000-0000-4000-8000-0000000000d2', 'reviewer@demo.invalid');

insert into public.user_roles (user_id, role) values
  ('00000000-0000-4000-8000-0000000000d1', 'maintainer'),
  ('00000000-0000-4000-8000-0000000000d2', 'reviewer');

insert into public.stores (id, name, address) values
  ('5eed0000-0000-4000-8000-000000000001', 'Demo Grocer', '1 Example Street');

insert into public.map_versions (id, store_id, version, entrance_node, checkout_node, notes, created_by) values
  ('5eed0000-0000-4000-8000-0000000000a1', '5eed0000-0000-4000-8000-000000000001', 1, 'entrance', 'checkout',
   'Seed map', '00000000-0000-4000-8000-0000000000d1');

-- Points: entered by the maintainer, labels checked by the reviewer (second person).
insert into public.map_nodes (map_version_id, id, kind, label, x, y, label_entered_by, label_checked_by)
select '5eed0000-0000-4000-8000-0000000000a1', id, kind::public.node_kind, label, x, y,
       '00000000-0000-4000-8000-0000000000d1', '00000000-0000-4000-8000-0000000000d2'
from (values
  ('entrance', 'entrance', 'Entrance', 0, 0),
  ('checkout', 'checkout', 'Checkout', 40, 0),
  ('f1', 'junction', 'Front by aisle 1', 5, 0),
  ('f2', 'junction', 'Front by aisle 2', 10, 0),
  ('f3', 'junction', 'Front by aisle 3', 15, 0),
  ('f4', 'junction', 'Front by aisle 4', 20, 0),
  ('f5', 'junction', 'Front by aisle 5', 25, 0),
  ('f6', 'junction', 'Front by aisle 6', 30, 0),
  ('f7', 'junction', 'Front by aisle 7', 35, 0),
  ('a1', 'aisle', 'Aisle 1 Produce', 5, 10),
  ('a2', 'aisle', 'Aisle 2 Bakery', 10, 10),
  ('a3', 'aisle', 'Aisle 3 Breakfast', 15, 10),
  ('a4', 'aisle', 'Aisle 4 Canned Goods', 20, 10),
  ('a5', 'aisle', 'Aisle 5 Spices and Baking', 25, 10),
  ('a6', 'aisle', 'Aisle 6 Frozen', 30, 10),
  ('a7', 'aisle', 'Aisle 7 Dairy', 35, 10)
) as t(id, kind, label, x, y);

insert into public.map_edges (map_version_id, from_node, to_node, distance_m)
select '5eed0000-0000-4000-8000-0000000000a1', f, t, d
from (values
  ('entrance', 'f1', 5), ('f1', 'f2', 5), ('f2', 'f3', 5), ('f3', 'f4', 5), ('f4', 'f5', 5),
  ('f5', 'f6', 5), ('f6', 'f7', 5), ('f7', 'checkout', 5),
  ('f1', 'a1', 10), ('f2', 'a2', 10), ('f3', 'a3', 10), ('f4', 'a4', 10),
  ('f5', 'a5', 10), ('f6', 'a6', 10), ('f7', 'a7', 10)
) as e(f, t, d);

insert into public.categories (store_id, id, label)
select '5eed0000-0000-4000-8000-000000000001', id, label
from (values
  ('produce', 'Fresh fruit and vegetables'),
  ('bakery', 'Bread and baked goods'),
  ('breakfast', 'Cereal, oats, coffee and tea'),
  ('canned', 'Canned goods, beans and soup'),
  ('spices', 'Spices, seasonings and baking supplies'),
  ('frozen', 'Frozen food'),
  ('dairy', 'Milk, cheese, yogurt and eggs')
) as c(id, label);

insert into public.category_placements (map_version_id, store_id, category_id, node_id)
select '5eed0000-0000-4000-8000-0000000000a1', '5eed0000-0000-4000-8000-000000000001', c, n
from (values ('produce', 'a1'), ('bakery', 'a2'), ('breakfast', 'a3'), ('canned', 'a4'),
             ('spices', 'a5'), ('frozen', 'a6'), ('dairy', 'a7')) as cp(c, n);

-- Catalog: name, category, aisle, section, hint, aliases ('|'-separated).
create temporary table seed_items (name text, category text, node text, section text, hint text, aliases text);
insert into seed_items values
  ('Bananas', 'produce', 'a1', 'Fruit', 'Near the entrance', null),
  ('Apples', 'produce', 'a1', 'Fruit', null, 'Gala apples|Red apples'),
  ('Carrots', 'produce', 'a1', 'Vegetables', null, null),
  ('Bread', 'bakery', 'a2', null, null, 'Sliced bread|Loaf'),
  ('Bagels', 'bakery', 'a2', null, null, null),
  ('Oatmeal', 'breakfast', 'a3', null, null, 'Oats|Rolled oats|Porridge oats'),
  ('Cereal', 'breakfast', 'a3', null, null, null),
  ('Coffee', 'breakfast', 'a3', null, 'Top shelf', 'Ground coffee'),
  ('Chickpeas', 'canned', 'a4', 'Beans', 'Bottom shelf', 'Garbanzo beans|Chick peas'),
  ('Canned tomatoes', 'canned', 'a4', 'Vegetables', null, 'Diced tomatoes|Tinned tomatoes'),
  ('Chicken soup', 'canned', 'a4', 'Soup', null, null),
  ('Flour', 'spices', 'a5', 'Baking', null, 'All-purpose flour|Plain flour'),
  ('Black pepper', 'spices', 'a5', 'Spices', null, 'Pepper'),
  ('Frozen peas', 'frozen', 'a6', null, null, 'Peas'),
  ('Ice cream', 'frozen', 'a6', null, 'End of the aisle', null),
  ('Milk', 'dairy', 'a7', 'Milk', null, '2% milk|Whole milk|Skim milk'),
  ('Eggs', 'dairy', 'a7', 'Eggs', null, null),
  ('Greek yogurt', 'dairy', 'a7', 'Yogurt', null, 'Yoghurt'),
  ('Cheddar cheese', 'dairy', 'a7', 'Cheese', null, 'Cheddar');

insert into public.items (store_id, name, category_id, hint)
select '5eed0000-0000-4000-8000-000000000001', name, category, hint from seed_items;

insert into public.item_aliases (item_id, alias)
select i.id, trim(a)
from seed_items s
join public.items i on i.name = s.name and i.store_id = '5eed0000-0000-4000-8000-000000000001'
cross join lateral unnest(string_to_array(s.aliases, '|')) as a
where s.aliases is not null;

insert into public.item_placements (map_version_id, item_id, node_id, section, verification, last_verified_at)
select '5eed0000-0000-4000-8000-0000000000a1', i.id, s.node, s.section, 'double_checked', now()
from seed_items s
join public.items i on i.name = s.name and i.store_id = '5eed0000-0000-4000-8000-000000000001';

drop table seed_items;

-- Publish (directly, as the seed runs without a signed-in reviewer).
update public.map_versions set status = 'published', published_at = now()
  where id = '5eed0000-0000-4000-8000-0000000000a1';
update public.stores set current_map_version_id = '5eed0000-0000-4000-8000-0000000000a1'
  where id = '5eed0000-0000-4000-8000-000000000001';
