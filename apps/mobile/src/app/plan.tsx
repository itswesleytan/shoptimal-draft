import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useMemo } from 'react';

import { samplePlan } from '@shoptimal/core/testing';

import { pilotStore } from '@/config/stores';
import { PlanReview } from '@/features/plan/PlanReview';
import { requestPlanTrip, toListItems, type PlanTripResult } from '@/features/plan/planTripClient';
import { useTrip } from '@/features/trip/TripProvider';
import { invokeEdgeFunction, isBackendConfigured } from '@/lib/supabase';

/** Without a backend, developer builds plan from sample data so the screens stay clickable. */
const SAMPLE_DATA_MODE = __DEV__ && !isBackendConfigured;

/** Route for trip plan review (core flow step 3): calls plan-trip and hands the result to PlanReview. */
export default function PlanRoute() {
  const { store, items } = useLocalSearchParams<{ store: string; items?: string }>();
  const { begin } = useTrip();
  const storeId = pilotStore(store)?.id;
  const list = useMemo(() => toListItems(parseItemsParam(items)), [items]);

  const requestPlan = useCallback(async (): Promise<PlanTripResult> => {
    if (SAMPLE_DATA_MODE) return { kind: 'ok', tripId: `local-${Date.now()}`, plan: samplePlan() };
    if (!storeId)
      return { kind: 'error', reason: 'store_not_ready', message: 'This store is not set up yet.' };
    if (list.length === 0)
      return { kind: 'error', reason: 'bad_list', message: 'Your list is empty.' };
    return requestPlanTrip(invokeEdgeFunction, storeId, list);
  }, [storeId, list]);

  return (
    <PlanReview
      requestPlan={requestPlan}
      onStart={async (tripId, plan) => {
        const saved = await begin(tripId, plan);
        if (saved) router.replace('/trip');
        return saved;
      }}
      onBack={() => router.back()}
      note={SAMPLE_DATA_MODE ? 'Sample data (developer build)' : undefined}
    />
  );
}

/** The list screen passes its lines as a JSON array of strings. */
function parseItemsParam(raw: string | undefined): string[] {
  if (!raw) return [];
  try {
    const v: unknown = JSON.parse(raw);
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}
