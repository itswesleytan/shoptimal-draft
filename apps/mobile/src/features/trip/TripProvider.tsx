import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';

import {
  restoreTrip,
  serializeTrip,
  startTrip,
  tripReducer,
  type TripEvent,
  type TripPlan,
  type TripState,
} from '@shoptimal/core';

import { sqliteTripStorage, type TripStorage } from './tripStorage';

type DistributiveOmit<T, K extends keyof T> = T extends unknown ? Omit<T, K> : never;
export type TripAction = DistributiveOmit<TripEvent, 'at'>;

interface TripContextValue {
  /** `undefined` while the saved trip is still loading at launch. */
  trip: TripState | null | undefined;
  /**
   * True when the last change could not be saved. The screen keeps showing the last
   * saved state (never an unsaved one), so the shopper can simply tap again.
   */
  saveFailed: boolean;
  /** Each change resolves `true` once saved, `false` if it failed or another change was still saving. */
  begin(tripId: string, plan: TripPlan): Promise<boolean>;
  /** Applies a tap. Taps that arrive while a save is running are ignored (no double advance). */
  dispatch(action: TripAction): Promise<boolean>;
  discard(): Promise<boolean>;
}

export const TripContext = createContext<TripContextValue | null>(null);

/**
 * Owns the active trip. Invariant (F10, R4): state is written to storage *before* React
 * renders it, so a crash at any moment reopens on the screen the shopper last saw or the next one.
 */
export function TripProvider({
  children,
  storage = sqliteTripStorage,
  now = () => new Date().toISOString(),
}: {
  children: ReactNode;
  storage?: TripStorage;
  now?: () => string;
}) {
  const [trip, setTrip] = useState<TripState | null | undefined>(undefined);
  const [saveFailed, setSaveFailed] = useState(false);
  const tripRef = useRef<TripState | null>(null);
  const busy = useRef(false);

  useEffect(() => {
    let cancelled = false;
    storage
      .load()
      .then(restoreTrip)
      .catch(() => null)
      .then((restored) => {
        if (cancelled) return;
        tripRef.current = restored;
        setTrip(restored);
      });
    return () => {
      cancelled = true;
    };
  }, [storage]);

  /**
   * The single path for every change: one at a time, saved before it is shown.
   * `next` sees the latest saved trip; returning `undefined` means "nothing to do".
   */
  const change = useCallback(
    async (next: (current: TripState | null) => TripState | null | undefined) => {
      if (busy.current) return false;
      const target = next(tripRef.current);
      if (target === undefined) return false;
      busy.current = true;
      try {
        if (target) await storage.save(serializeTrip(target));
        else await storage.clear();
      } catch {
        setSaveFailed(true);
        return false;
      } finally {
        busy.current = false;
      }
      tripRef.current = target;
      setSaveFailed(false);
      setTrip(target);
      return true;
    },
    [storage],
  );

  const dispatch = useCallback(
    (action: TripAction) =>
      change((current) =>
        current ? tripReducer(current, { ...action, at: now() } as TripEvent) : undefined,
      ),
    [change, now],
  );

  const value = useMemo<TripContextValue>(
    () => ({
      trip,
      saveFailed,
      dispatch,
      begin: (tripId, plan) => change(() => startTrip(tripId, plan)),
      discard: () => change(() => null),
    }),
    [trip, saveFailed, dispatch, change],
  );

  return <TripContext.Provider value={value}>{children}</TripContext.Provider>;
}

export function useTrip(): TripContextValue {
  const ctx = useContext(TripContext);
  if (!ctx) throw new Error('useTrip must be used inside <TripProvider>');
  return ctx;
}
