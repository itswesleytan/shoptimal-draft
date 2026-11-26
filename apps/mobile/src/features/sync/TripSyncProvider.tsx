import { createContext, useContext, useEffect, useMemo, useRef, type ReactNode } from 'react';
import { AppState } from 'react-native';

import type { TripState } from '@shoptimal/core';

import { useTrip } from '@/features/trip/TripProvider';
import { syncApi } from '@/lib/syncApi';

import { TripSyncer } from './TripSyncer';
import { sqliteUploadStore } from './uploadStore';

const defaultSyncer = new TripSyncer(syncApi, sqliteUploadStore);

interface TripSyncValue {
  /** Keep a finished trip for upload. Call before clearing it; throws if it couldn't be saved. */
  archive(trip: TripState): Promise<void>;
}

const TripSyncContext = createContext<TripSyncValue | null>(null);

/**
 * Background upload of trip logs and reports (F11, F16). Runs after every saved tap,
 * when the app comes back to the foreground, and on a backoff timer after a failure.
 * Nothing on screen ever waits for it.
 */
export function TripSyncProvider({
  children,
  syncer = defaultSyncer,
}: {
  children: ReactNode;
  syncer?: TripSyncer;
}) {
  const { trip } = useTrip();
  const latest = useRef<TripState | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const kick = useRef<() => void>(() => {});

  useEffect(() => {
    let alive = true;
    kick.current = () => {
      if (timer.current) clearTimeout(timer.current);
      void syncer.sync(latest.current).then((r) => {
        if (alive && r.retryInMs !== null) timer.current = setTimeout(kick.current, r.retryInMs);
      });
    };
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') kick.current();
    });
    return () => {
      alive = false;
      sub.remove();
      if (timer.current) clearTimeout(timer.current);
    };
  }, [syncer]);

  useEffect(() => {
    if (trip === undefined) return; // still loading the saved trip
    latest.current = trip;
    kick.current();
  }, [trip]);

  const value = useMemo<TripSyncValue>(() => ({ archive: (t) => syncer.archive(t) }), [syncer]);
  return <TripSyncContext.Provider value={value}>{children}</TripSyncContext.Provider>;
}

export function useTripSync(): TripSyncValue {
  const ctx = useContext(TripSyncContext);
  if (!ctx) throw new Error('useTripSync must be used inside <TripSyncProvider>');
  return ctx;
}
