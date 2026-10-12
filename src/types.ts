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
export type ExerciseMetric = "weight" | "e1rm" | "volume" | "reps" | "duration" | "distance" | "pace";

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
export type ScheduleValue = string | "rest" | null;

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
}

/** Manually entered session-level vitals. Keys map cleanly onto a future Garmin import. */
export interface SessionVitals {
  avgHr: number | null;
  maxHr: number | null;
  calories: number | null;
  trainingEffect: number | null;
  totalTime: number | null; // minutes
}

export interface Session {
  path: string;
  date: string; // ISO YYYY-MM-DD
  routine: string | null; // wikilink basename
  plan: string | null; // wikilink basename
  status: SessionStatus;
  sets: LoggedSet[];
  vitals: SessionVitals;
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
