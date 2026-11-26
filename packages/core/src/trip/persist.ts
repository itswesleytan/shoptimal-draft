import type { TripState } from './types.ts';

/**
 * Saved-trip format on the phone (F10). The app writes `serializeTrip(state)` after
 * every tap and calls `restoreTrip(saved)` at launch. A corrupt or unknown save
 * returns null so the app can fall back to the start screen rather than crash.
 */

export const TRIP_STORAGE_KEY = 'shoptimal.activeTrip';

export function serializeTrip(state: TripState): string {
  return JSON.stringify(state);
}

export function restoreTrip(saved: string | null | undefined): TripState | null {
  if (!saved) return null;
  let raw: unknown;
  try {
    raw = JSON.parse(saved);
  } catch {
    return null;
  }
  return isTripState(raw) ? raw : null;
}

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function isTripState(v: unknown): v is TripState {
  if (!isObject(v)) return false;
  if (v.schemaVersion !== 1) return false;
  if (typeof v.tripId !== 'string') return false;
  if (v.status !== 'in_progress' && v.status !== 'finished') return false;
  if (typeof v.endedEarly !== 'boolean') return false;
  if (!Array.isArray(v.history) || !Array.isArray(v.log) || !isObject(v.outcomes)) return false;
  const { cursor, plan } = v;
  if (
    !isObject(cursor) ||
    typeof cursor.stopIndex !== 'number' ||
    typeof cursor.itemIndex !== 'number'
  ) {
    return false;
  }
  if (!isObject(plan) || !Array.isArray(plan.stops) || !Array.isArray(plan.unknownItems))
    return false;
  if (typeof plan.storeId !== 'string' || typeof plan.mapVersionId !== 'string') return false;
  return true;
}
