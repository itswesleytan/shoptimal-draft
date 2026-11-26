# 0001 One repo, npm workspaces

**Status:** Accepted · 2026-11-26

**Context.** The app, the edge functions and the tests all need the same rules (matching, confidence, routing, trip state). Six students with mixed tooling will work on it, and Claude Code sessions work in parallel.

**Decision.** A single repository with npm workspaces: `apps/mobile`, `packages/core`, `packages/db`, plus `supabase/` for migrations and functions. npm, not pnpm or Yarn, because it ships with Node and Expo supports it without extra config. Node 22 (`.nvmrc`).

**Consequences.**

- One `npm install`, one `npm run check`, one CI job.
- npm hoists dependencies, so a version mismatch can leave two copies of a package. React has an `overrides` pin in the root `package.json` because duplicate React crashes at runtime. Check `npm ls react` after upgrading Expo.
- `eslint-config-expo` (SDK 58) does not work with ESLint 10, so `apps/mobile` pins ESLint 9 and declares `eslint-import-resolver-typescript` itself; the rest of the repo uses ESLint 10. Revisit at the next Expo SDK.
