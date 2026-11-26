import type { ResolvedItem, Stop, TripPlan } from '../domain/types.ts';

/** Small builders for tests and for the app's mock-data mode. Not for production data. */

export function located(
  listItemId: string,
  name: string,
  nodeId: string,
  aisleLabel: string,
): ResolvedItem {
  return {
    listItemId,
    displayName: name,
    altNames: [],
    hint: null,
    itemId: `item-${listItemId}`,
    placement: {
      kind: 'located',
      nodeId,
      aisleLabel,
      section: null,
      confidence: 90,
      flagged: false,
    },
  };
}

export function unknown(listItemId: string, name: string): ResolvedItem {
  return {
    listItemId,
    displayName: name,
    altNames: [],
    hint: null,
    itemId: null,
    placement: { kind: 'unknown', reason: 'no_match' },
  };
}

export function stop(nodeId: string, aisleLabel: string, names: string[], idPrefix = nodeId): Stop {
  return {
    nodeId,
    aisleLabel,
    items: names.map((n, i) => located(`${idPrefix}-${i}`, n, nodeId, aisleLabel)),
    confidence: 90,
  };
}

/** Three stops, five items, one unknown: aisle 1 (2 items), aisle 4 (1), aisle 7 (2). */
export function samplePlan(): TripPlan {
  return {
    storeId: 'store-fixture',
    mapVersionId: 'map-v1',
    stops: [
      stop('a1', 'Aisle 1', ['Bananas', 'Apples']),
      stop('a4', 'Aisle 4', ['Chickpeas']),
      stop('a7', 'Aisle 7', ['Milk', 'Eggs']),
    ],
    unknownItems: [unknown('u-0', 'Za’atar')],
    estimatedMinutes: 12,
  };
}

/** The fixture store's catalog and planning snapshot, for server-contract tests in the app. */
export * from './catalog.ts';
