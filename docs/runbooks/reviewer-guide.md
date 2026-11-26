# Reviewer guide

How to handle "Can't find it" reports and publish map corrections. Maps change only after a person checks them (non-goal: no automated map updates). Use this together with the [map maintainer runbook](map-maintainer.md). Names match `supabase/migrations/20261127000000_schema_v1.sql`.

**Targets:** check an item in the store within 7 days of a report, and republish within 1 week (R3).

## Where reports come from

On the stop screen, "Can't find it" gives the shopper three choices:

| Shopper's choice                   | Files a report?                        | `reports.choice` |
| ---------------------------------- | -------------------------------------- | ---------------- |
| Show a help card to a store worker | Yes                                    | `help_card`      |
| Report the spot as empty           | Yes                                    | `report_empty`   |
| Skip for now                       | No; it's only recorded in the trip log | –                |

A report records the trip, the store, the **map version the shopper was using**, the item, the aisle node and the time. It reaches the database when the phone next syncs, which can be hours after the trip if the shopper was offline. Reports contain no personal details beyond the shopper's account id. Don't try to identify a shopper.

## Weekly routine (about 20 minutes per store, plus the store visit)

You need the `reviewer` role (see the maintainer runbook, Access). Run these as yourself.

### 1. Open the queue

<!-- sql:queue -->

```sql
-- Open reports for one store: items with several reports first, then oldest first.
select item_name, node_id, open_reports_for_item, choice, at, map_version_id, id
from public.review_queue
where store_id = '<store-id>'
order by open_reports_for_item desc, item_id, at;
```

An item with **two or more** open reports goes first, as the PRD requires. Any report with an `at` older than 7 days is overdue.

### 2. Check whether the report is about an old map

<!-- sql:stale-version -->

```sql
-- Reports filed on a version that has since been replaced may already be fixed.
select r.id, r.map_version_id, v.version, v.status
from public.reports r join public.map_versions v on v.id = r.map_version_id
where r.store_id = '<store-id>' and r.status = 'open' and v.status = 'retired';
```

If a later version already moved that item, reject the report with the note "fixed in version N". Do this promptly to keep the queue short. A stale report affects confidence only if the item is still in the aisle the report names. Once the new version has moved the item, the report no longer flags it.

### 3. Check in the store

Go to the aisle the report names. Bring the queue printout, and check one item per report row:

| What you find                                              | Decision   | Next step                                                                         |
| ---------------------------------------------------------- | ---------- | --------------------------------------------------------------------------------- |
| Item is where the map says                                 | `rejected` | Note "found in place", for example out of stock that day or missed on the shelf   |
| Item moved to another aisle                                | `accepted` | Maintainer moves the placement (`move-item`)                                      |
| Item is gone from the store, or you can't find it anywhere | `accepted` | Maintainer removes the placement (`unplace-item`), so it shows unknown            |
| The aisle sign changed                                     | `accepted` | Maintainer relabels the aisle (`relabel-aisle`), and a second person re-checks it |

Rejected reports matter too: they're the false-report log the confidence rule depends on.

### 4. Record the decision

<!-- sql:decide -->

```sql
select public.decide_report('<report-id>', 'accepted', 'Moved to aisle 9, top shelf', '<draft-version-id or null>');
```

Decide each report id in the row; a duplicate report gets the same decision. Pass the draft that will carry the fix as the last argument, or `null` if you've rejected the report or the draft doesn't exist yet. Each call writes a row to `review_decisions` with your id and the time.

### 5. Publish the fix

When the maintainer hands you a draft, run the maintainer runbook's [checks before publishing](map-maintainer.md#checks-before-publishing) yourself. Then look over the change:

<!-- sql:diff -->

```sql
-- What changed in item placements between the current published map and the draft.
with cur as (select current_map_version_id id from public.stores where id = '<store-id>')
select coalesce(d.item_id, p.item_id) item_id, p.node_id as was, d.node_id as now
from (select * from public.item_placements where map_version_id = '<draft-version-id>') d
full join (select * from public.item_placements where map_version_id = (select id from cur)) p
  on p.item_id = d.item_id
where d.node_id is distinct from p.node_id;
```

<!-- sql:publish -->

```sql
select public.publish_map_version('<draft-version-id>');
```

Publishing freezes the draft, retires the previous version and points the store at the new one. **Trips in progress keep the version they started on.** New trips get the fix right away.

`publish_map_version` refuses a draft and tells you why if:

- the draft is not a draft (it's already published or retired);
- there's no entrance or checkout on the map;
- any aisle label hasn't been checked by a second person (the message says how many);
- any point can't be walked to from the entrance (the message names them).

The database already stops anyone from checking a label they typed. Still, don't publish a draft you edited yourself: if you're also a maintainer, ask another reviewer to publish it.

## What a report does to the shopper's screen

The confidence rule comes from the PRD and is implemented in `packages/core/src/matching/placement.ts`. The report counts come from the database (`planning_snapshot`):

- A report counts as confirmed when it is **open or accepted**, was filed after the item's `last_verified_at`, and names the aisle the item is placed in now. A report says "not in aisle X", so it stops counting once the item has moved. While at least one counts, match evidence is capped at 30, so a fully verified item drops from **100 to 65**. The app still shows the aisle, with a "may have changed" note.
- Below the "unknown" cutoff (currently **50**, still a pending team decision), the app shows "location unknown" instead.
- **Rejecting** a report stops it counting, and the item's confidence goes back up on the next trip plan.
- **Accepting** a report keeps it counting until the item's placement gets a newer `last_verified_at` in a published version. The maintainer's `move-item` fix sets that date. For any other kind of fix, make sure the maintainer refreshed the date (maintainer runbook, Correcting a published map, step 3), or the flag stays after the fix is published.

## Don'ts

- Don't change a published map. You can't; the database refuses. Make a draft.
- Don't publish a map from a report alone without someone going to the store. A shopper's report is evidence, not a fact.
- Don't delete reports. Reject them with a note.
- Don't add `heldout_items` entries to the catalog, and don't look them up in the app.
