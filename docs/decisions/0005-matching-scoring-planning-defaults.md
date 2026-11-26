# 0005 Matching, scoring and planning defaults

**Status:** Proposed. Needs team sign-off · 2026-11-26

These values came up while building matching, planning and the database. The PRD doesn't fix them. Each lives in one named constant or SQL function.

## Two that may conflict with the PRD (decide first)

| Default                                                                                                                                                                                                                                                                                     | Where                                                                                | Conflict                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **"Skip" files no report.** Only `help_card` and `report_empty` create a report.                                                                                                                                                                                                            | `core/src/sync/trip-log.ts` (`enqueueTap`); DB enum `report_choice`                  | F8 says _each_ choice "files a report for review." If skips count, every skipped item lowers that item's confidence, including skips that mean "not today." If they don't count, a hidden item gets fewer reports. Current behaviour is the middle option: every tap, skips included, is recorded in `trip_events` for the study (F16), but a skip doesn't lower the item's confidence. The team only needs to confirm that this reading of F8 is acceptable. |
| **A model category match shows an aisle.** An item not in the catalog that the model places in a category gets match evidence 70 and that category's aisle, treated as single-checked and as fresh as the map. Score: 0.5×70 + 0.3×60 + 0.2×100 = **73**, above the "unknown" cutoff of 50. | `core/src/matching/model.ts` (`MODEL_CATEGORY_EVIDENCE`), `resolveCategoryPlacement` | Goal 2 and R1b: "never send a shopper to a wrong aisle with confidence." No person has checked these items. Measure on the R1a/R1b held-out set; if wrong aisles exceed 3 in 50, lower the evidence or show these items as "unknown."                                                                                                                                                                                                                         |

## Scoring (F15)

| Default                             | Value                                                                                                                                              | Where                            |
| ----------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------- |
| Aisle-check evidence                | double-checked 100 · single check 60 · shopper note 40 · none → "unknown"                                                                          | `core/src/matching/placement.ts` |
| Freshness                           | 100 for up to 30 days since the last check, falling linearly to 0 at 180 days (`STALE_DAYS`)                                                       | `core/src/matching/placement.ts` |
| What counts as a "confirmed report" | Any open or accepted report on the item since its aisle was last checked. Effect: score 65 and a "may have moved" note until someone re-checks it. | SQL function `planning_snapshot` |

## Matching (F3, R2)

| Default        | Value                                                                                                                                                                         | Where                            |
| -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------- |
| Typo tolerance | Similarity ≥ 0.8 (`FUZZY_THRESHOLD`), or one edit for words of 4–7 letters                                                                                                    | `core/src/matching/baseline.ts`  |
| Cache key      | `normalizeItemText` drops a leading quantity, so "2% milk" and "milk" share a key. That's fine for finding the aisle, but the stop screen should show what the shopper typed. | `core/src/matching/normalize.ts` |

## Maps and trips (F12, F13, F14)

- Only the `plan-trip` function (service role) creates trips, always on the store's current published map version.
- Publishing a map version needs a second-person label check by someone other than the person who entered the label (`confirm_aisle_label`), and every point on the map must be reachable.

## Planning and limits

| Default        | Value                                                                   | Where                                      |
| -------------- | ----------------------------------------------------------------------- | ------------------------------------------ |
| Time estimate  | 0.6 m/s walking, 1.5 min per item, 0.5 min per stop, 5 min at checkout  | `core/src/planning/plan.ts` (`TIME_MODEL`) |
| Request limits | 100 items per list, 200 characters per entry, 4 model calls in parallel | `core/src/server/handlers.ts` (`LIMITS`)   |

R7 (50 items in under 3 minutes) is well within the 100-item limit. Check the time model against the team's walked routes in January.
