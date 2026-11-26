import type { CatalogItem, ItemPlacementRecord, StoreCategory } from '../matching/types.ts';

/** A tiny fake store catalog for tests and mock-data mode. */

export const FIXTURE_NOW = new Date('2027-01-15T12:00:00Z');
const recent = '2027-01-05T12:00:00Z';

export const fixtureCategories: StoreCategory[] = [
  { id: 'produce', label: 'Fresh fruit and vegetables', nodeId: 'a1', aisleLabel: 'Aisle 1' },
  { id: 'canned', label: 'Canned goods and beans', nodeId: 'a4', aisleLabel: 'Aisle 4' },
  { id: 'spices', label: 'Spices and seasonings', nodeId: 'a5', aisleLabel: 'Aisle 5' },
  { id: 'dairy', label: 'Milk, cheese, yogurt and eggs', nodeId: 'a7', aisleLabel: 'Aisle 7' },
  { id: 'seasonal', label: 'Seasonal display', nodeId: null, aisleLabel: null },
];

export const fixtureCatalog: CatalogItem[] = [
  { id: 'banana', name: 'Bananas', altNames: [], categoryId: 'produce', hint: 'Near the entrance' },
  { id: 'apple', name: 'Apples', altNames: ['Gala apples'], categoryId: 'produce', hint: null },
  {
    id: 'chickpea',
    name: 'Chickpeas',
    altNames: ['Garbanzo beans'],
    categoryId: 'canned',
    hint: 'Bottom shelf',
  },
  {
    id: 'tomato',
    name: 'Canned tomatoes',
    altNames: ['Diced tomatoes'],
    categoryId: 'canned',
    hint: null,
  },
  {
    id: 'milk',
    name: 'Milk',
    altNames: ['2% milk', 'Whole milk'],
    categoryId: 'dairy',
    hint: null,
  },
  { id: 'egg', name: 'Eggs', altNames: [], categoryId: 'dairy', hint: null },
  { id: 'yogurt', name: 'Greek yogurt', altNames: [], categoryId: 'dairy', hint: null },
  { id: 'pb', name: 'Peanut butter', altNames: [], categoryId: null, hint: null },
  { id: 'cereal', name: 'Cereal', altNames: [], categoryId: null, hint: null },
];

const rec = (
  itemId: string,
  nodeId: string,
  aisleLabel: string,
  over: Partial<ItemPlacementRecord> = {},
): ItemPlacementRecord => ({
  itemId,
  nodeId,
  aisleLabel,
  section: null,
  verification: 'double_checked',
  lastVerifiedAt: recent,
  confirmedReports: 0,
  ...over,
});

export const fixturePlacements: ItemPlacementRecord[] = [
  rec('banana', 'a1', 'Aisle 1'),
  rec('apple', 'a1', 'Aisle 1'),
  rec('chickpea', 'a4', 'Aisle 4', { section: 'Beans' }),
  rec('tomato', 'a4', 'Aisle 4'),
  rec('milk', 'a7', 'Aisle 7'),
  rec('egg', 'a7', 'Aisle 7', { confirmedReports: 1 }),
  rec('yogurt', 'a7', 'Aisle 7'),
  rec('pb', 'a3', 'Aisle 3'),
  rec('cereal', 'a3', 'Aisle 3', { verification: 'none' }),
];

/**
 * Fixture store map: a front corridor f1..f7 (5 m apart) from the entrance to the
 * checkout, with aisle a<i> 10 m in from f<i>. Aisle 5 can't be reached from aisle 4
 * except through the corridor, so walking order follows aisle number.
 */
export function fixtureMap(): import('../planning/plan.ts').StoreMapSnapshot {
  const nodes = [
    { id: 'entrance', x: 0, y: 0 },
    { id: 'checkout', x: 40, y: 0 },
  ];
  const edges: Array<{ from: string; to: string; distanceM: number }> = [];
  for (let i = 1; i <= 7; i++) {
    nodes.push({ id: `f${i}`, x: 5 * i, y: 0 }, { id: `a${i}`, x: 5 * i, y: 10 });
    edges.push({ from: i === 1 ? 'entrance' : `f${i - 1}`, to: `f${i}`, distanceM: 5 });
    edges.push({ from: `f${i}`, to: `a${i}`, distanceM: 10 });
  }
  edges.push({ from: 'f7', to: 'checkout', distanceM: 5 });
  return {
    storeId: 'store-fixture',
    mapVersionId: 'map-v1',
    publishedAt: '2027-01-10T00:00:00Z',
    graph: { nodes, edges },
    entrance: 'entrance',
    checkout: 'checkout',
  };
}

/** The fixture store as the `planning_snapshot` SQL function would return it. */
export function fixtureSnapshot(): import('../server/snapshot.ts').PlanningSnapshot {
  const map = fixtureMap();
  return {
    storeId: '11111111-1111-4111-8111-111111111111',
    mapVersionId: map.mapVersionId,
    publishedAt: map.publishedAt,
    entrance: map.entrance,
    checkout: map.checkout,
    nodes: map.graph.nodes.map((n) => ({
      ...n,
      kind:
        n.id === 'entrance'
          ? 'entrance'
          : n.id === 'checkout'
            ? 'checkout'
            : n.id.startsWith('a')
              ? 'aisle'
              : 'junction',
      label: n.id.startsWith('a') ? `Aisle ${n.id.slice(1)}` : n.id,
    })),
    edges: [...map.graph.edges],
    items: fixtureCatalog,
    placements: fixturePlacements,
    categories: fixtureCategories,
  };
}
