// What am I trying to beat? Pure, no Obsidian imports.
//
// The session view already showed a "Last: …" line, but it could not answer the question you
// actually ask while logging a PT test: *what is the number to beat, and have I beaten it yet?*
// That needs three things the old line did not carry — the date of the comparison, the value to
// beat, and which direction counts as better.
//
// Direction is the subtle part. For reps, a hold or a distance, more is better. For a **fixed
// distance** run it is the time that must come down. So the metric is chosen from whether the
// routine prescribes a distance: a 1.5-mile test has `target_distance` set, and the thing you beat
// is the clock; a ruck has no fixed distance, and the thing you beat is how far you went.

import { sameLink } from "./links";
import { formatClock, hasResult } from "./logging";
import { LoggedSet, MeasurementType, Session } from "./types";

/**
 * The single field a comparison is made on. `pace` is not stored — it is time over distance — and
 * is used when a fixed-distance run was not run at the same distance both times: 10:01 for 2.04 km
 * and 12:15 for 2.414 km cannot be compared as times, but 4:55/km and 5:04/km can.
 */
export type BeatField = "weight" | "reps" | "duration" | "distance" | "time" | "pace";

/** Distances within this fraction of each other count as the same course. */
export const SAME_DISTANCE_TOLERANCE = 0.03;

export interface Benchmark {
  field: BeatField;
  /** True when a smaller number is an improvement — only ever for elapsed time. */
  lowerIsBetter: boolean;
  /** Date of the most recent earlier session containing this exercise. */
  lastDate: string | null;
  /** That session's sets, in order, so set #1 can be shown against set #1. */
  lastSets: LoggedSet[];
  /** The best value in that session: the number to beat today. */
  target: number | null;
  /** The best value ever recorded before today, and when. */
  best: number | null;
  bestDate: string | null;
  /** The routine the comparison was limited to, or null when any session counted. */
  routine: string | null;
}

/**
 * Which field is being competed on.
 *
 * `fixedDistance` comes from the routine's target distance. Without it a cardio session is being
 * measured by how far you got; with it, the distance is a constant and the time is the score.
 */
export function beatField(type: MeasurementType, fixedDistance = false): BeatField {
  switch (type) {
    case "weighted-reps":
      return "weight";
    case "bodyweight-reps":
      return "reps";
    case "timed-hold":
      return "duration";
    case "cardio-distance":
      return fixedDistance ? "time" : "distance";
  }
}

export function lowerIsBetter(field: BeatField): boolean {
  return field === "time" || field === "pace";
}

/** The comparable number a set carries for a field. Pace is seconds per km. */
export function value(set: LoggedSet, field: BeatField): number | null {
  if (field === "pace") {
    const t = set.time, d = set.distance;
    return typeof t === "number" && typeof d === "number" && t > 0 && d > 0 ? t / d : null;
  }
  const v = set[field];
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

/** Whether two distances are the same course, for deciding between time and pace. */
export function sameDistance(a: number | null, b: number | null): boolean {
  if (a == null || b == null || a <= 0 || b <= 0) return true; // unknown: assume the prescribed course
  return Math.abs(a - b) / Math.max(a, b) <= SAME_DISTANCE_TOLERANCE;
}

/**
 * Whether a number counts as a result. Zero does for reps — a max pull-up test you cannot yet do
 * one rep of is a real starting point, and going 0 → 1 is exactly the progress worth showing. For
 * load, time, distance and holds, zero means nothing was entered.
 */
export function isResult(v: number | null | undefined, field?: BeatField): v is number {
  if (v == null || !Number.isFinite(v)) return false;
  return field === "reps" ? v >= 0 : v > 0;
}

/** The best value across a list of sets, honouring direction. */
export function bestOf(sets: LoggedSet[], field: BeatField): number | null {
  const vals = sets.map((s) => value(s, field)).filter((v): v is number => isResult(v, field));
  if (!vals.length) return null;
  return lowerIsBetter(field) ? Math.min(...vals) : Math.max(...vals);
}

// The same matching rule as progression and PRs, so "push-up test" and "[[Push-up Test]]" are one
// exercise everywhere rather than only in the charts.
function setsOf(session: Session, exercise: string): LoggedSet[] {
  return session.sets.filter((s) => sameLink(s.exercise, exercise));
}

function firstDistance(sets: LoggedSet[]): number | null {
  const d = sets.find((s) => typeof s.distance === "number" && s.distance > 0)?.distance;
  return d ?? null;
}

/**
 * Everything needed to show "last time, and your best" for one exercise.
 *
 * `beforeISO` is exclusive, so today's own half-finished numbers never become the thing you are
 * chasing. Sessions dated later than today are ignored for the same reason.
 *
 * `refDistance` is today's distance (or the prescribed one) for a fixed-distance run. When last
 * time's distance differs from it, the comparison switches from time to pace, because a time over
 * a different distance is not a number anyone can beat.
 *
 * `routine`, when given, limits both "last time" and the best to earlier sessions of that routine.
 * Push-ups in a smoke session are not push-ups in a max test or a Garmin strength workout — the
 * first AM Smoke Session was shown 50 push-ups and 100 squats from an unrelated 18 Sep workout as
 * the number to beat. A routine's first session therefore has nothing to beat, and says so. Without
 * a routine (an ad-hoc session) any session counts, as before.
 */
export function benchmarkFor(
  sessions: Session[],
  exercise: string,
  type: MeasurementType,
  fixedDistance: boolean,
  beforeISO: string,
  refDistance: number | null = null,
  routine: string | null = null
): Benchmark {
  // Tallies are left out: ten reps on the hour is not "last time" for a max test or a working set.
  const earlier = sessions
    .filter((s) => s.kind !== "tally" && s.date < beforeISO && setsOf(s, exercise).some(hasValue))
    .filter((s) => routine === null || sameLink(s.routine, routine))
    .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));

  const last = earlier[0] ?? null;
  const lastSets = last ? setsOf(last, exercise).filter(hasValue) : [];

  let field = beatField(type, fixedDistance);
  if (field === "time" && !sameDistance(firstDistance(lastSets), refDistance)) field = "pace";
  const lower = lowerIsBetter(field);

  let best: number | null = null;
  let bestDate: string | null = null;
  // A time is only a record on the same course; pace is comparable across courses.
  const course = refDistance ?? firstDistance(lastSets);
  for (const s of earlier) {
    const sets = setsOf(s, exercise);
    if (field === "time" && !sameDistance(firstDistance(sets), course)) continue;
    const v = bestOf(sets, field);
    if (v == null) continue;
    if (best == null || (lower ? v < best : v > best)) {
      best = v;
      bestDate = s.date;
    }
  }

  return { field, lowerIsBetter: lower, lastDate: last?.date ?? null, lastSets, target: bestOf(lastSets, field), best, bestDate, routine };
}

