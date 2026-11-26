import type { ResolvedItem, TripPlan } from '../domain/types.ts';
import type {
  CantFindChoice,
  CurrentStep,
  ItemOutcome,
  TripCursor,
  TripEvent,
  TripProgress,
  TripState,
} from './types.ts';

/**
 * Pure trip reducer: (state, event) -> next state. No I/O. The app persists the
 * result before rendering it, which is what makes resume (R4) reliable.
 */

const CHOICE_OUTCOME: Record<CantFindChoice, ItemOutcome> = {
  help_card: 'cant_find_help_card',
  report_empty: 'cant_find_reported_empty',
  skip: 'skipped',
};

/** Items in walking order, with the cursor of each. */
export function walkingOrder(plan: TripPlan): Array<{ item: ResolvedItem; cursor: TripCursor }> {
  const out: Array<{ item: ResolvedItem; cursor: TripCursor }> = [];
  plan.stops.forEach((stop, stopIndex) =>
    stop.items.forEach((item, itemIndex) => out.push({ item, cursor: { stopIndex, itemIndex } })),
  );
  return out;
}

function cursorAt(plan: TripPlan, position: number): TripCursor {
  const order = walkingOrder(plan);
  // Past the end: park the cursor one past the last stop.
  return order[position]?.cursor ?? { stopIndex: plan.stops.length, itemIndex: 0 };
}

export function startTrip(tripId: string, plan: TripPlan): TripState {
  const total = walkingOrder(plan).length;
  return {
    schemaVersion: 1,
    tripId,
    plan,
    cursor: cursorAt(plan, 0),
    outcomes: {},
    history: [],
    log: [],
    status: total === 0 ? 'finished' : 'in_progress',
    endedEarly: false,
  };
}

export function tripReducer(state: TripState, event: TripEvent): TripState {
  const order = walkingOrder(state.plan);

  switch (event.type) {
    case 'GOT_IT':
    case 'CANT_FIND': {
      if (state.status === 'finished') return state;
      const current = order[state.history.length];
      if (!current) return state;
      const outcome = event.type === 'GOT_IT' ? 'got_it' : CHOICE_OUTCOME[event.choice];
      const history = [...state.history, event];
      return {
        ...state,
        history,
        log: [...state.log, event],
        outcomes: { ...state.outcomes, [current.item.listItemId]: { outcome, at: event.at } },
        cursor: cursorAt(state.plan, history.length),
        status: history.length >= order.length ? 'finished' : 'in_progress',
      };
    }

    case 'UNDO': {
      // Undoing "end early" resumes the trip where it was.
      if (state.endedEarly) {
        return {
          ...state,
          log: [...state.log, event],
          status: 'in_progress',
          endedEarly: false,
        };
      }
      if (state.history.length === 0) return state;
      const history = state.history.slice(0, -1);
      const undone = order[history.length];
      const outcomes = Object.fromEntries(
        Object.entries(state.outcomes).filter(([id]) => id !== undone?.item.listItemId),
      );
      return {
        ...state,
        history,
        log: [...state.log, event],
        outcomes,
        cursor: cursorAt(state.plan, history.length),
        status: 'in_progress',
      };
    }

    case 'END_EARLY': {
      if (state.status === 'finished') return state;
      return { ...state, log: [...state.log, event], status: 'finished', endedEarly: true };
    }
  }
}

// ---- selectors -------------------------------------------------------------

export function currentStep(state: TripState): CurrentStep | null {
  if (state.status === 'finished') return null;
  const { stopIndex, itemIndex } = state.cursor;
  const stop = state.plan.stops[stopIndex];
  const item = stop?.items[itemIndex];
  if (!stop || !item) return null;
  return { stop, item, itemNumberInStop: itemIndex + 1 };
}

export function tripProgress(state: TripState): TripProgress {
  const total = walkingOrder(state.plan).length;
  const stopCount = state.plan.stops.length;
  return {
    answered: state.history.length,
    total,
    stopNumber: Math.min(state.cursor.stopIndex + 1, stopCount),
    stopCount,
  };
}

/** Items not yet answered, in walking order, followed by the "location unknown" items. */
export function remainingItems(state: TripState): ResolvedItem[] {
  const pending = walkingOrder(state.plan)
    .map((o) => o.item)
    .filter((item) => !state.outcomes[item.listItemId]);
  return [...pending, ...state.plan.unknownItems];
}

/** True when the last applied event can be undone. */
export function canUndo(state: TripState): boolean {
  return state.endedEarly || state.history.length > 0;
}
