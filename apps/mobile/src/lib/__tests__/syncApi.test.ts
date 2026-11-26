import { describe, expect, it, jest } from '@jest/globals';

import type { OutboxEntry } from '@shoptimal/core';

import { createSyncApi, NoSessionError } from '../syncApi';

jest.mock('expo-sqlite/kv-store', () => ({ Storage: {} }));

const entry: OutboxEntry = {
  id: 't:0',
  tripId: 't',
  seq: 0,
  payload: { kind: 'trip_event', event: { type: 'GOT_IT', at: '2027-01-01T00:00:00Z' } },
  attempts: 3,
  nextAttemptAt: 99,
};

describe('syncApi: signs in before uploading (F11, F12)', () => {
  it('signs in first, then sends only what the server needs', async () => {
    const calls: string[] = [];
    const rpc = jest.fn(async (fn: string, args: object) => {
      calls.push(fn);
      return { data: fn === 'sync_outbox' ? ['t:0'] : null, error: null, args };
    });
    const session = jest.fn(async () => {
      calls.push('session');
      return 'ok' as const;
    });
    const api = createSyncApi(rpc, session);

    expect(await api.send([entry])).toEqual({ acceptedIds: ['t:0'] });
    await api.finishTrip('t');
    expect(calls).toEqual(['session', 'sync_outbox', 'session', 'finish_trip']);
    // Local retry bookkeeping (attempts, nextAttemptAt) never leaves the phone.
    expect(rpc.mock.calls[0]?.[1]).toEqual({
      entries: [{ id: 't:0', tripId: 't', seq: 0, payload: entry.payload }],
    });
    expect(rpc.mock.calls[1]?.[1]).toEqual({ p_trip_id: 't' });
  });

  it.each(['failed', 'refused'] as const)(
    'does not call the server when sign-in %s, and throws so the uploader retries',
    async (status) => {
      const rpc = jest.fn(async () => ({ data: null, error: null }));
      const api = createSyncApi(rpc, async () => status);
      await expect(api.send([entry])).rejects.toBeInstanceOf(NoSessionError);
      await expect(api.finishTrip('t')).rejects.toBeInstanceOf(NoSessionError);
      expect(rpc).not.toHaveBeenCalled();
    },
  );

  it('throws on a server error so nothing is counted as uploaded', async () => {
    const api = createSyncApi(
      async () => ({ data: null, error: { message: 'permission denied' } }),
      async () => 'ok',
    );
    await expect(api.send([entry])).rejects.toEqual({ message: 'permission denied' });
  });
});
