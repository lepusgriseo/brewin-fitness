// Pure progression series builders. Operate on plain Session arrays (no catalog,
// no Obsidian) — the requested metric selects which set field to read, so these
// stay independent of the exercise catalog. No Obsidian imports.

import { parseISO } from "./dates";
import { sameLink } from "./links";
import { hasResult } from "./logging";
import { e1rmForSet, primaryMetric, setPace, setVolume } from "./setMetrics";
import { ChartPoint, ExerciseMetric, LoggedSet, Session, SessionMetric } from "./types";

/** Logged sets for one exercise within a session (values only — skips blank sets). */
export function setsForExercise(session: Session, exerciseName: string): LoggedSet[] {
  return session.sets.filter((s) => sameLink(s.exercise, exerciseName) && hasData(s));
}

// Charts, PRs and "last time" all read history through this, so a session abandoned with only its
// seeded course distance never draws a point.
function hasData(s: LoggedSet): boolean {
  return hasResult(s);
}

/** Collapse a session's sets for one exercise into a single value for the metric. */
export function sessionValue(sets: LoggedSet[], metric: ExerciseMetric): number | null {
  if (!sets.length) return null;
  switch (metric) {
    case "weight":
      return max(sets.map((s) => primaryMetricWeight(s)));
    case "e1rm":
      return max(sets.map((s) => e1rmForSet(s)));
    case "reps":
      return max(sets.map((s) => (s.reps ?? 0)));
    case "duration":
      return max(sets.map((s) => (s.duration ?? 0)));
    case "distance":
      return sum(sets.map((s) => (s.distance ?? 0)));
    case "volume":
      return sum(sets.map((s) => setVolume(s)));
    case "pace": {
      const paces = sets.map((s) => setPace(s)).filter((p): p is number => p != null);
      return paces.length ? Math.min(...paces) : null; // faster (lower) is better
    }
    case "tally":
      // A tally set carries one amount — reps, seconds or km — so the day is their sum.
      return sum(sets.map((s) => s.reps ?? s.duration ?? s.distance ?? 0));
  }
}

function primaryMetricWeight(s: LoggedSet): number {
  // For "weight" we always mean the loaded weight, regardless of inferred type.
  return s.weight ?? primaryMetric(s, "weighted-reps");
}

/**
 * Time series of a metric for one exercise, one point per session that trained it,
 * sorted chronologically. x = epoch ms of the session date.
 */
export function exerciseSeries(sessions: Session[], exerciseName: string, metric: ExerciseMetric): ChartPoint[] {
  const points: ChartPoint[] = [];
  // Tallies chart on their own ("tally"), never as a workout's top set: days of ten-rep sets
  // would read as a collapse between 40-rep tests.
  const wantTally = metric === "tally";
  for (const session of sortByDate(sessions)) {
    if ((session.kind === "tally") !== wantTally) continue;
    const sets = setsForExercise(session, exerciseName);
    const v = sessionValue(sets, metric);
    if (v == null) continue;
    const d = parseISO(session.date);
    if (!d) continue;
    points.push({ x: d.getTime(), y: v, label: session.date });
  }
  return points;
}

/** Per-session volume or duration for a routine, chronologically. */
export function routineSeries(sessions: Session[], routineName: string, metric: SessionMetric): ChartPoint[] {
  const points: ChartPoint[] = [];
  for (const session of sortByDate(sessions)) {
    if (!sameLink(session.routine, routineName)) continue;
    const d = parseISO(session.date);
    if (!d) continue;
    const y =
      metric === "volume"
        ? sum(session.sets.map((s) => setVolume(s)))
        : session.vitals.totalTime ?? 0;
    points.push({ x: d.getTime(), y, label: session.date });
  }
  return points;
}

/** The logged sets for an exercise from the most recent session strictly before `beforeISO`. */
export function lastPerformance(sessions: Session[], exerciseName: string, beforeISO: string): LoggedSet[] {
  let best: Session | null = null;
  for (const s of sessions) {
    if (s.kind === "tally" || s.date >= beforeISO) continue;
    if (!setsForExercise(s, exerciseName).length) continue;
    if (!best || s.date > best.date) best = s;
  }
  return best ? setsForExercise(best, exerciseName) : [];
}

// ── small helpers ────────────────────────────────────────────────────────────

export function sortByDate(sessions: Session[]): Session[] {
  return [...sessions].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}
function sum(xs: number[]): number {
  return xs.reduce((a, b) => a + b, 0);
}
function max(xs: number[]): number {
  return xs.length ? Math.max(...xs) : 0;
}
