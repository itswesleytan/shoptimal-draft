import { Storage } from 'expo-sqlite/kv-store';

/**
 * Upload progress per trip, saved on the phone. `accepted` is how many of the trip's
 * outbox entries the server has stored. `trip` (a serialized TripState) is kept only for
 * trips the shopper already finished and cleared, so their log can still upload later.
 */
export type Uploads = Record<string, { accepted: number; trip?: string }>;

export interface UploadStore {
  load(): Promise<Uploads>;
  save(uploads: Uploads): Promise<void>;
}

export const UPLOADS_STORAGE_KEY = 'shoptimal.uploads';

function parse(raw: string | null): Uploads {
  if (!raw) return {};
  try {
    const v: unknown = JSON.parse(raw);
    return v && typeof v === 'object' && !Array.isArray(v) ? (v as Uploads) : {};
  } catch {
    // A corrupt record only means re-sending, which the server ignores (idempotent).
    return {};
  }
}

export const sqliteUploadStore: UploadStore = {
  load: async () => parse(await Storage.getItem(UPLOADS_STORAGE_KEY)),
  save: (u) => Storage.setItem(UPLOADS_STORAGE_KEY, JSON.stringify(u)),
};

export function memoryUploadStore(initial: Uploads = {}): UploadStore & { value: Uploads } {
  const store = {
    value: initial,
    load: async () => structuredClone(store.value),
    save: async (u: Uploads) => {
      store.value = structuredClone(u);
    },
  };
  return store;
}
