// The arithmetic behind logging a set on a phone. Pure, no Obsidian imports.
//
// Three rules shape everything here, and all three come from how the logger was actually used:
//
// 1. **A box is never pre-filled with a value nobody performed.** Sessions used to be seeded with
//    numbers parsed out of the routine's target text, so "max in 2 min" arrived as 2 reps and a
//    skipped exercise was recorded as done. Now a box holds only what was entered; the target and
//    last time's number are shown as suggestions instead.
// 2. **One tap logs the expected set.** Ticking an empty set fills it with the suggestion — last
//    time's value, else the routine's target — because re-typing the number you were shown is
//    pure friction. A cardio time is the exception: inventing one would be a lie.
// 3. **Time is entered as a clock.** Nobody reads "601" off a watch; they read 10:01.

import { LoggedSet, MeasurementType, RoutineExercise } from "./types";

/** The numeric fields of a set — everything a box can hold. */
export type NumField = Exclude<keyof LoggedSet, "exercise" | "done" | "at">;

/**
 * The rep count a free-text target prescribes, or null when it is not one.
 *
 *   "5" → 5      "8-12" → 8 (the floor of the range)     "10 each" → 10
 *   "50 total" → 50          "1–10–1 (100 reps)" → 100 (an explicit "N reps" wins)
 *   "max in 2 min" → null    "40 sec" → null    "60–90 min conversational" → null    "AMRAP" → null
 */
export function targetRepsValue(target: string | null | undefined): number | null {
  if (!target) return null;
  const t = target.trim().toLowerCase();
  const explicit = /(\d+)\s*reps?\b/.exec(t);
  if (explicit) return Number(explicit[1]);
  // A duration or an open-ended effort is not a rep count, whatever digits it contains.
  if (/\b(max|amrap|min|mins|minute|minutes|sec|secs|second|seconds|hr|hour|hours)\b|\d\s*(s|m)\b/.test(t)) return null;
  // A ladder ("1–10–1") is a shape, not a number of reps.
  if (/\d+\s*[-–—]\s*\d+\s*[-–—]\s*\d+/.test(t)) return null;
  const range = /^(\d+)\s*[-–—]\s*\d+/.exec(t);
  if (range) return Number(range[1]);
  const lead = /^(\d+)\b/.exec(t);
  return lead ? Number(lead[1]) : null;
}

/**
 * Seconds from "m:ss", "h:mm:ss" or a bare number of seconds. Lenient about stray spaces.
 *
 * A "." or "," is read as ":" — a phone's decimal keypad has no colon key, so "10.01" typed there
 * means ten minutes and one second, never ten-point-nought-one seconds. The box reformats to
 * "10:01" when you leave it, so how the input was understood is always visible.
 */
export function parseClock(input: string): number | null {
  const s = input.trim().replace(/\s+/g, "");
  if (!s) return null;
  if (/^\d+$/.test(s)) return Number(s);
  const parts = s.split(/[:.,]/);
  if (parts.length < 2 || parts.length > 3 || parts.some((p) => !/^\d+$/.test(p))) return null;
  const nums = parts.map(Number);
  // Seconds (and minutes, in h:mm:ss) must be a valid clock field.
  if (nums[nums.length - 1] >= 60) return null;
  if (nums.length === 3 && nums[1] >= 60) return null;
  return nums.reduce((acc, n) => acc * 60 + n, 0);
}

