import {
  confidenceScore,
  DEFAULT_CONFIDENCE_POLICY,
  MATCH_EVIDENCE_AFTER_REPORT,
  shouldShowUnknown,
  type ConfidenceEvidence,
  type ConfidencePolicy,
} from '../confidence/score.ts';
import type { Placement } from '../domain/types.ts';
import type { AisleVerification, ItemPlacementRecord, StoreCategory } from './types.ts';

/** Aisle-check evidence (30% of the score) for each way an aisle can be verified. */
export const AISLE_CHECK_EVIDENCE: Record<AisleVerification, number> = {
  double_checked: 100,
  single_check: 60,
  shopper_note: 40,
  none: 0,
};

/** Freshness (20% of the score): full for this many days after a check, then linear to 0. */
export const FRESH_DAYS = 30;
export const STALE_DAYS = 180;

const DAY_MS = 86_400_000;

export function freshnessEvidence(lastVerifiedAt: string, now: Date): number {
  const ageDays = (now.getTime() - new Date(lastVerifiedAt).getTime()) / DAY_MS;
  if (!Number.isFinite(ageDays)) return 0;
  if (ageDays <= FRESH_DAYS) return 100;
  if (ageDays >= STALE_DAYS) return 0;
  return Math.round((100 * (STALE_DAYS - ageDays)) / (STALE_DAYS - FRESH_DAYS));
}

export interface PlacementInput {
  matchEvidence: number;
  record: ItemPlacementRecord;
  now: Date;
  policy?: ConfidencePolicy;
}

export function evidenceFor({ matchEvidence, record, now }: PlacementInput): ConfidenceEvidence {
  const match =
    record.confirmedReports > 0
      ? Math.min(matchEvidence, MATCH_EVIDENCE_AFTER_REPORT)
      : matchEvidence;
  return {
    match,
    aisleCheck: AISLE_CHECK_EVIDENCE[record.verification],
    freshness: freshnessEvidence(record.lastVerifiedAt, now),
  };
}

/** Catalog item with a placement on this map version → located or unknown (Goal 2). */
export function resolvePlacement(input: PlacementInput): Placement {
  const { record, policy = DEFAULT_CONFIDENCE_POLICY } = input;
  if (record.verification === 'none') return { kind: 'unknown', reason: 'no_verified_aisle' };
  const confidence = confidenceScore(evidenceFor(input));
  if (shouldShowUnknown(confidence, policy)) return { kind: 'unknown', reason: 'low_confidence' };
  return {
    kind: 'located',
    nodeId: record.nodeId,
    aisleLabel: record.aisleLabel,
    section: record.section,
    confidence,
    flagged: record.confirmedReports > 0,
  };
}

/**
 * Model matched only a category. The category's aisle was set during the map build,
 * so treat it as single-checked and as fresh as the map version.
 */
export function resolveCategoryPlacement(
  category: StoreCategory,
  matchEvidence: number,
  mapPublishedAt: string,
  now: Date,
  policy: ConfidencePolicy = DEFAULT_CONFIDENCE_POLICY,
): Placement {
  if (!category.nodeId || !category.aisleLabel)
    return { kind: 'unknown', reason: 'no_verified_aisle' };
  return resolvePlacement({
    matchEvidence,
    now,
    policy,
    record: {
      itemId: `category:${category.id}`,
      nodeId: category.nodeId,
      aisleLabel: category.aisleLabel,
      section: null,
      verification: 'single_check',
      lastVerifiedAt: mapPublishedAt,
      confirmedReports: 0,
    },
  });
}
