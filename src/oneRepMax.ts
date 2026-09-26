// Pure one-rep-max estimation (Epley formula). No Obsidian imports.

/**
 * Estimated 1RM via Epley: weight * (1 + reps/30).
 * reps <= 1 returns the weight itself (a single rep is already a 1RM estimate).
 * Non-positive weight returns 0.
 */
export function epley(weight: number, reps: number): number {
  if (!(weight > 0)) return 0;
  if (reps <= 1) return weight;
  return weight * (1 + reps / 30);
}

/** Inverse of Epley: the load you'd expect to lift for `reps` given an e1RM. */
export function estimateLoad(e1rm: number, reps: number): number {
  if (!(e1rm > 0)) return 0;
  if (reps <= 1) return e1rm;
  return e1rm / (1 + reps / 30);
}

/** Round to one decimal for display without exposing float noise. */
export function round1(n: number): number {
  return Math.round(n * 10) / 10;
}
