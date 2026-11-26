import type { StoreGraph } from './types.ts';

/** Synthetic store maps for routing tests. Not real store data. */

/**
 * A grid store: `aisles` vertical aisles, each with a front and back junction.
 * Front and back walkways run across. Aisle i is node `A{i}` at mid-aisle.
 */
export function gridStore(aisles: number, aisleLen = 20, spacing = 3): StoreGraph {
  const nodes: Array<{ id: string; x: number; y: number }> = [
    { id: 'entrance', x: -spacing, y: 0 },
    { id: 'checkout', x: aisles * spacing, y: 0 },
  ];
  const edges: Array<{ from: string; to: string; distanceM: number }> = [];
  for (let i = 0; i < aisles; i++) {
    const x = i * spacing;
    nodes.push(
      { id: `F${i}`, x, y: 0 },
      { id: `B${i}`, x, y: aisleLen },
      { id: `A${i}`, x, y: aisleLen / 2 },
    );
    edges.push(
      { from: `F${i}`, to: `A${i}`, distanceM: aisleLen / 2 },
      { from: `A${i}`, to: `B${i}`, distanceM: aisleLen / 2 },
    );
    if (i > 0) {
      edges.push(
        { from: `F${i - 1}`, to: `F${i}`, distanceM: spacing },
        { from: `B${i - 1}`, to: `B${i}`, distanceM: spacing },
      );
    }
  }
  edges.push(
    { from: 'entrance', to: 'F0', distanceM: spacing },
    { from: `F${aisles - 1}`, to: 'checkout', distanceM: spacing },
  );
  return { nodes, edges };
}

/** Seeded PRNG so random tests are reproducible. */
export function rng(seed: number) {
  return () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 2 ** 32;
  };
}

export function pick<T>(xs: readonly T[], rand: () => number): T {
  const v = xs[Math.floor(rand() * xs.length)];
  if (v === undefined) throw new Error('pick from empty list');
  return v;
}

export function randomGraph(nodeCount: number, rand: () => number): StoreGraph {
  const nodes = Array.from({ length: nodeCount }, (_, i) => ({
    id: `n${i}`,
    x: rand() * 50,
    y: rand() * 50,
  }));
  const edges: Array<{ from: string; to: string; distanceM: number }> = [];
  // Spanning chain keeps it connected, plus random shortcuts.
  for (let i = 1; i < nodeCount; i++)
    edges.push({ from: `n${i - 1}`, to: `n${i}`, distanceM: 1 + rand() * 20 });
  for (let k = 0; k < nodeCount; k++) {
    const a = Math.floor(rand() * nodeCount);
    const b = Math.floor(rand() * nodeCount);
    if (a !== b) edges.push({ from: `n${a}`, to: `n${b}`, distanceM: 1 + rand() * 20 });
  }
  return { nodes, edges };
}
