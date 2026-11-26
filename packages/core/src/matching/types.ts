import type { CategoryId, ItemId, NodeId } from '../domain/types.ts';

/** One product in a store's catalog (R2: at least 300 per store, verified aisle). */
export interface CatalogItem {
  id: ItemId;
  name: string;
  /** Other names the shelf or shopper may use (F17), e.g. "garbanzo beans". */
  altNames: string[];
  categoryId: CategoryId | null;
  hint: string | null;
}

/** How an item's aisle was checked. Feeds the aisle-check part of the confidence score. */
export type AisleVerification = 'double_checked' | 'single_check' | 'shopper_note' | 'none';

/** Where an item sits on one map version. */
export interface ItemPlacementRecord {
  itemId: ItemId;
  nodeId: NodeId;
  aisleLabel: string;
  section: string | null;
  verification: AisleVerification;
  /** ISO timestamp of the last check in the store. */
  lastVerifiedAt: string;
  /** Number of confirmed "Can't find it" reports since the last check. */
  confirmedReports: number;
}

/** A store's frozen category list (Phase 0). A category points at the aisle it lives in. */
export interface StoreCategory {
  id: CategoryId;
  label: string;
  nodeId: NodeId | null;
  aisleLabel: string | null;
}

export type MatchSource = 'exact' | 'alias' | 'fuzzy' | 'model' | 'cache';

export type MatchResult =
  | { kind: 'item'; itemId: ItemId; source: MatchSource; /** 0–100 */ evidence: number }
  | { kind: 'category'; categoryId: CategoryId; source: 'model' | 'cache'; evidence: number }
  | { kind: 'none'; reason: 'no_match' | 'model_unavailable' };
