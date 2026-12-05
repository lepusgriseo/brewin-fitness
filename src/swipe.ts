// Swiping between exercises in the logger. Pure, no Obsidian imports.

/** Far enough sideways, mostly sideways, and quick: a swipe. Shorter or slanted moves are scrolling. */
export const SWIPE_MIN_PX = 60;
export const SWIPE_MAX_MS = 700;

/** +1 for the next exercise (finger moved left), -1 for the previous, 0 for not a swipe. */
export function swipeDirection(dx: number, dy: number, ms: number): -1 | 0 | 1 {
  if (ms > SWIPE_MAX_MS || Math.abs(dx) < SWIPE_MIN_PX || Math.abs(dx) < 1.5 * Math.abs(dy)) return 0;
  return dx < 0 ? 1 : -1;
}

/** The exercise `dir` steps from `current`, or null past either end. No current: the first or last. */
export function stepTo(names: readonly string[], current: string | null, dir: -1 | 1): string | null {
  if (!names.length) return null;
  const i = current == null ? -1 : names.indexOf(current);
  if (i < 0) return dir > 0 ? names[0] : names[names.length - 1];
  const j = i + dir;
  return j >= 0 && j < names.length ? names[j] : null;
}
