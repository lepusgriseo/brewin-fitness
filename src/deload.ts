// Deload suggestions: is it time for a lighter week? Read from the last few weeks of finished
// workouts: how often sets fell short of the routine's rep target, and how hard sets felt (RPE),
// the recent two weeks against the weeks before. Pure, no Obsidian imports.
//
// It only suggests. Fatigue shows as reps that won't come and sets that feel harder at the same
// work; one bad session is not a trend, so both need enough sets and a rise over the earlier weeks.

import { shiftISO } from "./dates";
import { targetRepsValue } from "./logging";
import { sameLink } from "./links";
import type { RoutineExercise, Session } from "./types";

export interface DeloadWeek {
  /** First day of the 7-day window. */
  start: string;
  /** Done sets with a rep target. */
  targeted: number;
  /** Of those, how many fell short of it. */
  missed: number;
  /** Done sets with an RPE, and their average. */
  rated: number;
  rpe: number | null;
}

export interface DeloadCheck {
  suggest: boolean;
  /** Plain sentences: why. */
  reasons: string[];
  /** Oldest first; the last is the week ending today. */
  weeks: DeloadWeek[];
  /** Exercises with the most missed sets lately, most first. */
  stalling: string[];
}

/** Recent miss rate at or above this, and higher than before, suggests a deload. */
export const MISS_RATE = 0.3;
/** Recent average RPE at or above this, and rising, suggests one. */
export const HIGH_RPE = 8.5;
const MIN_TARGETED = 6;
const MIN_RATED = 4;

/**
 * `targetFor` gives the routine's prescription for an exercise in a session (null when none).
 * Looks at `weeks` 7-day windows ending on `today`; "recent" is the last two.
 */
export function deloadCheck(
  sessions: readonly Session[],
  targetFor: (session: Session, exercise: string) => RoutineExercise | null,
  today: string,
  weeks = 4
): DeloadCheck {
  const starts: string[] = [];
  for (let i = weeks - 1; i >= 0; i--) starts.push(shiftISO(today, -7 * i - 6) ?? today);
  const rows: DeloadWeek[] = starts.map((start) => ({ start, targeted: 0, missed: 0, rated: 0, rpe: null }));
  const rpeSum = rows.map(() => 0);
  const misses = new Map<string, number>();
  const recentFrom = starts[Math.max(0, weeks - 2)];

  for (const s of sessions) {
    if (s.status !== "complete" || s.kind === "tally" || s.date < starts[0] || s.date > today) continue;
    let w = rows.length - 1;
    while (w > 0 && s.date < starts[w]) w--;
    for (const set of s.sets) {
      if (!set.done) continue;
      if (set.rpe != null && set.rpe > 0) {
        rows[w].rated++;
        rpeSum[w] += set.rpe;
      }
      const target = targetRepsValue(targetFor(s, set.exercise)?.targetReps);
      if (!target || set.reps == null) continue;
      rows[w].targeted++;
      if (set.reps < target) {
        rows[w].missed++;
        if (s.date >= recentFrom) misses.set(set.exercise, (misses.get(set.exercise) ?? 0) + 1);
      }
    }
  }
  rows.forEach((r, i) => (r.rpe = r.rated ? Math.round((rpeSum[i] / r.rated) * 10) / 10 : null));

  const sum = (rs: DeloadWeek[], k: "targeted" | "missed" | "rated") => rs.reduce((n, r) => n + r[k], 0);
  const recent = rows.slice(-2);
  const before = rows.slice(0, -2);
  const reasons: string[] = [];

  const rT = sum(recent, "targeted");
  const rate = rT ? sum(recent, "missed") / rT : 0;
  const bT = sum(before, "targeted");
  const beforeRate = bT ? sum(before, "missed") / bT : 0;
  if (rT >= MIN_TARGETED && rate >= MISS_RATE && rate > beforeRate) {
    reasons.push(
      `${sum(recent, "missed")} of ${rT} sets fell short of their rep target in the last two weeks (${Math.round(rate * 100)}%` +
        (bT ? `, up from ${Math.round(beforeRate * 100)}% before).` : ").")
    );
  }

  // From the raw sums: each week's figure is rounded for showing.
  const avg = (from: number, to: number) => {
    const n = rows.slice(from, to).reduce((t, r) => t + r.rated, 0);
    return n ? rpeSum.slice(from, to).reduce((t, x) => t + x, 0) / n : null;
  };
  const rRpe = avg(rows.length - 2, rows.length);
  const bRpe = avg(0, rows.length - 2);
  if (sum(recent, "rated") >= MIN_RATED && rRpe != null && rRpe >= HIGH_RPE && (bRpe == null ? rRpe >= 9 : rRpe >= bRpe + 0.5)) {
    reasons.push(`Sets have felt like RPE ${rRpe.toFixed(1)} on average lately` + (bRpe != null ? `, up from ${bRpe.toFixed(1)}.` : "."));
  }

  const stalling = [...misses].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 3).map(([e]) => e);
  return { suggest: reasons.length > 0, reasons, weeks: rows, stalling };
}

/** The routine slot for `exercise`, if the routine lists it. */
export function slotIn(exercises: readonly RoutineExercise[] | undefined, exercise: string): RoutineExercise | null {
  return exercises?.find((e) => sameLink(e.exercise, exercise)) ?? null;
}
