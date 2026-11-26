# Architecture

Shoptimal turns a typed grocery list into an aisle-by-aisle route, one stop per screen. This page explains how the code is split up and how data moves through it. The build order is in [BUILD_PLAN.md](BUILD_PLAN.md).

> **Status (Nov 26, 2026).** `packages/core`, schema v1 (`supabase/migrations`) and the edge-function handlers exist and are tested. The Expo app runs a full trip (plan → stops → "Can't find it" → checkout) with saving and upload; shoppers sign in anonymously ([0007](decisions/0007-anonymous-sign-in.md)); list saving (F2) is still open. The Deno entry files have not been run yet (no Deno on the dev machine).

## Design rules

1. **Components talk only through the database.** The phone app, the server functions and the mapping tool all read from and write to Supabase, and none of them calls another directly. That way each piece can be built and tested against sample data before the others are finished.
2. **Domain logic is plain TypeScript in `packages/core`.** It has no platform imports and does no I/O, so the same code runs on the phone, in Deno edge functions and in vitest.
3. **I/O is passed in as arguments.** The cache, the language model and storage are function arguments (see `MatchDeps`), so tests use fakes and switching model providers changes only one function.
4. **"Unknown" is better than a guess (Goal 2).** Any item without a verified aisle, or with a score below the cutoff, becomes `{ kind: 'unknown' }` and stays on the list.
5. **The phone never holds a secret.** Language-model and Cloud Vision keys live only in server functions. Anything prefixed `EXPO_PUBLIC_` is shipped inside the app (see `.env.example`).

## Repository layout

| Path                           | What it holds                                                                  | PRD features   |
| ------------------------------ | ------------------------------------------------------------------------------ | -------------- |
| `packages/core/src/domain`     | Shared vocabulary: `Placement`, `ResolvedItem`, `Stop`, `TripPlan`             | all            |
| `packages/core/src/matching`   | Text normalisation, keyword baseline, model-answer check, placement resolution | F3, F4, F17    |
| `packages/core/src/confidence` | Confidence score and the "unknown" cutoff                                      | F15            |
| `packages/core/src/routing`    | Shortest walking order through the stops                                       | F6             |
| `packages/core/src/planning`   | Pure core of `plan_trip`, plus a map check before publishing                   | F5, F13        |
| `packages/core/src/trip`       | Trip state machine and save/restore on the phone                               | F7–F10, F16    |
| `packages/core/src/sync`       | Upload queue of taps and reports, rebuilt from the saved trip; the trip log    | F11, F16       |
| `packages/core/src/testing`    | Fixture store and catalog so everything runs end to end on fake data           | –              |
| `supabase/migrations`          | Schema v1 and access rules                                                     | F12, F14       |
| `supabase/functions`           | `match-items`, `plan-trip` (thin Deno wrappers around core handlers)           | F3, F5         |
| `apps/mobile`                  | Expo (SDK 58) app with Expo Router                                             | F1, F2, F7–F11 |

## How a trip flows

```
 AT HOME (needs a connection)                       IN THE STORE (works offline)

 F1 pick store                                       F7 stop screen ── "Got it" ──────┐
     │                                                   │                            │
 F2 type list                                            └─ "Can't find it" (F8)      │
     │                                                       help card / report /     │
     ▼                                                       skip                     │
 match-items ──► matchItem() per entry                           │                    ▼
     │            normalise → cache → baseline              tripReducer() ◄─── UNDO (F9)
     │            → model on a miss → check answer               │
     ▼                                                     serializeTrip() → phone storage
 plan-trip ───► planTrip()                                 before the next screen (F10)
                  resolve placements + confidence               │
                  group by aisle → planRoute()            outbox → trip log in DB when
                  → TripPlan (stops + unknown items)      online (F11, F16)
     │
     ▼
 startTrip() → TripState saved on phone
```

Building a trip needs a connection, because `plan_trip` runs on the server. Once a trip has started, it can finish offline (see open question 4 in the delivery plan).

### 1. Matching a list entry: `matchItem(rawText, deps)`

`packages/core/src/matching/pipeline.ts`

