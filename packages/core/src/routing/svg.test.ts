import { describe, expect, it } from 'vitest';
import { planRoute } from './route.ts';
import { renderRouteSvg } from './svg.ts';
import { gridStore } from './test-maps.ts';

const graph = gridStore(6);
const route = planRoute({ graph, entrance: 'entrance', checkout: 'checkout', stops: ['A4', 'A1'] });

describe('renderRouteSvg (F19, F13 mapping tool)', () => {
  it('produces one well-formed svg with an accessible title', () => {
    const svg = renderRouteSvg(graph, { title: 'Route for Aisle 1 and Aisle 4', route });
    expect(svg.startsWith('<svg ')).toBe(true);
    expect(svg.trimEnd().endsWith('</svg>')).toBe(true);
    expect(svg).toContain('role="img"');
    expect(svg).toContain('<title id="route-title">Route for Aisle 1 and Aisle 4</title>');
    expect(svg.match(/<svg /g)).toHaveLength(1);
  });

  it('draws every walkway and one arrowed segment per route step', () => {
    const svg = renderRouteSvg(graph, { title: 't', route });
    const walkways = svg.match(/<line [^>]*\/>/g) ?? [];
    const arrows = svg.match(/marker-end="url\(#arrow\)"/g) ?? [];
    expect(arrows).toHaveLength(route.path.length - 1);
    expect(walkways).toHaveLength(graph.edges.length + route.path.length - 1);
  });

  it('numbers stops in walking order and marks the current one (F19)', () => {
    const svg = renderRouteSvg(graph, {
      title: 't',
      route,
      current: 'A4',
      labels: { A1: 'Aisle 1', A4: 'Aisle 4' },
    });
    expect(route.order).toEqual(['A1', 'A4']);
    expect(svg.match(/aria-current="step"/g)).toHaveLength(1);
    expect(svg.indexOf('Aisle 1')).toBeLessThan(svg.indexOf('Aisle 4'));
    expect(svg).toMatch(/aria-current="step">\n<circle[^>]*fill="#b45309"/);
  });

  it('labels entrance and checkout when given', () => {
    const svg = renderRouteSvg(graph, {
      title: 't',
      route,
      entrance: 'entrance',
      checkout: 'checkout',
    });
    expect(svg).toContain('>Entrance<');
    expect(svg).toContain('>Checkout<');
  });

  it('escapes text so labels cannot break the markup', () => {
    const svg = renderRouteSvg(graph, {
      title: "Ben & Jerry's <aisle>",
      route,
      labels: { A1: 'Snacks & "chips"' },
    });
    expect(svg).toContain("Ben &amp; Jerry's &lt;aisle&gt;");
    expect(svg).toContain('Snacks &amp; &quot;chips&quot;');
    expect(svg).not.toContain('<aisle>');
  });

  it('keeps the map aspect ratio', () => {
    const svg = renderRouteSvg(graph, { title: 't', width: 400 });
    const [, w, h] = /viewBox="0 0 (\d+) (\d+)"/.exec(svg) ?? [];
    // gridStore(6): 21 m wide (-3..18), 20 m tall; 28 px padding each side.
    expect(Number(w)).toBe(400);
    expect(Number(h)).toBe(Math.round(20 * ((400 - 56) / 21) + 56));
  });

  it('renders a map with no route (mapping tool view)', () => {
    const svg = renderRouteSvg(graph, { title: 'Map only' });
    expect(svg).not.toContain('marker-end');
    expect(svg).not.toContain('<circle');
  });

  it('skips nodes missing from the map instead of throwing', () => {
    const svg = renderRouteSvg(graph, {
      title: 't',
      route: { order: ['ghost'], path: ['entrance', 'ghost'] },
    });
    expect(svg).not.toContain('<circle');
  });
});
