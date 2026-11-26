import { jest } from '@jest/globals';

import type { OutboxEntry } from '@shoptimal/core';

import type { SyncApi } from '@/lib/syncApi';

/** Behaves like the sync_outbox RPC: stores by id, idempotent, can be offline or reject ids. */
export function fakeSyncServer() {
  const stored = new Map<string, OutboxEntry>();
  const finished: string[] = [];
  const state = { offline: false, reject: new Set<string>(), failFinish: false };
  const send = jest.fn(async (entries: OutboxEntry[]) => {
    if (state.offline) throw new Error('Network request failed');
    const acceptedIds: string[] = [];
    for (const e of entries) {
      if (state.reject.has(e.id)) continue;
      stored.set(e.id, e);
      acceptedIds.push(e.id);
    }
    return { acceptedIds };
  });
  const finishTrip = jest.fn(async (id: string) => {
    if (state.offline || state.failFinish) throw new Error('finish failed');
    finished.push(id);
  });
  const api: SyncApi = { send, finishTrip };
  return { api, stored, finished, state, send, finishTrip };
}

export type FakeSyncServer = ReturnType<typeof fakeSyncServer>;

/** Holds the server's next batch until `now()`, then processes it normally. */
export function holdNextSend(server: FakeSyncServer) {
  const real = server.send.getMockImplementation()!;
  const gate = { now: () => {} };
  server.send.mockImplementationOnce(
    (entries) =>
      new Promise((resolve, reject) => {
        gate.now = () => void real(entries).then(resolve, reject);
      }),
  );
  return gate;
}
