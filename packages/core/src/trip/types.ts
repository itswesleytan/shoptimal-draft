import type { ResolvedItem, Stop, TripPlan } from '../domain/types.ts';

/** Where the shopper is: one item on one stop's screen. */
export interface TripCursor {
  stopIndex: number;
  itemIndex: number;
}

export type ItemOutcome = 'got_it' | 'cant_find_help_card' | 'cant_find_reported_empty' | 'skipped';

export type CantFindChoice = 'help_card' | 'report_empty' | 'skip';

/**
 * Every in-store tap. GOT_IT and CANT_FIND advance the trip by one item (F8); UNDO
 * reverses the last one (F9); END_EARLY lets the shopper stop and go to checkout.
 */
export type TripEvent =
  | { type: 'GOT_IT'; at: string }
  | { type: 'CANT_FIND'; choice: CantFindChoice; at: string }
  | { type: 'UNDO'; at: string }
  | { type: 'END_EARLY'; at: string };

export type AdvancingEvent = Extract<TripEvent, { type: 'GOT_IT' | 'CANT_FIND' }>;

/**
 * Everything needed to resume after a crash or call (F10). Serialisable to JSON;
 * persisted on the phone after every tap, before the next screen renders.
 * Bump `schemaVersion` on any shape change and add a migration in persist.ts.
 */
export interface TripState {
  schemaVersion: 1;
  tripId: string;
  plan: TripPlan;
  cursor: TripCursor;
  /** Keyed by ResolvedItem.listItemId. */
  outcomes: Record<string, { outcome: ItemOutcome; at: string }>;
  /**
   * Advancing events currently in effect, oldest first. Item k in walking order was
   * answered by history[k], so the cursor always sits at item `history.length`.
   * UNDO pops from here.
   */
  history: AdvancingEvent[];
  /** Every event received, including UNDO, in order. Uploaded as the trip log (F16). */
  log: TripEvent[];
  status: 'in_progress' | 'finished';
  /** True when the shopper ended before answering every item. */
  endedEarly: boolean;
}

export interface TripProgress {
  answered: number;
  total: number;
  stopNumber: number;
  stopCount: number;
}

export interface CurrentStep {
  stop: Stop;
  item: ResolvedItem;
  /** 1-based position of the item within its stop, for "2 of 3 in this aisle". */
  itemNumberInStop: number;
}