/** 601 → "10:01", 72 → "1:12", 40 → "0:40", 3725 → "1:02:05". */
export function formatClock(sec: number): string {
  const total = Math.max(0, Math.round(sec));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const ss = String(s).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${ss}` : `${m}:${ss}`;
}

/** A number from a phone keyboard: accepts "2,5", rejects junk, and "" means empty. */
export function parseNum(input: string): number | null {
  const s = input.trim().replace(",", ".");
  if (!s) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

/**
 * A stepper press. An empty box starts from the suggestion, so "+" on a blank set means "one more
 * than last time" — the most useful single action while chasing a number. Never goes below zero,
 * and rounds away float noise (2.5 + 0.1 must not become 2.6000000000000001).
 */
export function stepValue(current: number | null, suggestion: number | null, step: number): number {
  const from = current ?? suggestion ?? 0;
  const next = Math.max(0, from + step);
  return Math.round(next * 1000) / 1000;
}

/** The fields shown on every set row. */
export function primaryFields(type: MeasurementType): NumField[] {
  switch (type) {
    case "weighted-reps":
      return ["weight", "reps"];
    case "bodyweight-reps":
      return ["reps"];
    case "timed-hold":
      return ["duration"];
    case "cardio-distance":
      return ["distance", "time"];
  }
}

/** The fields behind "more" — rarely used, and the reason people were typing 0 into every box. */
export function secondaryFields(type: MeasurementType): NumField[] {
  switch (type) {
    case "weighted-reps":
      return ["rpe"];
    case "bodyweight-reps":
      return ["weight"];
    case "timed-hold":
      return ["weight"];
    case "cardio-distance":
      return ["weight", "ascent", "hr"];
  }
}

/** Which field carries a stepper. Only one per row, so the row still fits a phone. */
export function stepperField(type: MeasurementType): NumField | null {
  switch (type) {
    case "weighted-reps":
      return "weight";
    case "bodyweight-reps":
      return "reps";
    case "timed-hold":
      return "duration";
    case "cardio-distance":
      return null;
  }
}

export function isClockField(field: NumField): boolean {
  return field === "duration" || field === "time";
}

const positive = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) && v > 0 ? v : null);

/** The routine's own target for a field, when it states one as a number. */
export function targetFor(field: NumField, target: RoutineExercise | null): number | null {
  if (!target) return null;
  switch (field) {
    case "reps":
      return targetRepsValue(target.targetReps);
    case "weight":
      return positive(target.targetWeight);
    case "duration":
      return positive(target.targetDuration);
    case "distance":
      return positive(target.targetDistance);
    case "rpe":
      return positive(target.targetRpe);
    default:
      return null;
  }
}

/**
 * What a box suggests: the same set last time, else the last set last time (for an extra set), else
 * the routine's target. Zero is not a suggestion — "0 kg" last time means "no added load".
 *
 * Load is the exception: it comes from the set before it *today* when there is one, because the
 * bar rarely changes between sets but often changes between weeks.
 */
export function suggestion(field: NumField, ordinal: number, prevSets: LoggedSet[], target: RoutineExercise | null, todaySets: LoggedSet[] = []): number | null {
  if (field === "weight" && ordinal > 1) {
    const before = positive(todaySets[ordinal - 2]?.weight);
    if (before != null) return before;
  }
  const same = prevSets[ordinal - 1];
  const fromSame = same ? positive(same[field]) : null;
  if (fromSame != null) return fromSame;
  const last = prevSets[prevSets.length - 1];
  const fromLast = ordinal > prevSets.length && last ? positive(last[field]) : null;
  if (fromLast != null) return fromLast;
  return targetFor(field, target);
}

/**
 * Values to write when ✓ is tapped on a set whose main field is empty, or null when there is
 * nothing honest to fill with — the caller then focuses the box instead of logging an empty set.
 */
export function fillForDone(type: MeasurementType, ordinal: number, prevSets: LoggedSet[], target: RoutineExercise | null, todaySets: LoggedSet[] = []): Partial<LoggedSet> | null {
  const out: Partial<LoggedSet> = {};
  for (const f of primaryFields(type)) {
    // A run's time is the result being measured; there is no suggestion that is not a fabrication.
    if (f === "time") continue;
    const v = suggestion(f, ordinal, prevSets, target, todaySets);
    if (v != null) out[f] = v;
  }
  // Added load carries over on bodyweight work, since "same as last time" includes the vest.
  if (type === "bodyweight-reps" || type === "timed-hold") {
    const w = suggestion("weight", ordinal, prevSets, target, todaySets);
    if (w != null) out.weight = w;
  }
  if (type === "cardio-distance") return null;
  // Logging a set without the value that defines it would be logging nothing.
  return out[requiredField(type)] != null ? out : null;
}

/** The field a set cannot be logged without. */
export function requiredField(type: MeasurementType): NumField {
  switch (type) {
    case "weighted-reps":
    case "bodyweight-reps":
      return "reps";
    case "timed-hold":
      return "duration";
    case "cardio-distance":
      return "time";
  }
}

/**
 * Does a set hold a *result*? A distance alone does not: a fixed-distance test arrives with its
 * course length already filled in, and counting that as done would mark an abandoned session as
 * trained — in progress counts, in history, and in the backlog the other Brewin plugins read.
 */
export function hasResult(set: LoggedSet): boolean {
  return [set.reps, set.weight, set.duration, set.time].some((v) => typeof v === "number");
}

/** Has this set been given the value that counts as performing it? */
export function isPerformed(set: LoggedSet, type: MeasurementType): boolean {
  switch (type) {
    case "weighted-reps":
      return positive(set.reps) != null;
    case "bodyweight-reps":
      // Zero is a real result on a max test ("couldn't do one"), so it counts once entered.
      return set.reps != null;
    case "timed-hold":
      return set.duration != null;
    case "cardio-distance":
      // The time is the result; the distance may be the prescribed course, filled in at the start.
      return set.time != null;
  }
}

export function exerciseProgress(sets: LoggedSet[], type: MeasurementType): { done: number; total: number } {
  return { done: sets.filter((s) => s.done || isPerformed(s, type)).length, total: sets.length };
}

/**
 * Should the secondary fields show without asking? Yes when they were used — today or last time —
 * or when the kit implies them (a weighted vest). Otherwise they stay hidden, which is what stops a
 * column of zeros being typed into boxes that never mattered.
 */
export function showSecondaryByDefault(today: LoggedSet[], prev: LoggedSet[], type: MeasurementType, equipment: string): boolean {
  if (type === "cardio-distance" && /vest/i.test(equipment)) return true;
  const fields = secondaryFields(type);
  return [...today, ...prev].some((s) => fields.some((f) => positive(s[f]) != null));
}
