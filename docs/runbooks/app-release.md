# App release runbook

How to get Shoptimal onto testers' and study participants' phones. Expo Go is only for development; participants need a real install. Builds run in Expo's cloud (EAS), so no Xcode or Android Studio is needed. Build profiles are in `apps/mobile/eas.json`. The backend must already be set up ([backend setup runbook](backend-setup.md)).

Run every command from `apps/mobile`, after `source ~/.nvm/nvm.sh && nvm use 22`. The CLI runs as `npx eas-cli@latest`, written `eas` below.

## Accounts (once)

| Account                 | Cost       | Needed for                                     |
| ----------------------- | ---------- | ---------------------------------------------- |
| Expo                    | Free tier  | Every build (`eas login`)                      |
| Apple Developer Program | $99 / year | Any iPhone install outside Expo Go; TestFlight |
| Google Play Console     | $25 once   | Play internal testing (not needed for an APK)  |

Use a team or sponsor account rather than a personal one where possible, so the app can be handed over after March 2027.

## 1. Link the project to Expo (once)

```bash
eas login
eas init        # writes extra.eas.projectId (and owner) into app.json; commit that change
```

## 2. Set the app's public settings on Expo

Local `.env` files are **not** uploaded to EAS builds. Each build profile reads the variables from one Expo environment: `preview` builds use `preview`, and `production` builds use `production`. Point `preview` at the draft project and `production` at the study project.

```bash
eas env:set --environment preview --visibility plaintext --name EXPO_PUBLIC_SUPABASE_URL --value https://<ref>.supabase.co
eas env:set --environment preview --visibility plaintext --name EXPO_PUBLIC_SUPABASE_ANON_KEY --value <sb_publishable_…>
eas env:set --environment preview --visibility plaintext --name EXPO_PUBLIC_STORE_ID_HANNAFORD_WEST_LEBANON --value <store uuid>
eas env:set --environment preview --visibility plaintext --name EXPO_PUBLIC_STORE_ID_HANOVER_COOP --value <store uuid>
# Repeat with --environment production and the study project's values.
```

**Only public values go here.** Everything named `EXPO_PUBLIC_` is compiled into the app and readable by anyone who has it. The OpenAI key, the Supabase secret key and the database password never go into EAS. They live in Supabase or a password manager (CLAUDE.md, non-negotiable 4).

## 3. Test builds

**Android, quickest:** an APK that testers install from a link.

```bash
eas build --platform android --profile preview
```

**iPhone:** use TestFlight (step 4). A `preview` iOS build also works, but only on iPhones registered to the Apple account first (`eas device:create`).

## 4. TestFlight (iPhone) and Play internal testing (Android)

```bash
eas build --platform ios --profile production --auto-submit   # builds, then uploads to App Store Connect
eas build --platform android --profile production
eas submit --platform android --profile production            # uploads to the Play "internal" track
```

- **TestFlight:** the build appears in App Store Connect → TestFlight after processing (usually 10–15 minutes). Add testers there. Up to 100 team members can test straight away. Testers outside the team need a short Apple beta review the first time.
- **Google Play:** if `eas submit` reports that the app doesn't exist yet, create it in Play Console and upload the first `.aab` by hand. Later uploads can use `eas submit`.
- **Build numbers** go up on every production build (`autoIncrement`, with versions stored on Expo: `appVersionSource: "remote"`).

## 5. Before the study

- [ ] `production` environment points at the **study** Supabase project, not `shoptimal-draft` (which holds the demo store)
- [ ] Study project on a paid Supabase plan, so it isn't paused for inactivity mid-study
- [ ] Both pilot stores have published maps, and their ids are set in the `production` environment
- [ ] App Store privacy answers: no tracking; usage data (trip taps, item names) linked to an anonymous id only; no contact, health or location data
- [ ] IRB has approved where study data is stored ([decision 0007](../decisions/0007-anonymous-sign-in.md), backend setup runbook)

Updating installed apps without a new build (`eas update`) needs the `expo-updates` package, which isn't added yet.