1. **Normalise.** `normalizeItemText` lowercases the text, removes punctuation and collapses spaces. The result is the cache key. Bump `NORMALIZE_VERSION` whenever the rules change, so old cache keys stop matching.
2. **Per-store cache.** On a hit, return the stored answer. A cached "none" is also a real answer and doesn't call the model again.
3. **Keyword baseline.** `matchBaseline` checks exact names, then alternate names, then edit-distance matching for typos (R2). The evidence values are `BASELINE_EVIDENCE` (exact 100, alias 95, fuzzy up to 85). A baseline hit gets cached.
4. **Language model, only on a miss.** `askModel` is passed in. Its answer must be one of that store's category labels or `none` (`validateModelAnswer`). Any other answer counts as none. A category match gets evidence `MODEL_CATEGORY_EVIDENCE` (70).
5. **The model is down.** The result is `model_unavailable` and **nothing is cached**, so a later list can try again (R5).

Cache failures never fail a match, because every cache call is wrapped in `safe()`.

### 2. Confidence: `confidenceScore`, `resolvePlacement`

`packages/core/src/confidence/score.ts`, `packages/core/src/matching/placement.ts`

The score is out of 100: **match 50%, aisle check 30%, freshness 20%** (F15).

| Part        | Where the 0–100 evidence comes from                                                                                   |
| ----------- | --------------------------------------------------------------------------------------------------------------------- |
| match       | The matcher's evidence. Capped at `MATCH_EVIDENCE_AFTER_REPORT` (30) while a confirmed "Can't find it" report is open |
| aisle check | `AISLE_CHECK_EVIDENCE`: double-checked 100, single check 60, shopper note 40, none 0                                  |
| freshness   | 100 for `FRESH_DAYS` (30) after the last in-store check, falling linearly to 0 at `STALE_DAYS` (180)                  |

A fully verified item scores 100. After one confirmed report it scores 0.5×30 + 30 + 20 = **65**. The item stays located with `flagged: true`, and the app shows the "may have changed" note.

Below `DEFAULT_CONFIDENCE_POLICY.unknownBelow` (currently **50**, still a pending team decision) the item becomes `unknown / low_confidence`. The cutoff has to stay below 65, or a flagged item would disappear instead of showing its aisle as the PRD requires. An item with verification `none` is always unknown.

If the model matched only a category, `resolveCategoryPlacement` uses the aisle that category was assigned during the map build. It treats that aisle as single-checked and as fresh as the map version.

### 3. Routing: `planRoute(req)`

`packages/core/src/routing/route.ts`

- The input is a `StoreGraph` (nodes with coordinates in metres, plus undirected walkable edges), the entrance, the checkout, and a list of unique aisle nodes.
- Dijkstra gives the walking distance between every pair of stops, entrance and checkout.
- For `HELD_KARP_MAX_STOPS` (15) stops or fewer, Held-Karp finds the exact shortest order. Above that, nearest-neighbour plus 2-opt swaps is used.
- It throws `RouteError` when a stop can't be reached.
- Because each aisle node appears only once in `stops`, the route never visits an aisle twice (R9).

### 4. Planning a trip: `planTrip(input)`

`packages/core/src/planning/plan.ts`

The input is a `StoreMapSnapshot` (one map version), the list, the matches for each list item, the catalog, the placements on that map version, and the categories.

1. Each list item is resolved to a `ResolvedItem` with its placement, the hint, and alternate names. Alternate names are every catalog name except the one the shopper typed (F17).
2. A placement that points at a node not on this map version becomes unknown.
3. Located items are grouped by aisle node. Each group becomes one `Stop`. Inside a stop, items are kept together by section.
4. `planRoute` orders the stops. A stop's confidence is the lowest confidence among its items.
5. `estimateMinutes` uses `TIME_MODEL`. It assumes a slow pace on purpose: 0.6 m/s walking, 1.5 minutes per item, 0.5 minutes per stop, and 5 minutes at checkout.

`validateStoreMap` checks a map before it's published (duplicate or uncoordinated points, missing entrance or checkout, unreachable points). It returns plain-language problems, and an empty list means the map is OK to publish.

### 5. The trip on the phone: `tripReducer`

`packages/core/src/trip/machine.ts`, `packages/core/src/trip/persist.ts`

