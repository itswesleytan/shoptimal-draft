#!/usr/bin/env bash
# Sets up a hosted Supabase project for Shoptimal (docs/runbooks/backend-setup.md, steps 1-3).
# Run it yourself in a terminal: it stops for your Supabase login, your database password and
# a confirmation before each change to the hosted project. Never put the password in this file.
#
#   scripts/setup-hosted-backend.sh <project-ref>
#
# Safe to re-run: migrations already applied are skipped, and functions are redeployed.
set -euo pipefail

REF="${1:?usage: scripts/setup-hosted-backend.sh <project-ref>}"
cd "$(dirname "$0")/.."

# Node comes from nvm on the dev machine; skip quietly where it isn't installed.
if [ -s "$HOME/.nvm/nvm.sh" ]; then
  # shellcheck disable=SC1091
  source "$HOME/.nvm/nvm.sh" >/dev/null
  nvm use 22 >/dev/null
fi

step() { printf '\n== %s\n' "$1"; }

step "1/5 Log in to Supabase (skipped if already logged in)"
npx supabase projects list >/dev/null 2>&1 || npx supabase login

step "2/5 Link this repo to project $REF (asks for the database password)"
npx supabase link --project-ref "$REF"

step "3/5 Apply the schema (supabase/migrations) to the hosted database"
# Without --remote this CLI targets a local Docker database, which this machine doesn't have.
npx supabase db push --remote

step "4/5 Apply auth settings: turns on anonymous sign-ins (decision 0007)"
# config push sends the whole file, so show what would change first. On a new project the
# diff should list only enable_anonymous_sign_ins (and a harmless password_requirements).
# Anything else: answer "no" at the prompt and align supabase/config.jsonc with the hosted value.
npx supabase config diff
npx supabase config push

step "5/5 Deploy the edge functions"
# --use-api bundles on Supabase's side, so Docker isn't needed.
npx supabase functions deploy plan-trip --use-api
npx supabase functions deploy match-items --use-api

cat <<'EOF'

Done. Next (docs/runbooks/backend-setup.md):
  - Optional: npx supabase secrets set OPENAI_API_KEY=... OPENAI_MODEL=...
    (without it, items the keyword matcher misses show "location unknown")
  - Create the two stores and publish their maps (step 4), then put their ids in apps/mobile/.env.
EOF
