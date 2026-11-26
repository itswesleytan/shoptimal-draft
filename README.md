# Shoptimal

A free iOS and Android app that turns a typed grocery list into an aisle-by-aisle route, one stop per screen, for adults recovering from brain injury. Pilot stores: Hannaford West Lebanon and the Hanover Co-op.

## Getting started

```bash
nvm use                 # Node 22
npm install
npm run check           # format, lint, typecheck, every test
npm run mobile          # Expo dev server; open in Expo Go or a dev build
```

To connect the app to a backend, copy `.env.example` to `apps/mobile/.env` and fill in the Supabase URL and anon key. Without them the app runs on sample data.

## Where things are

- `apps/mobile`: the Expo app
- `packages/core`: matching, confidence, routing, trip planning and trip state, as pure TypeScript
- `packages/db`: database tests that run on PGlite
- `supabase/`: schema, access rules, edge functions
- `docs/`: [PRD](docs/PRD.md), [architecture](docs/ARCHITECTURE.md), [build plan](docs/BUILD_PLAN.md), [decisions](docs/decisions/)

Working with Claude Code? [CLAUDE.md](CLAUDE.md) has the project rules it follows.
