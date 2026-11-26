# Shoptimal

Free iOS/Android app that turns a typed grocery list into an aisle-by-aisle route, one stop per screen, for adults recovering from brain injury. MVP due 2027-01-30; study version 2027-03-09. Two pilot stores: Hannaford West Lebanon, Hanover Co-op.

- Product spec: @docs/PRD.md (feature IDs F1–F24, quality requirements R1–R11)
- How the code fits together: docs/ARCHITECTURE.md
- What to build next: docs/BUILD_PLAN.md
- Why things are the way they are: docs/decisions/

## Commands (run from repo root, Node 22 via `nvm use`)

```bash
npm install            # once; npm workspaces, never yarn/pnpm
npm run check          # format + lint + typecheck + all tests. Must pass before you call anything done.
npm test               # core (vitest) + mobile (jest)
npm run test -w @shoptimal/core -- src/trip   # one area
npm run mobile         # Expo dev server
```

In `apps/mobile`, add packages with `npx expo install <pkg>`, never plain `npm install`, so versions match the Expo SDK.

## Layout

| Path            | What                                                                                    | Rules                                                                                                                                                           |
| --------------- | --------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `packages/core` | Pure TypeScript domain logic: matching, confidence, routing, planning, trip state, sync | No React, Expo, Supabase or I/O. Runs on the phone, in Deno edge functions and in Node tests. Relative imports use explicit `.ts` extensions (Deno needs them). |
| `packages/db`   | SQL behaviour tests: runs `supabase/migrations` on PGlite (no Docker)                   | Every access rule (F12) and map-version rule (F14) gets a test here                                                                                             |
| `apps/mobile`   | Expo SDK 58 app, Expo Router in `src/app/`                                              | See apps/mobile/CLAUDE.md                                                                                                                                       |
| `supabase/`     | Postgres migrations, row-level security, SQL tests, Deno edge functions                 | Edge functions are thin wrappers over core                                                                                                                      |

## Non-negotiables (from the PRD)

1. **A wrong aisle is worse than "unknown."** Never guess a location. If confidence is below the policy cutoff or a lookup fails, show "location unknown" (Goal 2, R1b).
2. **Persist before render.** Trip state is saved on the phone after every tap, before the next screen shows (F10, R4).
3. **One decision per in-store screen, at most two primary buttons** (R8). Accessibility is a requirement: never disable font scaling, keep touch targets large, label everything for screen readers (R10).
4. **Privacy.** No medical, demographic or location data is stored. The language model receives product names only. AI and Vision credentials live only in edge functions — the app never calls them (eslint enforces this).
5. **Maps change only through human review.** No automated map writes (F14).

## Conventions

- Tag code and tests with the PRD ID they implement (`// F8`, `describe('... (R4)')`), so a failing test traces to a requirement.
- Pure functions with injected dependencies (clock, storage, model) over globals; that is how everything stays testable without devices or network.
- New domain logic goes in core with vitest tests first; the app only wires it to UI and storage.
- A behaviour decision the PRD leaves open: pick the safest default, put it in a named constant, and record it in docs/decisions/.
- Secrets go in `.env` files (see `.env.example`); never commit them, never use the `EXPO_PUBLIC_` prefix for a secret.
