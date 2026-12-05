// Dependency-free SVG charts. All layout math comes from the pure chartGeometry
// module; this file only builds DOM. Colours come from Obsidian theme CSS vars via
// CSS classes, so charts adapt to light/dark automatically. No obsidian import needed.

import { axisTicks, Box, innerBox, linePath, mapPoints, bars, scaleLinear, yDomainFor } from "./chartGeometry";
import { ChartPoint } from "./types";

const SVG_NS = "http://www.w3.org/2000/svg";

export interface ChartSeries {
  name: string;
  points: ChartPoint[];
}

export interface ChartOpts {
  height?: number;
  includeZero?: boolean;
  yFormat?: (n: number) => string;
  xFormat?: (n: number) => string;
  onPointClick?: (p: ChartPoint) => void;
  /** A line chart's x range, when it must line up with another chart (else its points' own range). */
  xDomain?: [number, number];
}

/** Every chart uses this unless a caller has a real reason not to — see renderLineChart/renderBarChart. */
export const DEFAULT_CHART_HEIGHT = 200;

const DEFAULT_MARGIN = { top: 12, right: 14, bottom: 26, left: 44 };

function el(name: string, attrs: Record<string, string | number> = {}, cls?: string): SVGElement {
  const node = activeDocument.createElementNS(SVG_NS, name);
  for (const k of Object.keys(attrs)) node.setAttribute(k, String(attrs[k]));
  if (cls) node.setAttribute("class", cls);
  return node;
}

/**
 * The chart's viewBox width is set to the container's *actual* rendered pixel
 * width (not a fixed constant) so 1 viewBox unit == 1 CSS pixel. That's what
 * keeps the chart responsive to the pane width without visually stretching or
 * squashing anything — text, dots, and rounded bar corners scale uniformly
 * because there's no non-uniform scale factor between viewBox and viewport.
 */
function measureWidth(parent: HTMLElement, fallback = 640): number {
  const w = Math.round(parent.getBoundingClientRect().width || parent.clientWidth);
  return w > 0 ? w : fallback;
}

function makeSvg(parent: HTMLElement, width: number, height: number): SVGElement {
  const svg = el("svg", { viewBox: `0 0 ${width} ${height}` }, "brewin-fitness-chart");
  svg.setAttribute("width", "100%");
  svg.setAttribute("height", String(height));
  parent.appendChild(svg);
  return svg;
}

function drawAxes(svg: SVGElement, box: Box, yDomain: [number, number], yFormat: (n: number) => string): void {
  const ib = innerBox(box);
  const sy = scaleLinear(yDomain, [ib.y1, ib.y0]);
  for (const tick of axisTicks(yDomain, 4)) {
    const y = sy(tick);
    svg.appendChild(el("line", { x1: ib.x0, y1: y, x2: ib.x1, y2: y }, "brewin-fitness-chart-grid"));
    const label = el("text", { x: ib.x0 - 6, y: y + 3 }, "brewin-fitness-chart-axis");
    label.textContent = yFormat(tick);
    svg.appendChild(label);
  }
  // baseline
  svg.appendChild(el("line", { x1: ib.x0, y1: ib.y1, x2: ib.x1, y2: ib.y1 }, "brewin-fitness-chart-axis-line"));
}

