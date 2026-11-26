import type { Confidence } from '../domain/types.ts';

/**
 * F15 confidence rule: match 50%, aisle check 30%, freshness 20%.
 * Each component is evidence on a 0–100 scale.
 */
export interface ConfidenceEvidence {
  match: number;
  aisleCheck: number;
  freshness: number;
}

export const CONFIDENCE_WEIGHTS = { match: 0.5, aisleCheck: 0.3, freshness: 0.2 } as const;

/** Match evidence after a shopper's confirmed "Can't find it" (100 -> 65 overall). */
export const MATCH_EVIDENCE_AFTER_REPORT = 30;

export interface ConfidencePolicy {
  /**
   * Below this score the app shows "location unknown" instead of an aisle (Goal 2, R1b).
   * TEAM DECISION PENDING (open question 3). Must stay below 65 because a flagged item
   * still shows its aisle, per the PRD.
   */
  unknownBelow: Confidence;
}

export const DEFAULT_CONFIDENCE_POLICY: ConfidencePolicy = { unknownBelow: 50 };

const clamp = (n: number) => Math.min(100, Math.max(0, n));

export function confidenceScore(e: ConfidenceEvidence): Confidence {
  const w = CONFIDENCE_WEIGHTS;
  return Math.round(
    w.match * clamp(e.match) +
      w.aisleCheck * clamp(e.aisleCheck) +
      w.freshness * clamp(e.freshness),
  );
}

export function applyConfirmedReport(e: ConfidenceEvidence): ConfidenceEvidence {
  return { ...e, match: Math.min(e.match, MATCH_EVIDENCE_AFTER_REPORT) };
}

export function shouldShowUnknown(
  score: Confidence,
  policy: ConfidencePolicy = DEFAULT_CONFIDENCE_POLICY,
): boolean {
  return score < policy.unknownBelow;
}
