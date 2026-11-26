import { expect, jest } from '@jest/globals';
import { render, screen, waitFor } from '@testing-library/react-native';
import type { ReactElement } from 'react';

import { serializeTrip, type TripState } from '@shoptimal/core';

import { TripSyncer } from '@/features/sync/TripSyncer';
import { TripSyncProvider } from '@/features/sync/TripSyncProvider';
import { memoryUploadStore } from '@/features/sync/uploadStore';
import { TripProvider } from '@/features/trip/TripProvider';
import { memoryTripStorage, type TripStorage } from '@/features/trip/tripStorage';

/** Test-only. Storage whose save can be made to fail, to exercise the "not saved" path (F10). */
export function controllableStorage(initial: TripState | null = null) {
  const base = memoryTripStorage(initial ? serializeTrip(initial) : null);
  const save = jest.fn<TripStorage['save']>(base.save);
  const clear = jest.fn<TripStorage['clear']>(base.clear);
  const storage = { ...base, save, clear };
  return { storage, base, save, clear };
}

/**
 * Renders a screen inside the real TripProvider and TripSyncProvider and waits for the
 * saved trip to load. The default syncer has no backend, so nothing uploads.
 */
export async function renderWithTrip(
  ui: ReactElement,
  storage: TripStorage,
  syncer: TripSyncer = new TripSyncer(null, memoryUploadStore()),
) {
  const result = await render(
    <TripProvider storage={storage} now={() => '2027-01-01T00:00:00.000Z'}>
      <TripSyncProvider syncer={syncer}>{ui}</TripSyncProvider>
    </TripProvider>,
  );
  // The provider renders nothing useful until the saved trip has loaded.
  await waitFor(() => expect(screen.toJSON()).not.toBeNull());
  return result;
}