/** Line chart with optional PR-highlighted points. Empty series render an empty-state note. */
export function renderLineChart(parent: HTMLElement, series: ChartSeries, opts: ChartOpts = {}): void {
  const height = opts.height ?? DEFAULT_CHART_HEIGHT;
  const pts = series.points;

  if (pts.length === 0) {
    parent.createDiv({ cls: "brewin-fitness-chart-empty", text: "No data yet." });
    return;
  }

  const width = measureWidth(parent);
  const box: Box = { width, height, margin: DEFAULT_MARGIN };
  const svg = makeSvg(parent, width, height);
  const xs = pts.map((p) => p.x);
  const ys = pts.map((p) => p.y);
  const xDomain: [number, number] = opts.xDomain ?? (xs.length > 1 ? [Math.min(...xs), Math.max(...xs)] : [xs[0] - 1, xs[0] + 1]);
  // Dynamic per-chart: the Y-axis always fits *this* series' own values, whatever the height.
  const yDomain = yDomainFor(ys, opts.includeZero ?? false);

  drawAxes(svg, box, yDomain, opts.yFormat ?? ((n) => String(Math.round(n))));

  const mapped = mapPoints(pts.map((p) => ({ x: p.x, y: p.y })), box, xDomain, yDomain);
  if (mapped.length > 1) {
    svg.appendChild(el("path", { d: linePath(mapped) }, "brewin-fitness-chart-line"));
  }
  mapped.forEach((m, i) => {
    const dot = el("circle", { cx: m.x, cy: m.y, r: pts[i].pr ? 4.5 : 3 }, pts[i].pr ? "brewin-fitness-chart-pr" : "brewin-fitness-chart-dot");
    const title = el("title");
    const xLabel = opts.xFormat ? opts.xFormat(pts[i].x) : pts[i].label ?? "";
    const yLabel = (opts.yFormat ?? ((n) => String(n)))(pts[i].y);
    title.textContent = `${xLabel}: ${yLabel}${pts[i].pr ? " · PR" : ""}`;
    dot.appendChild(title);
    if (opts.onPointClick) {
      dot.addEventListener("click", () => opts.onPointClick!(pts[i]));
      (dot).setAttribute("cursor", "pointer");
    }
    svg.appendChild(dot);
  });

  // x endpoints
  const ib = innerBox(box);
  const fmtX = opts.xFormat ?? ((n) => pts.find((p) => p.x === n)?.label ?? "");
  if (opts.xDomain) {
    // A range set from outside: the points don't reach the edges, so each label sits under its point.
    const at = scaleLinear(xDomain, [ib.x0, ib.x1]);
    addXLabel(svg, at(xs[0]), height - 8, fmtX(xs[0]), "middle");
    if (xs.length > 1 && at(xs[xs.length - 1]) - at(xs[0]) > 60) addXLabel(svg, at(xs[xs.length - 1]), height - 8, fmtX(xs[xs.length - 1]), "middle");
    return;
  }
  addXLabel(svg, ib.x0, height - 8, fmtX(xs[0]), "start");
  if (xs.length > 1) addXLabel(svg, ib.x1, height - 8, fmtX(xs[xs.length - 1]), "end");
}

/** Bar chart (one bar per point). */
export function renderBarChart(parent: HTMLElement, series: ChartSeries, opts: ChartOpts = {}): void {
  const height = opts.height ?? DEFAULT_CHART_HEIGHT;
  const pts = series.points;
  if (pts.length === 0) {
    parent.createDiv({ cls: "brewin-fitness-chart-empty", text: "No data yet." });
    return;
  }
  const width = measureWidth(parent);
  const box: Box = { width, height, margin: DEFAULT_MARGIN };
  const svg = makeSvg(parent, width, height);
  const ys = pts.map((p) => p.y);
  // Dynamic per-chart, always zero-floored so bar heights read correctly.
  const yDomain = yDomainFor(ys, true);
  drawAxes(svg, box, yDomain, opts.yFormat ?? ((n) => String(Math.round(n))));

  const rects = bars(ys, box, yDomain);
  rects.forEach((r, i) => {
    const bar = el("rect", { x: r.x, y: r.y, width: r.w, height: r.h, rx: 2 }, "brewin-fitness-chart-bar");
    const title = el("title");
    const xLabel = opts.xFormat ? opts.xFormat(pts[i].x) : pts[i].label ?? "";
    title.textContent = `${xLabel}: ${(opts.yFormat ?? ((n) => String(n)))(pts[i].y)}`;
    bar.appendChild(title);
    svg.appendChild(bar);
  });

  const ib = innerBox(box);
  const fmtX = opts.xFormat ?? ((n) => pts.find((p) => p.x === n)?.label ?? "");
  addXLabel(svg, ib.x0, height - 8, fmtX(pts[0].x), "start");
  if (pts.length > 1) addXLabel(svg, ib.x1, height - 8, fmtX(pts[pts.length - 1].x), "end");
}

function addXLabel(svg: SVGElement, x: number, y: number, text: string, anchor: "start" | "middle" | "end"): void {
  const t = el("text", { x, y, "text-anchor": anchor }, "brewin-fitness-chart-axis");
  t.textContent = text;
  svg.appendChild(t);
}
