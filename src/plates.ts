// The plate calculator: what to load on each side of a barbell for a set's weight. Pure, no
// Obsidian imports. Plates are assumed to come in pairs, as many of each as needed; the heaviest go
// on first, which is also the fewest plates.

export interface PlateLoad {
  /** Plates per side, heaviest first. */
  plates: number[];
  /** What one side is short by when the plates can't make the weight exactly; 0 when they can. */
  short: number;
}

/**
 * "25, 20, 15, 10, 5, 2.5, 1.25" → the plate sizes, heaviest first; anything unreadable dropped.
 * Commas separate plates, so a half is written 2.5, not 2,5.
 */
export function parsePlates(text: string): number[] {
  const out = text
    .split(/[,;\s]+/)
    .map(Number)
    .filter((n) => Number.isFinite(n) && n > 0);
  return [...new Set(out)].sort((a, b) => b - a);
}

const tidy = (n: number) => Math.round(n * 1000) / 1000;

/** The load per side for `total` on a `bar`; null when the weight is not more than the bar. */
export function platesPerSide(total: number, bar: number, sizes: readonly number[]): PlateLoad | null {
  if (!(total > bar) || bar < 0) return null;
  let left = tidy((total - bar) / 2);
  const plates: number[] = [];
  for (const p of [...sizes].sort((a, b) => b - a)) {
    while (left + 1e-9 >= p && plates.length < 30) {
      plates.push(p);
      left = tidy(left - p);
    }
  }
  return { plates, short: left };
}

const num = (n: number) => String(tidy(n));

/** "Each side: 20 + 10 + 2.5", "Just the bar", with what can't be made said plainly. */
export function plateText(total: number | null, bar: number, sizes: readonly number[], unit: string): string | null {
  if (total == null || !Number.isFinite(total) || total <= 0) return null;
  if (Math.abs(total - bar) < 1e-9) return "Just the bar";
  if (total < bar) return `Lighter than the bar (${num(bar)} ${unit})`;
  const load = platesPerSide(total, bar, sizes);
  if (!load) return null;
  if (!load.plates.length) return `Each side: ${num(load.short)} ${unit} — no plate that small`;
  const parts = groupRuns(load.plates);
  return `Each side: ${parts}` + (load.short > 0 ? ` · ${num(load.short)} ${unit} short` : "");
}

/** 20, 20, 10 → "2 × 20 + 10". */
function groupRuns(plates: number[]): string {
  const out: string[] = [];
  for (let i = 0; i < plates.length; ) {
    let j = i;
    while (j < plates.length && plates[j] === plates[i]) j++;
    out.push(j - i > 1 ? `${j - i} × ${num(plates[i])}` : num(plates[i]));
    i = j;
  }
  return out.join(" + ");
}