- `startTrip(tripId, plan)` creates a `TripState`. Its `plan` includes `mapVersionId`, so **a trip in progress keeps the map it started on**, even if a reviewer publishes a correction during the trip (F14).
- Events: `GOT_IT`, `CANT_FIND` (with `help_card`, `report_empty` or `skip`), `UNDO` and `END_EARLY`. Each choice moves the trip forward by one item (F8).
- `history` holds the taps that are currently in effect. The cursor is always at item `history.length` in walking order, so undo just pops the last one (F9).
- `log` keeps every event, including undos. It is uploaded as the trip log for the study (F16).
- Selectors: `currentStep`, `tripProgress`, `remainingItems`, `canUndo`.
- The app must call `serializeTrip` after every tap, before the next screen appears. On launch, `restoreTrip` reads the saved state back. It returns `null` for missing or corrupt data and doesn't crash (R4). Any change to the state's shape must bump `schemaVersion` and add a migration in `packages/core/src/trip/persist.ts`.

### 6. Uploading the trip: `tripOutbox`, `TripSyncer`

`packages/core/src/sync/from-trip.ts`, `apps/mobile/src/features/sync/`

- The phone never stores a separate upload queue. `tripOutbox(state)` replays `TripState.log` through `enqueueTap`, giving every trip event plus a report for each "help card" or "shelf is empty" choice, each with a stable id `tripId:seq`.
- `TripSyncer` stores only how many entries the server has accepted per trip, sends the rest through `sync_outbox`, and retries with backoff. It runs after each saved tap and when the app returns to the foreground. Screens never wait for it.
- At checkout the finished trip is kept in the upload record before the active trip is cleared, so a trip finished offline still uploads. After its last entry is accepted, the app calls `finish_trip`.
- Only trips created by `plan-trip` (uuid ids) upload. See [decision 0006](decisions/0006-help-card-and-trip-upload.md).

## Data model

Schema v1 is in `supabase/migrations/20261127000000_schema_v1.sql`.

| Group               | Tables                                                                                       | Notes                                                                          |
| ------------------- | -------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| Staff               | `user_roles`                                                                                 | `maintainer` edits drafts; `reviewer` decides reports and publishes            |
| Maps (versioned)    | `stores`, `map_versions`, `map_nodes`, `map_edges`, `item_placements`, `category_placements` | `draft` → `published` → `retired`. Triggers freeze every non-draft version     |
| Catalog (per store) | `categories`, `items`, `item_aliases`                                                        | Category ids are per store; the model must answer with one of them or `none`   |
| Matching            | `match_cache`                                                                                | Keyed by store, `normalize_version` and normalised text. No client access      |
| Test set            | `heldout_items`                                                                              | R1 held-out items. Staff only, never copied into `items`                       |
| Trips               | `trips`, `trip_events`, `reports`, `review_decisions`                                        | `(trip_id, seq)` is the phone's idempotency key, so re-sending changes nothing |

Functions: `create_draft_map_version` (maintainer), `publish_map_version` (reviewer: needs an entrance, a checkout and every aisle label checked; retires the previous version), `decide_report` (reviewer), `sync_outbox` (the phone's offline queue, runs as the shopper) and `finish_trip`.

Key rules:

- **A trip keeps its map.** `trips.map_version_id` is set when the trip is planned, and that version can't change afterwards (F14).
- **Access rules (F12).** A shopper reads only their own trips, trip events and reports. Everyone signed in reads stores, published maps and the catalog. Only maintainers write map data, and only into drafts. Trips are created by the `plan-trip` function (service role), not by the app.
- **Privacy.** Nothing medical, demographic or location-based is stored. The model receives product names only.

Day-to-day procedures are in [runbooks/map-maintainer.md](runbooks/map-maintainer.md) and [runbooks/reviewer-guide.md](runbooks/reviewer-guide.md).

## Testing

| Layer          | How                                                                                            |
| -------------- | ---------------------------------------------------------------------------------------------- |
| `core`         | vitest, `npm test -w @shoptimal/core`. Routing is checked against brute force on random graphs |
| Database       | SQL behaviour tests in vitest against PGlite (no Docker): `packages/db/src/schema.test.ts`     |
| Edge functions | Handlers are pure functions with injected dependencies, tested in vitest                       |
| App            | jest-expo with React Native Testing Library; screens render inside the real providers          |

`npm run check` runs formatting, lint, typecheck and every test. Acceptance tests that need people or stores (R1a, R1b, R3, R7, R8, R10) can't run in the repo. See "What can't be built here" in the build plan.
