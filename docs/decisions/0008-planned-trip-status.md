# 0008 A trip is "planned" until its first tap reaches the server

**Status:** Proposed · 2026-11-26

**Context.** `plan-trip` creates the trip row as soon as a list is planned, because the trip must be pinned to a map version (F14) and the plan must come from the server. The shopper then reviews the plan and may tap **Go back**, change the list and plan again, or never start. Each of those left a trip marked `in_progress` with no events, which looks exactly like a trip under way. On the draft project a fish-and-cabbage list did exactly this. The study counts trips and their outcomes (F16), so these rows would distort it.

**Decision.**

1. `trip_status` gains `planned`, and it's the default for new trips. `plan-trip` doesn't set a status, so it now creates planned trips. No app or edge-function change.
2. `sync_outbox` moves a trip from `planned` to `in_progress` when the first **trip event** (`GOT_IT`, `CANT_FIND`, `UNDO`, `END_EARLY`) is stored. A report on its own doesn't start a trip. `END_EARLY` still finishes it.
3. The migration relabels existing `in_progress` trips with no events as `planned`.
4. Study and review queries count trips whose status is not `planned`. Planned rows are kept rather than deleted. They are harmless, and they record how often shoppers re-plan.

**Alternatives considered.**

- _Create the trip when the shopper taps Start._ It needs a second server call at the moment the app must stay offline-safe (F11), or else trusting a plan sent back from the phone.
- _Have the app cancel the old trip on Go back._ It misses every case where the app is closed instead, and adds a network call to a button that should always work.

**Consequences.**

- A trip that started offline shows as `planned` until its first upload. That's accurate: the server hasn't seen a tap yet.
- `started_at` is still the time the list was planned. For when shopping actually began, use the first event's `at`.
- Migrations: `20261127000400_trip_status_planned.sql` (enum value, kept apart because Postgres can't use a new enum value in the transaction that adds it) and `20261127000500_planned_trips.sql`.
- Tests: "Planned trips stay out of the in-progress count" in `packages/db/src/trip-upload.test.ts`.