/** A set that holds a result — a blank set, or one carrying only its seeded distance, is not history. */
function hasValue(s: LoggedSet): boolean {
  return hasResult(s);
}

export interface Trend {
  field: BeatField;
  latest: number;
  latestDate: string;
  previous: number | null;
  previousDate: string | null;
  verdict: Verdict | null;
}

/**
 * The most recent result for a benchmark exercise against the one before it — the "did the test go
 * up" line on the dashboard. Runs are compared over the latest course: time on the same distance,
 * pace when the previous run was a different length.
 */
export function testTrend(sessions: Session[], exercise: string, type: MeasurementType, afterISO: string): Trend | null {
  const fixed = type === "cardio-distance";
  const latest = benchmarkFor(sessions, exercise, type, fixed, afterISO);
  if (!latest.lastDate) return null;
  const course = firstDistance(latest.lastSets);
  const prev = benchmarkFor(sessions, exercise, type, fixed, latest.lastDate, course);
  const field = prev.lastDate ? prev.field : latest.field;
  const latestValue = bestOf(latest.lastSets, field);
  if (latestValue == null) return null;
  const previous = prev.lastDate ? prev.target : null;
  return {
    field,
    latest: latestValue,
    latestDate: latest.lastDate,
    previous,
    previousDate: prev.lastDate,
    verdict: verdict(latestValue, previous, lowerIsBetter(field), field),
  };
}

/** A benchmark value in its own units: "42", "60 kg", "10:01", "4:55/km". */
export function formatBeat(v: number, field: BeatField): string {
  const num = String(Math.round(v * 100) / 100);
  switch (field) {
    case "duration":
    case "time":
      return formatClock(v);
    case "pace":
      return `${formatClock(v)}/km`;
    case "weight":
      return `${num} kg`;
    case "distance":
      return `${num} km`;
    default:
      return num;
  }
}

/** The matching set from last time, by position, so set #2 lines up with set #2. */
export function previousSet(b: Benchmark, ordinal: number): LoggedSet | null {
  return b.lastSets[ordinal - 1] ?? null;
}

export type Verdict = "better" | "worse" | "same";

/** How `current` compares with `reference`, or null when either is missing. Pass the field so a 0-rep result counts. */
export function verdict(current: number | null, reference: number | null, lower: boolean, field?: BeatField): Verdict | null {
  if (!isResult(current, field) || !isResult(reference, field)) return null;
  if (current === reference) return "same";
  const up = current > reference;
  return up === !lower ? "better" : "worse";
}

/** Signed difference in the field's own units, positive meaning "more than last time". */
export function delta(current: number | null, reference: number | null, field?: BeatField): number | null {
  if (!isResult(current, field) || !isResult(reference, field)) return null;
  return current - reference;
}

/**
 * Does today's best set beat the best ever (before today)? Not on a first ever session: with nothing
 * before it, every set is a "record", and the badge would mean nothing.
 */
export function isNewBest(todaySets: LoggedSet[], field: BeatField, lower: boolean, best: number | null): boolean {
  if (best == null) return false;
  const mine = bestOf(todaySets, field);
  if (mine == null) return false;
  return lower ? mine < best : mine > best;
}

/** Has anything logged today beaten the number to beat? */
export function beatenToday(todaySets: LoggedSet[], b: Benchmark): boolean {
  const mine = bestOf(todaySets, b.field);
  return verdict(mine, b.target, b.lowerIsBetter, b.field) === "better";
}
