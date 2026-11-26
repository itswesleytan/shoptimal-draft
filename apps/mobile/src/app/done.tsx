import { router } from 'expo-router';
import { useState } from 'react';

import { remainingItems } from '@shoptimal/core';

import { Button } from '@/components/Button';
import { Screen } from '@/components/Screen';
import { Text } from '@/components/Text';
import { useTripSync } from '@/features/sync/TripSyncProvider';
import { useTrip } from '@/features/trip/TripProvider';

/**
 * Checkout (core flow step 8). Finishing keeps the trip log for upload first (F16), so
 * a trip finished with no connection still reaches the study database later (F11).
 */
export default function Done() {
  const { trip, discard, saveFailed } = useTrip();
  const { archive } = useTripSync();
  const [keepFailed, setKeepFailed] = useState(false);
  const left = trip ? remainingItems(trip) : [];

  const finish = async () => {
    if (trip) {
      try {
        await archive(trip);
      } catch {
        // Never clear a trip whose log couldn't be kept.
        setKeepFailed(true);
        return;
      }
    }
    setKeepFailed(false);
    // Only leave once the trip is really cleared; a double tap is ignored.
    if (await discard()) router.replace('/');
  };

  return (
    <Screen actions={<Button label="Finish" onPress={finish} />}>
      <Text variant="title">Head to checkout</Text>
      {left.length > 0 ? (
        <Text variant="muted">Not found: {left.map((i) => i.displayName).join(', ')}</Text>
      ) : null}
      {saveFailed || keepFailed ? (
        <Text variant="warning" accessibilityRole="alert">
          Could not finish. Please tap again.
        </Text>
      ) : null}
    </Screen>
  );
}
