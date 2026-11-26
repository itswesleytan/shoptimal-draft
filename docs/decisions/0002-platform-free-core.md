# 0002 Domain logic in a platform-free core package

**Status:** Accepted · 2026-11-26

**Context.** The PRD wants every subsystem testable on its own against sample data, and each failure traceable to matching, mapping, routing or the app. Some logic runs on the phone (trip state, offline), some on the server (matching, planning).

**Decision.** `packages/core` holds all domain rules as pure TypeScript with injected dependencies (clock, storage, model). It has no build step: Metro, Vitest and Deno all consume the source. Relative imports use explicit `.ts` extensions because Deno requires them; TypeScript allows this with `allowImportingTsExtensions`. ESLint blocks React, Expo and Supabase imports in core.

**Consequences.**

- Tested: Metro bundles the app with these imports (`expo export --platform ios`), and Vitest runs them.
- Not tested yet: Supabase's deploy bundler following imports outside `supabase/functions/` when it bundles edge functions. Try it on the first deploy. If it fails, add a build step that copies core into `supabase/functions/_shared/`.
- Platform code (UI, SQLite, network) stays in the app or the functions, which keeps core fast to test (100+ tests run in seconds).
