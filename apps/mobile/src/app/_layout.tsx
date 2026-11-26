import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { TripSyncProvider } from '@/features/sync/TripSyncProvider';
import { TripProvider } from '@/features/trip/TripProvider';

export default function RootLayout() {
  return (
    <SafeAreaProvider>
      <TripProvider>
        <TripSyncProvider>
          <StatusBar style="auto" />
          <Stack screenOptions={{ headerShown: false, gestureEnabled: false }} />
        </TripSyncProvider>
      </TripProvider>
    </SafeAreaProvider>
  );
}
