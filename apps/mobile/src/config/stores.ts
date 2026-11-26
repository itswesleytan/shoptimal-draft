/**
 * The two pilot stores (F1). `slug` is the app's own route key. `id` is the store's uuid in
 * the `stores` table, which plan-trip needs; it comes from the build's environment because
 * the real rows don't exist until the maps are surveyed. Store ids are not secrets.
 * Expo inlines EXPO_PUBLIC_ variables only when written out literally like this.
 */
export const PILOT_STORES = [
  {
    slug: 'hannaford-west-lebanon',
    name: 'Hannaford',
    area: 'West Lebanon',
    id: process.env.EXPO_PUBLIC_STORE_ID_HANNAFORD_WEST_LEBANON,
  },
  {
    slug: 'hanover-coop',
    name: 'Hanover Co-op',
    area: 'Hanover',
    id: process.env.EXPO_PUBLIC_STORE_ID_HANOVER_COOP,
  },
] as const;

export type PilotStoreSlug = (typeof PILOT_STORES)[number]['slug'];

export function pilotStore(slug: string | undefined) {
  return PILOT_STORES.find((s) => s.slug === slug);
}
