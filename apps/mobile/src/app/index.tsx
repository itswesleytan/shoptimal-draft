import { Redirect, router } from 'expo-router';

import { Button } from '@/components/Button';
import { Screen } from '@/components/Screen';
import { Text } from '@/components/Text';
import { PILOT_STORES } from '@/config/stores';
import { useTrip } from '@/features/trip/TripProvider';

/** F1 store selection. Also the resume gate: an unfinished trip always reopens (F10). */
export default function StoreSelect() {
  const { trip } = useTrip();
  if (trip === undefined) return null; // still loading the saved trip
  if (trip && trip.status === 'in_progress') return <Redirect href="/trip" />;

  return (
    <Screen>
      <Text variant="title">Where are you shopping?</Text>
      {PILOT_STORES.map((s) => (
        <Button
          key={s.slug}
          label={`${s.name}, ${s.area}`}
          variant="secondary"
          onPress={() => router.push({ pathname: '/list', params: { store: s.slug } })}
        />
      ))}
    </Screen>
  );
}
