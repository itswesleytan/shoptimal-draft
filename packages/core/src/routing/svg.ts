import type { NodeId } from '../domain/types.ts';
import type { RouteResult, StoreGraph } from './types.ts';

export interface RouteSvgOptions {
  /** Accessible name, read by screen readers and shown as the tooltip. */
  title: string;
  route?: Pick<RouteResult, 'order' | 'path'>;
  entrance?: NodeId;
  checkout?: NodeId;
  /** The stop the shopper is on; drawn filled (F19). */
  current?: NodeId;
  /** Text beside each stop, e.g. aisle labels. Defaults to the 1-based visiting number. */
  labels?: Readonly<Record<NodeId, string>>;
  /** Rendered width in px; height follows the map's aspect ratio. */
  width?: number;
  colors?: Partial<RouteSvgColors>;
}

export interface RouteSvgColors {
  background: string;
  walkway: string;
  route: string;
  stop: string;
  current: string;
  text: string;
}

/** High-contrast defaults (each foreground passes 4.5:1 on the white background). */
export const DEFAULT_ROUTE_SVG_COLORS: RouteSvgColors = {
  background: '#ffffff',
  walkway: '#c4c8cf',
  route: '#1d4ed8',
  stop: '#1f2937',
  current: '#b45309',
  text: '#111827',
};

const PAD = 28;

/**
 * Store map as a standalone SVG string: walkways, the walked route with arrows, numbered
 * stops, entrance and checkout. Platform-free so the mapping tool (web), printed route
 * sheets for test walks, and the app's map view (react-native-svg `SvgXml`) can share it.
 * Map coordinates are metres; y grows downward, as on screen.
 */
export function renderRouteSvg(graph: StoreGraph, opts: RouteSvgOptions): string {
  const colors = { ...DEFAULT_ROUTE_SVG_COLORS, ...opts.colors };
  const width = opts.width ?? 600;
  const pos = new Map(graph.nodes.map((n) => [n.id, n] as const));

  const xs = graph.nodes.map((n) => n.x);
  const ys = graph.nodes.map((n) => n.y);
  const minX = xs.length ? Math.min(...xs) : 0;
  const minY = ys.length ? Math.min(...ys) : 0;
  const spanX = Math.max((xs.length ? Math.max(...xs) : 0) - minX, 1);
  const spanY = Math.max((ys.length ? Math.max(...ys) : 0) - minY, 1);
  const scale = (width - 2 * PAD) / spanX;
  const height = Math.round(spanY * scale + 2 * PAD);
  const px = (id: NodeId): [number, number] | null => {
    const n = pos.get(id);
    return n ? [round(PAD + (n.x - minX) * scale), round(PAD + (n.y - minY) * scale)] : null;
  };

  const out: string[] = [];
  out.push(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="img" aria-labelledby="route-title">`,
    `<title id="route-title">${esc(opts.title)}</title>`,
    `<defs><marker id="arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="${colors.route}"/></marker></defs>`,
    `<rect width="100%" height="100%" fill="${colors.background}"/>`,
  );

  out.push(`<g stroke="${colors.walkway}" stroke-width="6" stroke-linecap="round">`);
  for (const e of graph.edges) {
    const a = px(e.from);
    const b = px(e.to);
    if (a && b) out.push(`<line x1="${a[0]}" y1="${a[1]}" x2="${b[0]}" y2="${b[1]}"/>`);
  }
  out.push('</g>');

  const route = opts.route;
  if (route && route.path.length > 1) {
    // One segment per step so every step gets its own direction arrow.
    out.push(`<g stroke="${colors.route}" stroke-width="3" fill="none" stroke-linecap="round">`);
    for (let i = 1; i < route.path.length; i++) {
      const a = px(route.path[i - 1] ?? '');
      const b = px(route.path[i] ?? '');
      if (a && b && (a[0] !== b[0] || a[1] !== b[1])) {
        out.push(
          `<line x1="${a[0]}" y1="${a[1]}" x2="${b[0]}" y2="${b[1]}" marker-end="url(#arrow)"/>`,
        );
      }
    }
    out.push('</g>');
  }

  const marker = (id: NodeId | undefined, text: string) => {
    const p = id === undefined ? null : px(id);
    if (!p) return;
    out.push(
      `<rect x="${p[0] - 7}" y="${p[1] - 7}" width="14" height="14" fill="${colors.text}"/>`,
      `<text x="${p[0]}" y="${p[1] + 22}" font-size="12" font-family="system-ui, sans-serif" text-anchor="middle" fill="${colors.text}">${esc(text)}</text>`,
    );
  };
  marker(opts.entrance, 'Entrance');
  marker(opts.checkout, 'Checkout');

  route?.order.forEach((id, i) => {
    const p = px(id);
    if (!p) return;
    const isCurrent = id === opts.current;
    const label = opts.labels?.[id] ?? String(i + 1);
    out.push(
      `<g${isCurrent ? ' aria-current="step"' : ''}>`,
      `<circle cx="${p[0]}" cy="${p[1]}" r="11" fill="${isCurrent ? colors.current : colors.background}" stroke="${isCurrent ? colors.current : colors.stop}" stroke-width="3"/>`,
      `<text x="${p[0]}" y="${p[1] + 4}" font-size="11" font-weight="700" font-family="system-ui, sans-serif" text-anchor="middle" fill="${isCurrent ? colors.background : colors.text}">${i + 1}</text>`,
      label !== String(i + 1)
        ? `<text x="${p[0] + 16}" y="${p[1] + 4}" font-size="12" font-family="system-ui, sans-serif" fill="${colors.text}">${esc(label)}</text>`
        : '',
      '</g>',
    );
  });

  out.push('</svg>');
  return out.filter(Boolean).join('\n');
}

function round(n: number): number {
  return Math.round(n * 10) / 10;
}

function esc(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
