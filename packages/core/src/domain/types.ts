/**
 * Domain vocabulary shared by every subsystem. Mirrors the database tables in
 * supabase/migrations; keep the two in step (generated row types live in src/db).
 */

export type StoreId = string;
export type ItemId = string;
export type CategoryId = string;
/** A walkable point on a store map: an aisle, the entrance, a checkout or a junction. */
export type NodeId = string;
export type MapVersionId = string;

/** Confidence on a 0–100 scale. */
export type Confidence = number;

/** Where an item lives, or an honest admission that we don't know (Goal 2, F4). */
export type Placement =
  | {
      kind: 'located';
      nodeId: NodeId;
      aisleLabel: string;
      section: string | null;
      confidence: Confidence;
      /** Open "Can't find it" flag: show the aisle with a "may have moved" note (PRD §AI dependencies). */
      flagged: boolean;
    }
  | {
      kind: 'unknown';
      reason: 'no_match' | 'no_verified_aisle' | 'low_confidence' | 'model_unavailable';
    };

export interface ListItem {
  /** Client-generated id so offline edits merge cleanly. */
  id: string;
  rawText: string;
}

export interface ResolvedItem {
  listItemId: string;
  displayName: string;
  /** Other names the shelf may use, e.g. "garbanzo beans" for "chickpeas" (F17). */
  altNames: string[];
  hint: string | null;
  itemId: ItemId | null;
  placement: Placement;
}

/** Items in the same aisle form one stop (core flow step 3). */
export interface Stop {
  nodeId: NodeId;
  aisleLabel: string;
  items: ResolvedItem[];
  /** Lowest item confidence in the stop. */
  confidence: Confidence;
}

export interface TripPlan {
  storeId: StoreId;
  /** A trip in progress keeps the map version it started on (F14). */
  mapVersionId: MapVersionId;
  stops: Stop[];
  /** Items shown as "location unknown"; they stay on the list. */
  unknownItems: ResolvedItem[];
  estimatedMinutes: number;
}
