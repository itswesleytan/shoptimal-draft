import { Storage } from 'expo-sqlite/kv-store';

import { TRIP_STORAGE_KEY } from '@shoptimal/core';

/** Where the active trip is saved on the phone. Swappable so tests run without SQLite. */
export interface TripStorage {
  load(): Promise<string | null>;
  save(serialized: string): Promise<void>;
  clear(): Promise<void>;
}

/** SQLite-backed key-value store: durable across crashes and force-quits, unlike in-memory state. */
export const sqliteTripStorage: TripStorage = {
  load: () => Storage.getItem(TRIP_STORAGE_KEY),
  save: (serialized) => Storage.setItem(TRIP_STORAGE_KEY, serialized),
  clear: () => Storage.removeItem(TRIP_STORAGE_KEY),
};

export function memoryTripStorage(
  initial: string | null = null,
): TripStorage & { value: string | null } {
  const store = {
    value: initial,
    load: async () => store.value,
    save: async (s: string) => {
      store.value = s;
    },
    clear: async () => {
      store.value = null;
    },
  };
  return store;
}
