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

import { LoggedSet, MeasurementType, Session } from "./types";

/** The single field a comparison is made on. */
export type BeatField = "weight" | "reps" | "duration" | "distance" | "time";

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
  return field === "time";
}

function value(set: LoggedSet, field: BeatField): number | null {
  const v = set[field];
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

/** The best value across a list of sets, honouring direction. */
export function bestOf(sets: LoggedSet[], field: BeatField): number | null {
  const vals = sets.map((s) => value(s, field)).filter((v): v is number => v != null && v > 0);
  if (!vals.length) return null;
  return lowerIsBetter(field) ? Math.min(...vals) : Math.max(...vals);
}

function setsOf(session: Session, exercise: string): LoggedSet[] {
  return session.sets.filter((s) => s.exercise === exercise);
}

/**
 * Everything needed to show "last time, and your best" for one exercise.
 *
 * `beforeISO` is exclusive, so today's own half-finished numbers never become the thing you are
 * chasing. Sessions dated later than today are ignored for the same reason.
 */
export function benchmarkFor(
  sessions: Session[],
  exercise: string,
  type: MeasurementType,
  fixedDistance: boolean,
  beforeISO: string
): Benchmark {
  const field = beatField(type, fixedDistance);
  const lower = lowerIsBetter(field);
  const earlier = sessions
    .filter((s) => s.date < beforeISO && setsOf(s, exercise).length > 0)
    .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));

  const last = earlier[0] ?? null;
  const lastSets = last ? setsOf(last, exercise) : [];

  let best: number | null = null;
  let bestDate: string | null = null;
  for (const s of earlier) {
    const v = bestOf(setsOf(s, exercise), field);
    if (v == null) continue;
    if (best == null || (lower ? v < best : v > best)) {
      best = v;
      bestDate = s.date;
    }
  }

  return { field, lowerIsBetter: lower, lastDate: last?.date ?? null, lastSets, target: bestOf(lastSets, field), best, bestDate };
}

/** The matching set from last time, by position, so set #2 lines up with set #2. */
export function previousSet(b: Benchmark, ordinal: number): LoggedSet | null {
  return b.lastSets[ordinal - 1] ?? null;
}

export type Verdict = "better" | "worse" | "same";

/** How `current` compares with `reference`, or null when either is missing. */
export function verdict(current: number | null, reference: number | null, lower: boolean): Verdict | null {
  if (current == null || reference == null || current <= 0 || reference <= 0) return null;
  if (current === reference) return "same";
  const up = current > reference;
  return up === !lower ? "better" : "worse";
}

/** Signed difference in the field's own units, positive meaning "more than last time". */
export function delta(current: number | null, reference: number | null): number | null {
  if (current == null || reference == null || current <= 0 || reference <= 0) return null;
  return current - reference;
}

/** Has anything logged today beaten the number to beat? */
export function beatenToday(todaySets: LoggedSet[], b: Benchmark): boolean {
  const mine = bestOf(todaySets, b.field);
  return verdict(mine, b.target, b.lowerIsBetter) === "better";
}
