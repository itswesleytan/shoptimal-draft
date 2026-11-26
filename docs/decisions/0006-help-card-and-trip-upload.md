# 0006 Help card flow, failed saves, and trip upload

**Status:** Proposed · 2026-11-26

**Context.** The PRD says "Can't find it" offers a help card, a report or a skip, that every choice moves the trip on (F8), and that the trip log syncs when the phone is online (F11, F16). It doesn't say when the help card counts as a choice, what the shopper sees when a save fails, or how uploads survive a crash or an offline checkout.

**Decision.**

1. **Help card.** "Show a card to a worker" opens a full-screen card written to the worker: the item, its other names, and the aisle the app expected (only when it has one). The trip moves on, logged as `cant_find_help_card` with a report filed, only when the shopper taps **Next item**. "Go back" returns to the three choices without logging anything. One primary button on the card screen (R8).
2. **A save that fails.** The screen keeps showing the last saved state and says "That tap was not saved. Please tap again." It never shows an unsaved state (extends [0003](0003-trip-persistence.md)). Start, every tap and Finish all go through one path that ignores a second tap while a save is running.
3. **Upload queue rebuilt from the trip.** The app doesn't store a separate outbox. `tripOutbox(state)` in core replays `TripState.log` through `enqueueTap`, which is deterministic, so the saved trip is the queue. There is no crash window between "trip saved" and "tap queued". The phone stores only how many entries the server has accepted per trip (`shoptimal.uploads`). If that count is lost, entries are re-sent, which the server ignores on `(trip_id, seq)`.
4. **Offline checkout.** "Finish" first saves the finished trip into the upload record, then clears the active trip. If that save fails, the trip is not cleared. Once all of a finished trip's entries are accepted, the app calls `finish_trip` and forgets it.
5. **When uploads run.** After every saved tap, when the app returns to the foreground, and on the core backoff (`RETRY`: 2 s doubling to 5 min) after a failure. No network-status package was added. Nothing on screen waits for an upload.
6. **Which trips upload.** Only trips whose id is a server uuid, which `plan-trip` creates. Developer trips on sample data use `local-…` ids and never upload.

**Consequences.**

- The help-card count in the trip log is the study's primary measure (help requests), so a card that was opened and then backed out of is deliberately not counted.
- Uploads need a signed-in shopper, because `sync_outbox` runs under RLS. The phone signs in anonymously the first time it needs the server ([0007](0007-anonymous-sign-in.md)). Every upload call runs `ensureSession()` first. If there's no session (offline, or anonymous sign-in turned off in the dashboard), the upload backs off and retries, and trip logs stay safely on the phone. The full path as an anonymous shopper is tested against the real SQL in `packages/db/src/trip-upload.test.ts`.
- Tests: `packages/core/src/sync/from-trip.test.ts`, `apps/mobile/src/features/sync/__tests__/TripSyncer.test.ts`, `apps/mobile/src/__tests__/screens/{trip,done}.test.tsx`.
