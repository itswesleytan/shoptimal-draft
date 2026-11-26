import type { NodeId } from '../domain/types.ts';
import { walkingOrder } from '../trip/machine.ts';
import type { ItemOutcome, TripEvent, TripState } from '../trip/types.ts';
import { enqueue, type Outbox } from './outbox.ts';

/**
 * Trip log (F16): one row per item with its final outcome, built from the trip state.
 * The server rebuilds the same rows from the uploaded events, so either side can be
 * checked against the other.
 */
export interface TripLogRow {
  tripId: string;
  listItemId: string;
  itemId: string | null;
  nodeId: NodeId | null;
  stopIndex: number | null;
  outcome: ItemOutcome | 'not_reached' | 'location_unknown';
  at: string | null;
}

export function tripLogRows(state: TripState): TripLogRow[] {
  const rows: TripLogRow[] = walkingOrder(state.plan).map(({ item, cursor }) => {
    const o = state.outcomes[item.listItemId];
    return {
      tripId: state.tripId,
      listItemId: item.listItemId,
      itemId: item.itemId,
      nodeId: item.placement.kind === 'located' ? item.placement.nodeId : null,
      stopIndex: cursor.stopIndex,
      outcome: o?.outcome ?? 'not_reached',
      at: o?.at ?? null,
    };
  });
  for (const item of state.plan.unknownItems) {
    rows.push({
      tripId: state.tripId,
      listItemId: item.listItemId,
      itemId: item.itemId,
      nodeId: null,
      stopIndex: null,
      outcome: 'location_unknown',
      at: null,
    });
  }
  return rows;
}

export interface TripSummary {
  total: number;
  gotIt: number;
  cantFind: number;
  skipped: number;
  notReached: number;
  locationUnknown: number;
}

export function tripSummary(state: TripState): TripSummary {
  const s: TripSummary = {
    total: 0,
    gotIt: 0,
    cantFind: 0,
    skipped: 0,
    notReached: 0,
    locationUnknown: 0,
  };
  for (const r of tripLogRows(state)) {
    s.total++;
    if (r.outcome === 'got_it') s.gotIt++;
    else if (r.outcome === 'skipped') s.skipped++;
    else if (r.outcome === 'not_reached') s.notReached++;
    else if (r.outcome === 'location_unknown') s.locationUnknown++;
    else s.cantFind++;
  }
  return s;
}

/**
 * What the app does after every tap: queue the event and, for a "Can't find it" on a
 * located item, a report for the review queue (F14). Call with the state *before*
 * the event so the item being answered is known.
 */
export function enqueueTap(
  outbox: Outbox,
  before: TripState,
  event: TripEvent,
  nowMs: number,
): Outbox {
  let next = enqueue(outbox, before.tripId, { kind: 'trip_event', event }, nowMs);
  if (event.type === 'CANT_FIND' && before.status === 'in_progress') {
    const current = walkingOrder(before.plan)[before.history.length];
    if (current && event.choice !== 'skip') {
      const p = current.item.placement;
      next = enqueue(
        next,
        before.tripId,
        {
          kind: 'report',
          listItemId: current.item.listItemId,
          itemId: current.item.itemId,
          nodeId: p.kind === 'located' ? p.nodeId : null,
          choice: event.choice,
          at: event.at,
        },
        nowMs,
      );
    }
  }
  return next;
}
