# Build plan (engineering)

This is the order the code gets built in. The delivery schedule (who, when, store visits, IRB) lives in the team's delivery plan; this file only covers what can be built and tested in the repo.

Rule for every step: implement → write tests → `npm run check` green → tick the box.

## Layout

```
packages/core        pure TypeScript: matching, confidence, routing, trip planning, trip state, sync queue
supabase/migrations  schema v1 + access rules (F12)
packages/db          SQL behaviour tests for supabase/migrations, run in vitest on PGlite (no Docker needed)
supabase/functions   edge functions (Deno): match-items, plan-trip; thin wrappers over core
apps/mobile          Expo app
docs/                plan, decisions, architecture, runbooks
```

`core` stays platform-free so the same code runs on the phone, in edge functions and in tests.

## Steps

### Step 0: tooling

- [x] Root dev dependencies (vitest, typescript, eslint, prettier), `npm run check` works

### Step 1: trip state machine (F7, F8, F9, F10), `core/trip`

- [x] `startTrip`, `tripReducer`: GOT_IT, CANT_FIND (3 choices), UNDO, finish
- [x] Selectors: current stop/item, progress, remaining items
- [x] Tests: every transition, undo edge cases, JSON round trip (R4)

### Step 2: router (F6), `core/routing` (session shoptimal-draft-c4)

- [x] Dijkstra all-pairs over the stops plus entrance and checkout
- [x] Held-Karp for 15 stops or fewer, nearest-neighbour + 2-opt above that
- [x] Tests: against brute force on random graphs, unreachable stop, R6 (50 stops in 5 s or less), R9 (no aisle twice)

### Step 3: matcher (F3, F4, F15, F17), `core/matching`

- [x] Keyword/alias baseline matcher with typo tolerance (R2 misspellings)
- [x] Model-answer validation: the answer must be in the store's category list or "none"
- [x] Placement resolution: catalog entry + confidence evidence → `Placement` (located / unknown)
- [x] Tests: aliases, misspellings, rejection of made-up categories, confidence cutoff

### Step 4: trip planning (`plan_trip` logic, F5), `core/planning`

- [x] Group resolved items into stops per aisle, route them, estimate minutes
- [x] Unknown items go to the "location unknown" list and stay on the list
- [x] Tests

### Step 5: offline queue and trip log (F11, F16), `core/sync`

- [x] Outbox of trip events with idempotency keys; flush on reconnect; retry with backoff
- [x] Trip log rows derived from trip state
- [x] Tests: offline taps, duplicate flush, partial failure

### Step 6: database schema v1 + access rules (F12, F14), `supabase/`

- [x] Tables: stores, map_versions, map_nodes, map_edges, categories, items, item_aliases, item_placements, match_cache, trips, trip_events, reports, review_decisions
- [x] Row-level security: shoppers see only their own trips and reports; map data readable by all; writes to maps only for reviewers/maintainers
- [x] Publishing a new map version doesn't change trips in progress
- [x] Tests on PGlite with 2 test shopper accounts and 1 reviewer

### Step 7: edge functions, `supabase/functions`

- [x] `match-items`: normalize → cache → baseline → model (injected) → validate → cache write
- [x] `plan-trip`: load map version + placements → core planner → trip row
- [x] Handlers written as pure functions with injected dependencies, tested in vitest; Deno entry files are thin
- [x] Server data path tested end to end on PGlite (`planning_snapshot` → handler → trip row → RLS read)
- [x] Hand-written `database.types.ts`, with a drift test against the migrations
- [x] `supabase/seed.sql`: demo store (7 aisles, 19 items, staff accounts) for local dev, tested on PGlite
- [x] Deno entry files (`supabase/functions/*/index.ts`, `_shared/`) deployed with `--use-api` (no Docker or Deno needed) and run end to end on the hosted draft project on 2026-11-26: anonymous sign-in → `match-items` → `plan-trip` → `sync_outbox` → `finish_trip`, plus access checks between two shoppers ([backend setup runbook](runbooks/backend-setup.md))

### Step 8: mobile app (Expo, SDK 58) (session shoptimal-draft-81)

- [ ] Expo Router screens: store select → list entry → plan review → stop screen → "Can't find it" → finished. Done: stop screen, "Can't find it" with help card (F8), checkout, plan review on `plan-trip`. Left: list saved to phone and account (F2)
- [x] Trip state persisted after every tap; resume on launch (F10). A failed save keeps the last saved screen and asks for another tap ([0006](decisions/0006-help-card-and-trip-upload.md))
- [x] Offline outbox wired to Supabase: queue rebuilt from the saved trip (`tripOutbox`), `sync_outbox` after each tap, on foreground and on backoff; offline checkout kept for later upload, then `finish_trip`
- [x] Shopper sign-in, app side: anonymous sign-in before the first server call ([0007](decisions/0007-anonymous-sign-in.md))
- [ ] Turn on anonymous sign-ins (and CAPTCHA or a rate limit) in the Supabase dashboard
- [ ] Accessibility baseline: large tap targets, screen reader labels, one action per screen. Done in code: 72pt primary and 48pt text buttons, labels, at most 2 primary buttons on stop screens. Left: device audit (R10)
- [ ] Tests: jest-expo + React Native Testing Library for screens; reducer is already covered in core

### Step 9: docs (architecture + runbooks: session shoptimal-draft-2c; decisions: session shoptimal-draft-81)

- [ ] Architecture overview
- [ ] Decisions log (the PRD's open questions, with the defaults the code currently uses)
- [ ] Map maintainer runbook, reviewer guide (handoff, Phase 5)

## What can't be built here

- Real store maps and the catalog (needs the in-store survey). The repo ships a small **fixture store** so every piece runs end to end on fake data.
- Model choice and prompt (Phase 0 decision). The matcher takes the model as an injected function; a fake is used in tests.
- Acceptance tests that need people or stores: R1a/R1b on the held-out set, R3, R7, R8, R10.
