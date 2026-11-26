@AGENTS.md

## Shoptimal app rules

- Routes live in `src/app/` (screens only). Shared UI in `src/components/`, feature logic in `src/features/<feature>/`, backend access only via `src/lib/supabase.ts`, tokens in `src/theme/`.
- Domain logic comes from `@shoptimal/core`; do not reimplement trip, matching or routing rules in the app. Test fixtures come from `@shoptimal/core/testing` and must only be used in tests or behind `__DEV__`.
- The active trip lives in `TripProvider` (`src/features/trip/`). Always change it through `dispatch`, which saves before it renders. Never call `setState` on trip data directly.
- Use `Button`, `Text` and `Screen` from `src/components/` so contrast, touch-target size and screen-reader labels stay consistent. Never set `allowFontScaling={false}`.
- Tests: jest-expo + React Native Testing Library v14 (`render`/`renderHook` are async — `await` them). Import `describe/it/expect/jest` from `@jest/globals`.
- Local storage: `expo-sqlite/kv-store`. Don't add AsyncStorage.
