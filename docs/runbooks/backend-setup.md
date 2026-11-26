# Backend setup runbook

How to connect the app to a hosted Supabase project, from an empty project to a phone that plans a trip and uploads its log. Do this once per environment (for example a study project and a test project). Commands run from the repo root with Node 22 (`nvm use`). The Supabase CLI comes with `npm install` as `npx supabase`. Docker is not needed for any step here.

## 1. Create and link the project

1. Create a project in the Supabase dashboard. Note its **project ref**, **URL** and **anon (public) key** from Project Settings → API.
2. Link the repo and apply the schema. `scripts/setup-hosted-backend.sh <project-ref>` runs steps 1–3 for you, stopping for your login, database password and each confirmation. Run it in macOS Terminal: the login prompt doesn't accept input in some editor terminal panels. The manual commands are:

```bash
npx supabase login
npx supabase link --project-ref <project-ref>
npx supabase db push --remote   # applies supabase/migrations to the linked project
```

Never run `supabase/seed.sql` against the study project. It creates a demo store ("Demo Grocer") and two demo staff accounts. On a test project it is useful for an end-to-end trip before the real maps exist; its staff accounts have no password and an undeliverable `.invalid` email, so nobody can sign in as them.

**Connecting with `psql`.** The direct host `db.<project-ref>.supabase.co` is IPv6-only and fails on IPv4 networks ("could not translate host name"). Use the session pooler shown under Connect in the dashboard: host `aws-<n>-<region>.pooler.supabase.com`, port 5432, user `postgres.<project-ref>`.

## 2. Turn on anonymous sign-in

Shoppers never see a sign-in screen. The app signs in anonymously the first time it needs the server ([decision 0007](../decisions/0007-anonymous-sign-in.md)). Without this step, planning a trip shows "could not connect", and trip logs wait on the phone instead of uploading.

```bash
npx supabase config validate
npx supabase config diff    # must show only the changes you intend
npx supabase config push    # applies supabase/config.jsonc, including auth.enable_anonymous_sign_ins = true
```

**Always read the diff before pushing.** `config push` sends the whole file, not one setting. The CLI's generated defaults are for local development (email confirmations off, two-factor off, 6-digit codes) and would quietly weaken a hosted project. `supabase/config.jsonc` has been aligned with the hosted defaults so that, on a new project, the diff should show only `enable_anonymous_sign_ins` (and a harmless `password_requirements` entry). If it shows anything else, change the file to match the hosted value first.

Then confirm in the dashboard: Authentication → Sign In / Providers → **Allow anonymous sign-ins** is on.

**Abuse limit.** Until CAPTCHA is added, `auth.rate_limit.anonymous_users` (30 new anonymous users per hour per IP address) is the only limit on account creation. Don't turn on `auth.captcha` by itself: every sign-in would then need a CAPTCHA token, which the app doesn't send yet, so all sign-ins would fail. Adding CAPTCHA is an app change too (see the build plan).

## 3. Deploy the edge functions

`plan-trip` and `match-items` read these secrets. `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` are provided automatically on hosted Supabase.

```bash
npx supabase secrets set OPENAI_MODEL=gpt-5.4-mini
read -rs K && npx supabase secrets set OPENAI_API_KEY="$K"; unset K   # paste the key; it isn't shown or kept in shell history
npx supabase functions deploy plan-trip --use-api
npx supabase functions deploy match-items --use-api
```

`--use-api` bundles on Supabase's side, so Docker isn't needed. The bundle includes `packages/core`, which the functions import directly.

Or add both in the dashboard: Edge Functions → Secrets. No redeploy is needed after changing a secret.

**Model choice.** Any current OpenAI chat model works. The adapter sends only `max_completion_tokens` (no `temperature` or `max_tokens`, which newer models reject). `gpt-5.4-mini` was current on 2026-11-26 and placed category-only items correctly in about 1.8 s per call; check OpenAI's models page for deprecations before the study. Set `OPENAI_REASONING_EFFORT` only to change the model's default (for GPT-5.4 mini the default is `none`, which suits a one-word answer). Every answer is still checked against the store's categories, and failures show "unknown".

Leave `OPENAI_API_KEY` unset to run with the keyword baseline only. Unmatched items then show "location unknown", which is safe (Goal 2). The language-model key lives only here, never in the app.

## 4. Create the pilot stores and copy their ids

Create each store with the `create-store` block in the [map maintainer runbook](map-maintainer.md), then build and publish its map. To list the store ids, run this in the dashboard SQL editor:

<!-- sql:store-ids -->

```sql
select id, name, current_map_version_id is not null as has_published_map
from public.stores
order by name;
```

A store whose `has_published_map` is false can be chosen in the app, but planning a trip there says "This store is not ready yet."

## 5. Configure the app

Create `apps/mobile/.env` (it is git-ignored). Every value here is public and ships inside the app. Never put the service-role key or a language-model key in it.

```bash
EXPO_PUBLIC_SUPABASE_URL=https://<project-ref>.supabase.co
EXPO_PUBLIC_SUPABASE_ANON_KEY=<anon key>
EXPO_PUBLIC_STORE_ID_HANNAFORD_WEST_LEBANON=<id from step 4>
EXPO_PUBLIC_STORE_ID_HANOVER_COOP=<id from step 4>
```

Restart the dev server after changing it (`npm run mobile`). Expo reads `.env` only at start.

## 6. Check it end to end

On a phone running the app: pick a store, type a few items, plan the trip, tap through a couple of stops (including one "Can't find it" → "The shelf is empty"), and finish. Then run in the SQL editor:

<!-- sql:check-anonymous-uploads -->

```sql
select u.id as shopper,
       count(distinct t.id) as trips,
       count(distinct (e.trip_id, e.seq)) filter (where e.trip_id is not null) as uploaded_taps,
       count(distinct r.id) as reports
from auth.users u
left join public.trips t on t.user_id = u.id
left join public.trip_events e on e.trip_id = t.id
left join public.reports r on r.trip_id = t.id
where u.is_anonymous
group by u.id
order by trips desc;
```

You should see one anonymous shopper with your trip, its taps and the report. Uploads run after each tap and whenever the app returns to the foreground, so a trip done offline appears after the phone reconnects and the app is opened.

| Symptom                                    | Likely cause                                                          |
| ------------------------------------------ | --------------------------------------------------------------------- |
| "Shoptimal could not connect this phone…"  | Anonymous sign-in is off (step 2)                                     |
| "No internet connection…" while online     | Wrong `EXPO_PUBLIC_SUPABASE_URL`, or the dev server wasn't restarted  |
| "This store is not ready yet."             | Store id not set (step 5), or the store has no published map (step 4) |
| Trip planned, but no rows in `trip_events` | App not reopened since going online; check the anonymous query above  |
