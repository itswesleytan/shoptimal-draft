/**
 * Anonymous sign-in (decision 0007). The shopper never sees a sign-in screen: the first time
 * the app needs the server, it signs in anonymously and keeps that session on the phone.
 * The anonymous user can later be linked to Apple or Google without changing its id.
 *
 * The auth client is injected so this runs in tests without Supabase.
 */

type AuthResult = {
  data: { session: unknown | null };
  error: { status?: number } | null;
};

export interface AuthLike {
  getSession(): Promise<AuthResult>;
  signInAnonymously(): Promise<AuthResult>;
}

/**
 * `ok`: there is a session. `refused`: the server said no (anonymous sign-in turned off,
 * for example), so retrying won't help. `failed`: no answer or a temporary error; try again later.
 */
export type SessionStatus = 'ok' | 'refused' | 'failed';

/** 4xx except 429 (rate limit) means the server refused; anything else may be temporary. */
function classify(error: { status?: number }): SessionStatus {
  const s = error.status ?? 0;
  return s >= 400 && s < 500 && s !== 429 ? 'refused' : 'failed';
}

/**
 * Returns `ensureSession()`. Calls made while a sign-in is running share it, so two
 * requests at once never create two anonymous users (which would split one shopper's trips).
 */
export function createSessionGuard(auth: AuthLike): () => Promise<SessionStatus> {
  let inflight: Promise<SessionStatus> | null = null;

  const run = async (): Promise<SessionStatus> => {
    try {
      const current = await auth.getSession();
      if (current.data.session) return 'ok';
      const res = await auth.signInAnonymously();
      if (res.error) return classify(res.error);
      return res.data.session ? 'ok' : 'failed';
    } catch {
      return 'failed';
    }
  };

  return () => {
    inflight ??= run().finally(() => {
      inflight = null;
    });
    return inflight;
  };
}
