# 0007 Shoppers sign in anonymously; real accounts are an optional upgrade

**Status:** Proposed. Needs team sign-off · 2026-11-26

**Context.** `plan-trip` and the trip upload (`sync_outbox`, `finish_trip`) run as a signed-in shopper under row-level security (F12), so the app needs a session before it can plan or upload a trip. The PRD doesn't say how shoppers sign in. [0004](0004-prd-open-question-defaults.md) listed magic link, passkey and anonymous-then-link. Google sign-in was also raised. Things that matter here:

- Every extra step (account picker, consent screen, password, switching to an email app) is a point where a shopper with a brain injury may need help, and help requests are the study's primary measure.
- No medical, demographic or location data may be stored. A Google or Apple account gives the app a name and email it doesn't need.
- If the iOS app offers Google sign-in, App Store rules generally require an equivalent privacy-focused option too (in practice Sign in with Apple).
- Schema v1 already treats anonymous users as `authenticated`, so the access rules need no change.

**Decision.**

1. **Anonymous sign-in, done by the app.** The first time the app needs the server, `ensureSession()` (`apps/mobile/src/lib/supabase.ts`) calls `supabase.auth.signInAnonymously()`. The session is kept in `expo-sqlite/kv-store` and refreshed automatically. The shopper never sees a sign-in screen.
2. **Lazy, not at launch.** Sign-in happens just before the first server call (planning a trip), so the app opens normally offline. A trip can only be uploaded after `plan-trip` created it, so a trip being uploaded always has a session behind it.
3. **One user per phone.** Calls made while a sign-in is running share it (`createSessionGuard`), so two requests at once never create two users and split a shopper's trips.
4. **Errors.** If the server refuses sign-in (4xx other than 429, for example anonymous sign-in turned off), the plan screen says the phone could not connect and to try later. If there is no answer, it shows the usual "no internet connection" message. Shoppers are never asked to sign in by hand.
5. **Later (not built): "Save your account".** An optional step links the anonymous user to Sign in with Apple and Google (`supabase.auth.linkIdentity`), keeping the same user id and trips. It's needed for a new phone and for OT access to logs (F22, P2).

**Consequences.**

- **Setup:** in the Supabase dashboard, turn on anonymous sign-ins (Authentication → Sign In / Providers), and turn on CAPTCHA or tighten the anonymous sign-in rate limit, because anyone with the public anon key can create users.
- **Lost phone = lost history.** Deleting the app or losing the phone before linking an account loses that shopper's saved lists and trip history. Trip logs already uploaded stay in the database for the study, but the shopper can't reach them again. That's accepted for the MVP and study.
- **Session lost.** If the saved session is wiped but a trip on the phone still has unuploaded taps, the app signs in as a new user, and RLS then rejects that trip's upload. That's rare (it needs the kv-store cleared without the trip), and the trip stays on the phone.
- **Study participants.** If the study needs to tie trips to participant ids, give each participant's phone a short study code rather than an account. That's a separate decision.
- Tests: `apps/mobile/src/features/auth/__tests__/sessionGuard.test.ts`.
