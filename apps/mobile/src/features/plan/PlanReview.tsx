import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator } from 'react-native';

import type { TripPlan } from '@shoptimal/core';

import { Button } from '@/components/Button';
import { Screen } from '@/components/Screen';
import { Text } from '@/components/Text';

import type { PlanTripResult } from './planTripClient';

type State = { kind: 'loading' } | PlanTripResult;

interface Props {
  /** Asks the server for a plan. Called once on mount and again on "Try again". */
  requestPlan: () => Promise<PlanTripResult>;
  /** Saves the trip; resolves true only once it is on the phone (F10). */
  onStart: (tripId: string, plan: TripPlan) => Promise<boolean>;
  onBack: () => void;
  /** Shown under the plan in developer builds that use sample data. */
  note?: string;
}

/**
 * Trip plan review (core flow step 3): the stops in walking order, the time estimate, and
 * the items whose location is unknown (F4). Runs at home, so a failure offers a retry.
 */
export function PlanReview({ requestPlan, onStart, onBack, note }: Props) {
  const [state, setState] = useState<State>({ kind: 'loading' });
  const [starting, setStarting] = useState(false);
  /** Set synchronously so two taps in the same frame can't both start a trip. */
  const startingRef = useRef(false);
  const live = useRef(true);

  const fetchPlan = useCallback(async () => {
    const result = await requestPlan();
    if (live.current) setState(result);
  }, [requestPlan]);

  useEffect(() => {
    live.current = true;
    void fetchPlan();
    return () => {
      live.current = false;
    };
  }, [fetchPlan]);

  const retry = () => {
    setState({ kind: 'loading' });
    void fetchPlan();
  };

  if (state.kind === 'loading') {
    return (
      <Screen>
        <Text variant="title">Planning your trip…</Text>
        <ActivityIndicator size="large" accessibilityLabel="Planning your trip" />
      </Screen>
    );
  }

  if (state.kind === 'error') {
    return (
      <Screen
        actions={
          <>
            <Button label="Try again" onPress={retry} />
            <Button label="Go back" variant="secondary" onPress={onBack} />
          </>
        }
      >
        <Text variant="title">Could not plan the trip</Text>
        <Text accessibilityLiveRegion="polite">{state.message}</Text>
      </Screen>
    );
  }

  const { plan, tripId } = state;
  const nothingPlaced = plan.stops.length === 0;

  const start = async () => {
    if (startingRef.current) return;
    startingRef.current = true;
    setStarting(true);
    const saved = await onStart(tripId, plan);
    if (!saved) {
      startingRef.current = false;
      if (live.current) setStarting(false);
    }
  };

  return (
    <Screen
      actions={
        <>
          {nothingPlaced ? null : (
            <Button label="Start shopping" onPress={() => void start()} disabled={starting} />
          )}
          <Button label="Go back" variant="secondary" onPress={onBack} />
        </>
      }
    >
      <Text variant="title">Your trip</Text>
      {nothingPlaced ? (
        <Text variant="warning">None of these items could be placed in this store.</Text>
      ) : (
        <Text variant="muted">
          {plan.stops.length} {plan.stops.length === 1 ? 'stop' : 'stops'} · about{' '}
          {plan.estimatedMinutes} minutes
        </Text>
      )}
      {plan.stops.map((s) => (
        <Text key={s.nodeId}>
          {s.aisleLabel}: {s.items.map((i) => i.displayName).join(', ')}
        </Text>
      ))}
      {plan.unknownItems.length > 0 ? (
        <Text variant="warning">
          Location unknown: {plan.unknownItems.map((i) => i.displayName).join(', ')}
        </Text>
      ) : null}
      {note ? <Text variant="muted">{note}</Text> : null}
    </Screen>
  );
}
