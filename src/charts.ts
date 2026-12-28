// Dependency-free SVG charts. All layout math comes from the pure chartGeometry
// module; this file only builds DOM. Colours come from Obsidian theme CSS vars via
// CSS classes, so charts adapt to light/dark automatically. No obsidian import needed.

import { AXIS_GAP, axisTicks, bars, Box, innerBox, labelsThatFit, leftMargin, linePath, mapPoints, scaleLinear, textWidth, yDomainFor } from "./chartGeometry";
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
  /** At least this much room for the y numbers, so two charts one above the other line up. */
  minLeft?: number;
}

/** Every chart uses this unless a caller has a real reason not to — see renderLineChart/renderBarChart. */
export const DEFAULT_CHART_HEIGHT = 200;

const MARGIN = { top: 12, right: 20, bottom: 32 };

type Format = (n: number) => string;
const whole: Format = (n) => String(Math.round(n));

/** The chart's box, its left margin as wide as its own y numbers need. */
function boxFor(width: number, height: number, yDomain: [number, number], yFormat: Format, minLeft?: number): Box {
  return { width, height, margin: { ...MARGIN, left: leftMargin(axisTicks(yDomain, yFormat).map(yFormat), minLeft) } };
}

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

function drawAxes(svg: SVGElement, box: Box, yDomain: [number, number], yFormat: Format): void {
  const ib = innerBox(box);
  const sy = scaleLinear(yDomain, [ib.y1, ib.y0]);
  const ticks = axisTicks(yDomain, yFormat);
  const labels = ticks.map(yFormat);
  ticks.forEach((tick, i) => {
    const y = sy(tick);
    svg.appendChild(el("line", { x1: ib.x0, y1: y, x2: ib.x1, y2: y }, "brewin-fitness-chart-grid"));
    // The numbers end short of the plot, right-aligned, so they never touch a line or a bar.
    const label = el("text", { x: ib.x0 - AXIS_GAP, y: y + 4, "text-anchor": "end" }, "brewin-fitness-chart-axis");
    label.textContent = labels[i];
    svg.appendChild(label);
  });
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
  const svg = makeSvg(parent, width, height);
  const xs = pts.map((p) => p.x);
  const ys = pts.map((p) => p.y);
  const xDomain: [number, number] = opts.xDomain ?? (xs.length > 1 ? [Math.min(...xs), Math.max(...xs)] : [xs[0] - 1, xs[0] + 1]);
  // Dynamic per-chart: the Y-axis always fits *this* series' own values, whatever the height.
  const yDomain = yDomainFor(ys, opts.includeZero ?? false);

  const yFormat = opts.yFormat ?? whole;
  const box = boxFor(width, height, yDomain, yFormat, opts.minLeft);
  drawAxes(svg, box, yDomain, yFormat);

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

  drawXLabels(svg, box, mapped.map((m) => m.x), pts, opts, 28, true);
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
  const svg = makeSvg(parent, width, height);
  const ys = pts.map((p) => p.y);
  // Dynamic per-chart, always zero-floored so bar heights read correctly.
  const yDomain = yDomainFor(ys, true);
  const yFormat = opts.yFormat ?? whole;
  const box = boxFor(width, height, yDomain, yFormat, opts.minLeft);
  drawAxes(svg, box, yDomain, yFormat);

  const rects = bars(ys, box, yDomain);
  rects.forEach((r, i) => {
    const bar = el("rect", { x: r.x, y: r.y, width: r.w, height: r.h, rx: 2 }, "brewin-fitness-chart-bar");
    const title = el("title");
    const xLabel = opts.xFormat ? opts.xFormat(pts[i].x) : pts[i].label ?? "";
    title.textContent = `${xLabel}: ${(opts.yFormat ?? ((n) => String(n)))(pts[i].y)}`;
    bar.appendChild(title);
    svg.appendChild(bar);
  });

  drawXLabels(svg, box, rects.map((r) => r.x + r.w / 2), pts, opts, 10, false);
}

/** Dates under the points or bars they belong to: as many as fit without crowding. */
function drawXLabels(svg: SVGElement, box: Box, xs: number[], pts: ChartPoint[], opts: ChartOpts, gap: number, keepFirst: boolean): void {
  const texts = pts.map((p) => (opts.xFormat ? opts.xFormat(p.x) : p.label ?? ""));
  for (const i of labelsThatFit(xs, texts, gap, keepFirst)) {
    const half = textWidth(texts[i]) / 2;
    const x = Math.min(box.width - half, Math.max(half, xs[i]));
    const t = el("text", { x, y: innerBox(box).y1 + 21, "text-anchor": "middle" }, "brewin-fitness-chart-axis");
    t.textContent = texts[i];
    svg.appendChild(t);
  }
}
