import { describe, expect, it, jest } from '@jest/globals';

import { createSessionGuard, type AuthLike } from '../sessionGuard';

const SESSION = { access_token: 'jwt' };
const none = { data: { session: null }, error: null };
const some = { data: { session: SESSION }, error: null };

function fakeAuth(over: Partial<AuthLike> = {}) {
  const auth = {
    getSession: jest.fn<AuthLike['getSession']>(async () => none),
    signInAnonymously: jest.fn<AuthLike['signInAnonymously']>(async () => some),
    ...over,
  };
  return auth;
}

describe('anonymous sign-in (decision 0007, F12)', () => {
  it('uses the saved session without signing in again', async () => {
    const auth = fakeAuth({ getSession: jest.fn<AuthLike['getSession']>(async () => some) });
    expect(await createSessionGuard(auth)()).toBe('ok');
    expect(auth.signInAnonymously).not.toHaveBeenCalled();
  });

  it('signs in anonymously the first time', async () => {
    const auth = fakeAuth();
    expect(await createSessionGuard(auth)()).toBe('ok');
    expect(auth.signInAnonymously).toHaveBeenCalledTimes(1);
  });

  it('creates only one anonymous user when two requests arrive at once', async () => {
    let finish!: (r: Awaited<ReturnType<AuthLike['signInAnonymously']>>) => void;
    const auth = fakeAuth({
      signInAnonymously: jest.fn<AuthLike['signInAnonymously']>(
        () => new Promise((r) => (finish = r)),
      ),
    });
    const ensure = createSessionGuard(auth);
    const a = ensure();
    const b = ensure();
    await Promise.resolve();
    await Promise.resolve();
    finish(some);
    expect(await Promise.all([a, b])).toEqual(['ok', 'ok']);
    expect(auth.signInAnonymously).toHaveBeenCalledTimes(1);
  });

  it('tries again on the next call after a failure', async () => {
    const auth = fakeAuth({
      signInAnonymously: jest
        .fn<AuthLike['signInAnonymously']>(async () => some)
        .mockRejectedValueOnce(new Error('network')),
    });
    const ensure = createSessionGuard(auth);
    expect(await ensure()).toBe('failed');
    expect(await ensure()).toBe('ok');
  });

  it.each([
    [422, 'refused'], // anonymous sign-ins turned off in the dashboard
    [400, 'refused'],
    [429, 'failed'], // rate limited: temporary
    [500, 'failed'],
    [undefined, 'failed'], // no status: a fetch that never got an answer
  ])('treats a sign-in error with status %s as %s', async (status, expected) => {
    const auth = fakeAuth({
      signInAnonymously: jest.fn<AuthLike['signInAnonymously']>(async () => ({
        data: { session: null },
        error: { status },
      })),
    });
    expect(await createSessionGuard(auth)()).toBe(expected);
  });

  it('fails safely when reading the saved session throws', async () => {
    const auth = fakeAuth({
      getSession: jest.fn<AuthLike['getSession']>(async () => {
        throw new Error('storage');
      }),
    });
    expect(await createSessionGuard(auth)()).toBe('failed');
  });
});
