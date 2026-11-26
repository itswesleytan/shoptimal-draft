# Map maintainer runbook

How to build a store map, correct it and publish it. Use this together with the [reviewer guide](reviewer-guide.md); a correction always needs two people. Table and function names match `supabase/migrations/20261127000000_schema_v1.sql`.

**Target (R3):** a reported error is fixed and republished within 1 week, using 1 hour or less of work per store per week.

## Ground rules

1. **Never guess an aisle.** If you didn't see it in the store or in a sign photo, leave it out. The app shows "location unknown" instead, and that's the safe outcome (Goal 2).
2. **Labels say exactly what the sign says.** Type the words from the aisle sign, not your summary of them (R1c).
3. **A second person checks every aisle label.** You can't check a label you typed; the database refuses it.
4. **Published maps never change.** Every correction goes into a new draft version. Shoppers already in the store keep the version they started on.
5. **No retailer data and no store hardware (R11).** Use only your own surveys and sign photos.
6. **Keep the held-out test set separate.** `heldout_items` is the R1 test set. Never copy its items into `items`, and never type them into the app, because that would put them in the match cache and spoil the test.

## Access

| Role         | What it allows                                                                        | Granted by                                               |
| ------------ | ------------------------------------------------------------------------------------- | -------------------------------------------------------- |
| `maintainer` | Create drafts; edit nodes, edges, placements, categories, items and aliases in drafts | A row in `user_roles`, added in the dashboard SQL editor |
| `reviewer`   | Decide reports; publish map versions                                                  | Same                                                     |

<!-- sql:grant-role -->

```sql
-- Run as the project owner. Look up the person's id under Authentication → Users.
insert into public.user_roles (user_id, role) values ('<user-id>', 'maintainer');
```

The staff functions check who is calling, so in the SQL editor you have to run them **as yourself**, not as the project owner. Set the editor's role selector to impersonate your own user, or use the mapping tool, which signs in as you. Run as the owner, they fail with "only map maintainers…" or "only reviewers…".

## The data you're editing

A **map version** (`map_versions`) belongs to one store and has a `version` number, a `status` (`draft` → `published` → `retired`), and `entrance_node` and `checkout_node`. Its contents are:

| Table                 | One row per              | Key columns                                                                                                                                                                                           |
| --------------------- | ------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `map_nodes`           | Walkable point           | `id` (short text such as `a7`), `kind` (`aisle`, `entrance`, `checkout`, `junction`), `label`, `x`, `y` in metres, `label_entered_by` and `label_checked_by` (set by the database), `sign_photo_path` |
| `map_edges`           | Walkable connection      | `from_node`, `to_node`, `distance_m` (more than 0). Store each connection once; the router treats it as two-way                                                                                       |
| `item_placements`     | Item on this version     | `item_id`, `node_id`, `section`, `verification`, `last_verified_at`                                                                                                                                   |
| `category_placements` | Category on this version | `category_id`, `node_id`. Used when the language model matches only a category                                                                                                                        |

Store-wide (not versioned): `categories` (the frozen per-store list the model must choose from), `items` (the catalog, at least 300 per store for R2) and `item_aliases` (other names, such as "garbanzo beans" for "chickpeas").

### Choosing `verification`

The aisle-check value is 30% of an item's confidence score:

| Value            | Use when                                                       | Aisle-check evidence |
| ---------------- | -------------------------------------------------------------- | -------------------- |
| `double_checked` | Two team members each saw the item in this aisle               | 100                  |
| `single_check`   | One team member saw it                                         | 60                   |
| `shopper_note`   | Only a shopper's report says so; nobody on the team has looked | 40                   |
| `none`           | Not checked. The app **always** shows this item as unknown     | 0                    |

Set `last_verified_at` to the day you saw it in the store, not the day you typed it in. Freshness (20% of the score) starts at 100 and falls to 0 between 30 and 180 days after that date. Re-walking an aisle and updating these dates keeps its items' scores up.

## Building a store's first map

1. **Survey (one visit, two people).** Photograph every aisle sign. Measure each aisle's position from a fixed corner (an x and y in metres is enough), and note where the entrance and checkouts are. Note any junctions where aisles meet a cross-aisle.
2. **Create the store** (once) and its draft:

<!-- sql:create-store -->

```sql
insert into public.stores (name, address) values ('<store-name>', '<address>') returning id;
```

<!-- sql:create-draft -->

```sql
select public.create_draft_map_version('<store-id>');  -- returns the new version id
```

3. **Enter the nodes and edges** in the mapping tool, or with SQL:

<!-- sql:add-nodes -->

