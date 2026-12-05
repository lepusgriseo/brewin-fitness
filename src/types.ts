// All shared interfaces and literal unions for Brewin Fitness.
// This file imports nothing so it stays trivially reusable and testable.

/** How an exercise is measured — decides what a logged Set records and how it charts. */
export type MeasurementType =
  | "weighted-reps" // barbell/dumbbell work: reps + weight
  | "bodyweight-reps" // calisthenics: reps (+ optional added weight)
  | "timed-hold" // planks, hangs: duration seconds (+ optional added weight)
  | "cardio-distance"; // runs/rides: distance + time (+ ascent + hr)

export type Mechanics = "compound" | "isolation";

export type SessionStatus = "planned" | "active" | "complete";

export type Weekday =
  | "monday"
  | "tuesday"
  | "wednesday"
  | "thursday"
  | "friday"
  | "saturday"
  | "sunday";

/** A metric that a progression chart can plot for one exercise over time. */
/** `tally` is a day's total of tallied sets — reps, seconds or km — charted apart from workouts. */
export type ExerciseMetric = "weight" | "e1rm" | "volume" | "reps" | "duration" | "distance" | "pace" | "tally";

/** A metric a routine/plan progression chart can plot per session. */
export type SessionMetric = "volume" | "duration";

// ── Exercise catalog ────────────────────────────────────────────────────────

export interface Exercise {
  path: string;
  name: string;
  measurementType: MeasurementType;
  muscleGroup: string;
  secondaryMuscles: string[];
  equipment: string;
  mechanics: Mechanics | null;
  exerciseType: string;
  /** A stretch held on each side in turn: left, then right. From `per_side`; false when absent. */
  perSide: boolean;
  /** How long a stretch is held (per side), from `hold_seconds`. Null: the setting's default. */
  holdSec: number | null;
  /** Pictures/GIFs in the vault and web links showing how it's done, from `media`. Empty when none. */
  media: string[];
  created: string | null;
  modified: string | null;
}

// ── Routines ────────────────────────────────────────────────────────────────

/** One exercise slot within a routine, with its target scheme. Targets are optional. */
export interface RoutineExercise {
  exercise: string; // wikilink basename, e.g. "Barbell Back Squat"
  targetSets: number | null;
  targetReps: string | null; // free string so ranges work: "5", "8-12", "AMRAP"
  targetWeight: number | null;
  targetRpe: number | null;
  targetRest: number | null; // seconds
  targetTempo: string | null; // e.g. "3-1-1"
  targetDuration: number | null; // seconds (timed-hold)
  targetDistance: number | null; // km (cardio-distance)
  /**
   * A ladder of variations, easiest first, that `exercise` climbs (Push-up → Diamond → Archer).
   * Absent or empty for an ordinary slot. Moving up rewrites `exercise`; the ladder stays put.
   */
  ladder?: string[];
}

export interface Routine {
  path: string;
  name: string;
  exercises: RoutineExercise[];
  created: string | null;
  modified: string | null;
}

// ── Plans ───────────────────────────────────────────────────────────────────

/** A value is a routine wikilink basename, the literal "rest", or null (unset). */
/** A routine name, the word "rest" for a rest day, or null when nothing is planned. */
export type ScheduleValue = string | null;

/**
 * What a day holds: one slot, or several in the order they are trained.
 *
 * A single value stays a plain string in frontmatter so every plan written before this existed
 * round-trips untouched; a day with two sessions (a morning PT session and an evening lift) is
 * written as a YAML list.
 */
export type DaySchedule = ScheduleValue | ScheduleValue[];

export type PlanSchedule = Record<Weekday, DaySchedule>;

export interface Plan {
  path: string;
  name: string;
  schedule: PlanSchedule;
  created: string | null;
  modified: string | null;
}

// ── Sessions & logged sets ──────────────────────────────────────────────────

/** One logged working set. Only the fields relevant to its exercise are populated. */
export interface LoggedSet {
  exercise: string; // wikilink basename
  reps: number | null;
  weight: number | null; // kg (or the unit in settings)
  rpe: number | null;
  duration: number | null; // seconds (timed-hold)
  distance: number | null; // km (cardio)
  time: number | null; // seconds elapsed (cardio)
  ascent: number | null; // metres (cardio)
  hr: number | null; // bpm (cardio, per-set)
  done: boolean;
  /** "HH:MM" the set was logged — kept for tally sets, which are spread through a day. */
  at?: string | null;
}

/** Manually entered session-level vitals. Keys map cleanly onto a future Garmin import. */
export interface SessionVitals {
  avgHr: number | null;
  maxHr: number | null;
  calories: number | null;
  trainingEffect: number | null;
  totalTime: number | null; // minutes
}

/**
 * `tally` is a day's running count of small sets — ten push-ups an hour, say — rather than a
 * scheduled workout. It is real work, so it charts; but it never stands in for a planned session,
 * and it is never "last time" for a workout's numbers.
 *
 * `daily` is the daily workout that sits outside the plan (a foundation done every day). It is a
 * real workout — it charts, sets records, and is "last time" for its own routine — but it never
 * fills a plan slot, and a missed day is never a debt in adherence or the backlog.
 */
export type SessionKind = "workout" | "tally" | "daily";

/**
 * One stretch held in a cool-down: `seconds` for a stretch held once, `left` and `right` for one
 * held on each side. A side that was skipped is null. Not a set: it never charts or sets a record.
 */
export interface CooldownEntry {
  exercise: string; // wikilink basename
  seconds: number | null;
  left: number | null;
  right: number | null;
}

export interface Session {
  path: string;
  /** Absent in notes written before tallies existed, which are all workouts. */
  kind?: SessionKind;
  date: string; // ISO YYYY-MM-DD
  routine: string | null; // wikilink basename
  plan: string | null; // wikilink basename
  status: SessionStatus;
  sets: LoggedSet[];
  vitals: SessionVitals;
  /** The stretches held in the cool-down after it. Absent or empty: no cool-down. */
  cooldown?: CooldownEntry[];
  created: string | null;
  modified: string | null;
}

// ── Dashboard / derived ─────────────────────────────────────────────────────

export interface TodaySchedule {
  dateISO: string;
  weekday: Weekday;
  planName: string | null;
  /** Routine basename scheduled today, "rest", or null when nothing is planned. */
  routine: ScheduleValue;
}

/** A single plotted point on a chart. */
export interface ChartPoint {
  x: number;
  y: number;
  label?: string;
  pr?: boolean;
}
