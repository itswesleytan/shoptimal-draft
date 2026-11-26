# 0003 Trip state saved before every render

**Status:** Accepted · 2026-11-26

**Context.** F10 and R4: a call, a crash or a force-quit must reopen the trip at the same stop, 100% of the time over 20 test trips.

**Decision.**

- The trip is a pure reducer in core (`tripReducer`). In the app, `TripProvider.dispatch` computes the next state, **awaits** the write to storage, and only then updates React state. The screen never shows a state that isn't on disk.
- Storage is `expo-sqlite/kv-store`: durable, already part of Expo, no extra native module. AsyncStorage is not used.
- Taps that arrive during a save are ignored. This also absorbs accidental double-taps, which are likely for this user group.
- A corrupt or unrecognised save (`restoreTrip` returns null) falls back to the start screen instead of crashing. `TripState.schemaVersion` must be bumped, with a migration, whenever the saved shape changes.

**Consequences.** A save takes a few milliseconds per tap, which nobody will notice. Tests: `apps/mobile/src/features/trip/__tests__/TripProvider.test.tsx`, plus the reducer's JSON round trip in core.
