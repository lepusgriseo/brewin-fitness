// Pure scale/path math for the hand-built SVG charts. No DOM, no Obsidian — so
// the fiddly scaling logic is unit-tested and the DOM layer (charts.ts) stays thin.

export interface Box {
  width: number;
  height: number;
  margin: { top: number; right: number; bottom: number; left: number };
}

export interface Pt {
  x: number;
  y: number;
}

/** Inner plotting rectangle after margins. */
export function innerBox(box: Box): { x0: number; y0: number; x1: number; y1: number; w: number; h: number } {
  const x0 = box.margin.left;
  const y0 = box.margin.top;
  const x1 = box.width - box.margin.right;
  const y1 = box.height - box.margin.bottom;
  return { x0, y0, x1, y1, w: Math.max(0, x1 - x0), h: Math.max(0, y1 - y0) };
}

/** Round a domain outward to visually pleasant bounds. Handles flat/degenerate input. */
export function niceDomain(min: number, max: number): [number, number] {
  if (!isFinite(min) || !isFinite(max)) return [0, 1];
  if (min === max) {
    if (min === 0) return [0, 1];
    const pad = Math.abs(min) * 0.1 || 1;
    return [min - pad, max + pad];
  }
  const span = max - min;
  const step = niceStep(span / 4);
  const lo = Math.floor(min / step) * step;
  const hi = Math.ceil(max / step) * step;
  return [lo, hi];
}

function niceStep(raw: number): number {
  if (raw <= 0) return 1;
  const mag = Math.pow(10, Math.floor(Math.log10(raw)));
  const norm = raw / mag;
  const nice = norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 5 ? 5 : 10;
  return nice * mag;
}

/** Linear scale factory mapping a data domain onto a pixel range. */
export function scaleLinear(domain: [number, number], range: [number, number]): (v: number) => number {
  const [d0, d1] = domain;
  const [r0, r1] = range;
  const span = d1 - d0 || 1;
  return (v: number) => r0 + ((v - d0) / span) * (r1 - r0);
}

/**
 * Round steps (1, 2 or 5 × a power of ten) that land on both ends of the domain: the finest with at
 * most five gaps whose words, in the axis's own format, don't repeat (no 0, 1, 2, 2, 3).
 */
export function axisTicks(domain: [number, number], format: (n: number) => string = String): number[] {
  const [d0, d1] = domain;
  const span = d1 - d0;
  if (!(span > 0)) return [d0];
  const whole = (n: number) => Math.abs(n - Math.round(n)) < 1e-6;
  for (let k = Math.floor(Math.log10(span)) - 1; k <= Math.log10(span) + 1; k++) {
    for (const m of [1, 2, 5]) {
      const step = m * Math.pow(10, k);
      if (span / step > 5 + 1e-6 || !whole(span / step) || !whole(d0 / step)) continue;
      const ticks = Array.from({ length: Math.round(span / step) + 1 }, (_, i) => Number((d0 + i * step).toPrecision(12)));
      if (new Set(ticks.map(format)).size === ticks.length) return ticks;
    }
  }
  return [d0, d1];
}

/** Room for the axis numbers: the longest one, and a gap before the plot. */
export const AXIS_GAP = 12;
export function textWidth(text: string): number {
  return text.length * 6.6;
}
export function leftMargin(labels: string[], min = 36): number {
  return Math.ceil(Math.max(min, ...labels.map((l) => textWidth(l) + AXIS_GAP)));
}

/**
 * Which labels fit under the axis, by index: the last always, then back from it while each clears the
 * next by `gap`. `keepFirst` also holds the first one's place (a line's starting date).
 */
export function labelsThatFit(xs: number[], texts: string[], gap: number, keepFirst = false): number[] {
  if (!xs.length) return [];
  const clear = (a: number, b: number) => xs[b] - textWidth(texts[b]) / 2 - (xs[a] + textWidth(texts[a]) / 2) >= gap;
  const last = xs.length - 1;
  const first = keepFirst && last > 0 && clear(0, last);
  const kept = [last];
  for (let i = last - 1; i >= (first ? 1 : 0); i--) if (clear(i, kept[0]) && (!first || clear(0, i))) kept.unshift(i);
  if (first) kept.unshift(0);
  return kept;
}

/** Map data points into pixel space. Y is flipped (SVG y grows downward). */
export function mapPoints(points: Pt[], box: Box, xDomain: [number, number], yDomain: [number, number]): Pt[] {
  const ib = innerBox(box);
  const sx = scaleLinear(xDomain, [ib.x0, ib.x1]);
  const sy = scaleLinear(yDomain, [ib.y1, ib.y0]); // flip
  return points.map((p) => ({ x: sx(p.x), y: sy(p.y) }));
}

/** SVG path "d" for a polyline through already-pixel-mapped points. */
export function linePath(pixelPts: Pt[]): string {
  if (!pixelPts.length) return "";
  return pixelPts.map((p, i) => `${i === 0 ? "M" : "L"}${round(p.x)} ${round(p.y)}`).join(" ");
}

export interface BarRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Evenly spaced bars for `values` filling the inner box, scaled to yDomain. */
export function bars(values: number[], box: Box, yDomain: [number, number], gap = 0.2): BarRect[] {
  const ib = innerBox(box);
  if (!values.length) return [];
  const slot = ib.w / values.length;
  const bw = slot * (1 - gap);
  const sy = scaleLinear(yDomain, [ib.y1, ib.y0]);
  const base = sy(Math.max(0, yDomain[0]));
  return values.map((v, i) => {
    const yTop = sy(v);
    return {
      x: round(ib.x0 + i * slot + (slot - bw) / 2),
      y: round(Math.min(yTop, base)),
      w: round(bw),
      h: round(Math.abs(base - yTop)),
    };
  });
}

/** Domain covering all y values, padded via niceDomain, with a zero floor option. */
export function yDomainFor(values: number[], includeZero = true): [number, number] {
  if (!values.length) return [0, 1];
  let lo = Math.min(...values);
  let hi = Math.max(...values);
  if (includeZero) lo = Math.min(lo, 0);
  // One value alone is given room either side, then rounded like any other range.
  return lo === hi && lo !== 0 ? niceDomain(...niceDomain(lo, hi)) : niceDomain(lo, hi);
}

function round(n: number): number {
  return Math.round(n * 100) / 100;
}