```sql
insert into public.map_nodes (map_version_id, id, kind, label, x, y, sign_photo_path) values
  ('<version-id>', 'entrance', 'entrance', 'Entrance', 0, 0, null),
  ('<version-id>', 'a1', 'aisle', 'Aisle 1 Bread Peanut Butter Jelly', 4, 12, 'signs/a1.jpg'),
  ('<version-id>', 'checkout', 'checkout', 'Checkout', 8, 0, null);
insert into public.map_edges (map_version_id, from_node, to_node, distance_m) values
  ('<version-id>', 'entrance', 'a1', 12.6),
  ('<version-id>', 'a1', 'checkout', 12.6);
update public.map_versions set entrance_node = 'entrance', checkout_node = 'checkout'
  where id = '<version-id>';
```

4. **Load categories, items and aliases.** Categories are frozen in Phase 0. A category `id` must be lowercase letters, digits and underscores, and can't be `none`.
5. **Place items and categories** on the draft with `item_placements` and `category_placements`.
6. **Second-person label check.** Any staff member (maintainer or reviewer) who didn't enter the label compares it with the sign photo and signs off. The database records who typed each label (`label_entered_by`). It refuses a check by that person, and it refuses any direct write to `label_checked_by`:

<!-- sql:check-label -->

```sql
-- Run by the checker, as themselves. One aisle at a time, after comparing it with the photo.
select public.confirm_aisle_label('<version-id>', '<node-id>');
```

7. Run [the checks before publishing](#checks-before-publishing), then ask a reviewer to publish.

## Correcting a published map

A correction usually starts with an accepted "Can't find it" report (see the [reviewer guide](reviewer-guide.md)).

1. **Make a draft.** `create_draft_map_version` copies the current published map, including nodes, edges, placements, category placements and label checks.

   ```sql
   select public.create_draft_map_version('<store-id>');
   ```

2. **Make the change in the draft only.** Common fixes:

<!-- sql:move-item -->

```sql
-- Item moved to another aisle, seen by you today.
update public.item_placements
  set node_id = '<new-node-id>', section = '<section or null>',
      verification = 'single_check', last_verified_at = now()
  where map_version_id = '<version-id>' and item_id = '<item-id>';
```

<!-- sql:relabel-aisle -->

```sql
-- Sign changed. Changing the label clears its old check automatically and records you
-- as the person who entered it, so someone else has to confirm it before publishing.
update public.map_nodes
  set label = '<exact new sign text>', sign_photo_path = '<new photo>'
  where map_version_id = '<version-id>' and id = '<node-id>';
```

<!-- sql:unplace-item -->

```sql
-- Item no longer stocked, or you can't find where it went: remove the placement.
-- The app will show it as "location unknown". That's the honest answer.
delete from public.item_placements
  where map_version_id = '<version-id>' and item_id = '<item-id>';
```

3. **Refresh the date on the reported item.** A report counts against an item's confidence until its `last_verified_at` is later than the report. `move-item` does this already. If you fixed something else, such as a relabelled aisle, or found the item where the map says, set `last_verified_at = now()` on that item's placement in the draft too. Otherwise it stays flagged "may have changed" after the fix is published.
4. **Have a second person re-check** every label you changed (step 6 above).
5. Run the checks below, then hand the draft id to a reviewer. Note the draft id in the review decision (`fix_map_version_id`) so the report is linked to the fix.

## Checks before publishing

`publish_map_version` refuses a draft unless the entrance and checkout are on the map, every aisle label has been checked by a second person, and every point can be walked to from the entrance. Run the same checks first so the reviewer's publish succeeds the first time. Each query should return no rows.

<!-- sql:check-unchecked -->

```sql
-- Aisles whose label still needs a second person's check.
select id, label, label_entered_by from public.map_nodes
where map_version_id = '<version-id>' and kind = 'aisle' and label_checked_by is null;
```

<!-- sql:check-unreachable -->

```sql
-- Points that can't be walked to from the entrance (the router would refuse any trip to them).
select * from public.unreachable_map_nodes('<version-id>');
```

<!-- sql:check-unverified -->

```sql
-- Placements the app will always show as unknown. Not a blocker, but each one is a gap in coverage.
select i.name from public.item_placements p join public.items i on i.id = p.item_id
where p.map_version_id = '<version-id>' and p.verification = 'none';
```

The mapping tool should also run `validateStoreMap` from `packages/core/src/planning/validate-map.ts`. It returns plain-language problems, and it also catches duplicate points and missing coordinates, which the database doesn't check.

## Logging time (R3)

Log every survey, review and correction session in the team's upkeep log: the date, the store, minutes spent and what was done. The schema has no table for this. The handoff package reports these hours against the target of 1 hour or less per store per week.
