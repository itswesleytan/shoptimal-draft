import { describe, expect, it } from 'vitest';
import {
  applyConfirmedReport,
  confidenceScore,
  DEFAULT_CONFIDENCE_POLICY,
  shouldShowUnknown,
} from './score.ts';

const full = { match: 100, aisleCheck: 100, freshness: 100 };

describe('confidenceScore (F15)', () => {
  it('is 100 with full evidence', () => {
    expect(confidenceScore(full)).toBe(100);
  });

  it('weights match 50 / aisle check 30 / freshness 20', () => {
    expect(confidenceScore({ match: 100, aisleCheck: 0, freshness: 0 })).toBe(50);
    expect(confidenceScore({ match: 0, aisleCheck: 100, freshness: 0 })).toBe(30);
    expect(confidenceScore({ match: 0, aisleCheck: 0, freshness: 100 })).toBe(20);
  });

  it('clamps out-of-range evidence', () => {
    expect(confidenceScore({ match: 150, aisleCheck: -10, freshness: 100 })).toBe(70);
  });
});

describe('confirmed "Can\'t find it" report', () => {
  it('drops a fully confident item from 100 to 65 (PRD example)', () => {
    expect(confidenceScore(applyConfirmedReport(full))).toBe(65);
  });

  it('never raises match evidence', () => {
    expect(applyConfirmedReport({ ...full, match: 10 }).match).toBe(10);
  });

  it('a flagged item (65) still shows its aisle under the default policy', () => {
    expect(shouldShowUnknown(65)).toBe(false);
    expect(DEFAULT_CONFIDENCE_POLICY.unknownBelow).toBeLessThanOrEqual(65);
  });
});
